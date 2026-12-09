import type { ClientEnvelope } from '@twnr/shared';
import { pool } from '../index.js';
import type { Queryable } from '../types.js';

export async function adjustReputationAndExperience(
    playerId: number,
    reputationDelta: number,
    experienceDelta: number,
    db: Queryable = pool,
): Promise<void> {
    await db.query(
        'UPDATE players SET reputation = reputation + $2, experience = experience + $3 WHERE id = $1',
        [playerId, reputationDelta, experienceDelta],
    );
}

export async function getPlayerReputationForUpdate(
    playerId: number,
    db: Queryable = pool,
): Promise<number> {
    const res = await db.query<{ reputation: number }>(
        'SELECT reputation FROM players WHERE id = $1 FOR UPDATE',
        [playerId],
    );
    return res.rows[0]?.reputation ?? 0;
}

export async function getPlayerRepExpForUpdate(
    playerId: number,
    db: Queryable = pool,
): Promise<{ reputation: number; experience: number }> {
    const res = await db.query<{ reputation: number; experience: number }>(
        'SELECT reputation, experience FROM players WHERE id = $1 FOR UPDATE',
        [playerId],
    );
    return res.rows[0] ?? { reputation: 0, experience: 0 };
}

export async function markFirstColosJettisonOfDay(
    playerId: number,
    db: Queryable = pool,
): Promise<boolean> {
    const res = await db.query(
        `UPDATE players SET last_colos_jettison_at = NOW()
         WHERE id = $1
           AND (last_colos_jettison_at IS NULL
                OR last_colos_jettison_at::date < (NOW() AT TIME ZONE 'UTC')::date)`,
        [playerId],
    );
    return (res.rowCount ?? 0) > 0;
}

export async function getPlayerShipId(
    playerId: number,
    db: Queryable = pool,
): Promise<number | null> {
    const res = await db.query<{ ship_id: number | null }>(
        'SELECT ship_id FROM players WHERE id = $1',
        [playerId],
    );
    return res.rows[0]?.ship_id ?? null;
}

export async function getOnPlanetId(
    playerId: number,
    db: Queryable = pool,
): Promise<number | null> {
    const res = await db.query<{ on_planet_id: number | null }>(
        'SELECT on_planet_id FROM players WHERE id = $1',
        [playerId],
    );
    return res.rows[0]?.on_planet_id ?? null;
}

export async function getCurrentSector(
    playerId: number,
    db: Queryable = pool,
): Promise<number | undefined> {
    const res = await db.query<{ sector_number: number }>(
        'SELECT s.sector_number FROM players p JOIN sectors s ON p.current_sector_id = s.id WHERE p.id = $1',
        [playerId],
    );
    return res.rows[0]?.sector_number;
}

export type SectorPlayerRow = {
    id: number;
    name: string;
    docked: boolean;
    on_planet_id: number | null;
    clan_number: number | null;
    ship_name: string | null;
    ship_type_name: string | null;
    ship_display_name: string | null;
    ship_drones: number;
};

export async function listPlayersInSector(
    sectorNumber: number,
    universeId: number,
    excludePlayerId: number,
    db: Queryable = pool,
): Promise<SectorPlayerRow[]> {
    const res = await db.query<SectorPlayerRow>(
        `SELECT p.id, p.name, p.docked, p.on_planet_id,
                c.universe_clan_number AS clan_number,
                sh.name AS ship_name,
                st.slug AS ship_type_name,
                st.display_name AS ship_display_name,
                COALESCE(sh.drones, 0) AS ship_drones
         FROM players p
         JOIN sectors s ON p.current_sector_id = s.id
         LEFT JOIN clans c ON p.clan_id = c.id
         LEFT JOIN ships sh ON p.ship_id = sh.id
         LEFT JOIN universe_ship_types st ON st.universe_id = sh.universe_id AND st.slug = sh.ship_type_slug
         WHERE s.sector_number = $1 AND p.universe_id = $2 AND p.id != $3`,
        [sectorNumber, universeId, excludePlayerId],
    );
    return res.rows;
}

