import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestUser, createTestPlayer, connectWS, closeWS, wsRequest } from './helpers.mjs';
import { ensureServer, createPool } from './global-setup.mjs';
import { Commands, ScriptSchema } from '@twnr/shared';

const UNIVERSE_ID = 1;

let pool;

before(async () => {
    await ensureServer();
    pool = createPool();
});

after(async () => {
    if (pool) await pool.end();
});

describe('Script library over the wire', () => {
    it('lists every library script and serves each one schema-valid', async () => {
        const { userId, token } = await createTestUser(pool);
        await createTestPlayer(pool, userId, UNIVERSE_ID, `slib_${Date.now()}`, 1);
        const { ws, ready } = await connectWS({ token, universeId: UNIVERSE_ID });
        await ready;
        try {
            const list = await wsRequest(
                ws,
                { type: Commands.ListScripts.name },
                Commands.ListScripts.reply.name,
            );
            assert.equal(list.outcome, 'ok');
            const names = list.scripts.map((s) => s.name);
            assert.ok(names.includes('wanderer'), `wanderer missing from ${names}`);
            assert.ok(names.includes('targeted-attack'), `targeted-attack missing from ${names}`);

            for (const name of names) {
                const got = await wsRequest(
                    ws,
                    { type: Commands.GetScript.name, name },
                    Commands.GetScript.reply.name,
                );
                assert.equal(got.outcome, 'ok', `getScript ${name}`);
                ScriptSchema.parse(got.script);
            }
        } finally {
            await closeWS(ws);
        }
    });
});
