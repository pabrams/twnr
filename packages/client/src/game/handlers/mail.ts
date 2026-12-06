import type { GameContext } from '../types.js';
import { render } from '../renderer.js';
import { MAIL } from '../messages/index.js';
import { renderMailEntries } from '../display-mail.js';
import type { EventHandler, ReplyHandler } from './index.js';

type MailContext = Pick<GameContext, 'io' | 'input'>;

export const clanMemoReceived: EventHandler<'ClanMemoReceived', MailContext> = (ctx, msg) => {
    ctx.io.term.writeln(render(MAIL.clanMemoNotification, { name: msg.senderName }));
};

export const hailReceived: EventHandler<'HailReceived', MailContext> = (ctx, msg) => {
    ctx.io.term.writeln(render(MAIL.hailIncomingHeader, { name: msg.senderName }));
    for (const line of msg.body.split(/\r?\n/)) {
        ctx.io.term.writeln(render(MAIL.hailIncomingBody, { line }));
    }
};

export const mailReceived: EventHandler<'MailReceived', MailContext> = (ctx, msg) => {
    renderMailEntries(ctx, msg.memos);
};

export const hailSend: ReplyHandler<'HailSend', MailContext> = (ctx, msg) => {
    ctx.io.term.writeln(
        render(msg.outcome === 'delivered' ? MAIL.hailTerminated : MAIL.hailQueued),
    );
};
