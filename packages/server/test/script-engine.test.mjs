// Pure engine tests: no server, no DB. Exercises the refusal policy and timer triggers.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { startScript, stopScript, scriptsOnEnvelope } from '@twnr/shared';

function harness({ ownsConnection = false } = {}) {
    const sent = [];
    const events = [];
    const state = { active: null };
    const host = {
        ownsConnection,
        send: (msg) => sent.push(msg),
        print: (ev) => events.push(ev),
    };
    return { sent, events, state, host };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

const WANDER_LIKE = {
    name: 't',
    echoSends: false,
    triggers: [
        {
            on: 'sectorDisplayResult',
            when: [{ field: 'outcome', eq: 'ok' }],
            capture: { next: 'warps.?.sector' },
            do: [
                { send: 'move', args: { sector: '{next}' } },
                { waitFor: 'moveResult', timeoutMs: 5000 },
                { send: 'sectorDisplay' },
            ],
        },
        {
            on: 'moveResult',
            when: [
                { field: 'outcome', eq: 'refused' },
                { field: 'reason', eq: 'insufficientTurns' },
            ],
            do: [{ print: 'out of turns' }, { stop: true }],
        },
    ],
};

describe('script engine refusal policy', () => {
    it('dispatches a waited refusal to a matching trigger', async () => {
        const { sent, events, state, host } = harness();
        startScript(host, state, WANDER_LIKE, {});
        scriptsOnEnvelope(host, state, {
            type: 'sectorDisplayResult',
            outcome: 'ok',
            warps: [{ sector: 7 }],
        });
        await settle();
        assert.deepEqual(sent[0], { type: 'move', sector: 7 });
        scriptsOnEnvelope(host, state, {
            type: 'moveResult',
            outcome: 'refused',
            reason: 'insufficientTurns',
        });
        await settle();
        const kinds = events.map((ev) => ev.kind);
        assert.ok(kinds.includes('refused'), `no refused event in ${kinds}`);
        assert.ok(kinds.includes('finished'), `no finished event in ${kinds}`);
        assert.equal(state.active, null);
        // The aborted sequence must not run its remaining steps.
        assert.equal(sent.length, 1);
    });

    it('stops with the reason when no trigger claims a waited refusal', async () => {
        const { events, state, host } = harness();
        startScript(host, state, WANDER_LIKE, {});
        scriptsOnEnvelope(host, state, {
            type: 'sectorDisplayResult',
            outcome: 'ok',
            warps: [{ sector: 7 }],
        });
        await settle();
        scriptsOnEnvelope(host, state, {
            type: 'moveResult',
            outcome: 'refused',
            reason: 'noShip',
        });
        await settle();
        const refused = events.find((ev) => ev.kind === 'refused');
        assert.equal(refused?.reason, 'noShip');
        assert.ok(events.some((ev) => ev.kind === 'stopped'));
        assert.equal(state.active, null);
    });

    it('a host that owns the connection stops on an unclaimed floating refusal', async () => {
        const { events, state, host } = harness({ ownsConnection: true });
        startScript(host, state, WANDER_LIKE, {});
        scriptsOnEnvelope(host, state, {
            type: 'shipInfoResult',
            outcome: 'refused',
            reason: 'noShip',
        });
        await settle();
        assert.ok(events.some((ev) => ev.kind === 'refused'));
        assert.equal(state.active, null);
    });

    it('a client host ignores floating refusals (they may be the player’s)', async () => {
        const { events, state, host } = harness();
        startScript(host, state, WANDER_LIKE, {});
        scriptsOnEnvelope(host, state, {
            type: 'shipInfoResult',
            outcome: 'refused',
            reason: 'noShip',
        });
        await settle();
        assert.ok(!events.some((ev) => ev.kind === 'refused'));
        assert.notEqual(state.active, null);
        stopScript(host, state);
    });
});

describe('script engine in-predicate', () => {
    const TRADER_LIKE = {
        name: 'tr',
        echoSends: false,
        triggers: [
            {
                on: 'dockResult',
                when: [
                    { field: 'outcome', eq: 'ok' },
                    { field: 'port.class', in: [3, 4, 6, 7] },
                    { field: 'emptyHolds', gt: 0 },
                ],
                capture: { qty: 'emptyHolds' },
                do: [
                    {
                        send: 'haggleOpen',
                        args: { commodity: 'fuel', quantity: '{qty}', action: 'buy' },
                    },
                ],
            },
            {
                on: 'dockResult',
                when: [{ field: 'outcome', eq: 'ok' }],
                do: [{ send: 'undock' }],
            },
        ],
    };

    it('matches when the field value is in the list', async () => {
        const { sent, state, host } = harness();
        startScript(host, state, TRADER_LIKE, {});
        scriptsOnEnvelope(host, state, {
            type: 'dockResult',
            outcome: 'ok',
            port: { class: 4 },
            emptyHolds: 20,
        });
        await settle();
        assert.deepEqual(sent[0], {
            type: 'haggleOpen',
            commodity: 'fuel',
            quantity: 20,
            action: 'buy',
        });
        stopScript(host, state);
    });

    it('falls through to the next trigger when it is not', async () => {
        const { sent, state, host } = harness();
        startScript(host, state, TRADER_LIKE, {});
        scriptsOnEnvelope(host, state, {
            type: 'dockResult',
            outcome: 'ok',
            port: { class: 8 },
            emptyHolds: 20,
        });
        await settle();
        assert.deepEqual(sent[0], { type: 'undock' });
        stopScript(host, state);
    });
});

describe('script engine timer triggers', () => {
    it('fires an everyMs trigger repeatedly and stops cleanly', async () => {
        const { events, state, host } = harness();
        const def = {
            name: 'ticker',
            echoSends: false,
            triggers: [{ everyMs: 15, do: [{ print: 'tick' }] }],
        };
        startScript(host, state, def, {});
        await new Promise((resolve) => setTimeout(resolve, 80));
        const ticks = () => events.filter((ev) => ev.kind === 'print').length;
        assert.ok(ticks() >= 2, `expected >=2 ticks, got ${ticks()}`);
        stopScript(host, state);
        const after = ticks();
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.equal(ticks(), after);
    });

    it('a stop step clears timers', async () => {
        const { events, state, host } = harness();
        const def = {
            name: 'oneshot',
            echoSends: false,
            triggers: [{ everyMs: 10, do: [{ print: 'tick' }, { stop: true }] }],
        };
        startScript(host, state, def, {});
        await new Promise((resolve) => setTimeout(resolve, 60));
        assert.equal(state.active, null);
        assert.equal(events.filter((ev) => ev.kind === 'print').length, 1);
        assert.ok(events.some((ev) => ev.kind === 'finished'));
    });
});
