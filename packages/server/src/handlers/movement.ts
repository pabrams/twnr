import { Events } from '@twnr/shared';
import type { CommandRequest } from '@twnr/shared';
import { onlinePlayers, requireOnlinePlayer } from '../state/players.js';
import { sendEnvelope } from '../state/messaging.js';
import { broadcastPlayerMoved } from '../services/sector-activity.js';
import { getGraph } from '../state/graph-cache.js';
import { getWarpRefs, resolveSectorId } from '../services/sector-lookup.js';
import { buildSectorDisplayData } from '../services/sector-display.js';
import { arriveInSector } from '../services/arrival.js';
import { notifyTurnChange } from '../services/notify.js';
import {
    moveToSector,
    markSectorVisited,
    getPreviousSectorNumber,
    setJumpPreference,
} from '../db/queries/player.js';
import {
    getShipTurnsPerWarp,
    getShipHyperspaceInfo,
    moveShipToSector,
} from '../db/queries/ship.js';
import {
    getSectorDbId,
    findSectorsByNumbers,
    findVisitedSectorsInSet,
} from '../db/queries/sector.js';
import { deductTurns, fetchMoveTurnContext } from '../turn-logic.js';
import { insertMemo } from '../db/queries/message.js';
import {
    getTowState,
    moveTowedShip,
    getTowingPlayerForShip,
    clearTowedShip,
} from '../db/queries/tow.js';
import { combinedTurnsPerWarp } from './tow.js';
import type { TowedAlong } from '@twnr/shared';
import { type CommandResult, commandRefusal, type HandlerSlice } from './command.js';

export async function serveMove(
    playerId: number,
    data: CommandRequest<'Move'>,
): Promise<CommandResult<'Move'>> {
    const targetSector = data.sector;
    if (!Number.isInteger(targetSector) || targetSector <= 0) {
        return commandRefusal('noSuchSector');
    }

    const player = requireOnlinePlayer(playerId);

    const universeId = player.universeId;
    const [ctx, warps] = await Promise.all([
        fetchMoveTurnContext(playerId, universeId),
        getGraph(universeId),
    ]);

    if (!ctx || !ctx.shipId) {
        return { outcome: 'noShip' };
    }

    const towerId = await getTowingPlayerForShip(ctx.shipId);
    const freedFromTow = towerId !== null && towerId !== playerId;

    if (player.docked || player.at_starbase) {
        return commandRefusal('docked');
    }

    const currentSector = player.sector;
    if (!warps[currentSector]?.includes(targetSector)) {
        return {
            outcome: 'nonAdjacent',
            sector: targetSector,
        };
    }

    const towState = await getTowState(playerId);
    const effectiveTpw = towState
        ? combinedTurnsPerWarp(ctx.turnsPerWarp, towState.towed_ship_turns_per_warp)
        : ctx.turnsPerWarp;
    const turnResult = await deductTurns(playerId, effectiveTpw, ctx);
    if (!turnResult.allowed) {
        return commandRefusal('insufficientTurns');
    }

    const targetSectorId = await resolveSectorId(targetSector, universeId);
    player.sector = targetSector;
    player.sectorId = targetSectorId;
    await Promise.all([
        moveToSector(playerId, targetSectorId),
        moveShipToSector(playerId, targetSectorId),
        markSectorVisited(playerId, targetSectorId),
    ]);

    let towedAlong: TowedAlong | undefined;
    if (towState) {
        await moveTowedShip(towState.towed_ship_id, targetSectorId);
        if (towState.towed_owner_player_id !== null) {
            const owner = onlinePlayers[towState.towed_owner_player_id];
            if (owner) {
                owner.sector = targetSector;
                owner.sectorId = targetSectorId;
            }
        }
        towedAlong =
            towState.towed_owner_player_id !== null
                ? {
                      kind: 'manned',
                      name: towState.towed_owner_player_name ?? '',
                      shipTypeDisplayName: towState.towed_ship_type_display_name,
                      shipTypeName: towState.towed_ship_name,
                  }
                : {
                      kind: 'unmanned',
                      name: towState.towed_ship_name,
                      shipTypeDisplayName: towState.towed_ship_type_display_name,
                      shipTypeName: towState.towed_ship_name,
                  };
        if (towState.towed_owner_player_id !== null) {
            const { notifyAndMail } = await import('../services/notify.js');
            await notifyAndMail({
                recipientId: towState.towed_owner_player_id,
                sender: { kind: 'player', playerId, displayName: player.name },
                kind: 'tow',
                event: {
                    type: Events.ShipTowed.name,
                    byName: player.name,
                    fromSector: currentSector,
                    toSector: targetSector,
                },
            });
        }
    }

    void broadcastPlayerMoved(playerId, currentSector, targetSector, towedAlong);

    if (freedFromTow && towerId !== null) {
        await clearTowedShip(towerId);
        const towerOnline = onlinePlayers[towerId];
        if (towerOnline) {
            sendEnvelope(towerId, {
                type: Events.TowReleased.name,
                towedName: player.name,
            });
        }
        await insertMemo(towerId, playerId, null, 'tow', null, {
            type: Events.TowReleased.name,
            towedName: player.name,
        });
    }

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
            towedAlong,
            ...(freedFromTow ? ({ freedFromTow: true } as const) : {}),
        };
    }

    return {
        outcome: 'success',
        ...arrival.sectorData,
        turnsUsed: turnResult.turnsUsed,
        towedAlong,
        ...(freedFromTow ? ({ freedFromTow: true } as const) : {}),
    };
}

