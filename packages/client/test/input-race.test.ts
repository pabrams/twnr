// Regression fuzz for the input-vs-routine-resumption race: buffered keystrokes must
// not dispatch before an async routine parks its next prompt, nor overtake each other.
import { describe, it, expect } from 'vitest';
import { Menu } from '@twnr/shared';
import type { GameContext } from '../src/game/types.js';
import { setupInput } from '../src/game/input.js';
import { setupConnection } from '../src/game/connection.js';
import { MENU_REGISTRY, MENU_PROMPTS } from '../src/game/menu-registry.js';
import { registerMenu } from '../src/game/routines/index.js';
import type { MenuName } from '@twnr/shared';
import '../src/game/routines/index.js';

for (const [name, renderPrompt] of Object.entries(MENU_PROMPTS)) {
    registerMenu(name as MenuName, { renderPrompt: renderPrompt! });
}

function createMockWS() {
    const listeners: Record<string, ((ev: unknown) => void)[]> = {};
    return {
        addEventListener(event: string, fn: (ev: unknown) => void) {
            (listeners[event] ??= []).push(fn);
        },
        removeEventListener() {},
        send() {},
        readyState: 1,
        OPEN: 1,
        fire(event: string, data?: unknown) {
            for (const fn of listeners[event] ?? []) fn(data);
        },
    };
}

function createMockTerm() {
    const written: string[] = [];
    let onKeyCb: ((arg: { key: string; domEvent: { key: string } }) => void) | null = null;
    return {
        written,
        write: (t: string) => written.push(t),
        writeln: (t: string) => written.push(t + '\n'),
        onKey(cb: (arg: { key: string; domEvent: { key: string } }) => void) {
            onKeyCb = cb;
        },
        press(key: string) {
            const domKey = key === '\r' ? 'Enter' : key;
            onKeyCb!({ key, domEvent: { key: domKey } });
        },
    };
}

function sectorData(n: number, warps: number[]) {
    return {
        sector: n,
        warps: warps.map((w) => ({ sector: w, visited: true })),
        players: [],
        port: null,
        planets: [],
        ships: [],
        collisions: [],
        sectorMines: null,
        sectorDrones: null,
    };
}

const WARPS: Record<number, number[]> = {
    657: [150, 518, 592, 779],
    779: [657, 951],
    951: [779, 440],
};

/** Scripted server: replies to each client command like the real one, including statsSnapshot. */
function makeHarness() {
    const term = createMockTerm();
    const ws = createMockWS();
    const sent: { type: string; [k: string]: unknown }[] = [];
    const outbox: Record<string, unknown>[] = [];
    let current = 657;

    function respond(msg: { type: string; [k: string]: unknown }) {
        switch (msg.type) {
            case 'densityScan':
                outbox.push({
                    type: 'densityScanResult',
                    outcome: 'ok',
                    hasVisualScanner: true,
                    entries: WARPS[current].map((s) => ({
                        sector: s,
                        density: 100,
                        warps: 2,
                        navHaz: 0,
                        anom: false,
                        visited: true,
                    })),
                });
                break;
            case 'visualScan':
                outbox.push({ type: 'turnsAdjusted', delta: -1, reason: 'visualScan' });
                outbox.push({
                    type: 'visualScanResult',
                    outcome: 'ok',
                    sectors: WARPS[current].map((s) => sectorData(s, WARPS[s] ?? [current])),
                });
                break;
            case 'move': {
                const target = msg.sector as number;
                if (WARPS[current]?.includes(target)) {
                    current = target;
                    outbox.push({
                        type: 'moveResult',
                        outcome: 'success',
                        ...sectorData(target, WARPS[target] ?? []),
                    });
                } else {
                    outbox.push({ type: 'moveResult', outcome: 'nonAdjacent', sector: target });
                }
                break;
            }
            case 'shortestPath':
                outbox.push({
                    type: 'shortestPathResult',
                    outcome: 'ok',
                    hops: 2,
                    turnCost: 2,
                    path: [
                        { sector: current, visited: true },
                        { sector: 951, visited: true },
                        { sector: 440, visited: false },
                    ],
                });
                break;
            case 'sectorDisplay':
                outbox.push({
                    type: 'sectorDisplayResult',
                    outcome: 'ok',
                    ...sectorData(current, WARPS[current] ?? []),
                });
                break;
            default:
                break;
        }
    }

    const menus = new Map();
    for (const entry of MENU_REGISTRY) menus.set(entry.name, entry);
    const ctx = {
        io: {
            term,
            ws: ws as unknown as WebSocket,
            sendMsg: (msg: { type: string }, opts?: { silent?: boolean }) => {
                if (!opts?.silent) ctx.input.inFlight = true;
                sent.push(msg);
                respond(msg);
            },
            setDebug: () => {},
            debug: false,
            submitLineFromMap: () => {},
            submitKeyFromMap: () => {},
        },
        input: {
            userInputBuffer: [],
            inputQueue: [],
            inFlight: false,
            inputAssembly: '',
            pendingResolver: null,
            pendingResponse: null,
            routineRunning: false,
            requestDrain: () => {},
        },
        player: {
            id: 1,
            clanId: null,
            universeId: 1,
            name: 'T',
            isAdmin: false,
            isGuest: false,
            jumpPrompt: false,
        },
        world: {
            mode: Menu.Sector,
            currentSector: 657,
            currentPort: null,
            currentPortConstruction: null,
            currentWarps: WARPS[657].map((s) => ({ sector: s, visited: true })),
            visitedSet: new Set<number>([657]),
            totalSectors: 1000,
            sectorPlayers: [],
            starbaseSector: null,
            earthColonists: 0,
        },
        ship: {
            currentShipTypeName: 'Scout',
            currentColoredShipName: null,
            shipColonists: 0,
            planetEmptyHolds: 0,
        },
        autopilot: { path: [], step: 0, paused: false },
        encounter: { ownerName: '', droneType: 'defensive', toll: null },
        catalogs: {
            menus,
            hardware: null,
            ships: null,
            planets: null,
            class0Prices: null,
            hardwarePrices: null,
        },
        starbase: { class0ShipState: null, hardwareStoreCredits: 0, hardwareStoreItems: [] },
        minimap: {},
        stats: {},
        scripts: { active: null },
        pendingMenuArgs: null,
        connection: { disconnected: false, reconnect: () => {}, exitToUniverseSelect: () => {} },
    } as unknown as GameContext;

    setupConnection(ws as unknown as WebSocket, ctx, () => {});
    setupInput(term as never, ctx);

    /** Deliver the next queued server message to the client. */
    function deliverOne(): boolean {
        const msg = outbox.shift();
        if (!msg) return false;
        ws.fire('message', { data: JSON.stringify({ ...msg, menu: 'sector' }) });
        return true;
    }

    return { ctx, sent, term, deliverOne, outbox };
}

