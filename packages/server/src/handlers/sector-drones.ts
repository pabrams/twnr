import { Events } from '@twnr/shared';
import type { CommandRequest } from '@twnr/shared';
import { requireOnlinePlayer } from '../state/players.js';
import { closeDestroyedSession } from '../state/messaging.js';
import { destroyOwnShip } from '../services/ship-destruction.js';
import { notifyDefenseOwners } from '../services/defense-owners.js';
import { resolveOwner } from '../services/owner.js';
import { broadcastPlayerMoved, broadcastToSectorObservers } from '../services/sector-activity.js';
import { getSectorDrones, resolveSectorId } from '../services/sector-lookup.js';
import { isInEncounter, leaveEncounter } from '../services/encounter.js';
import { arriveInSector } from '../services/arrival.js';
import { notifyTurnChange } from '../services/notify.js';
import { deductTurns, fetchMoveTurnContext } from '../turn-logic.js';
import { hasEnemyDronesInSector } from '../db/queries/drones.js';

import {
    addCredits,
    adjustReputationAndExperience,
    deductCredits,
    getCreditsForUpdate,
    getPlayerRepExpForUpdate,
    getPlayerReputationForUpdate,
    getPreviousSectorNumber,
    moveToSector,
} from '../db/queries/player.js';
import {
    moveShipToSector,
    setShipDrones,
    getShipDronesAndMaxInfo,
    getShipDronesAndMaxForUpdate,
    getShipDronesForUpdate,
    getShipMaxDroneAttack,
} from '../db/queries/ship.js';
import { getSectorDbId } from '../db/queries/sector.js';
import {
    getSectorDronesRowForUpdate,
    setSectorDroneQuantity,
    setSectorDroneQuantityAndType,
    setSectorDroneOwnerAndQuantity,
    insertSectorDrones,
    deleteSectorDrones,
    getDeployedDronesByOwner,
    getSectorDroneOwnerJoin,
    getTollCreditsPerDrone,
} from '../db/queries/drones.js';
import { refreshSectorObservation } from '../services/sector-observations.js';
import { getPlayerClanId, getClanTotalReputation, getClanById } from '../db/queries/clan.js';
import { pvfigsAttackerDeltas, pvfigsMatchup } from '../services/combat-rewards.js';
import { formatOwner, ownershipFrom } from '../services/owner-format.js';
import type { PoolClient } from 'pg';
import {
    type Abort,
    type CommandResult,
    commandRefusal,
    mutateAndReply,
    type HandlerSlice,
} from './command.js';

export async function serveListDeployedDrones(
    playerId: number,
): Promise<CommandResult<'ListDeployedDrones'>> {
    const player = requireOnlinePlayer(playerId);

    if (player.docked || player.at_starbase) {
        return commandRefusal('docked');
    }

    const rows = await getDeployedDronesByOwner(playerId);
    return {
        outcome: 'ok',
        drones: rows.map((r) => ({
            sectorId: r.sector_id,
            quantity: r.quantity,
            ownerLabel: formatOwner(r),
            ownership: ownershipFrom(r),
        })),
    };
}

export async function serveDeployDronesInfo(
    playerId: number,
): Promise<CommandResult<'DeployDronesInfo'>> {
    const player = requireOnlinePlayer(playerId);

    if (player.docked) {
        return commandRefusal('docked');
    }

    const shipInfo = await getShipDronesAndMaxInfo(playerId);
    if (!shipInfo) return { outcome: 'noShip' };
    const sectorDrones = await getSectorDrones(player.sector, player.universeId);

    if (
        sectorDrones &&
        (await hasEnemyDronesInSector(player.sector, player.universeId, playerId))
    ) {
        return commandRefusal('hostileDronesPresent');
    }

    return {
        outcome: 'ok',
        sectorDrones: sectorDrones?.quantity ?? 0,
        shipDrones: shipInfo.drones,
        shipMaxDrones: shipInfo.max_drones ?? 0,
    };
}

