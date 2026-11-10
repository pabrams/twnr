import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestUser, createTestPlayer, connectWS, closeWS, wsRequest } from './helpers.mjs';
import { ensureServer, createPool } from './global-setup.mjs';
import { Commands } from '@twnr/shared';

const UNIVERSE_ID = 1;

let pool;

before(async () => {
  await ensureServer();
  pool = createPool();
});

after(async () => {
  if (pool) await pool.end();
});

describe('Duplicate login for the same player', () => {
  it('supersedes the older session instead of orphaning it', async () => {
    const { userId, token } = await createTestUser(pool);
    const playerId = await createTestPlayer(pool, userId, UNIVERSE_ID, `dup_${Date.now()}`, 1);

    const first = await connectWS({ token, universeId: UNIVERSE_ID });
    await first.ready;
    const firstClosed = new Promise((resolve) =>
      first.ws.on('close', (code, reason) => resolve({ code, reason: reason.toString() })),
    );

    const second = await connectWS({ token, universeId: UNIVERSE_ID });
    await second.ready;
    try {
      // The old window is told it lost the session rather than silently going deaf.
      const closed = await firstClosed;
      assert.equal(closed.code, 1008);
      assert.match(closed.reason, /superseded/);

      // The new session works, and the old socket's close must not have torn it down.
      const res = await wsRequest(second.ws, { type: Commands.SectorDisplay.name }, Commands.SectorDisplay.reply.name);
      assert.equal(res.outcome, 'ok');

      const row = await pool.query('SELECT last_logout_at, last_login_at FROM players WHERE id = $1', [playerId]);
      assert.ok(
        row.rows[0].last_logout_at === null || row.rows[0].last_logout_at <= row.rows[0].last_login_at,
        'superseded close must not mark the player logged out',
      );
    } finally {
      await closeWS(second.ws);
    }
  });
});
