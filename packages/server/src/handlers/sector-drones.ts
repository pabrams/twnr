import { Events } from '@twnr/shared';
import type { CommandRequest } from '@twnr/shared';
import { onlinePlayers, requireOnlinePlayer } from '../state/players.js';
import { sendEnvelope, closeDestroyedSession } from '../state/messaging.js';
import { destroyOwnShip } from '../services/ship-destruction.js';
import { resolveOwner } from '../services/owner.js';
import { broadcastPlayerMoved, broadcastToSectorObservers } from '../services/sector-activity.js';
import { getSectorDrones, resolveSectorId } from '../services/sector-lookup.js';
import { isInEncounter, leaveEncounter } from '../services/encounter.js';
import { arriveInSector } from '../services/arrival.js';
import { notifyTurnChange } from '../services/notify.js';
import { deductTurns, fetchMoveTurnContext } from '../turn-logic.js';
import { hasEnemyDronesInSector } from '../db/queries/drones.js';

import {
    adjustReputationAndExperience,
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
    updateSectorDroneQuantity,
    updateSectorDroneOwnerAndQuantity,
    insertSectorDrones,
    deleteSectorDrones,
    getDeployedDronesByOwner,
    getSectorDroneOwnerJoin,
} from '../db/queries/drones.js';
import { refreshSectorObservation } from '../services/sector-observations.js';
import { getPlayerClanId, getClanMembers, getClanTotalReputation } from '../db/queries/clan.js';
import { pvfigsAttackerDeltas, pvfigsMatchup } from '../services/combat-rewards.js';
import { formatOwner, ownershipFrom } from '../services/owner-format.js';
import { type CommandResult, commandRefusal, mutateAndReply } from './command.js';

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

    if (isInEncounter(playerId)) {
        return commandRefusal('inEncounter');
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

    const player = requireOnlinePlayer(playerId);

    if (player.docked) {
        return commandRefusal('docked');
    }

    if (isInEncounter(playerId)) {
        return commandRefusal('inEncounter');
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

    return mutateAndReply(
        async (client, abort) => {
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
                await updateSectorDroneOwnerAndQuantity(
                    sectorDbId,
                    ownerPlayerArg,
                    ownerClanArg,
                    target,
                    client,
                );
            } else if (existing) {
                await updateSectorDroneQuantity(sectorDbId, target, client);
            } else if (target > 0) {
                await insertSectorDrones(sectorDbId, ownerPlayerArg, ownerClanArg, target, client);
            }

            return { updatedShipDrones, delta };
        },
        async ({ updatedShipDrones, delta }) => {
            await refreshSectorObservation(playerId, deploySectorDbId);
            if (delta !== 0) {
                void broadcastToSectorObservers(playerId, {
                    type: Events.SectorDefensesChanged.name,
                    playerName: player.name,
                    subject: 'drones',
                    change:
                        delta > 0 ? 'deployed' : target === 0 ? 'collectedAll' : 'collectedSome',
                });
            }
            return {
                outcome: 'ok' as const,
                sectorDrones: target,
                shipDrones: updatedShipDrones,
            };
        },
    );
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

    return mutateAndReply(
        async (client, abort) => {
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
                leaveEncounter(playerId);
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
                await updateSectorDroneQuantity(sectorDbId, newSectorDrones, client);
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
                k,
                newShipDrones,
                newSectorDrones,
                victory,
                repApplied,
                expApplied,
            };
        },
        async (result) => {
            const { ownerId, k, newShipDrones, newSectorDrones, victory } = result;
            if (victory) leaveEncounter(playerId);

            const { insertSystemMemo } = await import('../db/queries/message.js');
            const mailRecipients: number[] = [];
            if (ownerId !== null) {
                const owner = onlinePlayers[ownerId];
                if (owner && owner.ws.readyState === 1) {
                    sendEnvelope(ownerId, {
                        type: Events.SectorDronesReported.name,
                        event: victory ? 'destroyed' : 'attacked',
                        sector: sectorId,
                        dronesLost: k,
                        dronesRemaining: newSectorDrones,
                        intruderName: player.name,
                    });
                }
                mailRecipients.push(ownerId);
            } else {
                const existing = await getSectorDronesRowForUpdate(sectorDbId!);
                const ownerClanId = existing?.owner_clan_id ?? null;
                if (ownerClanId !== null) {
                    const clanMembers = await getClanMembers(ownerClanId);
                    for (const m of clanMembers) {
                        if (m.id === playerId) continue;
                        mailRecipients.push(m.id);
                        const p = onlinePlayers[m.id];
                        if (p && p.ws.readyState === 1) {
                            sendEnvelope(m.id, {
                                type: Events.SectorDronesReported.name,
                                event: victory ? 'destroyed' : 'attacked',
                                sector: sectorId,
                                dronesLost: k,
                                dronesRemaining: newSectorDrones,
                                intruderName: player.name,
                            });
                        }
                    }
                }
            }
            const attackBody = `Report Sector ${sectorId}: ${player.name} is attacking!`;
            const destroyBody = `${player.name} destroyed ${k} of your drones in sector ${sectorId}`;
            for (const rid of mailRecipients) {
                await insertSystemMemo(rid, 'Deployed Drones', 'drones_attacked', attackBody);
                if (k > 0) {
                    await insertSystemMemo(rid, 'Deployed Drones', 'drones_destroyed', destroyBody);
                }
                if (sectorDbId !== undefined && sectorDbId !== null) {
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
        },
    );
}

export async function serveSurrender(playerId: number): Promise<CommandResult<'Surrender'>> {
    const player = requireOnlinePlayer(playerId);

    if (!isInEncounter(playerId)) {
        return commandRefusal('noEncounter');
    }

    const hostile = await hasEnemyDronesInSector(player.sector, player.universeId, playerId);
    if (!hostile) {
        leaveEncounter(playerId);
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

    leaveEncounter(playerId);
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

    leaveEncounter(playerId);
    const retreatSectorId = await resolveSectorId(retreatSector, universeId);
    player.sector = retreatSector;
    player.sectorId = retreatSectorId;
    await Promise.all([
        moveToSector(playerId, retreatSectorId),
        moveShipToSector(playerId, retreatSectorId),
    ]);

    void broadcastPlayerMoved(playerId, currentSector, retreatSector);

    const arrival = await arriveInSector(playerId);
    if (arrival.kind === 'destroyed') {
        return { outcome: 'destroyed', reason: 'Destroyed by proximity mine' };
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