export async function serveMoveToPrevious(
    playerId: number,
): Promise<CommandResult<'MoveToPrevious'>> {
    const prev = await getPreviousSectorNumber(playerId);
    return { outcome: 'ok', sector: prev };
}

export async function serveSectorDisplay(
    playerId: number,
): Promise<CommandResult<'SectorDisplay'>> {
    requireOnlinePlayer(playerId);

    const data = await buildSectorDisplayData(playerId);
    return { outcome: 'ok', ...data };
}

export async function serveWarpsOut(
    playerId: number,
    data: CommandRequest<'WarpsOut'>,
): Promise<CommandResult<'WarpsOut'>> {
    const { id } = data;

    const { universeId } = requireOnlinePlayer(playerId);

    const sectorDbId = await getSectorDbId(id, universeId);
    if (!sectorDbId) {
        return commandRefusal('noSuchSector');
    }

    const warpRefs = await getWarpRefs(playerId, id, universeId);
    return { outcome: 'ok', id, warps: warpRefs };
}

export async function serveShortestPath(
    playerId: number,
    data: CommandRequest<'ShortestPath'>,
): Promise<CommandResult<'ShortestPath'>> {
    const { from, to } = data;

    const { universeId } = requireOnlinePlayer(playerId);

    const foundSectors = await findSectorsByNumbers([from, to], universeId);
    if (!foundSectors.has(from) || !foundSectors.has(to)) {
        return commandRefusal('noSuchSector');
    }

    if (from === to) {
        return { outcome: 'ok', path: [{ sector: from, visited: true }], hops: 0, turns: 0 };
    }

    const turnsPerWarp = await getShipTurnsPerWarp(playerId);

    const warps = await getGraph(universeId);
    const queue: { sector: number; path: number[] }[] = [{ sector: from, path: [from] }];
    const visited = new Set<number>();
    visited.add(from);

    while (queue.length > 0) {
        const { sector, path } = queue.shift()!;
        const neighbors = warps[sector] || [];
        for (const neighbor of neighbors) {
            if (neighbor === to) {
                const finalPath = [...path, neighbor];
                const visitedSet = await findVisitedSectorsInSet(playerId, universeId, finalPath);
                const hops = finalPath.length - 1;
                return {
                    outcome: 'ok',
                    path: finalPath.map((s) => ({ sector: s, visited: visitedSet.has(s) })),
                    hops,
                    turns: hops * turnsPerWarp,
                };
            }
            if (!visited.has(neighbor)) {
                visited.add(neighbor);
                queue.push({ sector: neighbor, path: [...path, neighbor] });
            }
        }
    }

    return commandRefusal('noPath');
}

export async function serveSetJumpPreference(
    playerId: number,
    data: CommandRequest<'SetJumpPreference'>,
): Promise<CommandResult<'SetJumpPreference'>> {
    requireOnlinePlayer(playerId);

    if (data.enabled) {
        const shipRow = await getShipHyperspaceInfo(playerId);
        if (!shipRow) return commandRefusal('noShip');
        if (!shipRow.has_hyperspace_1 && !shipRow.has_hyperspace_2) {
            return commandRefusal('noHyperspaceDrive');
        }
    }

    await setJumpPreference(playerId, data.enabled);
    return { outcome: 'ok', enabled: data.enabled };
}

export const movementHandlers = {
    Move: serveMove,
    MoveToPrevious: serveMoveToPrevious,
    SectorDisplay: serveSectorDisplay,
    WarpsOut: serveWarpsOut,
    ShortestPath: serveShortestPath,
    SetJumpPreference: serveSetJumpPreference,
} satisfies HandlerSlice;
