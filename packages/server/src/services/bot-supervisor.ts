// Runs each universe's configured bots (universe_settings.bots) as real wire
// clients: the supervisor opens WebSocket connections to this server's own
// listener, so bots go through the same auth, validation and logging as anyone.
// Bot players are provisioned directly in the DB (provisioning isn't gameplay).

import { randomBytes } from 'node:crypto';
import { WebSocket } from 'ws';
import {
    formatScriptEvent,
    randomBotName,
    scriptsOnEnvelope,
    startScript,
    universeConfig,
} from '@twnr/shared';
import type { Script, ScriptHost, ScriptsState, ServerEnvelope } from '@twnr/shared';
import { BotSpecListSchema } from '../bot-config.js';
import type { BotSpec } from '../bot-config.js';
import { loadLibraryScript } from './script-library.js';
import {
    getUniverseBotSpecs,
    getUniverseTemplateDefaults,
    listUniverseIds,
} from '../db/queries/universe.js';
import { insertPlayer, listBotPlayers, markSectorVisited } from '../db/queries/player.js';
import type { BotPlayerRow } from '../db/queries/player.js';
import { createUser, getUserTokenVersion } from '../db/queries/user.js';
import { getSectorDbId } from '../db/queries/sector.js';
import { hashPassword } from '../auth/password.js';
import { signPlayerToken } from '../auth/jwt.js';
import { AUTH_COOKIE_NAME } from '../auth/env.js';

const SHORT_RUN_MS = 30_000;
const RESPAWN_MS = 5_000;
const BACKOFF_START_MS = 60_000;
const BACKOFF_MAX_MS = 15 * 60_000;
const EVENT_LOG_SIZE = 50;

export type BotStatus = {
    name: string;
    playerId: number;
    universeId: number;
    script: string;
    state: 'connecting' | 'running' | 'backoff' | 'failed';
    since: string;
    lastEvents: string[];
};

const registry = new Map<number, BotStatus>(); // by playerId
const sockets = new Set<WebSocket>();
let stopping = false;

export function getBotStatuses(): BotStatus[] {
    return [...registry.values()].map((s) => ({ ...s, lastEvents: [...s.lastEvents] }));
}

function setState(status: BotStatus, state: BotStatus['state']): void {
    status.state = state;
    status.since = new Date().toISOString();
}

