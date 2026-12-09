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

before(async () => {
    await ensureServer();
    pool = createPool();
});

after(async () => {
    if (pool) await pool.end();
});

async function createPlayer(name, sector, drones = 10) {
    const { userId, token } = await createTestUser(pool);
    const id = await createTestPlayer(pool, userId, UNIVERSE_ID, name, sector, drones, 0);
    return { id, token };
}

async function sectorDbId(sectorNumber) {
    const res = await pool.query(
        'SELECT id FROM sectors WHERE sector_number = $1 AND universe_id = $2',
        [sectorNumber, UNIVERSE_ID],
    );
    return res.rows[0].id;
}

async function placeDrones(sectorNumber, owner, quantity, droneType = 'defensive') {
    await pool.query(
        `INSERT INTO sector_drones (sector_id, owner_player_id, owner_clan_id, quantity, drone_type) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (sector_id) DO UPDATE SET owner_player_id = $2, owner_clan_id = $3, quantity = $4, drone_type = $5`,
        [
            await sectorDbId(sectorNumber),
            owner.playerId ?? null,
            owner.clanId ?? null,
            quantity,
            droneType,
        ],
    );
}

async function clearDrones(sectorNumber) {
    await pool.query('DELETE FROM sector_drones WHERE sector_id = $1', [
        await sectorDbId(sectorNumber),
    ]);
}

/** A warp out of sector 1 that currently has no drones, so tests can stage their own. */
async function emptyNeighbourOf(ws) {
    const warps = await wsRequest(
        ws,
        { type: Commands.WarpsOut.name, id: 1 },
        Commands.WarpsOut.reply.name,
    );
    for (const w of warps.warps) {
        const drones = await pool.query('SELECT 1 FROM sector_drones WHERE sector_id = $1', [
            await sectorDbId(w.sector),
        ]);
        if (drones.rows.length === 0) return w.sector;
    }
    throw new Error('no drone-free neighbour of sector 1');
}

describe('Drone encounters', () => {
    it('does not trap a player when hostile drones are deployed around them', async () => {
        const sector = 9;
        const bystander = await createPlayer(`enc_bystander_${Date.now()}`, sector);
        const enemy = await createPlayer(`enc_enemy_${Date.now()}`, sector);
        const { ws, ready } = await connectWS({ token: bystander.token, universeId: UNIVERSE_ID });
        await ready;
        try {
            await placeDrones(sector, { playerId: enemy.id }, 5);
            const shipInfo = await wsRequest(
                ws,
                { type: Commands.ShipInfo.name },
                Commands.ShipInfo.reply.name,
            );
            assert.equal(
                shipInfo.type,
                Commands.ShipInfo.reply.name,
                'player who was already here must not be stuck',
            );
            const warps = await wsRequest(
                ws,
                { type: Commands.WarpsOut.name, id: sector },
                Commands.WarpsOut.reply.name,
            );
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: warps.warps[0].sector },
                Commands.Move.reply.name,
            );
            assert.notEqual(moved.outcome, 'refused');
        } finally {
            await clearDrones(sector);
            await closeWS(ws);
        }
    });

    it('enters an encounter on warping into hostile drones and leaves it on victory', async () => {
        const attacker = await createPlayer(`enc_attacker_${Date.now()}`, 1, 10);
        const enemy = await createPlayer(`enc_owner_${Date.now()}`, 1);
        const { ws, ready } = await connectWS({ token: attacker.token, universeId: UNIVERSE_ID });
        await ready;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: enemy.id }, 3);

            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');

            const blocked = await wsRequest(
                ws,
                { type: Commands.DeployDronesInfo.name },
                Commands.DeployDronesInfo.reply.name,
            );
            assert.equal(blocked.outcome, 'refused');
            assert.equal(blocked.reason, 'inEncounter');

            const fought = await wsRequest(
                ws,
                { type: Commands.AttackSectorDrones.name, drones: 5 },
                Commands.AttackSectorDrones.reply.name,
            );
            assert.equal(fought.victory, true);

            const freed = await wsRequest(
                ws,
                { type: Commands.DeployDronesInfo.name },
                Commands.DeployDronesInfo.reply.name,
            );
            assert.equal(freed.outcome, 'ok');
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
        }
    });

    it('treats clan-owned drones as friendly when warping in', async () => {
        const stamp = Date.now();
        const member = await createPlayer(`enc_member_${stamp}`, 1);
        const clan = await pool.query(
            `INSERT INTO clans (universe_id, universe_clan_number, name, password_hash, leader_id)
       VALUES ($1, (SELECT COALESCE(MAX(universe_clan_number), 0) + 1 FROM clans WHERE universe_id = $1), $2, 'hash', $3)
       RETURNING id`,
            [UNIVERSE_ID, `Encounter Clan ${stamp}`, member.id],
        );
        await pool.query('UPDATE players SET clan_id = $1 WHERE id = $2', [
            clan.rows[0].id,
            member.id,
        ]);
        const { ws, ready } = await connectWS({ token: member.token, universeId: UNIVERSE_ID });
        await ready;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { clanId: clan.rows[0].id }, 3);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'success');
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
        }
    });

    it('clears a stale encounter on the next command without executing it', async () => {
        const attacker = await createPlayer(`enc_vanish_${Date.now()}`, 1, 10);
        const enemy = await createPlayer(`enc_vanish_owner_${Date.now()}`, 1);
        const { ws, ready } = await connectWS({ token: attacker.token, universeId: UNIVERSE_ID });
        await ready;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: enemy.id }, 3);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');

            await clearDrones(target);
            const fought = await wsRequest(
                ws,
                { type: Commands.AttackSectorDrones.name, drones: 1 },
                Commands.AttackSectorDrones.reply.name,
            );
            assert.equal(fought.outcome, 'refused');
            assert.equal(fought.reason, 'encounterOver');

            const freed = await wsRequest(
                ws,
                { type: Commands.DeployDronesInfo.name },
                Commands.DeployDronesInfo.reply.name,
            );
            assert.equal(freed.outcome, 'ok');
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
        }
    });

    it('refuses a ship attack while in an encounter', async () => {
        const attacker = await createPlayer(`enc_shipatk_${Date.now()}`, 1, 10);
        const enemy = await createPlayer(`enc_shipatk_owner_${Date.now()}`, 1);
        const { ws, ready } = await connectWS({ token: attacker.token, universeId: UNIVERSE_ID });
        await ready;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            const bystander = await createPlayer(`enc_shipatk_target_${Date.now()}`, target);
            await placeDrones(target, { playerId: enemy.id }, 3);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');

            const res = await wsRequest(
                ws,
                { type: Commands.AttackShip.name, targetPlayerId: bystander.id, drones: 1 },
                Commands.AttackShip.reply.name,
            );
            assert.equal(res.outcome, 'refused');
            assert.equal(res.reason, 'inEncounter');
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
        }
    });
});