export async function serveDeployDrones(
    playerId: number,
    data: CommandRequest<'DeployDrones'>,
): Promise<CommandResult<'DeployDrones'>> {
    let target = data.quantity;
    const ownership: 'personal' | 'clan' = data.ownership ?? 'personal';
    const droneType = data.droneType ?? 'defensive';

    const player = requireOnlinePlayer(playerId);

    if (player.docked) {
        return commandRefusal('docked');
    }

    const sectorId = player.sector;
    const universeId = player.universeId;

    const playerClanId = await getPlayerClanId(playerId);
    if (ownership === 'clan' && playerClanId === null) {
        return commandRefusal('notInClan');
    }

    const deploySectorDbId = await getSectorDbId(sectorId, universeId);
    if (!deploySectorDbId) {
        throw new Error('Sector not found');
    }

    const applyDeployment = async (
        client: PoolClient,
        abort: Abort<CommandResult<'DeployDrones'>>,
    ) => {
        const shipInfo = await getShipDronesAndMaxForUpdate(playerId, client);
        if (!shipInfo) throw abort({ outcome: 'noShip' });

        const shipDrones = shipInfo.drones;
        const maxDrones = shipInfo.max_drones ?? 0;

        const sectorDbId = deploySectorDbId;

        const existing = await getSectorDronesRowForUpdate(sectorDbId, client);

        let currentInSector = 0;
        let ownershipConverting = false;
        if (existing) {
            const friendly =
                existing.owner_player_id === playerId ||
                (playerClanId !== null && existing.owner_clan_id === playerClanId);
            if (!friendly) {
                throw abort(commandRefusal('hostileDronesPresent'));
            }
            const matchesDeploy =
                (ownership === 'personal' && existing.owner_player_id === playerId) ||
                (ownership === 'clan' && existing.owner_clan_id === playerClanId);
            ownershipConverting = !matchesDeploy;
            currentInSector = existing.quantity;
        }

        // -1 = accept default: leave the minimum required so ship is filled to max.
        if (target === -1) {
            target = Math.max(0, shipDrones + currentInSector - maxDrones);
        }

        const delta = target - currentInSector;

        if (delta > 0 && delta > shipDrones) {
            throw abort(commandRefusal('notEnoughDrones', { have: shipDrones, wanted: delta }));
        }

        if (delta < 0 && shipDrones - delta > maxDrones) {
            throw abort(commandRefusal('dronesAtCapacity', { room: maxDrones - shipDrones }));
        }

        const updatedShipDrones = shipDrones - delta;
        await setShipDrones(playerId, updatedShipDrones, client);

        const ownerPlayerArg = ownership === 'personal' ? playerId : null;
        const ownerClanArg = ownership === 'clan' ? playerClanId : null;

        if (target === 0 && existing) {
            await deleteSectorDrones(sectorDbId, client);
        } else if (existing && ownershipConverting) {
            await setSectorDroneOwnerAndQuantity(
                sectorDbId,
                ownerPlayerArg,
                ownerClanArg,
                target,
                droneType,
                client,
            );
        } else if (existing) {
            await setSectorDroneQuantityAndType(sectorDbId, target, droneType, client);
        } else if (target > 0) {
            await insertSectorDrones(
                sectorDbId,
                ownerPlayerArg,
                ownerClanArg,
                target,
                droneType,
                client,
            );
        }

        return { updatedShipDrones, delta };
    };
    const broadcastAndReply = async ({
        updatedShipDrones,
        delta,
    }: {
        updatedShipDrones: number;
        delta: number;
    }) => {
        await refreshSectorObservation(playerId, deploySectorDbId);
        if (delta !== 0) {
            void broadcastToSectorObservers(playerId, {
                type: Events.SectorDefensesChanged.name,
                playerName: player.name,
                subject: 'drones',
                change: delta > 0 ? 'deployed' : target === 0 ? 'collectedAll' : 'collectedSome',
            });
        }
        return {
            outcome: 'ok' as const,
            sectorDrones: target,
            shipDrones: updatedShipDrones,
        };
    };
    return mutateAndReply(applyDeployment, broadcastAndReply);
}