export type AttackTargetRow = {
    name: string;
    universe_id: number;
    sector_number: number;
    docked: boolean;
    on_planet_id: number | null;
};

export async function getAttackTargetInfo(
    playerId: number,
    db: Queryable = pool,
): Promise<AttackTargetRow | undefined> {
    const res = await db.query<AttackTargetRow>(
        `SELECT p.name, p.universe_id, s.sector_number, p.docked, p.on_planet_id
         FROM players p
         JOIN sectors s ON p.current_sector_id = s.id
         WHERE p.id = $1`,
        [playerId],
    );
    return res.rows[0];
}

export async function getCreditsForUpdate(
    playerId: number,
    db: Queryable = pool,
): Promise<number | undefined> {
    const res = await db.query<{ credits: number }>(
        'SELECT credits FROM players WHERE id = $1 FOR UPDATE',
        [playerId],
    );
    return res.rows[0]?.credits;
}

export async function setDocked(playerId: number, docked: boolean): Promise<void> {
    await pool.query('UPDATE players SET docked = $1 WHERE id = $2', [docked, playerId]);
}

export async function setOnPlanet(
    playerId: number,
    planetId: number | null,
    db: Queryable = pool,
): Promise<void> {
    await db.query('UPDATE players SET on_planet_id = $1 WHERE id = $2', [planetId, playerId]);
}

export async function deductCredits(
    playerId: number,
    amount: number,
    db: Queryable = pool,
): Promise<void> {
    await db.query('UPDATE players SET credits = credits - $1 WHERE id = $2', [amount, playerId]);
}

export async function addCredits(
    playerId: number,
    amount: number,
    db: Queryable = pool,
): Promise<void> {
    await db.query('UPDATE players SET credits = credits + $1 WHERE id = $2', [amount, playerId]);
}

export async function moveToSector(
    playerId: number,
    sectorId: number,
    db: Queryable = pool,
): Promise<void> {
    await db.query(
        'UPDATE players SET previous_sector_id = current_sector_id, current_sector_id = $1 WHERE id = $2',
        [sectorId, playerId],
    );
}

export async function getPreviousSectorNumber(
    playerId: number,
    db: Queryable = pool,
): Promise<number | null> {
    const res = await db.query<{ sector_number: number }>(
        `SELECT s.sector_number FROM players p
         JOIN sectors s ON p.previous_sector_id = s.id
         WHERE p.id = $1`,
        [playerId],
    );
    return res.rows[0]?.sector_number ?? null;
}

export async function markSectorVisited(
    playerId: number,
    sectorId: number,
    db: Queryable = pool,
): Promise<void> {
    await db.query(
        'INSERT INTO player_visited_sectors (player_id, sector_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [playerId, sectorId],
    );
}

export type PlayerConnectRow = {
    id: number;
    name: string;
    current_sector_id: number | null;
    ship_id: number | null;
    sector_number: number | null;
    ship_type_slug: string | null;
    ship_name: string | null;
    ship_display_name: string | null;
    clan_id: number | null;
    in_drone_encounter: boolean;
    jump_prompt: boolean;
};

export async function getPlayerConnectInfo(
    userId: number,
    universeId: number,
    db: Queryable = pool,
): Promise<PlayerConnectRow | undefined> {
    const res = await db.query<PlayerConnectRow>(
        `SELECT p.id, p.name, p.current_sector_id, p.ship_id, s.sector_number,
                st.slug AS ship_type_slug, st.display_name AS ship_display_name,
                sh.name AS ship_name,
                p.clan_id, p.in_drone_encounter, p.jump_prompt
         FROM players p
         LEFT JOIN sectors s ON p.current_sector_id = s.id
         LEFT JOIN ships sh ON p.ship_id = sh.id
         LEFT JOIN universe_ship_types st ON st.universe_id = sh.universe_id AND st.slug = sh.ship_type_slug
         WHERE p.user_id = $1 AND p.universe_id = $2`,
        [userId, universeId],
    );
    return res.rows[0];
}