describe('Arrival pipeline', () => {
    async function placeProximityMines(sectorNumber, ownerPlayerId, quantity) {
        await pool.query(
            `INSERT INTO sector_mines (sector_id, mine_type, quantity, owner_player_id, owner_clan_id)
       VALUES ($1, 'proximity', $2, $3, NULL)
       ON CONFLICT (sector_id, mine_type)
       DO UPDATE SET quantity = EXCLUDED.quantity, owner_player_id = EXCLUDED.owner_player_id, owner_clan_id = NULL`,
            [await sectorDbId(sectorNumber), quantity, ownerPlayerId],
        );
    }

    async function turnsOf(playerId) {
        const res = await pool.query('SELECT turns FROM players WHERE id = $1', [playerId]);
        return res.rows[0].turns;
    }

    it('retreating into hostile drones charges turns, re-enters an encounter and alerts the owner', async () => {
        const p = await createPlayer(`arr_pp_${Date.now()}`, 1, 10);
        const enemy = await createPlayer(`arr_en_${Date.now()}`, 3);
        const { ws, ready } = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
        const { ws: wsE, ready: readyE } = await connectWS({
            token: enemy.token,
            universeId: UNIVERSE_ID,
        });
        await ready;
        await readyE;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: enemy.id }, 3);

            const intrusionOnMove = waitForMsg(wsE, Events.SectorDronesReported.name);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');
            assert.equal((await intrusionOnMove).sector, target);

            await placeDrones(1, { playerId: enemy.id }, 4);
            const before = await turnsOf(p.id);
            const alerts = [];
            const bothAlerts = new Promise((resolve) => {
                const h = (data) => {
                    const raw = JSON.parse(data.toString());
                    const m = raw.payload ?? raw;
                    if (m.type === Events.SectorDronesReported.name) {
                        alerts.push(m);
                        if (alerts.length === 2) {
                            wsE.removeListener('message', h);
                            resolve();
                        }
                    }
                };
                wsE.on('message', h);
            });
            const retreat = await wsRequest(
                ws,
                { type: Commands.RetreatFromDrones.name },
                Commands.RetreatFromDrones.reply.name,
            );
            assert.equal(retreat.outcome, 'encounter');
            assert.equal(retreat.sector, 1);
            assert.equal(retreat.retreatSector, target);
            assert.ok(retreat.turnsUsed > 0, 'retreat must cost turns');
            assert.equal(await turnsOf(p.id), before - retreat.turnsUsed);
            await bothAlerts;
            assert.equal(alerts[0].event, 'retreated');
            assert.equal(alerts[0].sector, target);
            assert.equal(alerts[1].event, 'intrusion');
            assert.equal(alerts[1].sector, 1);

            const blocked = await wsRequest(
                ws,
                { type: Commands.DeployDronesInfo.name },
                Commands.DeployDronesInfo.reply.name,
            );
            assert.equal(blocked.outcome, 'refused');
            assert.equal(blocked.reason, 'inEncounter');

            // Ping-pong is allowed: retreating again leads straight back into the first encounter.
            const back = await wsRequest(
                ws,
                { type: Commands.RetreatFromDrones.name },
                Commands.RetreatFromDrones.reply.name,
            );
            assert.equal(back.outcome, 'encounter');
            assert.equal(back.sector, target);
            assert.equal(back.retreatSector, 1);
        } finally {
            if (target) await clearDrones(target);
            await clearDrones(1);
            await closeWS(ws);
            await closeWS(wsE);
        }
    });

    it('retreating to a clear sector returns the sector display and the turn cost', async () => {
        const p = await createPlayer(`arr_ok_${Date.now()}`, 1, 10);
        const enemy = await createPlayer(`arr_ok_e_${Date.now()}`, 1);
        const { ws, ready } = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
        await ready;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: enemy.id }, 3);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');

            const retreat = await wsRequest(
                ws,
                { type: Commands.RetreatFromDrones.name },
                Commands.RetreatFromDrones.reply.name,
            );
            assert.equal(retreat.outcome, 'ok');
            assert.equal(retreat.sector, 1);
            assert.ok(retreat.turnsUsed > 0);
            assert.ok(Array.isArray(retreat.players));
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
        }
    });

    it('refuses a retreat the player cannot afford', async () => {
        const p = await createPlayer(`arr_poor_${Date.now()}`, 1, 10);
        const enemy = await createPlayer(`arr_poor_e_${Date.now()}`, 1);
        const { ws, ready } = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
        await ready;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: enemy.id }, 3);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');

            await pool.query('UPDATE players SET turns = 0 WHERE id = $1', [p.id]);
            const retreat = await wsRequest(
                ws,
                { type: Commands.RetreatFromDrones.name },
                Commands.RetreatFromDrones.reply.name,
            );
            assert.equal(retreat.outcome, 'refused');
            assert.equal(retreat.reason, 'insufficientTurns');
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
        }
    });

    it('closes the session when mines in the retreat sector destroy the ship', async () => {
        await pool.query(
            'UPDATE universe_settings SET proximity_detonation_pct = 100 WHERE universe_id = $1',
            [UNIVERSE_ID],
        );
        const p = await createPlayer(`arr_boom_${Date.now()}`, 1, 10);
        const enemy = await createPlayer(`arr_boom_e_${Date.now()}`, 1);
        const { ws, ready } = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
        await ready;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: enemy.id }, 3);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');

            await placeProximityMines(1, enemy.id, 3);
            const closed = new Promise((resolve) =>
                ws.on('close', (code, reason) => resolve(reason.toString())),
            );
            const retreat = await wsRequest(
                ws,
                { type: Commands.RetreatFromDrones.name },
                Commands.RetreatFromDrones.reply.name,
            );
            assert.equal(retreat.outcome, 'destroyed');
            assert.match(await closed, /Ship destroyed/);
        } finally {
            await pool.query(
                'UPDATE universe_settings SET proximity_detonation_pct = 50 WHERE universe_id = $1',
                [UNIVERSE_ID],
            );
            if (target) await clearDrones(target);
            await pool.query(
                'DELETE FROM sector_mines WHERE sector_id = (SELECT id FROM sectors WHERE sector_number = 1 AND universe_id = $1)',
                [UNIVERSE_ID],
            );
            await closeWS(ws);
        }
    });
});