// Mulberry32 PRNG for reproducible fuzzing.
function rng(seed: number) {
    let a = seed;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const KEY_SCRIPT = ['s', 'y', '7', '7', '9', '\r', '4', '4', '0', '\r'];

async function runFuzz(seed: number) {
    const h = makeHarness();
    const rand = rng(seed);
    let keyIdx = 0;
    // Interleave: at each step randomly deliver a server message, press the next key,
    // or yield a microtask. Keys stay in order; messages stay in order.
    let guard = 0;
    while ((keyIdx < KEY_SCRIPT.length || h.outbox.length > 0) && guard++ < 2000) {
        const canKey = keyIdx < KEY_SCRIPT.length;
        const canMsg = h.outbox.length > 0;
        const r = rand();
        // Real keypresses and ws messages each arrive as their own macrotask;
        // only their ORDER is random.
        await new Promise((res) => setTimeout(res, 0));
        if (canMsg && (!canKey || r < 0.4)) {
            h.deliverOne();
        } else if (canKey && (r < 0.8 || !canMsg)) {
            h.term.press(KEY_SCRIPT[keyIdx++]);
        }
    }
    // Settle: deliver replies and let deferred drains run until quiescent.
    let idle = 0;
    for (let i = 0; i < 100 && idle < 4; i++) {
        const delivered = h.deliverOne();
        await new Promise((res) => setTimeout(res, 0));
        const quiet =
            !delivered && h.outbox.length === 0 && h.ctx.input.userInputBuffer.length === 0;
        idle = quiet ? idle + 1 : 0;
    }
    return h;
}

describe('fuzz: scan, move 779, then move 440', () => {
    it('always sends the 440 move (or its shortestPath)', async () => {
        const failures: number[] = [];
        for (let seed = 1; seed <= 300; seed++) {
            const h = await runFuzz(seed);
            const moves = h.sent.filter((m) => m.type === 'move').map((m) => m.sector);
            const askedPath = h.sent.some((m) => m.type === 'shortestPath');
            const ok = moves.includes(440) || askedPath;
            if (!ok) failures.push(seed);
        }
        if (failures.length > 0) {
            // Diagnose the first failing seed.
            const h = await runFuzz(failures[0]);
            console.log('FAILING SEEDS:', failures.length, 'of 300, first:', failures[0]);
            console.log(
                'SENT:',
                JSON.stringify(h.sent.map((m) => m.type + (m.sector ? ':' + m.sector : ''))),
            );
            console.log(
                'INPUT STATE:',
                JSON.stringify({
                    inFlight: h.ctx.input.inFlight,
                    assembly: h.ctx.input.inputAssembly,
                    resolver: h.ctx.input.pendingResolver?.mode ?? null,
                    pendingResponse: h.ctx.input.pendingResponse
                        ? [...h.ctx.input.pendingResponse.types]
                        : null,
                    buffered: h.ctx.input.userInputBuffer.length,
                }),
            );
            console.log('AUTOPILOT:', JSON.stringify(h.ctx.autopilot));
            console.log('TAIL:', JSON.stringify(h.term.written.slice(-15)));
        }
        expect(failures).toEqual([]);
    }, 60000);
});
