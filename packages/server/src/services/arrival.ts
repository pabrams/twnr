import { Events } from '@twnr/shared';
import { requireOnlinePlayer } from '../state/players.js';
import { closeDestroyedSession } from '../state/messaging.js';
import { resolveMinesOnEntry } from './mine-encounter.js';
import { resolveOffensiveDrones } from './drone-ambush.js';
import { refreshSectorObservation } from './sector-observations.js';
import { buildSectorDisplayData } from './sector-display.js';
import { enterEncounter } from './encounter.js';
import { hasEnemyDronesInSector, getSectorDroneOwnerJoin } from '../db/queries/drones.js';
import { getShipDrones } from '../db/queries/ship.js';
import { notifyDefenseOwners } from './defense-owners.js';

type SectorData = Awaited<ReturnType<typeof buildSectorDisplayData>>;

export type Arrival =
    | { kind: 'destroyed'; cause: 'mine' | 'drones' }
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
 * mines detonate, offensive drones attack, a destroyed ship closes the session,
 * observations refresh, and hostile drones start an encounter (notifying their
 * owner). The caller must have moved the player (player.sector/sectorId) first.
 */
export async function arriveInSector(playerId: number): Promise<Arrival> {
    const player = requireOnlinePlayer(playerId);

    const mineOutcome = await resolveMinesOnEntry(playerId);
    await refreshSectorObservation(playerId, player.sectorId);
    if (mineOutcome.destroyed) {
        closeDestroyedSession(playerId, 'Ship destroyed');
        return { kind: 'destroyed', cause: 'mine' };
    }

    const ambush = await resolveOffensiveDrones(playerId);
    if (ambush) {
        await refreshSectorObservation(playerId, player.sectorId);
        if (ambush.destroyed) {
            closeDestroyedSession(playerId, 'Ship destroyed');
            return { kind: 'destroyed', cause: 'drones' };
        }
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

    const ownerRow = await getSectorDroneOwnerJoin(player.sectorId);
    await notifyDefenseOwners({
        ownerPlayerId: ownerRow?.owner_player_id ?? null,
        ownerClanId: ownerRow?.owner_clan_id ?? null,
        excludePlayerId: playerId,
        event: {
            type: Events.SectorDronesReported.name,
            event: 'intrusion',
            sector: player.sector,
            dronesLost: 0,
            dronesRemaining: sectorData.sectorDrones.quantity,
            intruderName: player.name,
        },
        mailSubject: 'Deployed Drones',
        mailKind: 'drones_intrusion',
    });

    return {
        kind: 'encounter',
        sectorData,
        ownerId: sectorData.sectorDrones.ownerId,
        ownerName,
        shipDrones,
    };
}