describe('Surrender and self-destruct', () => {
    it('refuses a drone wave over the per-attack cap', async () => {
        const p = await createPlayer(`cap_p_${Date.now()}`, 1, 2000);
        const enemy = await createPlayer(`cap_e_${Date.now()}`, 1);
        const { ws, ready } = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
        await ready;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: enemy.id }, 3);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');

            const capRes = await pool.query(
                `SELECT st.max_drone_attack FROM ships s
         JOIN universe_ship_types st ON st.universe_id = s.universe_id AND st.slug = s.ship_type_slug
         WHERE s.id = (SELECT ship_id FROM players WHERE id = $1)`,
                [p.id],
            );
            const cap = capRes.rows[0].max_drone_attack;
            const res = await wsRequest(
                ws,
                { type: Commands.AttackSectorDrones.name, drones: cap + 1 },
                Commands.AttackSectorDrones.reply.name,
            );
            assert.equal(res.outcome, 'refused');
            assert.equal(res.reason, 'exceedsMaxDroneAttack');
            assert.equal(res.detail.max, cap);
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
        }
    });

    it('surrender destroys the ship, applies the configured penalty and records its own event', async () => {
        const p = await createPlayer(`sur_p_${Date.now()}`, 1, 5);
        const enemy = await createPlayer(`sur_e_${Date.now()}`, 1);
        await pool.query('UPDATE players SET experience = 100, reputation = 50 WHERE id = $1', [
            p.id,
        ]);
        const { ws, ready } = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
        await ready;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: enemy.id }, 3);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');

            const closed = new Promise((resolve) =>
                ws.on('close', (code, reason) => resolve(reason.toString())),
            );
            const res = await wsRequest(
                ws,
                { type: Commands.Surrender.name },
                Commands.Surrender.reply.name,
            );
            assert.equal(res.outcome, 'destroyed');
            assert.equal(res.expDelta, -50);
            assert.equal(res.repDelta, -25);
            assert.match(await closed, /Ship destroyed/);

            const row = await pool.query(
                'SELECT ship_id, current_sector_id, experience, reputation FROM players WHERE id = $1',
                [p.id],
            );
            assert.equal(row.rows[0].ship_id, null);
            assert.equal(row.rows[0].current_sector_id, null);
            assert.equal(row.rows[0].experience, 50);
            assert.equal(row.rows[0].reputation, 25);

            const evt = await pool.query(
                `SELECT payload FROM game_events WHERE kind = 'player_ship_surrendered' ORDER BY id DESC LIMIT 1`,
            );
            assert.equal(evt.rows.length, 1);
            assert.equal(evt.rows[0].payload.victim.playerId, p.id);
            assert.equal(evt.rows[0].payload.defenseOwner.kind, 'player');
            assert.equal(evt.rows[0].payload.defenseOwner.playerId, enemy.id);
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
        }
    });

    it('surrender after the drones vanish just ends the encounter', async () => {
        const p = await createPlayer(`surv_p_${Date.now()}`, 1, 5);
        const enemy = await createPlayer(`surv_e_${Date.now()}`, 1);
        const { ws, ready } = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
        await ready;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: enemy.id }, 3);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');

            await clearDrones(target);
            const res = await wsRequest(
                ws,
                { type: Commands.Surrender.name },
                Commands.Surrender.reply.name,
            );
            assert.equal(res.outcome, 'refused');
            assert.equal(res.reason, 'encounterOver');

            const unblocked = await wsRequest(
                ws,
                { type: Commands.DeployDronesInfo.name },
                Commands.DeployDronesInfo.reply.name,
            );
            assert.equal(unblocked.outcome, 'ok');

            const row = await pool.query('SELECT ship_id FROM players WHERE id = $1', [p.id]);
            assert.notEqual(row.rows[0].ship_id, null);
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
        }
    });

    it('self-destruct destroys the ship and records its own event', async () => {
        const p = await createPlayer(`sd_p_${Date.now()}`, 1, 5);
        await pool.query('UPDATE players SET experience = 100, reputation = 50 WHERE id = $1', [
            p.id,
        ]);
        const { ws, ready } = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
        await ready;
        try {
            const closed = new Promise((resolve) =>
                ws.on('close', (code, reason) => resolve(reason.toString())),
            );
            const res = await wsRequest(
                ws,
                { type: Commands.SelfDestruct.name },
                Commands.SelfDestruct.reply.name,
            );
            assert.equal(res.outcome, 'destroyed');
            assert.equal(res.expDelta, -50);
            assert.equal(res.repDelta, -25);
            assert.match(await closed, /Ship destroyed/);

            const evt = await pool.query(
                `SELECT payload FROM game_events WHERE kind = 'player_ship_self_destructed' ORDER BY id DESC LIMIT 1`,
            );
            assert.equal(evt.rows.length, 1);
            assert.equal(evt.rows[0].payload.victim.playerId, p.id);
        } finally {
            await closeWS(ws);
        }
    });
});