export async function serveAttackSectorDrones(
    playerId: number,
    data: CommandRequest<'AttackSectorDrones'>,
): Promise<CommandResult<'AttackSectorDrones'>> {
    const dronesToAttack = data.drones;

    const player = requireOnlinePlayer(playerId);

    if (!isInEncounter(playerId)) {
        return commandRefusal('noEncounter');
    }

    const sectorId = player.sector;
    const universeId = player.universeId;

    const sectorDbId = await getSectorDbId(sectorId, universeId);

    const resolveAttack = async (
        client: PoolClient,
        abort: Abort<CommandResult<'AttackSectorDrones'>>,
    ) => {
        const shipDrones = await getShipDronesForUpdate(playerId, client);
        if (shipDrones === undefined) throw abort({ outcome: 'noShip' });

        if (dronesToAttack > shipDrones) {
            throw abort(commandRefusal('notEnoughDrones', { have: shipDrones }));
        }

        const maxDroneAttack = await getShipMaxDroneAttack(playerId, client);
        if (dronesToAttack > maxDroneAttack) {
            throw abort(commandRefusal('exceedsMaxDroneAttack', { max: maxDroneAttack }));
        }

        if (!sectorDbId) {
            throw new Error('Sector not found');
        }
        const existing = await getSectorDronesRowForUpdate(sectorDbId, client);
        if (!existing || existing.quantity <= 0) {
            // The drones went away while the player was deciding: the encounter is over.
            await leaveEncounter(playerId);
            throw abort({
                outcome: 'ok',
                victory: true,
                dronesLost: 0,
                sectorDronesRemaining: 0,
                shipDrones,
            });
        }

        const sectorDroneQty = existing.quantity;
        const ownerId = existing.owner_player_id;
        const ownerClanId = existing.owner_clan_id;

        const k = Math.min(dronesToAttack, sectorDroneQty);
        const newShipDrones = shipDrones - k;
        const newSectorDrones = sectorDroneQty - k;
        const victory = dronesToAttack >= sectorDroneQty;

        await setShipDrones(playerId, newShipDrones, client);

        if (newSectorDrones <= 0) {
            await deleteSectorDrones(sectorDbId, client);
        } else {
            await setSectorDroneQuantity(sectorDbId, newSectorDrones, client);
        }

        let repApplied = 0;
        let expApplied = 0;
        if (k > 0) {
            const playerSnap = await getPlayerRepExpForUpdate(playerId, client);
            let ownerAlign = 0;
            if (ownerId !== null) {
                ownerAlign = await getPlayerReputationForUpdate(ownerId, client);
            } else if (ownerClanId !== null) {
                ownerAlign = await getClanTotalReputation(ownerClanId, client);
            }
            const matchup = pvfigsMatchup(playerSnap.reputation, ownerAlign);
            const deltas = pvfigsAttackerDeltas({
                playerDronesLost: k,
                ownerAlign,
                matchup,
            });
            repApplied = deltas.reputationDelta;
            expApplied = deltas.experienceDelta;
            if (deltas.experienceDelta !== 0 || deltas.reputationDelta !== 0) {
                await adjustReputationAndExperience(
                    playerId,
                    deltas.reputationDelta,
                    deltas.experienceDelta,
                    client,
                );
            }
        }

        return {
            ownerId,
            ownerClanId,
            k,
            newShipDrones,
            newSectorDrones,
            victory,
            repApplied,
            expApplied,
        };
    };
    const notifyOwnersAndReply = async (result: Awaited<ReturnType<typeof resolveAttack>>) => {
        const { ownerId, ownerClanId, k, newShipDrones, newSectorDrones, victory } = result;
        if (victory) await leaveEncounter(playerId);

        const recipients = await notifyDefenseOwners({
            ownerPlayerId: ownerId,
            ownerClanId,
            excludePlayerId: playerId,
            event: {
                type: Events.SectorDronesReported.name,
                event: victory ? 'destroyed' : 'attacked',
                sector: sectorId,
                dronesLost: k,
                dronesRemaining: newSectorDrones,
                intruderName: player.name,
            },
            mailSubject: 'Deployed Drones',
            mailKind: 'drones_attacked',
        });
        if (sectorDbId !== undefined && sectorDbId !== null) {
            for (const rid of recipients) {
                await refreshSectorObservation(rid, sectorDbId);
            }
        }
        if (sectorDbId !== undefined && sectorDbId !== null) {
            await refreshSectorObservation(playerId, sectorDbId);
        }
        return {
            outcome: 'ok' as const,
            victory,
            dronesLost: k,
            sectorDronesRemaining: newSectorDrones,
            shipDrones: newShipDrones,
            expDelta: result.expApplied,
            repDelta: result.repApplied,
        };
    };
    return mutateAndReply(resolveAttack, notifyOwnersAndReply);
}

