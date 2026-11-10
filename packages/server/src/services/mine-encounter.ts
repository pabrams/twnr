import { Events } from '@twnr/shared';
import { onlinePlayers } from '../state/players.js';
import { sendEnvelope } from '../state/messaging.js';
import { withTransaction } from '../db/index.js';
import {
    getSectorMineForUpdate,
    setSectorMineQuantity,
    deleteSectorMines,
    getSeekerAttachmentForUpdate,
    upsertSeekerAttachment,
    deleteSeekerAttachment,
    getMineUniverseSettings,
} from '../db/queries/mines.js';
import {
    getShipDefensesForUpdate,
    setShipDronesAndShields,
    destroyShipRecord,
} from '../db/queries/ship.js';
import { getPlayerClanId } from '../db/queries/clan.js';
import { getPlayerShipId } from '../db/queries/player.js';
import { isFriendlyOwner, resolveOwner } from './owner.js';
import { notifyDefenseOwners } from './defense-owners.js';
import { insertSystemMemo } from '../db/queries/message.js';
import { recordGameEvent } from './game-events.js';

function rollPercent(pct: number): boolean {
    if (pct <= 0) return false;
    if (pct >= 100) return true;
    return Math.random() * 100 < pct;
}

export type ProximityHitResult = {
    detonations: number;
    damage: number;
    shieldsLost: number;
    dronesLost: number;
    destroyed: boolean;
};

export async function resolveProximityMines(playerId: number): Promise<ProximityHitResult | null> {
    const player = onlinePlayers[playerId];
    if (!player) return null;

    const sectorDbId = player.sectorId;

    const settings = await getMineUniverseSettings(player.universeId);
    if (settings.proximity_detonation_pct <= 0 || settings.proximity_mine_damage <= 0) return null;

    const playerClanId = await getPlayerClanId(playerId);

    const result = await withTransaction(async (client) => {
        const mineRow = await getSectorMineForUpdate(sectorDbId, 'proximity', client);
        if (!mineRow || mineRow.quantity <= 0) return null;
        if (isFriendlyOwner(mineRow, playerId, playerClanId)) return null;

        let detonations = 0;
        for (let i = 0; i < mineRow.quantity; i++) {
            if (rollPercent(settings.proximity_detonation_pct)) detonations++;
        }
        if (detonations === 0) return null;

        const remaining = mineRow.quantity - detonations;
        if (remaining <= 0) {
            await deleteSectorMines(sectorDbId, 'proximity', client);
        } else {
            await setSectorMineQuantity(sectorDbId, 'proximity', remaining, client);
        }

        const shipState = await getShipDefensesForUpdate(playerId, client);
        if (!shipState) {
            return {
                detonations,
                damage: 0,
                shieldsLost: 0,
                dronesLost: 0,
                destroyed: false,
                minesRemaining: Math.max(0, remaining),
                ownerPlayerId: mineRow.owner_player_id,
                ownerClanId: mineRow.owner_clan_id,
            };
        }
        const damage = detonations * settings.proximity_mine_damage;
        let remainingDamage = damage;
        const dronesLost = Math.min(shipState.drones, remainingDamage);
        remainingDamage -= dronesLost;
        const shieldsLost = Math.min(shipState.shields, remainingDamage);
        remainingDamage -= shieldsLost;
        const newShields = shipState.shields - shieldsLost;
        const newDrones = shipState.drones - dronesLost;
        const destroyed = remainingDamage > 0;

        if (destroyed) {
            await destroyShipRecord(playerId, client);
            await recordGameEvent(
                player.universeId,
                {
                    kind: 'player_ship_destroyed_by_sector_defenses',
                    victim: { playerId, name: player.name },
                    destroyedShipType: {
                        slug: shipState.ship_type_slug,
                        displayName: shipState.ship_display_name,
                    },
                    defenseType: 'mines',
                    defenseOwner: resolveOwner(mineRow),
                    sectorNumber: player.sector,
                },
                client,
            );
        } else {
            await setShipDronesAndShields(playerId, newDrones, newShields, client);
        }

        return {
            detonations,
            damage,
            shieldsLost,
            dronesLost,
            destroyed,
            minesRemaining: Math.max(0, remaining),
            ownerPlayerId: mineRow.owner_player_id,
            ownerClanId: mineRow.owner_clan_id,
        };
    });

    if (!result) return null;
    sendEnvelope(playerId, {
        type: Events.ProximityMineHit.name,
        sector: player.sector,
        detonations: result.detonations,
        damage: result.damage,
        shieldsLost: result.shieldsLost,
        dronesLost: result.dronesLost,
        destroyed: result.destroyed,
    });

    const victimBody = result.destroyed
        ? `You hit ${result.detonations} proximity mine(s) in sector ${player.sector}. Your ship was destroyed.`
        : `You hit ${result.detonations} proximity mine(s) in sector ${player.sector}. You lost ${result.dronesLost} drone(s) and ${result.shieldsLost} shield(s).`;
    await insertSystemMemo(
        playerId,
        'Mine Field',
        result.destroyed ? 'mine_destroyed' : 'mine_hit',
        victimBody,
    );

    const ownerBody = result.destroyed
        ? `Report Sector ${player.sector}: ${player.name} hit ${result.detonations} of your mines and was destroyed. ${result.minesRemaining} remain.`
        : `Report Sector ${player.sector}: ${player.name} hit ${result.detonations} of your mines. ${result.minesRemaining} remain.`;
    await notifyDefenseOwners({
        ownerPlayerId: result.ownerPlayerId,
        ownerClanId: result.ownerClanId,
        excludePlayerId: playerId,
        event: {
            type: Events.SectorMinesReported.name,
            event: 'detonated',
            sector: player.sector,
            minesLost: result.detonations,
            minesRemaining: result.minesRemaining,
            intruderName: player.name,
            victimDestroyed: result.destroyed,
        },
        mailSubject: 'Deployed Mines',
        mails: [{ kind: 'mines_detonated', body: ownerBody }],
    });

    return result;
}

