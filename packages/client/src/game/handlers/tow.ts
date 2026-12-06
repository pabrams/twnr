import { render } from '../renderer.js';
import { TOW } from '../messages/index.js';
import type { EventHandler } from './index.js';

export const towReleased: EventHandler<'TowReleased'> = (ctx, msg) => {
    ctx.io.term.writeln(render(TOW.towReleasedAlert, { name: msg.towedName }));
};

export const towAttached: EventHandler<'TowAttached'> = (ctx, msg) => {
    ctx.io.term.writeln(render(TOW.towAttachedAlert, { name: msg.towingName }));
};