export async function servePayDroneToll(playerId: number): Promise<CommandResult<'PayDroneToll'>> {
    const player = requireOnlinePlayer(playerId);

    if (!isInEncounter(playerId)) {
        return commandRefusal('noEncounter');
    }

    const sectorDbId = player.sectorId;
    const playerClanId = await getPlayerClanId(playerId);
    const perDrone = await getTollCreditsPerDrone(player.universeId);

    const applyToll = async (client: PoolClient, abort: Abort<CommandResult<'PayDroneToll'>>) => {
        const droneRow = await getSectorDronesRowForUpdate(sectorDbId, client);
        const friendly =
            droneRow &&
            (droneRow.owner_player_id === playerId ||
                (playerClanId !== null && droneRow.owner_clan_id === playerClanId));
        if (!droneRow || droneRow.quantity <= 0 || friendly) {
            // The hostile drones went away while the player was deciding.
            await leaveEncounter(playerId);
            throw abort({ outcome: 'encounterOver' });
        }
        if (droneRow.drone_type !== 'toll') {
            throw abort(commandRefusal('notTollDrones'));
        }

        const toll = droneRow.quantity * perDrone;
        const credits = await getCreditsForUpdate(playerId, client);
        if (credits === undefined) throw abort(commandRefusal('noShip'));
        if (credits < toll) {
            throw abort(commandRefusal('insufficientCredits', { required: toll, have: credits }));
        }

        await deductCredits(playerId, toll, client);
        let recipientId = droneRow.owner_player_id;
        if (recipientId === null && droneRow.owner_clan_id !== null) {
            // Clans have no treasury; the toll goes to the clan leader.
            const clan = await getClanById(droneRow.owner_clan_id, client);
            recipientId = clan?.leader_id ?? null;
        }
        if (recipientId !== null) {
            await addCredits(recipientId, toll, client);
        }

        return {
            toll,
            creditsRemaining: credits - toll,
            ownerPlayerId: droneRow.owner_player_id,
            ownerClanId: droneRow.owner_clan_id,
            dronesRemaining: droneRow.quantity,
        };
    };
    const notifyAndReply = async (result: Awaited<ReturnType<typeof applyToll>>) => {
        await leaveEncounter(playerId);
        await notifyDefenseOwners({
            ownerPlayerId: result.ownerPlayerId,
            ownerClanId: result.ownerClanId,
            excludePlayerId: playerId,
            event: {
                type: Events.SectorDronesReported.name,
                event: 'tollPaid',
                sector: player.sector,
                dronesLost: 0,
                dronesRemaining: result.dronesRemaining,
                intruderName: player.name,
                tollCredits: result.toll,
            },
            mailSubject: 'Deployed Drones',
            mailKind: 'drones_toll',
        });
        return {
            outcome: 'ok' as const,
            paid: result.toll,
            creditsRemaining: result.creditsRemaining,
        };
    };
    return mutateAndReply(applyToll, notifyAndReply);
}

