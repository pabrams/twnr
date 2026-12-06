import { Commands } from '@twnr/shared';
import type { GameContext } from '../types.js';
import { render } from '../renderer.js';
import { COMPUTER, TRANSACTION, SECTOR, PANEL } from '../messages/index.js';
import { type DisplayCtx } from '../display.js';
import { type DisplayStarbaseCtx } from '../display-starbase.js';
import type { ReplyHandler } from './index.js';
import { fmt } from './utils.js';

type ShipExchangeContext = Pick<
    GameContext,
    'catalogs' | 'io' | 'player' | 'ship' | 'starbase' | 'world'
> &
    DisplayCtx &
    DisplayStarbaseCtx;

export const shipInfo: ReplyHandler<'ShipInfo', ShipExchangeContext> = (ctx, msg) => {
    ctx.ship.currentShipTypeName = msg.shipTypeName;
    ctx.ship.currentColoredShipName = msg.coloredShipName;
    ctx.io.term.writeln('');
    ctx.io.term.writeln(render(SECTOR.playerInfoName, { name: ctx.player.name }));
    ctx.io.term.writeln(render(SECTOR.playerInfoSector, { sector: ctx.world.currentSector }));
    ctx.io.term.writeln(render(PANEL.shipName, { name: msg.coloredShipName ?? msg.shipTypeName }));
    if (msg.clanNumber !== null) {
        ctx.io.term.writeln(
            render(PANEL.shipClan, { num: msg.clanNumber, name: msg.clanName ?? '' }),
        );
    }
    // Pad to a common width so the "X / Y" pairs align vertically across rows.
    const vals = [
        msg.drones,
        msg.maxDrones,
        msg.shields,
        msg.maxShields,
        msg.holdsAvailable,
        msg.cargoLimit,
        msg.maxHolds,
    ];
    const w = Math.max(...vals.map((n) => String(n).length));
    const padL = (n: number) => String(n).padStart(w);
    ctx.io.term.writeln(
        render(PANEL.shipDronesShields, {
            drones: padL(msg.drones),
            maxDrones: padL(msg.maxDrones),
            shields: padL(msg.shields),
            maxShields: padL(msg.maxShields),
        }),
    );
    ctx.io.term.writeln(
        render(PANEL.shipHolds, {
            free: padL(msg.holdsAvailable),
            total: padL(msg.cargoLimit),
            max: padL(msg.maxHolds),
        }),
    );
    ctx.io.term.writeln(
        render(PANEL.shipCargo, {
            fuel: msg.cargoFuel,
            organics: msg.cargoOrganics,
            equipment: msg.cargoEquipment,
            colonists: msg.cargoColonists,
        }),
    );
    if (ctx.catalogs.hardware && ctx.catalogs.hardware.length > 0) {
        for (const item of ctx.catalogs.hardware) {
            const max = msg.hardwareMax[item.name];
            if (max === undefined || max === 0) continue;
            const qty = msg.hardware[item.name] ?? 0;
            if (item.kind === 'toggle') {
                ctx.io.term.writeln(
                    render(
                        qty > 0 ? PANEL.shipHardwareRowToggleOn : PANEL.shipHardwareRowToggleOff,
                        { label: item.label.padEnd(18) },
                    ),
                );
            } else {
                ctx.io.term.writeln(
                    render(PANEL.shipHardwareRowStackable, {
                        label: item.label.padEnd(18),
                        qty,
                        max,
                    }),
                );
            }
        }
    }
    ctx.io.term.writeln(
        render(PANEL.shipCreditsTurns, {
            credits: fmt(msg.credits),
            turns: msg.turns,
        }),
    );
    ctx.io.term.writeln(render(PANEL.shipTurnsPerWarp, { turns: msg.turnsPerWarp }));
};

function applyBuyShipResult(
    ctx: ShipExchangeContext,
    msg: Parameters<ReplyHandler<'BuyShipTradein'>>[1] | Parameters<ReplyHandler<'BuyShipNew'>>[1],
): void {
    ctx.ship.currentShipTypeName = msg.shipTypeName;
    ctx.ship.currentColoredShipName = msg.coloredShipName;
    const tpl =
        msg.type === Commands.BuyShipTradein.reply.name
            ? TRANSACTION.shipExchanged
            : TRANSACTION.shipPurchased;
    ctx.io.term.writeln(render(tpl, { name: msg.coloredShipName ?? msg.shipTypeName }));
    ctx.io.term.writeln(render(TRANSACTION.shipCreditsLine, { credits: fmt(msg.credits) }));
    if (ctx.starbase.class0ShipState) {
        const cfg = ctx.catalogs.ships?.find((s) => s.name === msg.shipTypeName);
        ctx.starbase.class0ShipState = {
            shipTypeName: msg.shipTypeName,
            credits: msg.credits,
            drones: 0,
            maxDrones: msg.maxDrones,
            shields: 0,
            maxShields: msg.maxShields,
            holds: msg.cargoLimit,
            maxHolds: cfg?.maxHolds ?? msg.cargoLimit,
        };
    }
}

export const buyShipTradein: ReplyHandler<'BuyShipTradein', ShipExchangeContext> =
    applyBuyShipResult;
export const buyShipNew: ReplyHandler<'BuyShipNew', ShipExchangeContext> = applyBuyShipResult;

export const changeShipOwnership: ReplyHandler<'ChangeShipOwnership'> = (ctx, msg) => {
    ctx.io.term.writeln(
        render(
            msg.ownership === 'clan'
                ? COMPUTER.ownershipResultClan
                : COMPUTER.ownershipResultPersonal,
        ),
    );
};
