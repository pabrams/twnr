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

async function sectorDbId(sectorNumber) {
  const res = await pool.query('SELECT id FROM sectors WHERE sector_number = $1 AND universe_id = $2', [sectorNumber, UNIVERSE_ID]);
  return res.rows[0].id;
}

describe('Base transporter beam target', () => {
  it('refuses a beam to a sector without a locating beam, allows one with own drones', async () => {
    const sector = 4;
    const { userId, token } = await createTestUser(pool);
    const playerId = await createTestPlayer(pool, userId, UNIVERSE_ID, `bw_${Date.now()}`, sector);

    const planet = await pool.query(
      `INSERT INTO planets (sector_id, universe_id, universe_planet_number, name, owner_player_id, fuel)
       VALUES ($1, $2, (SELECT COALESCE(MAX(universe_planet_number), 0) + 1 FROM planets WHERE universe_id = $2), $3, $4, 100000)
       RETURNING id`,
      [await sectorDbId(sector), UNIVERSE_ID, `BwBase_${Date.now()}`, playerId],
    );
    const planetId = planet.rows[0].id;
    await pool.query(
      `INSERT INTO planet_bases (planet_id, universe_id, level, transporter_range) VALUES ($1, $2, 1, 10)`,
      [planetId, UNIVERSE_ID],
    );
    await pool.query('UPDATE players SET on_planet_id = $1 WHERE id = $2', [planetId, playerId]);

    const { ws, ready } = await connectWS({ token, universeId: UNIVERSE_ID });
    await ready;
    try {
      const warps = await wsRequest(ws, { type: Commands.WarpsOut.name, id: sector }, Commands.WarpsOut.reply.name);
      const target = warps.warps.find((w) => w.sector !== sector).sector;

      const refused = await wsRequest(ws, { type: Commands.BwarpBeam.name, targetSector: target, commit: false }, Commands.BwarpBeam.reply.name);
      assert.equal(refused.outcome, 'refused');
      assert.equal(refused.reason, 'noDroneSignal');

      await pool.query(
        `INSERT INTO sector_drones (sector_id, owner_player_id, owner_clan_id, quantity) VALUES ($1, $2, NULL, 2)
         ON CONFLICT (sector_id) DO UPDATE SET owner_player_id = $2, owner_clan_id = NULL, quantity = 2`,
        [await sectorDbId(target), playerId],
      );
      try {
        const allowed = await wsRequest(ws, { type: Commands.BwarpBeam.name, targetSector: target, commit: false }, Commands.BwarpBeam.reply.name);
        assert.equal(allowed.outcome, 'distance');
      } finally {
        await pool.query('DELETE FROM sector_drones WHERE sector_id = $1', [await sectorDbId(target)]);
      }
    } finally {
      await closeWS(ws);
    }
  });
});
