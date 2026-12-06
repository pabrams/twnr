import { getAllMailForPlayer, deleteAllMailForPlayer } from '../db/queries/message.js';
import { type CommandResult, type HandlerSlice } from './command.js';

export async function serveReadMail(playerId: number): Promise<CommandResult<'ReadMail'>> {
    const rows = await getAllMailForPlayer(playerId);
    return {
        outcome: 'ok',
        memos: rows.map((m) => ({
            id: m.id,
            senderName: m.sender_name,
            kind: m.kind,
            body: m.body,
            payload: (m.payload as { type: string } | null) ?? null,
            createdAt: m.created_at.toISOString(),
        })),
    };
}

export async function serveDeleteAllMail(
    playerId: number,
): Promise<CommandResult<'DeleteAllMail'>> {
    await deleteAllMailForPlayer(playerId);
}

export const mailHandlers = {
    ReadMail: serveReadMail,
    DeleteAllMail: serveDeleteAllMail,
} satisfies HandlerSlice;
