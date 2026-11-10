import { Events } from '@twnr/shared';
import { onlinePlayers, requireOnlinePlayer } from '../state/players.js';
import { sendEnvelope, closeDestroyedSession } from '../state/messaging.js';
import { resolveMinesOnEntry } from './mine-encounter.js';
import { refreshSectorObservation } from './sector-observations.js';
import { buildSectorDisplayData } from './sector-display.js';
import { enterEncounter } from './encounter.js';
import { hasEnemyDronesInSector } from '../db/queries/drones.js';
import { getShipDrones } from '../db/queries/ship.js';
import { insertSystemMemo } from '../db/queries/message.js';

type SectorData = Awaited<ReturnType<typeof buildSectorDisplayData>>;

export type Arrival =
    | { kind: 'destroyed' }
    | {
          kind: 'encounter';
          sectorData: SectorData;
          ownerId: number | null;
          ownerName: string;
          shipDrones: number;
      }
    | { kind: 'clear'; sectorData: SectorData };

/**
 * Everything that happens on entering a sector, however the player got there:
 * mines detonate, a destroyed ship closes the session, observations refresh,
 * and hostile drones start an encounter (notifying their owner).
 * The caller must have moved the player (player.sector/sectorId) first.
 */
export async function arriveInSector(playerId: number): Promise<Arrival> {
    const player = requireOnlinePlayer(playerId);

    const mineOutcome = await resolveMinesOnEntry(playerId);
    await refreshSectorObservation(playerId, player.sectorId);
    if (mineOutcome.destroyed) {
        closeDestroyedSession(playerId, 'Ship destroyed');
        return { kind: 'destroyed' };
    }

    const sectorData = await buildSectorDisplayData(playerId, player.sector);

    const hostileDrones =
        sectorData.sectorDrones != null &&
        (await hasEnemyDronesInSector(player.sector, player.universeId, playerId));
    if (!hostileDrones || !sectorData.sectorDrones) {
        return { kind: 'clear', sectorData };
    }

    await enterEncounter(playerId);
    const shipDrones = (await getShipDrones(playerId)) ?? 0;
    const ownership = sectorData.sectorDrones.ownership;
    const ownerName =
        ownership.kind === 'player'
            ? ownership.name
            : ownership.kind === 'clan'
              ? `#${ownership.clanNumber} ${ownership.name}`
              : 'Rogue';

    const ownerId = sectorData.sectorDrones.ownerId;
    if (ownerId != null) {
        const owner = onlinePlayers[ownerId];
        if (owner && owner.ws.readyState === 1) {
            sendEnvelope(ownerId, {
                type: Events.SectorDronesReported.name,
                event: 'intrusion',
                sector: player.sector,
                dronesLost: 0,
                dronesRemaining: sectorData.sectorDrones.quantity,
                intruderName: player.name,
            });
        }
        await insertSystemMemo(
            ownerId,
            'Deployed Drones',
            'drones_intrusion',
            `Report Sector ${player.sector}: ${player.name} entered sector.`,
        );
    }

    return { kind: 'encounter', sectorData, ownerId, ownerName, shipDrones };
}
