import type { GameContext } from '../types.js';
import { render } from '../renderer.js';
import { CLAN } from '../messages/index.js';
import type { EventHandler, ReplyHandler } from './index.js';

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

type ClanMembershipContext = Pick<GameContext, 'io' | 'player'>;

export const clanMembershipChanged: EventHandler<'ClanMembershipChanged', ClanMembershipContext> = (
    ctx,
    msg,
) => {
    ctx.player.clanId = msg.clanId;
    if (msg.reason === 'dropped' && msg.clanName !== undefined && msg.byName !== undefined) {
        ctx.io.term.writeln(render(CLAN.droppedFromClan, { clan: msg.clanName, name: msg.byName }));
    }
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

type ClanSelfContext = Pick<GameContext, 'io' | 'player'>;

export const clanCreate: ReplyHandler<'ClanCreate', ClanSelfContext> = (ctx, msg) => {
    ctx.player.clanId = msg.clanId;
    ctx.io.term.writeln(render(CLAN.createSuccess, { number: msg.clanNumber, name: msg.name }));
};

export const clanJoin: ReplyHandler<'ClanJoin', ClanSelfContext> = (ctx, msg) => {
    ctx.player.clanId = msg.clanId;
    ctx.io.term.writeln(render(CLAN.joinSuccess, { number: msg.clanNumber, name: msg.name }));
};

export const clanLeave: ReplyHandler<'ClanLeave', ClanSelfContext> = (ctx, msg) => {
    ctx.player.clanId = null;
    if (msg.outcome === 'dissolved') {
        ctx.io.term.writeln(
            render(CLAN.leaveDissolved, {
                personal: msg.convertedToPersonal,
                rogue: msg.convertedToRogue,
            }),
        );
        return;
    }
    ctx.io.term.writeln(render(CLAN.leaveLeft));
};

export const clanDropMember: ReplyHandler<'ClanDropMember', ClanContext> = (ctx, msg) => {
    ctx.io.term.writeln(render(CLAN.dropSuccess, { name: msg.droppedName }));
};

export const clanSetPassword: ReplyHandler<'ClanSetPassword', ClanContext> = (ctx) => {
    ctx.io.term.writeln(render(CLAN.setPasswordSuccess));
};

export const clanMemo: ReplyHandler<'ClanMemo', ClanContext> = (ctx, msg) => {
    ctx.io.term.writeln(render(CLAN.memoSent, { count: msg.recipientCount }));
};

export const clanTransfer: ReplyHandler<'ClanTransfer', ClanContext> = (ctx, msg) => {
    const label =
        msg.kind === 'mines'
            ? msg.mineType === 'seeker'
                ? 'Limpet mines'
                : 'Proximity mines'
            : msg.kind;
    ctx.io.term.writeln(
        render(CLAN.transferSuccess, {
            delivered: msg.delivered,
            kind: label,
            target: msg.targetName,
        }),
    );
    if (msg.delivered < msg.quantity) {
        ctx.io.term.writeln(
            render(CLAN.transferDiscarded, {
                discarded: msg.quantity - msg.delivered,
                kind: label,
            }),
        );
    }
};
