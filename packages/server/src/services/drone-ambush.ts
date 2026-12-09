import { Events } from '@twnr/shared';
import { onlinePlayers } from '../state/players.js';
import { sendEnvelope } from '../state/messaging.js';
import { withTransaction } from '../db/index.js';
import {
    getSectorDronesRowForUpdate,
    setSectorDroneQuantity,
    deleteSectorDrones,
} from '../db/queries/drones.js';
import {
    getShipDefensesForUpdate,
    setShipDronesAndShields,
    destroyShipRecord,
} from '../db/queries/ship.js';
import { getPlayerClanId } from '../db/queries/clan.js';
import { isFriendlyOwner, resolveOwner } from './owner.js';
import { notifyDefenseOwners } from './defense-owners.js';
import { insertSystemMemo } from '../db/queries/message.js';
import { recordGameEvent } from './game-events.js';

export type AmbushResult = {
    waveSize: number;
    shieldsLost: number;
    dronesLost: number;
    sectorDronesDestroyed: number;
    sectorDronesRemaining: number;
    destroyed: boolean;
};

/**
 * Offensive drones attack an arriving ship in one wave: the wave burns through
 * shields, then ship drones; any attack strength left destroys the ship.
 */
export async function resolveOffensiveDrones(playerId: number): Promise<AmbushResult | null> {
    const player = onlinePlayers[playerId];
    if (!player) return null;

    const sectorDbId = player.sectorId;
    const playerClanId = await getPlayerClanId(playerId);

    const result = await withTransaction(async (client) => {
        const droneRow = await getSectorDronesRowForUpdate(sectorDbId, client);
        if (!droneRow || droneRow.quantity <= 0 || droneRow.drone_type !== 'offensive') return null;
        if (isFriendlyOwner(droneRow, playerId, playerClanId)) return null;

        const shipState = await getShipDefensesForUpdate(playerId, client);
        if (!shipState) return null;

        const waveSize = droneRow.quantity;
        let remainingAttack = waveSize;
        const shieldsLost = Math.min(shipState.shields, remainingAttack);
        remainingAttack -= shieldsLost;
        const dronesLost = Math.min(shipState.drones, remainingAttack);
        remainingAttack -= dronesLost;
        const destroyed = remainingAttack > 0;

        const sectorDronesDestroyed = shieldsLost + dronesLost;
        const sectorDronesRemaining = waveSize - sectorDronesDestroyed;
        if (sectorDronesRemaining <= 0) {
            await deleteSectorDrones(sectorDbId, client);
        } else {
            await setSectorDroneQuantity(sectorDbId, sectorDronesRemaining, client);
        }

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
                    defenseType: 'drones',
                    defenseOwner: resolveOwner(droneRow),
                    sectorNumber: player.sector,
                },
                client,
            );
        } else {
            await setShipDronesAndShields(
                playerId,
                shipState.drones - dronesLost,
                shipState.shields - shieldsLost,
                client,
            );
        }

        return {
            waveSize,
            shieldsLost,
            dronesLost,
            sectorDronesDestroyed,
            sectorDronesRemaining,
            destroyed,
            ownerPlayerId: droneRow.owner_player_id,
            ownerClanId: droneRow.owner_clan_id,
        };
    });

    if (!result) return null;

    const attackEvent = {
        type: Events.OffensiveDronesAttack.name,
        sector: player.sector,
        waveSize: result.waveSize,
        shieldsLost: result.shieldsLost,
        dronesLost: result.dronesLost,
        sectorDronesDestroyed: result.sectorDronesDestroyed,
        sectorDronesRemaining: result.sectorDronesRemaining,
        destroyed: result.destroyed,
    };
    sendEnvelope(playerId, attackEvent);

    await insertSystemMemo(
        playerId,
        'Drone Ambush',
        result.destroyed ? 'drone_ambush_destroyed' : 'drone_ambush',
        null,
        attackEvent,
    );

    await notifyDefenseOwners({
        ownerPlayerId: result.ownerPlayerId,
        ownerClanId: result.ownerClanId,
        excludePlayerId: playerId,
        event: {
            type: Events.SectorDronesReported.name,
            event: 'ambushed',
            sector: player.sector,
            dronesLost: result.sectorDronesDestroyed,
            dronesRemaining: result.sectorDronesRemaining,
            intruderName: player.name,
            victimDestroyed: result.destroyed,
        },
        mailSubject: 'Deployed Drones',
        mailKind: 'drones_ambush',
    });

    return {
        waveSize: result.waveSize,
        shieldsLost: result.shieldsLost,
        dronesLost: result.dronesLost,
        sectorDronesDestroyed: result.sectorDronesDestroyed,
        sectorDronesRemaining: result.sectorDronesRemaining,
        destroyed: result.destroyed,
    };
}