export async function serveSurrender(playerId: number): Promise<CommandResult<'Surrender'>> {
    const player = requireOnlinePlayer(playerId);

    if (!isInEncounter(playerId)) {
        return commandRefusal('noEncounter');
    }

    const hostile = await hasEnemyDronesInSector(player.sector, player.universeId, playerId);
    if (!hostile) {
        await leaveEncounter(playerId);
        return { outcome: 'encounterOver' };
    }

    const ownerRow = await getSectorDroneOwnerJoin(player.sectorId);
    const deltas = await destroyOwnShip(
        playerId,
        'surrender',
        ownerRow ? resolveOwner(ownerRow) : undefined,
    );
    if (!deltas) {
        return commandRefusal('noShip');
    }

    await leaveEncounter(playerId);
    closeDestroyedSession(playerId, 'Ship destroyed');
    return {
        outcome: 'destroyed',
        expDelta: deltas.experienceDelta,
        repDelta: deltas.reputationDelta,
    };
}

export async function serveRetreatFromDrones(
    playerId: number,
): Promise<CommandResult<'RetreatFromDrones'>> {
    const player = requireOnlinePlayer(playerId);

    if (!isInEncounter(playerId)) {
        return commandRefusal('noEncounter');
    }

    const retreatSector = await getPreviousSectorNumber(playerId);
    if (retreatSector === null) {
        return commandRefusal('noPreviousSector');
    }
    const universeId = player.universeId;
    const currentSector = player.sector;

    const turnCtx = await fetchMoveTurnContext(playerId, universeId);
    if (!turnCtx || !turnCtx.shipId) {
        return commandRefusal('noShip');
    }
    const turnResult = await deductTurns(playerId, turnCtx.turnsPerWarp, turnCtx);
    if (!turnResult.allowed) {
        return commandRefusal('insufficientTurns');
    }

    const abandonedDrones = await getSectorDroneOwnerJoin(player.sectorId);

    await leaveEncounter(playerId);
    const retreatSectorId = await resolveSectorId(retreatSector, universeId);
    player.sector = retreatSector;
    player.sectorId = retreatSectorId;
    await Promise.all([
        moveToSector(playerId, retreatSectorId),
        moveShipToSector(playerId, retreatSectorId),
    ]);

    void broadcastPlayerMoved(playerId, currentSector, retreatSector);

    if (abandonedDrones) {
        await notifyDefenseOwners({
            ownerPlayerId: abandonedDrones.owner_player_id,
            ownerClanId: abandonedDrones.owner_clan_id,
            excludePlayerId: playerId,
            event: {
                type: Events.SectorDronesReported.name,
                event: 'retreated',
                sector: currentSector,
                dronesLost: 0,
                dronesRemaining: abandonedDrones.quantity,
                intruderName: player.name,
            },
            mailSubject: 'Deployed Drones',
            mailKind: 'drones_retreat',
        });
    }

    const arrival = await arriveInSector(playerId);
    if (arrival.kind === 'destroyed') {
        return { outcome: 'destroyed', cause: arrival.cause };
    }

    if (turnResult.turnsUsed) {
        notifyTurnChange(playerId, turnResult.turnsUsed, 'warping');
    }

    if (arrival.kind === 'encounter') {
        return {
            outcome: 'encounter',
            ...arrival.sectorData,
            ownerId: arrival.ownerId,
            ownerName: arrival.ownerName,
            shipDrones: arrival.shipDrones,
            retreatSector: currentSector,
            turnsUsed: turnResult.turnsUsed,
        };
    }

    return { outcome: 'ok', ...arrival.sectorData, turnsUsed: turnResult.turnsUsed };
}

export const sectorDronesHandlers = {
    DeployDronesInfo: serveDeployDronesInfo,
    DeployDrones: serveDeployDrones,
    AttackSectorDrones: serveAttackSectorDrones,
    RetreatFromDrones: serveRetreatFromDrones,
    PayDroneToll: servePayDroneToll,
    Surrender: serveSurrender,
    ListDeployedDrones: serveListDeployedDrones,
} satisfies HandlerSlice;