describe('Encounter persistence and command gate', () => {
    it('keeps the encounter across a disconnect and restores it on reconnect', async () => {
        const p = await createPlayer(`per_p_${Date.now()}`, 1, 10);
        const enemy = await createPlayer(`per_e_${Date.now()}`, 1);
        let ws, target;
        try {
            ({ ws } = await (async () => {
                const c = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
                await c.ready;
                return c;
            })());
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: enemy.id }, 3);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');

            const flag = await pool.query('SELECT in_drone_encounter FROM players WHERE id = $1', [
                p.id,
            ]);
            assert.equal(flag.rows[0].in_drone_encounter, true);

            await closeWS(ws);
            const re = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
            ws = re.ws;
            assert.equal(re.welcome.location, 'droneEncounter');
            await re.ready;

            // The gate still holds: a hyperspace jump (an old escape hole) is refused.
            const jump = await wsRequest(
                ws,
                { type: Commands.HyperspaceJump.name, targetSector: 1 },
                Commands.HyperspaceJump.reply.name,
            );
            assert.equal(jump.outcome, 'refused');
            assert.equal(jump.reason, 'inEncounter');

            // Allowed commands still work.
            const disp = await wsRequest(
                ws,
                { type: Commands.SectorDisplay.name },
                Commands.SectorDisplay.reply.name,
            );
            assert.equal(disp.outcome, 'ok');

            // Retreat resolves it.
            const retreat = await wsRequest(
                ws,
                { type: Commands.RetreatFromDrones.name },
                Commands.RetreatFromDrones.reply.name,
            );
            assert.equal(retreat.outcome, 'ok');
            const cleared = await pool.query(
                'SELECT in_drone_encounter FROM players WHERE id = $1',
                [p.id],
            );
            assert.equal(cleared.rows[0].in_drone_encounter, false);
        } finally {
            if (target) await clearDrones(target);
            if (ws) await closeWS(ws);
        }
    });

    it('silently clears the flag on reconnect when the drones are gone', async () => {
        const p = await createPlayer(`perg_p_${Date.now()}`, 1, 10);
        const enemy = await createPlayer(`perg_e_${Date.now()}`, 1);
        let ws, target;
        try {
            const c = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
            ws = c.ws;
            await c.ready;
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: enemy.id }, 3);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');

            await closeWS(ws);
            await clearDrones(target);

            const re = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
            ws = re.ws;
            assert.equal(re.welcome.location, 'sector');
            await re.ready;
            const flag = await pool.query('SELECT in_drone_encounter FROM players WHERE id = $1', [
                p.id,
            ]);
            assert.equal(flag.rows[0].in_drone_encounter, false);

            const free = await wsRequest(
                ws,
                { type: Commands.DeployDronesInfo.name },
                Commands.DeployDronesInfo.reply.name,
            );
            assert.equal(free.outcome, 'ok');
        } finally {
            if (target) await clearDrones(target);
            if (ws) await closeWS(ws);
        }
    });
});