export async function listPlayersOnPlanet(
    planetId: number,
    db: Queryable = pool,
): Promise<{ id: number; name: string }[]> {
    const res = await db.query<{ id: number; name: string }>(
        'SELECT id, name FROM players WHERE on_planet_id = $1',
        [planetId],
    );
    return res.rows;
}

export async function filterPlayersNotOnPlanet(
    playerIds: number[],
    db: Queryable = pool,
): Promise<number[]> {
    if (playerIds.length === 0) return [];
    const res = await db.query<{ id: number }>(
        'SELECT id FROM players WHERE id = ANY($1) AND on_planet_id IS NULL',
        [playerIds],
    );
    return res.rows.map((r) => r.id);
}

export async function markPlayerLoggedIn(playerId: number, db: Queryable = pool): Promise<void> {
    await db.query('UPDATE players SET docked = FALSE, last_login_at = NOW() WHERE id = $1', [
        playerId,
    ]);
}

export async function insertPlayer(
    name: string,
    userId: number,
    universeId: number,
    currentSectorId: number,
    startingCredits: number,
    startingTurns: number,
    isBot = false,
    db: Queryable = pool,
): Promise<number> {
    const res = await db.query<{ id: number }>(
        `INSERT INTO players (name, user_id, universe_id, current_sector_id, credits, turns, last_turns_granted_at, is_bot)
         VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7) RETURNING id`,
        [name, userId, universeId, currentSectorId, startingCredits, startingTurns, isBot],
    );
    return res.rows[0].id;
}

export type BotPlayerRow = {
    id: number;
    name: string;
    user_id: number;
    token_version: number;
};

export async function listBotPlayers(
    universeId: number,
    db: Queryable = pool,
): Promise<BotPlayerRow[]> {
    const res = await db.query<BotPlayerRow>(
        `SELECT p.id, p.name, p.user_id, u.token_version
         FROM players p JOIN users u ON u.id = p.user_id
         WHERE p.universe_id = $1 AND p.is_bot
         ORDER BY p.id`,
        [universeId],
    );
    return res.rows;
}

export async function setPlayerShipId(
    playerId: number,
    shipId: number,
    db: Queryable = pool,
): Promise<void> {
    await db.query('UPDATE players SET ship_id = $1 WHERE id = $2', [shipId, playerId]);
}

export type UniversePlayerRosterRow = {
    name: string;
    ship_type_name: string | null;
    ship_display_name: string | null;
    clan_number: number | null;
    clan_name: string | null;
    reputation: number;
    experience: number;
};
export async function listPlayersInUniverse(
    universeId: number,
    db: Queryable = pool,
): Promise<UniversePlayerRosterRow[]> {
    const res = await db.query<UniversePlayerRosterRow>(
        `SELECT p.name,
                st.slug AS ship_type_name, st.display_name AS ship_display_name,
                c.universe_clan_number AS clan_number,
                c.name AS clan_name,
                p.reputation, p.experience
         FROM players p
         LEFT JOIN ships s ON p.ship_id = s.id
         LEFT JOIN universe_ship_types st ON st.universe_id = s.universe_id AND st.slug = s.ship_type_slug
         LEFT JOIN clans c ON c.id = p.clan_id
         WHERE p.universe_id = $1
         ORDER BY p.experience DESC, p.name`,
        [universeId],
    );
    return res.rows;
}

export async function countPlayersInUniverse(
    universeId: number,
    db: Queryable = pool,
): Promise<number> {
    const res = await db.query<{ count: number }>(
        'SELECT COUNT(*)::int FROM players WHERE universe_id = $1',
        [universeId],
    );
    return res.rows[0]?.count ?? 0;
}

export async function listPlayerIdsInUniverse(
    universeId: number,
    db: Queryable = pool,
): Promise<number[]> {
    const res = await db.query<{ id: number }>('SELECT id FROM players WHERE universe_id = $1', [
        universeId,
    ]);
    return res.rows.map((r) => r.id);
}

