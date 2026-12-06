import {
    PORT_CLASS_ACTIONS,
    computeUnitPriceWithXp,
    tradingDisplayed,
    type PriceCommodity,
    Events,
} from '@twnr/shared';
import type { CommandRequest } from '@twnr/shared';
import { broadcastSectorActivity } from '../services/sector-activity.js';
import { onlinePlayers, requireOnlinePlayer } from '../state/players.js';
import { sendEnvelope } from '../state/messaging.js';
import { buildSectorDisplayData } from '../services/sector-display.js';

import {
    setDocked,
    getCurrentSector,
    deductCredits,
    addCredits,
    adjustReputationAndExperience,
    getPlayerExperience,
    getCreditsForUpdate,
} from '../db/queries/player.js';
import {
    getPortAtSector,
    getPortTradeInfoForUpdate,
    adjustPortCommodity,
    getHardwarePricesForUniverse,
    type Commodity,
} from '../db/queries/port.js';
import {
    getShipCargoWithCredits,
    getShipCargoWithCreditsForUpdate,
    getShipInfo,
    incrementShipCommodity,
} from '../db/queries/ship.js';
import { checkAndDeductTurns } from '../turn-logic.js';
import { cargoUsed, formatCargo } from './cargo-utils.js';
import { currentClass0Prices } from '../services/class0-prices.js';
import { getTowingPlayerForShip, clearTowedShip } from '../db/queries/tow.js';
import { insertMemo } from '../db/queries/message.js';
import { getPlayerShipId } from '../db/queries/player.js';
import { experienceDeltas, scalarDelta } from '../game-config.js';
import { notifyTurnChange } from '../services/notify.js';
import { notifyDefenseOwners } from '../services/defense-owners.js';
import {
    getSeekerAttachment,
    getSeekerAttachmentForUpdate,
    deleteSeekerAttachment,
    getLimpetRemovalFee,
} from '../db/queries/mines.js';
import type { PoolClient } from 'pg';
import {
    type Abort,
    type CommandResult,
    commandRefusal,
    mutateAndReply,
    type HandlerSlice,
} from './command.js';

const EMPTY_CARGO = { fuel: 0, organics: 0, equipment: 0, colonists: 0 };

function buildPortInfoPayload(
    p: {
        name: string;
        class: number;
        fuel: number;
        fuel_max: number;
        fuel_mcic: number;
        organics: number;
        org_max: number;
        org_mcic: number;
        equipment: number;
        equ_max: number;
        equ_mcic: number;
    },
    sectorId: number,
    playerXp: number,
) {
    const actions = PORT_CLASS_ACTIONS[p.class];
    const priceFor = (
        commodity: PriceCommodity,
        stock: number,
        max: number,
        mcic: number,
    ): number => {
        if (!actions) return 0;
        const action = actions[commodity];
        return computeUnitPriceWithXp(commodity, stock, max, mcic, playerXp, action);
    };
    const displayedFor = (commodity: PriceCommodity, stock: number, max: number): number => {
        if (!actions) return 0;
        return tradingDisplayed(actions[commodity], stock, max);
    };
    return {
        sectorId,
        portName: p.name,
        class: p.class,
        fuel: displayedFor('fuel', p.fuel, p.fuel_max),
        fuelMax: p.fuel_max,
        fuelPrice: priceFor('fuel', p.fuel, p.fuel_max, p.fuel_mcic),
        organics: displayedFor('organics', p.organics, p.org_max),
        orgMax: p.org_max,
        orgPrice: priceFor('organics', p.organics, p.org_max, p.org_mcic),
        equipment: displayedFor('equipment', p.equipment, p.equ_max),
        equMax: p.equ_max,
        equPrice: priceFor('equipment', p.equipment, p.equ_max, p.equ_mcic),
    };
}

export async function servePortInfo(
    playerId: number,
    data: CommandRequest<'PortInfo'>,
): Promise<CommandResult<'PortInfo'>> {
    const { sectorId } = data;

    const { universeId } = requireOnlinePlayer(playerId);

    const [p, xp] = await Promise.all([
        getPortAtSector(sectorId, universeId),
        getPlayerExperience(playerId),
    ]);
    if (!p) {
        return commandRefusal('noPortHere');
    }

    return { outcome: 'ok', ...buildPortInfoPayload(p, p.sector_id, xp) };
}

