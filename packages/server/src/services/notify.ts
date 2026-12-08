import { Events } from '@twnr/shared';
import type { ServerEnvelope, TurnReason } from '@twnr/shared';
import { sendEnvelope } from '../state/messaging.js';
import { insertMemo, insertSystemMemo } from '../db/queries/message.js';

export type NotifySender =
    { kind: 'player'; playerId: number; displayName: string } | { kind: 'system'; label: string };

export function notifyTurnChange(playerId: number, turnsDelta: number, reason: TurnReason): void {
    if (turnsDelta === 0) return;
    if (reason === 'warping') return;
    void sendEnvelope(playerId, {
        type: Events.TurnsAdjusted.name,
        delta: turnsDelta,
        reason,
    });
}

/** Records the typed event as mail for the recipient and, when online, pushes it live. */
export async function notifyAndMail(opts: {
    recipientId: number;
    sender: NotifySender;
    kind: string;
    clanId?: number | null;
    event: ServerEnvelope;
}): Promise<void> {
    const { recipientId, sender, kind, clanId = null, event } = opts;
    if (sender.kind === 'player') {
        await insertMemo(recipientId, sender.playerId, clanId, kind, null, event);
    } else {
        await insertSystemMemo(recipientId, sender.label, kind, null, event);
    }
    await sendEnvelope(recipientId, event);
}
