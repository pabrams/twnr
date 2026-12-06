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

async function createPlayer(name, sector = 1) {
    const { userId, token } = await createTestUser(pool);
    const id = await createTestPlayer(pool, userId, UNIVERSE_ID, name, sector);
    return { id, token };
}

async function memosFor(playerId, kind) {
    const res = await pool.query(
        'SELECT kind, body, payload, sender_player_id FROM messages WHERE recipient_player_id = $1 AND kind = $2 ORDER BY id',
        [playerId, kind],
    );
    return res.rows;
}

async function shipIdOf(playerId) {
    const res = await pool.query('SELECT ship_id FROM players WHERE id = $1', [playerId]);
    return res.rows[0].ship_id;
}

describe('Hail notifications', () => {
    it('an online recipient gets the hail live and as mail', async () => {
        const sender = await createPlayer(`hail_s_${Date.now()}`);
        const recipient = await createPlayer(`hail_r_${Date.now()}`, 3);
        const { ws: wsS, ready: rS } = await connectWS({
            token: sender.token,
            universeId: UNIVERSE_ID,
        });
        const { ws: wsR, ready: rR } = await connectWS({
            token: recipient.token,
            universeId: UNIVERSE_ID,
        });
        await rS;
        await rR;
        try {
            const live = waitForMsg(wsR, Events.HailReceived.name);
            const res = await wsRequest(
                wsS,
                {
                    type: Commands.HailSend.name,
                    recipientPlayerId: recipient.id,
                    body: 'ahoy there',
                },
                Commands.HailSend.reply.name,
            );
            assert.equal(res.outcome, 'delivered');
            assert.equal((await live).body, 'ahoy there');

            const mail = await memosFor(recipient.id, 'hail');
            assert.equal(mail.length, 1);
            assert.equal(mail[0].body, 'ahoy there');
            assert.equal(mail[0].sender_player_id, sender.id);
        } finally {
            await closeWS(wsS);
            await closeWS(wsR);
        }
    });
});

describe('Tow notifications', () => {
    it('mails the pilot on attach, and the tower when the towed ship breaks free', async () => {
        const tower = await createPlayer(`tow_t_${Date.now()}`);
        const pilot = await createPlayer(`tow_p_${Date.now()}`);
        const { ws: wsT, ready: rT } = await connectWS({
            token: tower.token,
            universeId: UNIVERSE_ID,
        });
        const { ws: wsP, ready: rP } = await connectWS({
            token: pilot.token,
            universeId: UNIVERSE_ID,
        });
        await rT;
        await rP;
        try {
            const pilotShip = await shipIdOf(pilot.id);
            const attachedLive = waitForMsg(wsP, Events.TowAttached.name);
            const attach = await wsRequest(
                wsT,
                { type: Commands.TowAttach.name, shipId: pilotShip },
                Commands.TowAttach.reply.name,
            );
            assert.equal(attach.outcome, 'ok');
            await attachedLive;
            const attachMail = await memosFor(pilot.id, 'tow');
            assert.equal(attachMail.length, 1);
            assert.equal(attachMail[0].payload.type, 'towAttached');
            assert.equal(attachMail[0].sender_player_id, tower.id);

            // The pilot warps away: the tower is told live and by mail.
            const releasedLive = waitForMsg(wsT, Events.TowReleased.name);
            const warps = await wsRequest(
                wsP,
                { type: Commands.WarpsOut.name, id: 1 },
                Commands.WarpsOut.reply.name,
            );
            const moved = await wsRequest(
                wsP,
                { type: Commands.Move.name, sector: warps.warps[0].sector },
                Commands.Move.reply.name,
            );
            assert.notEqual(moved.outcome, 'refused');
            await releasedLive;
            const towerMail = await memosFor(tower.id, 'tow');
            assert.equal(towerMail.length, 1);
            assert.equal(towerMail[0].payload.type, 'towReleased');
            assert.equal(towerMail[0].sender_player_id, pilot.id);
        } finally {
            await closeWS(wsT);
            await closeWS(wsP);
        }
    });

    it('notifies and mails the pilot when the tower disengages', async () => {
        const towerName = `towd_t_${Date.now()}`;
        const tower = await createPlayer(towerName);
        const pilot = await createPlayer(`towd_p_${Date.now()}`);
        const { ws: wsT, ready: rT } = await connectWS({
            token: tower.token,
            universeId: UNIVERSE_ID,
        });
        const { ws: wsP, ready: rP } = await connectWS({
            token: pilot.token,
            universeId: UNIVERSE_ID,
        });
        await rT;
        await rP;
        try {
            const pilotShip = await shipIdOf(pilot.id);
            await wsRequest(
                wsT,
                { type: Commands.TowAttach.name, shipId: pilotShip },
                Commands.TowAttach.reply.name,
            );

            const alert = waitForMsg(wsP, Events.ShipTowReleased.name);
            const res = await wsRequest(
                wsT,
                { type: Commands.TowSpacecraft.name },
                Commands.TowSpacecraft.reply.name,
            );
            assert.equal(res.outcome, 'disengaged');
            const released = await alert;
            assert.equal(released.byName, towerName);
            assert.equal(typeof released.sector, 'number');

            const mail = await memosFor(pilot.id, 'tow');
            const release = mail.filter((m) => m.payload?.type === 'shipTowReleased');
            assert.equal(release.length, 1);
            assert.equal(release[0].sender_player_id, tower.id);
        } finally {
            await closeWS(wsT);
            await closeWS(wsP);
        }
    });
});

describe('Towing while docked', () => {
    it('refuses the tow menu and attaching while docked', async () => {
        const tower = await createPlayer(`towdk_t_${Date.now()}`);
        const pilot = await createPlayer(`towdk_p_${Date.now()}`);
        const { ws: wsT, ready: rT } = await connectWS({
            token: tower.token,
            universeId: UNIVERSE_ID,
        });
        await rT;
        try {
            await wsRequest(wsT, { type: Commands.Dock.name }, Commands.Dock.reply.name);
            const menu = await wsRequest(
                wsT,
                { type: Commands.TowSpacecraft.name },
                Commands.TowSpacecraft.reply.name,
            );
            assert.equal(menu.outcome, 'refused');
            assert.equal(menu.reason, 'docked');
            const attach = await wsRequest(
                wsT,
                { type: Commands.TowAttach.name, shipId: await shipIdOf(pilot.id) },
                Commands.TowAttach.reply.name,
            );
            assert.equal(attach.outcome, 'refused');
            assert.equal(attach.reason, 'docked');
        } finally {
            await closeWS(wsT);
        }
    });
});
