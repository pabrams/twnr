import type { GameContext } from '../types.js';
import { render } from '../renderer.js';
import { CLAN } from '../messages/index.js';
import type { EventHandler } from './index.js';

type ClanContext = Pick<GameContext, 'io'>;

export const memoDelivery: EventHandler<'MailReceived', ClanContext> = (ctx, msg) => {
    if (msg.memos.length === 0) return;
    ctx.io.term.writeln(render(CLAN.incomingMemoHeader));
    for (const m of msg.memos) {
        ctx.io.term.writeln(
            render(CLAN.incomingMemoLine, {
                from: m.senderName ?? 'System',
                body: m.body,
            }),
        );
    }
};

type ClanMembershipContext = Pick<GameContext, 'player'>;

export const clanMembershipChanged: EventHandler<'ClanMembershipChanged', ClanMembershipContext> = (
    ctx,
    msg,
) => {
    ctx.player.clanId = msg.clanId;
};

export const clanTransferReceived: EventHandler<'ClanTransferReceived', ClanContext> = (
    ctx,
    msg,
) => {
    const label =
        msg.kind === 'mines'
            ? msg.mineType === 'seeker'
                ? 'Limpet mines'
                : 'Proximity mines'
            : msg.kind;
    let line = render(CLAN.transferReceived, {
        delivered: msg.delivered,
        label,
        name: msg.fromName,
    });
    if (msg.kind !== 'credits' && msg.delivered < msg.quantity) {
        line += render(CLAN.transferReceivedDiscarded, { discarded: msg.quantity - msg.delivered });
    }
    ctx.io.term.writeln(line);
};
