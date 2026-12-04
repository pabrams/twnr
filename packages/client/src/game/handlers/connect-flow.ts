import { Commands, Menu, command } from '@twnr/shared';
import type { GameContext } from '../types.js';
import { render } from '../renderer.js';
import { EVENT, NEWS } from '../messages/index.js';
import { request } from '../routines/io.js';

type ConnectFlowCtx = Pick<GameContext, 'io' | 'input' | 'player' | 'world'>;

export async function runConnectFlow(ctx: ConnectFlowCtx): Promise<void> {
    ctx.io.term.writeln(render(NEWS.connectHint));
    await showMailHint(ctx);
    if (ctx.world.mode === Menu.DroneEncounter) {
        ctx.io.sendMsg(command(Commands.SectorDisplay, {}));
        return;
    }
    ctx.io.submitLineFromMap('');
}

async function showMailHint(ctx: ConnectFlowCtx): Promise<void> {
    const reply = await request(ctx, Commands.CheckMailSinceLastLogout, {});
    if (reply === null) return;
    const count = reply.memos.length;
    if (count === 0) {
        ctx.io.term.writeln(render(EVENT.mailConnectNone));
        return;
    }
    ctx.io.term.writeln(render(EVENT.mailConnectHint, { count, s: count === 1 ? '' : 's' }));
}
