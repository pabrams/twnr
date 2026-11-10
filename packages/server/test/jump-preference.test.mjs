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

async function createPlayer(name) {
  const { userId, token } = await createTestUser(pool);
  const id = await createTestPlayer(pool, userId, UNIVERSE_ID, name, 1);
  return { id, token };
}

describe('Jump preference', () => {
  it('refuses to enable without a hyperspace drive', async () => {
    const p = await createPlayer(`jp_nodrive_${Date.now()}`);
    const { ws, ready } = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
    await ready;
    try {
      const res = await wsRequest(ws, { type: Commands.SetJumpPreference.name, enabled: true }, Commands.SetJumpPreference.reply.name);
      assert.equal(res.outcome, 'refused');
      assert.equal(res.reason, 'noHyperspaceDrive');
    } finally {
      await closeWS(ws);
    }
  });

  it('persists the preference and reports it in Welcome', async () => {
    const p = await createPlayer(`jp_drive_${Date.now()}`);
    await pool.query(
      `INSERT INTO ship_hardware (ship_id, hardware_item_id, quantity)
       SELECT pl.ship_id, hi.id, 1 FROM players pl, hardware_item hi
       WHERE pl.id = $1 AND hi.name = 'hyperspace_1'`,
      [p.id],
    );
    let { ws, welcome, ready } = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
    await ready;
    try {
      assert.equal(welcome.jumpPrompt, false);
      const res = await wsRequest(ws, { type: Commands.SetJumpPreference.name, enabled: true }, Commands.SetJumpPreference.reply.name);
      assert.equal(res.outcome, 'ok');
      assert.equal(res.enabled, true);
      const row = await pool.query('SELECT jump_prompt FROM players WHERE id = $1', [p.id]);
      assert.equal(row.rows[0].jump_prompt, true);

      await closeWS(ws);
      ({ ws, welcome, ready } = await connectWS({ token: p.token, universeId: UNIVERSE_ID }));
      await ready;
      assert.equal(welcome.jumpPrompt, true);

      const off = await wsRequest(ws, { type: Commands.SetJumpPreference.name, enabled: false }, Commands.SetJumpPreference.reply.name);
      assert.equal(off.outcome, 'ok');
      assert.equal(off.enabled, false);
    } finally {
      await closeWS(ws);
    }
  });
});