export async function serveDock(playerId: number): Promise<CommandResult<'Dock'>> {
    const player = requireOnlinePlayer(playerId);

    if (player.docked) {
        return commandRefusal('alreadyDocked');
    }

    const [p, cargo, xp] = await Promise.all([
        getPortAtSector(player.sector, player.universeId),
        getShipCargoWithCredits(playerId),
        getPlayerExperience(playerId),
    ]);
    if (!p) {
        return commandRefusal('noPortHere');
    }

    player.docked = true;
    await setDocked(playerId, true);
    void broadcastSectorActivity(playerId, 'dock', p.name ?? null);

    let freedFromTow = false;
    const shipId = await getPlayerShipId(playerId);
    if (shipId !== null) {
        const towerId = await getTowingPlayerForShip(shipId);
        if (towerId !== null && towerId !== playerId) {
            await clearTowedShip(towerId);
            freedFromTow = true;
            if (onlinePlayers[towerId]) {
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
    }

    const cargoOut = cargo ? formatCargo(cargo) : EMPTY_CARGO;
    const emptyHolds = Math.max(0, (cargo?.cargo_limit ?? 0) - cargoUsed(cargoOut));
    const credits = cargo?.credits ?? 0;

    const portInfoPayload = buildPortInfoPayload(p, player.sector, xp);

    if (p.class === 0) {
        const ship = await getShipInfo(playerId);
        return {
            outcome: 'ok',
            docked: true,
            port: portInfoPayload,
            credits,
            cargo: cargoOut,
            emptyHolds,
            ...(freedFromTow ? ({ freedFromTow: true } as const) : {}),
            shipInfo: ship
                ? {
                      shipTypeName: ship.ship_type_name,
                      drones: ship.drones,
                      maxDrones: ship.max_drones,
                      shields: ship.shields,
                      maxShields: ship.max_shields,
                      holds: ship.holds,
                      maxHolds: ship.max_holds,
                  }
                : undefined,
            class0Prices: currentClass0Prices(),
        };
    }

    return {
        outcome: 'ok',
        docked: true,
        port: portInfoPayload,
        credits,
        cargo: cargoOut,
        emptyHolds,
        ...(freedFromTow ? ({ freedFromTow: true } as const) : {}),
    };
}

/** Undocks and returns the sector as it looks from space; undefined if the player has gone. */
async function undockPlayer(playerId: number): Promise<CommandResult<'Undock'>> {
    const player = requireOnlinePlayer(playerId);
    player.docked = false;
    player.at_starbase = false;
    await setDocked(playerId, false);
    const undockedPort = await getPortAtSector(player.sector, player.universeId);
    void broadcastSectorActivity(playerId, 'undock', undockedPort?.name ?? null);
    const { clearHaggleSession } = await import('./port-haggle.js');
    clearHaggleSession(playerId);
    const sectorData = await buildSectorDisplayData(playerId);
    return { outcome: 'success', ...sectorData };
}

export async function serveUndock(playerId: number): Promise<CommandResult<'Undock'>> {
    const player = requireOnlinePlayer(playerId);

    if (!player.docked) {
        return commandRefusal('notDocked');
    }

    return undockPlayer(playerId);
}

const MAX_COL: Record<Commodity, 'fuel_max' | 'org_max' | 'equ_max'> = {
    fuel: 'fuel_max',
    organics: 'org_max',
    equipment: 'equ_max',
};
const MCIC_COL: Record<Commodity, 'fuel_mcic' | 'org_mcic' | 'equ_mcic'> = {
    fuel: 'fuel_mcic',
    organics: 'org_mcic',
    equipment: 'equ_mcic',
};

export async function servePortTransaction(
    playerId: number,
    data: CommandRequest<'PortTransaction'>,
): Promise<CommandResult<'PortTransaction'>> {
    const { good, quantity, action } = data;
    const col = good as Commodity;

    const qty = Number.isInteger(quantity) ? quantity : parseInt(String(quantity), 10);

    const player = requireOnlinePlayer(playerId);
    if (!player.docked) {
        return commandRefusal('notDocked');
    }
    const universeId = player.universeId;

    const executeTrade = async (
        client: PoolClient,
        abort: Abort<CommandResult<'PortTransaction'>>,
    ) => {
        const currentSector = await getCurrentSector(playerId, client);
        if (currentSector === undefined) {
            throw new Error('Player not found');
        }

        const port = await getPortTradeInfoForUpdate(currentSector, universeId, client);
        if (!port) {
            throw abort(commandRefusal('noPortHere'));
        }

        const portActions = PORT_CLASS_ACTIONS[port.class];
        if (
            !portActions ||
            (action === 'buy' && portActions[col] !== 'S') ||
            (action === 'sell' && portActions[col] !== 'B')
        ) {
            throw abort(commandRefusal('portDoesNotTrade'));
        }

        // Read xp inside the tx so an earlier trade's xp award affects this trade's pricing.
        const xp = await getPlayerExperience(playerId, client);

        // `stock` is physical inventory: a buying port's capacity is max−stock, a selling port's is stock.
        const stock = port[col];
        const max = port[MAX_COL[col]];
        const mcic = port[MCIC_COL[col]];
        const price = computeUnitPriceWithXp(col, stock, max, mcic, xp, portActions[col]);

        const cargo = await getShipCargoWithCreditsForUpdate(playerId, client);
        if (!cargo) {
            throw new Error('Player not found');
        }

        if (action === 'buy') {
            const turnResult = await checkAndDeductTurns(playerId, universeId, 1, client);
            if (!turnResult.allowed) {
                throw abort(commandRefusal('insufficientTurns'));
            }

            const cost = qty * price;
            if (cargo.credits < cost) {
                throw abort(commandRefusal('insufficientCredits'));
            }
            if (stock < qty) {
                throw abort(commandRefusal('insufficientPortStock'));
            }
            if (cargoUsed(cargo) + qty > cargo.cargo_limit) {
                throw abort(commandRefusal('insufficientHolds'));
            }

            await adjustPortCommodity(port.port_id, col, -qty, client);
            await incrementShipCommodity(playerId, col, qty, client);
            await deductCredits(playerId, cost, client);

            const xpDelta = scalarDelta(experienceDeltas, 'portTrade');
            if (xpDelta !== 0) {
                await adjustReputationAndExperience(playerId, 0, xpDelta, client);
            }

            cargo[col] += qty;
            cargo.credits -= cost;
            const used = cargoUsed(cargo);
            return {
                credits: cargo.credits,
                cargo: formatCargo(cargo),
                emptyHolds: Math.max(0, cargo.cargo_limit - used),
                turnsUsed: turnResult.turnsUsed,
            };
        }

        if (cargo[col] < qty) {
            throw abort(commandRefusal('insufficientCargo'));
        }
        if (stock + qty > max) {
            throw abort(commandRefusal('portCannotBuyThatMany'));
        }

        const revenue = qty * price;
        await adjustPortCommodity(port.port_id, col, qty, client);
        await incrementShipCommodity(playerId, col, -qty, client);
        await addCredits(playerId, revenue, client);

        const xpDelta = scalarDelta(experienceDeltas, 'portTrade');
        if (xpDelta !== 0) {
            await adjustReputationAndExperience(playerId, 0, xpDelta, client);
        }

        cargo[col] -= qty;
        cargo.credits += revenue;
        const used = cargoUsed(cargo);
        return {
            credits: cargo.credits,
            cargo: formatCargo(cargo),
            emptyHolds: Math.max(0, cargo.cargo_limit - used),
        };
    };
    const notifyTurnsAndReply = (
        result: Awaited<ReturnType<typeof executeTrade>>,
    ): CommandResult<'PortTransaction'> => {
        const xpDelta = scalarDelta(experienceDeltas, 'portTrade');
        if ('turnsUsed' in result && result.turnsUsed) {
            notifyTurnChange(playerId, result.turnsUsed, 'trading');
        }

        return {
            outcome: 'ok',
            credits: result.credits,
            cargo: result.cargo,
            emptyHolds: result.emptyHolds,
            ...('turnsUsed' in result ? { turnsUsed: result.turnsUsed } : {}),
            expDelta: xpDelta,
            repDelta: 0,
        };
    };
    return mutateAndReply(executeTrade, notifyTurnsAndReply);
}

export async function serveDockStarbase(playerId: number): Promise<CommandResult<'DockStarbase'>> {
    const player = requireOnlinePlayer(playerId);

    const starbasePort = await getPortAtSector(player.sector, player.universeId);
    if (starbasePort?.class !== 9) {
        return commandRefusal('noStarbaseHere');
    }

    const wasDocked = player.docked;
    player.at_starbase = true;
    if (!wasDocked) {
        player.docked = true;
        await setDocked(playerId, true);
        void broadcastSectorActivity(playerId, 'dock', starbasePort.name ?? null);
    }

    const [priceRows, ship, shipId] = await Promise.all([
        getHardwarePricesForUniverse(player.universeId),
        getShipInfo(playerId),
        getPlayerShipId(playerId),
    ]);
    let limpet: { fee: number } | undefined;
    if (shipId !== null && (await getSeekerAttachment(shipId))) {
        limpet = { fee: await getLimpetRemovalFee(player.universeId) };
    }
    return {
        outcome: 'ok',
        prices: priceRows.map((r) => ({ name: r.name, label: r.label, price: r.price })),
        class0Prices: currentClass0Prices(),
        credits: ship?.credits,
        limpet,
        shipInfo: ship
            ? {
                  shipTypeName: ship.ship_type_name,
                  drones: ship.drones,
                  maxDrones: ship.max_drones,
                  shields: ship.shields,
                  maxShields: ship.max_shields,
                  holds: ship.holds,
                  maxHolds: ship.max_holds,
              }
            : undefined,
    };
}

export async function serveRemoveLimpet(playerId: number): Promise<CommandResult<'RemoveLimpet'>> {
    const player = requireOnlinePlayer(playerId);

    if (!player.at_starbase) {
        return commandRefusal('notAtStarbase');
    }

    const shipId = await getPlayerShipId(playerId);
    if (shipId === null) {
        return commandRefusal('noShip');
    }

    return mutateAndReply(
        async (client, abort) => {
            const attachment = await getSeekerAttachmentForUpdate(shipId, client);
            if (!attachment) throw abort(commandRefusal('noLimpet'));

            const fee = await getLimpetRemovalFee(player.universeId, client);
            const credits = await getCreditsForUpdate(playerId, client);
            if (credits === undefined || credits < fee) {
                throw abort(commandRefusal('insufficientCredits', { needed: fee }));
            }

            await deductCredits(playerId, fee, client);
            await deleteSeekerAttachment(shipId, client);

            return {
                fee,
                credits: credits - fee,
                ownerPlayerId: attachment.owner_player_id,
                ownerClanId: attachment.owner_clan_id,
            };
        },
        async (result) => {
            await notifyDefenseOwners({
                ownerPlayerId: result.ownerPlayerId,
                ownerClanId: result.ownerClanId,
                excludePlayerId: playerId,
                event: { type: Events.SeekerMineRemoved.name, victimName: player.name },
                mailSubject: 'Mine Tracking',
                mailKind: 'limpet_removed',
            });
            return { outcome: 'ok', fee: result.fee, credits: result.credits };
        },
    );
}

export async function serveLeaveStarbase(
    playerId: number,
): Promise<CommandResult<'LeaveStarbase'>> {
    const player = requireOnlinePlayer(playerId);

    if (!player.at_starbase) {
        return commandRefusal('notAtStarbase');
    }

    player.at_starbase = false;
    if (player.docked) {
        player.docked = false;
        await setDocked(playerId, false);
        const starbasePort = await getPortAtSector(player.sector, player.universeId);
        void broadcastSectorActivity(playerId, 'undock', starbasePort?.name ?? null);
    }

    const sectorData = await buildSectorDisplayData(playerId);
    return { outcome: 'ok', ...sectorData };
}

export const portHandlers = {
    PortInfo: servePortInfo,
    PortTransaction: servePortTransaction,
    Dock: serveDock,
    Undock: serveUndock,
    DockStarbase: serveDockStarbase,
    RemoveLimpet: serveRemoveLimpet,
    LeaveStarbase: serveLeaveStarbase,
} satisfies HandlerSlice;
