// Bot supervisor: provisions bot accounts through the public HTTP API, joins them
// to a universe, and runs each as a headless script bot, respawning with jittered
// backoff. Accounts (with credentials) persist in bots.json next to session.json.

import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { postJson } from './auth.js';
import { runBot } from './bot.js';
import { AUTH_COOKIE_NAME } from './connect.js';

const BotAccountSchema = z.object({
    name: z.string(),
    email: z.string(),
    password: z.string(),
    userId: z.number(),
    token: z.string(),
    tokenAt: z.number(),
});
type BotAccount = z.infer<typeof BotAccountSchema>;

const BotStoreSchema = z.record(z.string(), z.array(BotAccountSchema));
type BotStore = z.infer<typeof BotStoreSchema>;

const AuthReplySchema = z.object({ userId: z.number(), token: z.string() });

const TOKEN_MAX_AGE_MS = 6 * 24 * 60 * 60 * 1000;
const SHORT_RUN_MS = 30_000;
const RESPAWN_MS = 5_000;
const BACKOFF_START_MS = 60_000;
const BACKOFF_MAX_MS = 15 * 60_000;

function storePath(): string {
    const base = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
    return join(base, 'twnr-cli', 'bots.json');
}

function loadStore(): BotStore {
    const path = storePath();
    if (!existsSync(path)) return {};
    const parsed = BotStoreSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
    if (!parsed.success) {
        throw new Error(`Bot store at ${path} is malformed; fix or delete it.`);
    }
    return parsed.data;
}

function saveStore(store: BotStore): void {
    const path = storePath();
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, JSON.stringify(store, null, 2), { mode: 0o600 });
}

const NAME_FIRST = [
    'Vex',
    'Mara',
    'Silas',
    'Orin',
    'Tess',
    'Kael',
    'Petra',
    'Dax',
    'Lyra',
    'Harlan',
    'Juno',
    'Rigel',
    'Nova',
    'Cass',
    'Edda',
    'Bram',
];
const NAME_LAST = [
    'Corrin',
    'Vale',
    'Strix',
    'Marrow',
    'Quill',
    'Fenn',
    'Holt',
    'Sable',
    'Krieg',
    'Tarn',
    'Voss',
    'Ryde',
    'Ashe',
    'Drummond',
    'Pike',
    'Solano',
];

function randomName(taken: Set<string>): string {
    for (let i = 0; i < 20; i++) {
        const first = NAME_FIRST[Math.floor(Math.random() * NAME_FIRST.length)];
        const last = NAME_LAST[Math.floor(Math.random() * NAME_LAST.length)];
        const name = `${first} ${last}`;
        if (!taken.has(name)) return name;
    }
    return `Drifter ${randomBytes(2).toString('hex')}`;
}

async function ensureAccounts(store: BotStore, host: string, count: number): Promise<BotAccount[]> {
    const accounts = (store[host] ??= []);
    const taken = new Set(accounts.map((a) => a.name));
    while (accounts.length < count) {
        const suffix = randomBytes(3).toString('hex');
        const name = randomName(taken);
        taken.add(name);
        const email = `bot-${suffix}@bots.local`;
        const password = randomBytes(16).toString('hex');
        const reply = await postJson(
            `${host}/api/auth/register`,
            { name, email, password },
            AuthReplySchema,
        );
        accounts.push({
            name,
            email,
            password,
            userId: reply.userId,
            token: reply.token,
            tokenAt: Date.now(),
        });
        saveStore(store);
    }
    return accounts.slice(0, count);
}

async function freshToken(store: BotStore, host: string, acct: BotAccount): Promise<string> {
    if (Date.now() - acct.tokenAt < TOKEN_MAX_AGE_MS) return acct.token;
    const reply = await postJson(
        `${host}/api/auth/login`,
        { email: acct.email, password: acct.password },
        AuthReplySchema,
    );
    acct.token = reply.token;
    acct.tokenAt = Date.now();
    saveStore(store);
    return acct.token;
}

async function joinUniverse(
    host: string,
    token: string,
    universeId: number,
    name: string,
): Promise<void> {
    const res = await fetch(`${host}/api/universes/${universeId}/join`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Cookie: `${AUTH_COOKIE_NAME}=${token}`,
        },
        body: JSON.stringify({ name, isBot: true }),
    });
    if (res.ok || res.status === 409) return; // 409: already joined
    throw new Error(
        `${name} failed to join universe ${universeId}: ${res.status} ${await res.text()}`,
    );
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const jitter = (ms: number) => ms * (0.75 + Math.random() * 0.5);

export type BotsOpts = {
    count: number;
    params: Record<string, string>;
    debug?: boolean;
};

export async function runBots(
    host: string,
    universeId: number,
    scriptName: string,
    opts: BotsOpts,
): Promise<never> {
    const store = loadStore();
    const accounts = await ensureAccounts(store, host, opts.count);
    for (const acct of accounts) {
        await joinUniverse(host, await freshToken(store, host, acct), universeId, acct.name);
    }
    process.stdout.write(
        `supervising ${accounts.length} bot(s) running "${scriptName}" in universe ${universeId}\n`,
    );

    const loops = accounts.map(async (acct, i) => {
        await sleep(jitter(i * 1500 + 500));
        let backoffMs = RESPAWN_MS;
        for (;;) {
            const token = await freshToken(store, host, acct);
            const started = Date.now();
            const code = await runBot(
                { host, token, userId: acct.userId },
                universeId,
                scriptName,
                {
                    params: opts.params,
                    debug: opts.debug,
                    label: acct.name,
                },
            );
            const ranMs = Date.now() - started;
            // A run that dies quickly (out of turns, auth trouble) backs off; a long one respawns fast.
            backoffMs =
                ranMs < SHORT_RUN_MS
                    ? Math.min(Math.max(backoffMs * 2, BACKOFF_START_MS), BACKOFF_MAX_MS)
                    : RESPAWN_MS;
            const delayMs = jitter(backoffMs);
            process.stdout.write(
                `[${acct.name}] run ended (code ${code}) after ${Math.round(ranMs / 1000)}s; respawning in ${Math.round(delayMs / 1000)}s\n`,
            );
            await sleep(delayMs);
        }
    });
    await Promise.all(loops);
    throw new Error('unreachable');
}