export async function resolveSeekerMines(playerId: number): Promise<{
    newOwnerPlayerId: number | null;
    newOwnerClanId: number | null;
    droppedPrevious: boolean;
} | null> {
    const player = onlinePlayers[playerId];
    if (!player) return null;

    const sectorDbId = player.sectorId;

    const settings = await getMineUniverseSettings(player.universeId);
    const playerClanId = await getPlayerClanId(playerId);

    const outcome = await withTransaction(async (client) => {
        const mineRow = await getSectorMineForUpdate(sectorDbId, 'seeker', client);
        if (!mineRow || mineRow.quantity <= 0) return null;
        if (isFriendlyOwner(mineRow, playerId, playerClanId)) return null;

        const shipId = await getPlayerShipId(playerId, client);
        if (!shipId) return null;

        const remaining = mineRow.quantity - 1;
        if (remaining <= 0) {
            await deleteSectorMines(sectorDbId, 'seeker', client);
        } else {
            await setSectorMineQuantity(sectorDbId, 'seeker', remaining, client);
        }

        const previous = await getSeekerAttachmentForUpdate(shipId, client);
        const droppedPrevious = previous != null;
        if (droppedPrevious) {
            await deleteSeekerAttachment(shipId, client);
        }

        await upsertSeekerAttachment(
            shipId,
            mineRow.owner_player_id,
            mineRow.owner_clan_id,
            client,
        );

        return {
            newOwnerPlayerId: mineRow.owner_player_id,
            newOwnerClanId: mineRow.owner_clan_id,
            droppedPrevious,
        };
    });

    if (!outcome) return null;

    if (rollPercent(settings.seeker_victim_notice_pct)) {
        sendEnvelope(playerId, {
            type: Events.SeekerMineAttached.name,
            sector: player.sector,
            droppedPrevious: outcome.droppedPrevious,
        });
    }

    await notifyDefenseOwners({
        ownerPlayerId: outcome.newOwnerPlayerId,
        ownerClanId: outcome.newOwnerClanId,
        excludePlayerId: playerId,
        event: {
            type: Events.SeekerMinePickedUp.name,
            sector: player.sector,
            targetShipName: 'unknown',
            targetOwnerName: player.name,
        },
        mailSubject: 'Deployed Mines',
        mails: [{ kind: 'limpet_activated', body: `Limpet mine in ${player.sector} activated.` }],
    });

    return outcome;
}

export async function resolveMinesOnEntry(playerId: number): Promise<{ destroyed: boolean }> {
    const proxResult = await resolveProximityMines(playerId);
    if (proxResult?.destroyed) return { destroyed: true };
    await resolveSeekerMines(playerId);
    return { destroyed: false };
}
