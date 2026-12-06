import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
    createTestUser,
    createTestPlayer,
    connectWS,
    closeWS,
    wsRequest,
    waitForMsg,
} from './helpers.mjs';
import { ensureServer, createPool } from './global-setup.mjs';
import { Commands, Events } from '@twnr/shared';

const UNIVERSE_ID = 1;

let pool;
let starbaseSector;

before(async () => {
    await ensureServer();
    pool = createPool();
    const res = await pool.query(
        `SELECT s.sector_number FROM ports p JOIN sectors s ON p.sector_id = s.id
     WHERE p.class = 9 AND s.universe_id = $1`,
        [UNIVERSE_ID],
    );
    starbaseSector = res.rows[0].sector_number;
});

after(async () => {
    if (pool) await pool.end();
});

async function createPlayer(name, sector = starbaseSector) {
    const { userId, token } = await createTestUser(pool);
    const id = await createTestPlayer(pool, userId, UNIVERSE_ID, name, sector);
    return { id, token };
}

async function attachLimpet(victimId, ownerId) {
    await pool.query(
        `INSERT INTO seeker_attachments (ship_id, owner_player_id, owner_clan_id, attached_at)
     SELECT ship_id, $2, NULL, NOW() FROM players WHERE id = $1
     ON CONFLICT (ship_id) DO UPDATE SET owner_player_id = $2, owner_clan_id = NULL`,
        [victimId, ownerId],
    );
}

async function limpetOn(victimId) {
    const res = await pool.query(
        'SELECT 1 FROM seeker_attachments WHERE ship_id = (SELECT ship_id FROM players WHERE id = $1)',
        [victimId],
    );
    return res.rows.length > 0;
}

describe('Limpet removal at the starbase', () => {
    it('reports the limpet and fee on docking, removes it for the fee, and tells the owner', async () => {
        const victimName = `lim_v_${Date.now()}`;
        const victim = await createPlayer(victimName);
        const owner = await createPlayer(`lim_o_${Date.now()}`, 1);
        await attachLimpet(victim.id, owner.id);
        const { ws, ready } = await connectWS({ token: victim.token, universeId: UNIVERSE_ID });
        const { ws: wsO, ready: rO } = await connectWS({
            token: owner.token,
            universeId: UNIVERSE_ID,
        });
        await ready;
        await rO;
        try {
            const dock = await wsRequest(
                ws,
                { type: Commands.DockStarbase.name },
                Commands.DockStarbase.reply.name,
            );
            assert.equal(dock.outcome, 'ok');
            assert.ok(dock.limpet, 'dock reply must report the limpet');
            assert.equal(dock.limpet.fee, 5000);

            const ownerAlert = waitForMsg(wsO, Events.SeekerMineRemoved.name);
            const res = await wsRequest(
                ws,
                { type: Commands.RemoveLimpet.name },
                Commands.RemoveLimpet.reply.name,
            );
            assert.equal(res.outcome, 'ok');
            assert.equal(res.fee, 5000);
            assert.equal(res.credits, 5000);
            assert.equal(await limpetOn(victim.id), false);
            assert.equal((await ownerAlert).victimName, victimName);

            const mail = await pool.query(
                `SELECT payload FROM messages WHERE recipient_player_id = $1 AND kind = 'limpet_removed'`,
                [owner.id],
            );
            assert.equal(mail.rows.length, 1);

            const again = await wsRequest(
                ws,
                { type: Commands.RemoveLimpet.name },
                Commands.RemoveLimpet.reply.name,
            );
            assert.equal(again.outcome, 'refused');
            assert.equal(again.reason, 'noLimpet');
        } finally {
            await closeWS(ws);
            await closeWS(wsO);
        }
    });

    it('refuses when the player cannot afford the fee', async () => {
        const victim = await createPlayer(`lim_poor_${Date.now()}`);
        const owner = await createPlayer(`lim_po_${Date.now()}`, 1);
        await attachLimpet(victim.id, owner.id);
        await pool.query('UPDATE players SET credits = 100 WHERE id = $1', [victim.id]);
        const { ws, ready } = await connectWS({ token: victim.token, universeId: UNIVERSE_ID });
        await ready;
        try {
            await wsRequest(
                ws,
                { type: Commands.DockStarbase.name },
                Commands.DockStarbase.reply.name,
            );
            const res = await wsRequest(
                ws,
                { type: Commands.RemoveLimpet.name },
                Commands.RemoveLimpet.reply.name,
            );
            assert.equal(res.outcome, 'refused');
            assert.equal(res.reason, 'insufficientCredits');
            assert.equal(await limpetOn(victim.id), true);
        } finally {
            await closeWS(ws);
        }
    });

    it('refuses away from the starbase', async () => {
        const victim = await createPlayer(`lim_far_${Date.now()}`, 1);
        const { ws, ready } = await connectWS({ token: victim.token, universeId: UNIVERSE_ID });
        await ready;
        try {
            const res = await wsRequest(
                ws,
                { type: Commands.RemoveLimpet.name },
                Commands.RemoveLimpet.reply.name,
            );
            assert.equal(res.outcome, 'refused');
            assert.equal(res.reason, 'notAtStarbase');
        } finally {
            await closeWS(ws);
        }
    });
});
