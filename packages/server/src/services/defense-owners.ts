import { WebSocket } from 'ws';
import type { ServerEnvelope } from '@twnr/shared';
import { onlinePlayers } from '../state/players.js';
import { sendEnvelope } from '../state/messaging.js';
import { insertSystemMemo } from '../db/queries/message.js';
import { getClanMembers } from '../db/queries/clan.js';

/**
 * Tells a defense's owner what happened to their drones or mines: a live event
 * for anyone online plus a mail memo for everyone, addressed to the owning
 * player or to every clan member except the intruder. Returns the recipients.
 */
export async function notifyDefenseOwners(opts: {
    ownerPlayerId: number | null;
    ownerClanId: number | null;
    excludePlayerId?: number;
    event: ServerEnvelope;
    mailSubject: string;
    mails: { kind: string; body: string }[];
}): Promise<number[]> {
    const recipients: number[] = [];
    if (opts.ownerPlayerId !== null) {
        if (opts.ownerPlayerId !== opts.excludePlayerId) recipients.push(opts.ownerPlayerId);
    } else if (opts.ownerClanId !== null) {
        const members = await getClanMembers(opts.ownerClanId);
        for (const m of members) {
            if (m.id !== opts.excludePlayerId) recipients.push(m.id);
        }
    }
    for (const id of recipients) {
        const p = onlinePlayers[id];
        if (p && p.ws.readyState === WebSocket.OPEN) {
            sendEnvelope(id, opts.event);
        }
        for (const mail of opts.mails) {
            await insertSystemMemo(id, opts.mailSubject, mail.kind, mail.body);
        }
    }
    return recipients;
}
