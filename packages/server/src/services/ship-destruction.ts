import { withTransaction } from '../db/index.js';
import { requireOnlinePlayer } from '../state/players.js';
import { getShipDefensesForUpdate, destroyShipRecord } from '../db/queries/ship.js';
import { getPlayerRepExpForUpdate, adjustReputationAndExperience } from '../db/queries/player.js';
import { surrenderPenalty, selfDestructPenalty, type CombatDeltas } from './combat-rewards.js';
import { recordGameEvent } from './game-events.js';
import type { OwnerRef } from './owner.js';

/** Destroys the player's own ship (surrender or self-destruct), applying the configured penalty and recording the game event. Returns null when there is no ship. */
export async function destroyOwnShip(
    playerId: number,
    cause: 'surrender' | 'selfDestruct',
    defenseOwner?: OwnerRef,
): Promise<CombatDeltas | null> {
    const player = requireOnlinePlayer(playerId);
    return withTransaction(async (client) => {
        const shipState = await getShipDefensesForUpdate(playerId, client);
        if (!shipState) return null;

        const snap = await getPlayerRepExpForUpdate(playerId, client);
        const deltas =
            cause === 'surrender'
                ? surrenderPenalty({ repBefore: snap.reputation, expBefore: snap.experience })
                : selfDestructPenalty({ repBefore: snap.reputation, expBefore: snap.experience });
        if (deltas.experienceDelta !== 0 || deltas.reputationDelta !== 0) {
            await adjustReputationAndExperience(
                playerId,
                deltas.reputationDelta,
                deltas.experienceDelta,
                client,
            );
        }

        await destroyShipRecord(playerId, client);

        const victim = { playerId, name: player.name };
        const destroyedShipType = {
            slug: shipState.ship_type_slug,
            displayName: shipState.ship_display_name,
        };
        await recordGameEvent(
            player.universeId,
            cause === 'surrender'
                ? {
                      kind: 'player_ship_surrendered',
                      victim,
                      destroyedShipType,
                      defenseOwner: defenseOwner ?? { kind: 'rogue' },
                      sectorNumber: player.sector,
                  }
                : {
                      kind: 'player_ship_self_destructed',
                      victim,
                      destroyedShipType,
                      sectorNumber: player.sector,
                  },
            client,
        );

        return deltas;
    });
}