describe('Drone deployment types', () => {
    async function creditsOf(playerId) {
        const res = await pool.query('SELECT credits FROM players WHERE id = $1', [playerId]);
        return res.rows[0].credits;
    }

    async function droneRow(sectorNumber) {
        const res = await pool.query(
            'SELECT quantity, drone_type FROM sector_drones WHERE sector_id = $1',
            [await sectorDbId(sectorNumber)],
        );
        return res.rows[0];
    }

    it('deploys a typed stack, shows it in the sector display, and redeploy changes the type', async () => {
        const p = await createPlayer(`typ_p_${Date.now()}`, 1, 10);
        const { ws, ready } = await connectWS({ token: p.token, universeId: UNIVERSE_ID });
        await ready;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'success');

            const deployed = await wsRequest(
                ws,
                { type: Commands.DeployDrones.name, quantity: 5, droneType: 'toll' },
                Commands.DeployDrones.reply.name,
            );
            assert.equal(deployed.outcome, 'ok');
            assert.equal((await droneRow(target)).drone_type, 'toll');

            const disp = await wsRequest(
                ws,
                { type: Commands.SectorDisplay.name },
                Commands.SectorDisplay.reply.name,
            );
            assert.equal(disp.sectorDrones.droneType, 'toll');
            assert.equal(disp.sectorDrones.toll, 5 * 100);

            const redeployed = await wsRequest(
                ws,
                { type: Commands.DeployDrones.name, quantity: 5, droneType: 'offensive' },
                Commands.DeployDrones.reply.name,
            );
            assert.equal(redeployed.outcome, 'ok');
            assert.equal((await droneRow(target)).drone_type, 'offensive');

            const dispAgain = await wsRequest(
                ws,
                { type: Commands.SectorDisplay.name },
                Commands.SectorDisplay.reply.name,
            );
            assert.equal(dispAgain.sectorDrones.droneType, 'offensive');
            assert.equal(dispAgain.sectorDrones.toll, undefined);
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
        }
    });

    it('resolves a toll encounter by paying; credits move to the owner and the owner is told', async () => {
        const intruder = await createPlayer(`toll_in_${Date.now()}`, 1, 10);
        const owner = await createPlayer(`toll_own_${Date.now()}`, 3);
        const { ws, ready } = await connectWS({ token: intruder.token, universeId: UNIVERSE_ID });
        const { ws: wsO, ready: readyO } = await connectWS({
            token: owner.token,
            universeId: UNIVERSE_ID,
        });
        await ready;
        await readyO;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: owner.id }, 3, 'toll');

            const intrusion = waitForMsg(wsO, Events.SectorDronesReported.name);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');
            assert.equal(moved.sectorDrones.droneType, 'toll');
            assert.equal(moved.sectorDrones.toll, 300);
            await intrusion;

            const before = await creditsOf(owner.id);
            const alert = waitForMsg(wsO, Events.SectorDronesReported.name);
            const paid = await wsRequest(
                ws,
                { type: Commands.PayDroneToll.name },
                Commands.PayDroneToll.reply.name,
            );
            assert.equal(paid.outcome, 'ok');
            assert.equal(paid.paid, 300);
            assert.equal(paid.creditsRemaining, 10000 - 300);
            assert.equal(await creditsOf(owner.id), before + 300);

            const msg = await alert;
            assert.equal(msg.event, 'tollPaid');
            assert.equal(msg.tollCredits, 300);
            assert.equal(msg.sector, target);

            const flag = await pool.query('SELECT in_drone_encounter FROM players WHERE id = $1', [
                intruder.id,
            ]);
            assert.equal(flag.rows[0].in_drone_encounter, false);

            const mail = await pool.query(
                `SELECT 1 FROM messages WHERE recipient_player_id = $1 AND kind = 'drones_toll'`,
                [owner.id],
            );
            assert.equal(mail.rows.length, 1);

            // The drones stay; the payer may remain but the stack is untouched.
            assert.equal((await droneRow(target)).quantity, 3);
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
            await closeWS(wsO);
        }
    });

    it('refuses the toll when the intruder cannot afford it', async () => {
        const intruder = await createPlayer(`tollp_in_${Date.now()}`, 1, 10);
        const owner = await createPlayer(`tollp_own_${Date.now()}`, 3);
        const { ws, ready } = await connectWS({ token: intruder.token, universeId: UNIVERSE_ID });
        await ready;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: owner.id }, 3, 'toll');
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');

            await pool.query('UPDATE players SET credits = 50 WHERE id = $1', [intruder.id]);
            const res = await wsRequest(
                ws,
                { type: Commands.PayDroneToll.name },
                Commands.PayDroneToll.reply.name,
            );
            assert.equal(res.outcome, 'refused');
            assert.equal(res.reason, 'insufficientCredits');
            assert.equal(res.detail.required, 300);
            assert.equal(res.detail.have, 50);
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
        }
    });

    it('refuses a toll payment to defensive drones', async () => {
        const intruder = await createPlayer(`tolld_in_${Date.now()}`, 1, 10);
        const owner = await createPlayer(`tolld_own_${Date.now()}`, 3);
        const { ws, ready } = await connectWS({ token: intruder.token, universeId: UNIVERSE_ID });
        await ready;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: owner.id }, 3);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');

            const res = await wsRequest(
                ws,
                { type: Commands.PayDroneToll.name },
                Commands.PayDroneToll.reply.name,
            );
            assert.equal(res.outcome, 'refused');
            assert.equal(res.reason, 'notTollDrones');
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
        }
    });

    it('offensive drones attack on entry; a survivable wave is wiped out and the owner alerted', async () => {
        const intruder = await createPlayer(`amb_in_${Date.now()}`, 1, 10);
        const owner = await createPlayer(`amb_own_${Date.now()}`, 3);
        const { ws, ready } = await connectWS({ token: intruder.token, universeId: UNIVERSE_ID });
        const { ws: wsO, ready: readyO } = await connectWS({
            token: owner.token,
            universeId: UNIVERSE_ID,
        });
        await ready;
        await readyO;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: owner.id }, 3, 'offensive');

            const ambushEvent = waitForMsg(ws, Events.OffensiveDronesAttack.name);
            const ownerAlert = waitForMsg(wsO, Events.SectorDronesReported.name);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            // The whole wave died against the ship's drones: no encounter remains.
            assert.equal(moved.outcome, 'success');

            const ev = await ambushEvent;
            assert.equal(ev.waveSize, 3);
            assert.equal(ev.dronesLost, 3);
            assert.equal(ev.sectorDronesDestroyed, 3);
            assert.equal(ev.sectorDronesRemaining, 0);
            assert.equal(ev.destroyed, false);

            const alert = await ownerAlert;
            assert.equal(alert.event, 'ambushed');
            assert.equal(alert.victimDestroyed, false);
            assert.equal(alert.dronesRemaining, 0);

            assert.equal(await droneRow(target), undefined);
            const ship = await pool.query(
                'SELECT drones FROM ships WHERE id = (SELECT ship_id FROM players WHERE id = $1)',
                [intruder.id],
            );
            assert.equal(ship.rows[0].drones, 7);

            const mail = await pool.query(
                `SELECT 1 FROM messages WHERE recipient_player_id = $1 AND kind = 'drones_ambush'`,
                [owner.id],
            );
            assert.equal(mail.rows.length, 1);
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
            await closeWS(wsO);
        }
    });

    it('an overwhelming offensive wave destroys the ship; survivors hold the sector', async () => {
        const intruder = await createPlayer(`ambk_in_${Date.now()}`, 1, 5);
        const owner = await createPlayer(`ambk_own_${Date.now()}`, 3);
        const { ws, ready } = await connectWS({ token: intruder.token, universeId: UNIVERSE_ID });
        await ready;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: owner.id }, 50, 'offensive');

            const closed = new Promise((resolve) =>
                ws.on('close', (code, reason) => resolve(reason.toString())),
            );
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'destroyed');
            assert.equal(moved.cause, 'drones');
            assert.match(await closed, /Ship destroyed/);

            assert.equal((await droneRow(target)).quantity, 45);
            const row = await pool.query('SELECT ship_id FROM players WHERE id = $1', [
                intruder.id,
            ]);
            assert.equal(row.rows[0].ship_id, null);

            const evt = await pool.query(
                `SELECT payload FROM game_events
                 WHERE kind = 'player_ship_destroyed_by_sector_defenses'
                   AND payload->>'defenseType' = 'drones'
                 ORDER BY id DESC LIMIT 1`,
            );
            assert.equal(evt.rows.length, 1);
            assert.equal(evt.rows[0].payload.victim.playerId, intruder.id);
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
        }
    });
});