export async function deleteVisitedSectorsForPlayers(
    playerIds: number[],
    db: Queryable = pool,
): Promise<void> {
    if (playerIds.length === 0) return;
    await db.query('DELETE FROM player_visited_sectors WHERE player_id = ANY($1::int[])', [
        playerIds,
    ]);
}

export async function clearShipIdsForPlayers(
    playerIds: number[],
    db: Queryable = pool,
): Promise<void> {
    if (playerIds.length === 0) return;
    await db.query('UPDATE players SET ship_id = NULL WHERE id = ANY($1::int[])', [playerIds]);
}

export async function deleteShipsByOwners(
    playerIds: number[],
    db: Queryable = pool,
): Promise<void> {
    if (playerIds.length === 0) return;
    await db.query('DELETE FROM ships WHERE owner_player_id = ANY($1::int[])', [playerIds]);
}

export async function deletePlayersInUniverse(
    universeId: number,
    db: Queryable = pool,
): Promise<void> {
    await db.query('DELETE FROM players WHERE universe_id = $1', [universeId]);
}

export async function deletePlayerById(playerId: number, db: Queryable = pool): Promise<void> {
    await db.query('DELETE FROM players WHERE id = $1', [playerId]);
}

export async function clearPlayerShip(playerId: number, db: Queryable = pool): Promise<void> {
    await db.query('UPDATE players SET ship_id = NULL WHERE id = $1', [playerId]);
}

/** ship_id deliberately stays NULL — the new ship is created later, when the player names it. */
export async function applyRespawnReset(
    playerId: number,
    startSectorId: number,
    startingCredits: number,
    db: Queryable = pool,
): Promise<void> {
    await db.query(
        `UPDATE players SET ship_destroyed_date = NULL, current_sector_id = $2, credits = $3
         WHERE id = $1`,
        [playerId, startSectorId, startingCredits],
    );
}

export async function findPlayersByNamePrefix(
    universeId: number,
    prefix: string,
    db: Queryable = pool,
): Promise<{ id: number; name: string }[]> {
    const res = await db.query<{ id: number; name: string }>(
        `SELECT id, name FROM players
         WHERE universe_id = $1 AND LOWER(name) LIKE LOWER($2) || '%'
         ORDER BY name ASC
         LIMIT 10`,
        [universeId, prefix],
    );
    return res.rows;
}

export async function countAllPlayers(db: Queryable = pool): Promise<number> {
    const res = await db.query<{ count: number }>('SELECT COUNT(*)::int FROM players');
    return res.rows[0]?.count ?? 0;
}

export async function markPlayerLoggedOut(playerId: number, db: Queryable = pool): Promise<void> {
    await db.query('UPDATE players SET last_logout_at = NOW() WHERE id = $1', [playerId]);
}

const REDACTED_COMMAND_FIELDS = ['password', 'newPassword'];

/** A parsed command, or whatever the client sent when the schema rejected it (always given a `type`). */
export type LoggedCommand = ClientEnvelope | ({ type: string } & Record<string, unknown>);

function redactCommand(command: LoggedCommand): Record<string, unknown> {
    const payload: Record<string, unknown> = { ...command };
    for (const field of REDACTED_COMMAND_FIELDS) {
        if (field in payload) payload[field] = '[redacted]';
    }
    return payload;
}

