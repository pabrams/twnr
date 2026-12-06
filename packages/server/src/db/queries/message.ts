import { pool } from '../index.js';
import type { Queryable } from '../types.js';

export type MessageRow = {
    id: number;
    sender_player_id: number | null;
    sender_name: string | null;
    clan_id: number | null;
    kind: string;
    body: string | null;
    payload: object | null;
    created_at: Date;
};

export async function insertMemo(
    recipientPlayerId: number,
    senderPlayerId: number | null,
    clanId: number | null,
    kind: string,
    body: string | null,
    payload: object | null = null,
    db: Queryable = pool,
): Promise<void> {
    await db.query(
        `INSERT INTO messages (recipient_player_id, sender_player_id, clan_id, kind, body, payload)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [recipientPlayerId, senderPlayerId, clanId, kind, body, payload],
    );
}

export async function insertSystemMemo(
    recipientPlayerId: number,
    senderLabel: string,
    kind: string,
    body: string | null,
    payload: object | null = null,
    db: Queryable = pool,
): Promise<void> {
    await db.query(
        `INSERT INTO messages (recipient_player_id, sender_label, kind, body, payload)
         VALUES ($1, $2, $3, $4, $5)`,
        [recipientPlayerId, senderLabel, kind, body, payload],
    );
}

export async function getAllMailForPlayer(
    recipientPlayerId: number,
    db: Queryable = pool,
): Promise<MessageRow[]> {
    const res = await db.query<MessageRow>(
        `SELECT m.id, m.sender_player_id, m.clan_id, m.kind, m.body, m.payload, m.created_at,
                COALESCE(m.sender_label, p.name) AS sender_name
         FROM messages m
         LEFT JOIN players p ON p.id = m.sender_player_id
         WHERE m.recipient_player_id = $1
         ORDER BY m.id ASC`,
        [recipientPlayerId],
    );
    return res.rows;
}

export async function getNewMailCount(
    recipientPlayerId: number,
    db: Queryable = pool,
): Promise<number> {
    const res = await db.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM messages m
         JOIN players p ON p.id = m.recipient_player_id
         WHERE m.recipient_player_id = $1
           AND (p.last_logout_at IS NULL OR m.created_at > p.last_logout_at)`,
        [recipientPlayerId],
    );
    return res.rows[0]?.count ?? 0;
}

export async function deleteAllMailForPlayer(
    recipientPlayerId: number,
    db: Queryable = pool,
): Promise<void> {
    await db.query('DELETE FROM messages WHERE recipient_player_id = $1', [recipientPlayerId]);
}