describe('Owner notifications', () => {
    async function memosFor(playerId, kind) {
        const res = await pool.query(
            'SELECT kind, payload FROM messages WHERE recipient_player_id = $1 AND kind = $2 ORDER BY id',
            [playerId, kind],
        );
        return res.rows;
    }

    it('notifies clan members (live and mail) when an enemy warps into clan drones', async () => {
        const intruder = await createPlayer(`own_in_${Date.now()}`, 1, 10);
        const leader = await createPlayer(`own_lead_${Date.now()}`, 3);
        const member = await createPlayer(`own_mem_${Date.now()}`, 3);
        const clan = await pool.query(
            `INSERT INTO clans (universe_clan_number, name, password_hash, leader_id, universe_id)
       VALUES ((SELECT COALESCE(MAX(universe_clan_number), 0) + 1 FROM clans WHERE universe_id = $1), $2, 'x', $3, $1)
       RETURNING id`,
            [UNIVERSE_ID, `own_clan_${Date.now()}`, leader.id],
        );
        const clanId = clan.rows[0].id;
        await pool.query('UPDATE players SET clan_id = $1 WHERE id = ANY($2)', [
            clanId,
            [leader.id, member.id],
        ]);

        const { ws, ready } = await connectWS({ token: intruder.token, universeId: UNIVERSE_ID });
        const { ws: wsM, ready: readyM } = await connectWS({
            token: member.token,
            universeId: UNIVERSE_ID,
        });
        await ready;
        await readyM;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { clanId }, 4);

            const alert = waitForMsg(wsM, Events.SectorDronesReported.name);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');
            const msg = await alert;
            assert.equal(msg.event, 'intrusion');
            assert.equal(msg.sector, target);

            const leaderMail = await memosFor(leader.id, 'drones_intrusion');
            const memberMail = await memosFor(member.id, 'drones_intrusion');
            assert.equal(leaderMail.length, 1);
            assert.equal(memberMail.length, 1);
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
            await closeWS(wsM);
        }
    });

    it('notifies the drone owner when the intruder retreats', async () => {
        const intruder = await createPlayer(`ret_in_${Date.now()}`, 1, 10);
        const owner = await createPlayer(`ret_own_${Date.now()}`, 3);
        const { ws, ready } = await connectWS({ token: intruder.token, universeId: UNIVERSE_ID });
        const { ws: wsO, ready: readyO } = await connectWS({
            token: owner.token,
            universeId: UNIVERSE_ID,
        });
        await ready;
        await readyO;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await placeDrones(target, { playerId: owner.id }, 4);
            const intrusion = waitForMsg(wsO, Events.SectorDronesReported.name);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'encounter');
            await intrusion;

            const alert = waitForMsg(wsO, Events.SectorDronesReported.name);
            const retreat = await wsRequest(
                ws,
                { type: Commands.RetreatFromDrones.name },
                Commands.RetreatFromDrones.reply.name,
            );
            assert.equal(retreat.outcome, 'ok');
            const msg = await alert;
            assert.equal(msg.event, 'retreated');
            assert.equal(msg.sector, target);
            assert.equal(msg.dronesRemaining, 4);

            const mail = await memosFor(owner.id, 'drones_retreat');
            assert.equal(mail.length, 1);
            assert.equal(mail[0].payload.event, 'retreated');
        } finally {
            if (target) await clearDrones(target);
            await closeWS(ws);
            await closeWS(wsO);
        }
    });

    it('mails the victim and alerts the mine owner on a proximity detonation', async () => {
        await pool.query(
            'UPDATE universe_settings SET proximity_detonation_pct = 100 WHERE universe_id = $1',
            [UNIVERSE_ID],
        );
        const victim = await createPlayer(`det_v_${Date.now()}`, 1, 150);
        const owner = await createPlayer(`det_o_${Date.now()}`, 3);
        const { ws, ready } = await connectWS({ token: victim.token, universeId: UNIVERSE_ID });
        const { ws: wsO, ready: readyO } = await connectWS({
            token: owner.token,
            universeId: UNIVERSE_ID,
        });
        await ready;
        await readyO;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await pool.query(
                `INSERT INTO sector_mines (sector_id, mine_type, quantity, owner_player_id)
         VALUES ($1, 'proximity', 1, $2)
         ON CONFLICT (sector_id, mine_type) DO UPDATE SET quantity = 1, owner_player_id = $2, owner_clan_id = NULL`,
                [await sectorDbId(target), owner.id],
            );

            const alert = waitForMsg(wsO, Events.SectorMinesReported.name);
            const moved = await wsRequest(
                ws,
                { type: Commands.Move.name, sector: target },
                Commands.Move.reply.name,
            );
            assert.equal(moved.outcome, 'success');
            const msg = await alert;
            assert.equal(msg.event, 'detonated');
            assert.equal(msg.minesLost, 1);
            assert.equal(msg.minesRemaining, 0);
            assert.equal(msg.victimDestroyed, false);

            const victimMail = await memosFor(victim.id, 'mine_hit');
            assert.equal(victimMail.length, 1);
            assert.equal(victimMail[0].payload.dronesLost, 100);
            const ownerMail = await memosFor(owner.id, 'mines_detonated');
            assert.equal(ownerMail.length, 1);
        } finally {
            await pool.query(
                'UPDATE universe_settings SET proximity_detonation_pct = 50 WHERE universe_id = $1',
                [UNIVERSE_ID],
            );
            if (target) {
                await pool.query('DELETE FROM sector_mines WHERE sector_id = $1', [
                    await sectorDbId(target),
                ]);
            }
            await closeWS(ws);
            await closeWS(wsO);
        }
    });

    it('alerts the mine owner when a disruptor clears their mines', async () => {
        const actor = await createPlayer(`dis_a_${Date.now()}`, 1, 10);
        const owner = await createPlayer(`dis_o_${Date.now()}`, 3);
        await pool.query(
            `INSERT INTO ship_hardware (ship_id, hardware_item_id, quantity)
       SELECT p.ship_id, hi.id, 2 FROM players p, hardware_item hi
       WHERE p.id = $1 AND hi.name = 'mine_disruptor'`,
            [actor.id],
        );
        const { ws, ready } = await connectWS({ token: actor.token, universeId: UNIVERSE_ID });
        const { ws: wsO, ready: readyO } = await connectWS({
            token: owner.token,
            universeId: UNIVERSE_ID,
        });
        await ready;
        await readyO;
        let target;
        try {
            target = await emptyNeighbourOf(ws);
            await pool.query(
                `INSERT INTO sector_mines (sector_id, mine_type, quantity, owner_player_id)
         VALUES ($1, 'proximity', 5, $2)
         ON CONFLICT (sector_id, mine_type) DO UPDATE SET quantity = 5, owner_player_id = $2, owner_clan_id = NULL`,
                [await sectorDbId(target), owner.id],
            );

            const alert = waitForMsg(wsO, Events.SectorMinesReported.name);
            const res = await wsRequest(
                ws,
                { type: Commands.MineDisruptor.name, targetSector: target },
                Commands.MineDisruptor.reply.name,
            );
            assert.equal(res.outcome, 'ok');
            assert.ok(res.minesDisrupted > 0);
            const msg = await alert;
            assert.equal(msg.event, 'disrupted');
            assert.equal(msg.minesLost, res.minesDisrupted);

            const mail = await memosFor(owner.id, 'mines_disrupted');
            assert.equal(mail.length, 1);
        } finally {
            if (target) {
                await pool.query('DELETE FROM sector_mines WHERE sector_id = $1', [
                    await sectorDbId(target),
                ]);
            }
            await closeWS(ws);
            await closeWS(wsO);
        }
    });
});
