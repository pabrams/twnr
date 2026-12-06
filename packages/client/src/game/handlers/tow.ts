import { render } from '../renderer.js';
import { TOW } from '../messages/index.js';
import type { EventHandler, ReplyHandler } from './index.js';

export const towReleased: EventHandler<'TowReleased'> = (ctx, msg) => {
    ctx.io.term.writeln(render(TOW.towReleasedAlert, { name: msg.towedName }));
};

export const towAttached: EventHandler<'TowAttached'> = (ctx, msg) => {
    ctx.io.term.writeln(render(TOW.towAttachedAlert, { name: msg.towingName }));
};

export const shipTowed: EventHandler<'ShipTowed'> = (ctx, msg) => {
    ctx.io.term.writeln(
        render(TOW.shipTowedAlert, {
            name: msg.byName,
            from: msg.fromSector,
            to: msg.toSector,
        }),
    );
};

export const shipTowReleased: EventHandler<'ShipTowReleased'> = (ctx, msg) => {
    ctx.io.term.writeln(render(TOW.shipTowReleasedAlert, { name: msg.byName, sector: msg.sector }));
};

export const towAttach: ReplyHandler<'TowAttach'> = (ctx, msg) => {
    ctx.io.term.writeln(render(TOW.towEngaged, { name: msg.targetName, tpw: msg.turnsPerWarp }));
};

/** The options outcome feeds the tow routine's ship-pick prompts; only results render here. */
export const towSpacecraft: ReplyHandler<'TowSpacecraft'> = (ctx, msg) => {
    if (msg.outcome === 'disengaged') {
        ctx.io.term.writeln(render(TOW.towDisengaged));
    } else if (msg.outcome === 'none') {
        ctx.io.term.writeln(render(TOW.towNoShips));
    }
};
