import { onlinePlayers } from '../state/players.js';
import { pool } from '../db/index.js';

// A drone encounter is session state, not a property of the sector: it starts
// when a warp lands the player in front of hostile drones (the client opens the
// encounter menu on that reply) and ends when they win, retreat or surrender.
// Drones deployed around a player who is already in the sector do not trap them.
// The flag is mirrored to players.in_drone_encounter so it survives a disconnect.

export function isInEncounter(playerId: number): boolean {
    return onlinePlayers[playerId]?.inEncounter === true;
}

export async function enterEncounter(playerId: number): Promise<void> {
    const player = onlinePlayers[playerId];
    if (player) player.inEncounter = true;
    await pool.query('UPDATE players SET in_drone_encounter = TRUE WHERE id = $1', [playerId]);
}

export async function leaveEncounter(playerId: number): Promise<void> {
    const player = onlinePlayers[playerId];
    if (player) player.inEncounter = false;
    await pool.query('UPDATE players SET in_drone_encounter = FALSE WHERE id = $1', [playerId]);
}
