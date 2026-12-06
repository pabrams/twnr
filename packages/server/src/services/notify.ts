import { Events } from '@twnr/shared';
import type { ServerEnvelope } from '@twnr/shared';
import { sendEnvelope } from '../state/messaging.js';
import { insertMemo, insertSystemMemo } from '../db/queries/message.js';

export type NotifySender =
    { kind: 'player'; playerId: number; displayName: string } | { kind: 'system'; label: string };

export function notifyTurnChange(playerId: number, turnsDelta: number, reason: string): void {
    if (turnsDelta === 0) return;
    if (reason === 'warping') return;
    void sendEnvelope(playerId, {
        type: Events.TurnsAdjusted.name,
        delta: turnsDelta,
        reason,
    });
}

/** Records mail for the recipient and, when they are online, pushes the typed event. */
export async function notifyAndMail(opts: {
    recipientId: number;
    sender: NotifySender;
    kind: string;
    body: string;
    clanId?: number | null;
    event: ServerEnvelope;
}): Promise<void> {
    const { recipientId, sender, kind, body, clanId = null, event } = opts;
    if (sender.kind === 'player') {
        await insertMemo(recipientId, sender.playerId, clanId, kind, body);
    } else {
        await insertSystemMemo(recipientId, sender.label, kind, body);
    }
    await sendEnvelope(recipientId, event);
}
