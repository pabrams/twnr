import { Events } from '@twnr/shared';
import type { TowableMannedEntry, TowableUnmannedEntry, CommandRequest } from '@twnr/shared';
import { onlinePlayers, requireOnlinePlayer } from '../state/players.js';
import { sendEnvelope } from '../state/messaging.js';

import {
    getMannedTowables,
    getUnmannedTowables,
    setTowedShip,
    clearTowedShip,
    getTowState,
    lockTowTarget,
} from '../db/queries/tow.js';
import { getShipTurnsPerWarp } from '../db/queries/ship.js';
import { getPlayerClanId } from '../db/queries/clan.js';
import { insertMemo } from '../db/queries/message.js';
import { notifyAndMail } from '../services/notify.js';
import type { PoolClient } from 'pg';
import {
    type Abort,
    type CommandResult,
    commandRefusal,
    mutateAndReply,
    type HandlerSlice,
} from './command.js';

export function combinedTurnsPerWarp(selfTpw: number, towedTpw: number): number {
    return selfTpw + 2 * towedTpw;
}

export async function serveTowSpacecraft(
    playerId: number,
): Promise<CommandResult<'TowSpacecraft'>> {
    const player = requireOnlinePlayer(playerId);

    if (player.docked || player.at_starbase) {
        return commandRefusal('docked');
    }

    const state = await getTowState(playerId);
    if (state) {
        await clearTowedShip(playerId);
        if (state.towed_owner_player_id !== null) {
            await notifyAndMail({
                recipientId: state.towed_owner_player_id,
                sender: { kind: 'player', playerId, displayName: player.name },
                kind: 'tow',
                event: {
                    type: Events.ShipTowReleased.name,
                    byName: player.name,
                    sector: player.sector,
                },
            });
        }
        return { outcome: 'disengaged' };
    }

    const clanId = await getPlayerClanId(playerId);
    const [manned, unmanned] = await Promise.all([
        getMannedTowables(playerId, player.sectorId),
        getUnmannedTowables(playerId, clanId, player.sectorId),
    ]);

    const mannedEntries: TowableMannedEntry[] = manned.map((r) => ({
        playerId: r.player_id,
        playerName: r.player_name,
        clanNumber: r.clan_number,
        shipId: r.ship_id,
        shipName: r.ship_name,
        shipTypeName: r.ship_type_name,
        shipTypeDisplayName: r.ship_type_display_name,
        drones: r.ship_drones,
    }));

    const unmannedEntries: TowableUnmannedEntry[] = unmanned.map((r) => {
        let ownership: TowableUnmannedEntry['ownership'];
        if (r.owner_player_id !== null) {
            ownership = {
                kind: 'player',
                name: r.owner_player_name ?? '',
                playerId: r.owner_player_id,
                ownerClanNumber: r.owner_player_clan_number,
            };
        } else if (r.owner_clan_id !== null) {
            ownership = {
                kind: 'clan',
                name: r.owner_clan_name ?? 'Clan',
                clanNumber: r.owner_clan_number ?? 0,
                clanId: r.owner_clan_id,
            };
        } else {
            ownership = { kind: 'rogue' };
        }
        return {
            shipId: r.ship_id,
            shipName: r.ship_name,
            shipTypeName: r.ship_type_name,
            shipTypeDisplayName: r.ship_type_display_name,
            drones: r.ship_drones,
            ownership,
        };
    });

    if (mannedEntries.length === 0 && unmannedEntries.length === 0) {
        return { outcome: 'none' };
    }

    return {
        outcome: 'options',
        sector: player.sector,
        manned: mannedEntries,
        unmanned: unmannedEntries,
    };
}

export async function serveTowAttach(
    playerId: number,
    data: CommandRequest<'TowAttach'>,
): Promise<CommandResult<'TowAttach'>> {
    const player = requireOnlinePlayer(playerId);

    if (player.docked || player.at_starbase) {
        return commandRefusal('docked');
    }

    const clanId = await getPlayerClanId(playerId);

    const attachTowLine = async (client: PoolClient, abort: Abort<CommandResult<'TowAttach'>>) => {
        const target = await lockTowTarget(data.shipId, client);
        if (!target) {
            throw abort(commandRefusal('shipGone'));
        }

        // Re-verify under lock — a concurrent move could have warped the target away.
        if (target.ship_sector_id !== player.sectorId) {
            throw abort(commandRefusal('shipGone'));
        }

        const isManned = target.pilot_player_id !== null;

        if (isManned) {
            if (target.ship_drones > 0) {
                throw abort(commandRefusal('mannedWithDrones'));
            }
        } else {
            const ownedByPlayer = target.owner_player_id === playerId;
            const ownedByClan =
                clanId !== null && target.owner_clan_id !== null && target.owner_clan_id === clanId;
            if (!ownedByPlayer && !ownedByClan) {
                throw abort(commandRefusal('notShipOwner'));
            }
        }

        const selfTpw = player.shipId !== null ? await getShipTurnsPerWarp(playerId, client) : 1;
        const tpw = combinedTurnsPerWarp(selfTpw, target.ship_turns_per_warp);

        await setTowedShip(playerId, data.shipId, client);

        const targetName = isManned
            ? `${target.pilot_player_name}'s ${
                  target.ship_type_display_name ?? target.ship_type_name
              }`
            : target.ship_name;

        return {
            tpw,
            targetName,
            pilotPlayerId: target.pilot_player_id,
        };
    };
    const notifyPilotAndReply = async (
        result: Awaited<ReturnType<typeof attachTowLine>>,
    ): Promise<CommandResult<'TowAttach'>> => {
        if (result.pilotPlayerId !== null) {
            if (onlinePlayers[result.pilotPlayerId]) {
                sendEnvelope(result.pilotPlayerId, {
                    type: Events.TowAttached.name,
                    towingName: player.name,
                });
            }
            await insertMemo(result.pilotPlayerId, playerId, null, 'tow', null, {
                type: Events.TowAttached.name,
                towingName: player.name,
            });
        }
        return {
            outcome: 'ok' as const,
            targetName: result.targetName,
            turnsPerWarp: result.tpw,
        };
    };
    return mutateAndReply(attachTowLine, notifyPilotAndReply);
}

export const towHandlers = {
    TowSpacecraft: serveTowSpacecraft,
    TowAttach: serveTowAttach,
} satisfies HandlerSlice;