function pushEvent(status: BotStatus, line: string): void {
    status.lastEvents.push(`${new Date().toISOString()} ${line}`);
    if (status.lastEvents.length > EVENT_LOG_SIZE) status.lastEvents.shift();
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const jitter = (ms: number) => ms * (0.75 + Math.random() * 0.5);

export async function startBotSupervisor(port: number): Promise<void> {
    if (process.env.DISABLE_BOTS === '1') {
        console.log('Bot supervisor disabled (DISABLE_BOTS=1)');
        return;
    }
    stopping = false;
    let total = 0;
    for (const universeId of await listUniverseIds()) {
        const parsed = BotSpecListSchema.safeParse(await getUniverseBotSpecs(universeId));
        if (!parsed.success) {
            console.error(`universe ${universeId}: malformed bots config, skipping`);
            continue;
        }
        const slots: BotSpec[] = parsed.data.flatMap((spec) =>
            Array.from({ length: spec.count }, () => spec),
        );
        if (slots.length === 0) continue;

        const players = await listBotPlayers(universeId);
        while (players.length < slots.length) {
            players.push(await provisionBotPlayer(universeId, new Set(players.map((p) => p.name))));
        }
        slots.forEach((slot, i) => {
            void runSlot(port, universeId, slot, players[i], i);
        });
        total += slots.length;
    }
    if (total > 0) console.log(`Bot supervisor: running ${total} bot(s)`);
}

/** Closes every bot connection and stops respawning. */
export function stopBotSupervisor(): void {
    stopping = true;
    for (const ws of sockets) ws.close(1000);
}

async function provisionBotPlayer(
    universeId: number,
    takenNames: ReadonlySet<string>,
): Promise<BotPlayerRow> {
    const defaults = await getUniverseTemplateDefaults(universeId);
    const credits = defaults?.starting_credits ?? universeConfig.startingCredits;
    const turns = defaults?.starting_turns ?? universeConfig.startingTurns;
    const startSectorId = await getSectorDbId(universeConfig.startingSector, universeId);
    if (startSectorId === undefined) {
        throw new Error(`universe ${universeId}: starting sector not found`);
    }
    const user = await createUser(
        `bot-${randomBytes(4).toString('hex')}@bots.local`,
        hashPassword(randomBytes(16).toString('hex')),
        'player',
    );
    const name = randomBotName(takenNames);
    const playerId = await insertPlayer(
        name,
        user.id,
        universeId,
        startSectorId,
        credits,
        turns,
        true,
    );
    await markSectorVisited(playerId, startSectorId);
    console.log(`universe ${universeId}: provisioned bot player "${name}" (player ${playerId})`);
    return { id: playerId, name, user_id: user.id, token_version: user.token_version };
}

async function runSlot(
    port: number,
    universeId: number,
    slot: BotSpec,
    player: BotPlayerRow,
    index: number,
): Promise<void> {
    const status: BotStatus = {
        name: player.name,
        playerId: player.id,
        universeId,
        script: slot.script,
        state: 'connecting',
        since: new Date().toISOString(),
        lastEvents: [],
    };
    registry.set(player.id, status);

    const script = await loadLibraryScript(slot.script);
    if (!script) {
        setState(status, 'failed');
        pushEvent(status, `script "${slot.script}" not in library`);
        console.error(`bot ${player.name}: script "${slot.script}" not in library`);
        return;
    }

    await sleep(jitter(index * 1500 + 500));
    let backoffMs = RESPAWN_MS;
    while (!stopping) {
        const tokenVersion = (await getUserTokenVersion(player.user_id)) ?? player.token_version;
        setState(status, 'connecting');
        const started = Date.now();
        await runOnce(port, universeId, player, tokenVersion, script, slot.params ?? {}, status);
        if (stopping) break;
        const ranMs = Date.now() - started;
        backoffMs =
            ranMs < SHORT_RUN_MS
                ? Math.min(Math.max(backoffMs * 2, BACKOFF_START_MS), BACKOFF_MAX_MS)
                : RESPAWN_MS;
        const delayMs = jitter(backoffMs);
        setState(status, 'backoff');
        pushEvent(
            status,
            `run ended after ${Math.round(ranMs / 1000)}s; respawn in ${Math.round(delayMs / 1000)}s`,
        );
        await sleep(delayMs);
    }
}

function runOnce(
    port: number,
    universeId: number,
    player: BotPlayerRow,
    tokenVersion: number,
    script: Script,
    params: Record<string, unknown>,
    status: BotStatus,
): Promise<void> {
    const token = signPlayerToken({
        userId: player.user_id,
        name: player.name,
        role: 'player',
        tokenVersion,
    });
    return new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?universe=${universeId}`, {
            headers: { Cookie: `${AUTH_COOKIE_NAME}=${token}` },
        });
        sockets.add(ws);
        const state: ScriptsState = { active: null };
        let running = false;

        const host: ScriptHost = {
            ownsConnection: true,
            send: (msg) => {
                if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
            },
            print: (ev) => {
                pushEvent(status, formatScriptEvent(ev));
                if (ev.kind === 'stopped' || ev.kind === 'finished') {
                    // Give the last send's reply a beat to land in the server log, then leave.
                    setTimeout(() => {
                        if (ws.readyState === WebSocket.OPEN) ws.close(1000);
                    }, 250);
                }
            },
        };

        ws.on('message', (data) => {
            let msg: ServerEnvelope;
            try {
                msg = JSON.parse(data.toString()) as ServerEnvelope;
            } catch {
                return;
            }
            if (!running) {
                // First envelope means the session is up; arm the script.
                running = true;
                setState(status, 'running');
                startScript(host, state, script, { ...params });
                return;
            }
            scriptsOnEnvelope(host, state, msg);
        });

        ws.on('close', () => {
            sockets.delete(ws);
            resolve();
        });

        ws.on('error', (err) => {
            pushEvent(status, `ws error: ${err.message}`);
        });
    });
}