export async function logPlayerCommand(
    playerId: number,
    universeId: number,
    command: LoggedCommand,
    outcome: string,
    error: string | null = null,
    db: Queryable = pool,
): Promise<void> {
    await db.query(
        `INSERT INTO command_log (player_id, universe_id, command_type, payload, outcome, error)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
            playerId,
            universeId,
            command.type,
            JSON.stringify(redactCommand(command)),
            outcome,
            error,
        ],
    );
}

export async function getVisitedSectorNumbers(
    playerId: number,
    db: Queryable = pool,
): Promise<number[]> {
    const res = await db.query<{ sector_number: number }>(
        `SELECT s.sector_number FROM player_visited_sectors vs
         JOIN sectors s ON vs.sector_id = s.id
         WHERE vs.player_id = $1`,
        [playerId],
    );
    return res.rows.map((r) => r.sector_number);
}

export async function getPlayerName(
    playerId: number,
    db: Queryable = pool,
): Promise<string | undefined> {
    const res = await db.query<{ name: string }>('SELECT name FROM players WHERE id = $1', [
        playerId,
    ]);
    return res.rows[0]?.name;
}

export async function getPlayerExperience(playerId: number, db: Queryable = pool): Promise<number> {
    const res = await db.query<{ experience: number }>(
        'SELECT experience FROM players WHERE id = $1',
        [playerId],
    );
    return res.rows[0]?.experience ?? 0;
}

export async function getPlayerCredits(playerId: number, db: Queryable = pool): Promise<number> {
    const res = await db.query<{ credits: number }>('SELECT credits FROM players WHERE id = $1', [
        playerId,
    ]);
    return res.rows[0]?.credits ?? 0;
}

export async function getCreditsAndClanForUpdate(
    playerId: number,
    db: Queryable = pool,
): Promise<{ credits: number; clan_id: number | null } | undefined> {
    const res = await db.query<{ credits: number; clan_id: number | null }>(
        'SELECT credits, clan_id FROM players WHERE id = $1 FOR UPDATE',
        [playerId],
    );
    return res.rows[0];
}

export async function getPlayerCreditsAndUniverse(
    playerId: number,
    db: Queryable = pool,
): Promise<{ credits: number; universe_id: number } | undefined> {
    const res = await db.query<{ credits: number; universe_id: number }>(
        'SELECT credits, universe_id FROM players WHERE id = $1',
        [playerId],
    );
    return res.rows[0];
}

export type StatsSnapshotRow = {
    trader_name: string;
    sector_number: number | null;
    turns: number;
    credits: number;
    reputation: number;
    experience: number;
    ship_type_slug: string;
    ship_type_display_name: string | null;
    max_drone_attack: number;
    drones: number;
    shields: number;
    holds: number;
    fuel: number;
    organics: number;
    equipment: number;
    colonists: number;
};

export async function getStatsSnapshotRow(
    playerId: number,
    db: Queryable = pool,
): Promise<StatsSnapshotRow | undefined> {
    const res = await db.query<StatsSnapshotRow>(
        `SELECT p.name AS trader_name, sec.sector_number,
                p.turns, p.credits, p.reputation, p.experience,
                s.ship_type_slug,
                st.display_name AS ship_type_display_name,
                st.max_drone_attack,
                s.drones, s.shields, s.holds,
                s.fuel, s.organics, s.equipment, s.colonists
         FROM players p
         LEFT JOIN sectors sec ON sec.id = p.current_sector_id
         LEFT JOIN ships s ON s.id = p.ship_id
         LEFT JOIN universe_ship_types st
           ON st.universe_id = s.universe_id AND st.slug = s.ship_type_slug
         WHERE p.id = $1`,
        [playerId],
    );
    return res.rows[0];
}

export type RespawnInfoRow = {
    ship_destroyed_date: Date | null;
    universe_id: number;
    respawn_delay_seconds: number | null;
    starting_credits: number | null;
};

export async function getRespawnInfo(
    playerId: number,
    db: Queryable = pool,
): Promise<RespawnInfoRow | undefined> {
    const res = await db.query<RespawnInfoRow>(
        `SELECT p.ship_destroyed_date, p.universe_id, us.respawn_delay_seconds,
                us.starting_credits
         FROM players p
         LEFT JOIN universe_settings us ON us.universe_id = p.universe_id
         WHERE p.id = $1`,
        [playerId],
    );
    return res.rows[0];
}

export async function setJumpPreference(
    playerId: number,
    enabled: boolean,
    db: Queryable = pool,
): Promise<void> {
    await db.query('UPDATE players SET jump_prompt = $2 WHERE id = $1', [playerId, enabled]);
}
