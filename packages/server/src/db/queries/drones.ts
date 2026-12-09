import { pool } from '../index.js';
import type { DroneType } from '@twnr/shared';
import type { Queryable, DeployedDroneRow } from '../types.js';

export async function getDeployedDronesByOwner(
    playerId: number,
    db: Queryable = pool,
): Promise<DeployedDroneRow[]> {
    const res = await db.query<DeployedDroneRow>(
        `SELECT s.sector_number as sector_id, sf.quantity,
                sf.owner_player_id, sf.owner_clan_id,
                p.name AS owner_player_name,
                c.name AS owner_clan_name,
                c.universe_clan_number AS owner_clan_number
         FROM sector_drones sf
         JOIN sectors s ON sf.sector_id = s.id
         LEFT JOIN players p ON p.id = sf.owner_player_id
         LEFT JOIN clans c ON c.id = sf.owner_clan_id
         WHERE sf.quantity > 0
           AND (sf.owner_player_id = $1
                OR sf.owner_clan_id = (SELECT clan_id FROM players WHERE id = $1))`,
        [playerId],
    );
    return res.rows;
}

export async function getDeployedDronesByOwnerBySector(
    sectorNumber: number,
    playerId: number,
    db: Queryable = pool,
): Promise<number> {
    const res = await db.query<{ quantity: number }>(
        `SELECT COALESCE(SUM(sf.quantity), 0)::int AS quantity FROM sector_drones sf
         JOIN sectors s ON sf.sector_id = s.id
         WHERE s.sector_number = $1
           AND s.universe_id = (SELECT universe_id FROM players WHERE id = $2)
           AND sf.quantity > 0
           AND (
               sf.owner_player_id = $2
               OR sf.owner_clan_id = (SELECT clan_id FROM players WHERE id = $2)
           )`,
        [sectorNumber, playerId],
    );
    return res.rows[0]?.quantity ?? 0;
}

export async function getSectorDronesRowForUpdate(
    sectorDbId: number,
    db: Queryable = pool,
): Promise<
    | {
          quantity: number;
          owner_player_id: number | null;
          owner_clan_id: number | null;
          drone_type: DroneType;
      }
    | undefined
> {
    const res = await db.query<{
        quantity: number;
        owner_player_id: number | null;
        owner_clan_id: number | null;
        drone_type: DroneType;
    }>(
        'SELECT quantity, owner_player_id, owner_clan_id, drone_type FROM sector_drones WHERE sector_id = $1 FOR UPDATE',
        [sectorDbId],
    );
    return res.rows[0];
}

export async function setSectorDroneQuantity(
    sectorDbId: number,
    quantity: number,
    db: Queryable = pool,
): Promise<void> {
    await db.query('UPDATE sector_drones SET quantity = $1 WHERE sector_id = $2', [
        quantity,
        sectorDbId,
    ]);
}

export async function setSectorDroneQuantityAndType(
    sectorDbId: number,
    quantity: number,
    droneType: DroneType,
    db: Queryable = pool,
): Promise<void> {
    await db.query('UPDATE sector_drones SET quantity = $1, drone_type = $2 WHERE sector_id = $3', [
        quantity,
        droneType,
        sectorDbId,
    ]);
}

export async function setSectorDroneOwnerAndQuantity(
    sectorDbId: number,
    ownerPlayerId: number | null,
    ownerClanId: number | null,
    quantity: number,
    droneType: DroneType,
    db: Queryable = pool,
): Promise<void> {
    await db.query(
        `UPDATE sector_drones
         SET owner_player_id = $1, owner_clan_id = $2, quantity = $3, drone_type = $4
         WHERE sector_id = $5`,
        [ownerPlayerId, ownerClanId, quantity, droneType, sectorDbId],
    );
}

export async function insertSectorDrones(
    sectorDbId: number,
    ownerPlayerId: number | null,
    ownerClanId: number | null,
    quantity: number,
    droneType: DroneType = 'defensive',
    db: Queryable = pool,
): Promise<void> {
    await db.query(
        'INSERT INTO sector_drones (sector_id, owner_player_id, owner_clan_id, quantity, drone_type) VALUES ($1, $2, $3, $4, $5)',
        [sectorDbId, ownerPlayerId, ownerClanId, quantity, droneType],
    );
}

export async function deleteSectorDrones(sectorDbId: number, db: Queryable = pool): Promise<void> {
    await db.query('DELETE FROM sector_drones WHERE sector_id = $1', [sectorDbId]);
}

/** Rogue drones (both owner cols NULL) count as enemy. */
export async function hasEnemyDronesInSector(
    sectorNumber: number,
    universeId: number,
    selfPlayerId: number,
    db: Queryable = pool,
): Promise<boolean> {
    const res = await db.query(
        `SELECT 1 FROM sector_drones sf
         JOIN sectors s ON sf.sector_id = s.id
         WHERE s.sector_number = $1 AND s.universe_id = $2
           AND sf.quantity > 0
           AND NOT (
               COALESCE(sf.owner_player_id = $3, FALSE)
               OR COALESCE(
                   sf.owner_clan_id = (SELECT clan_id FROM players WHERE id = $3),
                   FALSE
               )
           )
         LIMIT 1`,
        [sectorNumber, universeId, selfPlayerId],
    );
    return res.rows.length > 0;
}

export async function getSectorDroneDisplayInfo(
    sectorNumber: number,
    universeId: number,
    db: Queryable = pool,
): Promise<{
    quantity: number;
    ownerId: number | null;
    ownership: import('@twnr/shared').OwnershipInfo;
    droneType: DroneType;
    toll?: number;
} | null> {
    const res = await db.query<{
        quantity: number;
        owner_player_id: number | null;
        owner_clan_id: number | null;
        owner_player_name: string | null;
        owner_clan_name: string | null;
        owner_clan_number: number | null;
        drone_type: DroneType;
        toll: number | null;
    }>(
        `SELECT sf.quantity, sf.owner_player_id, sf.owner_clan_id, sf.drone_type,
                p.name AS owner_player_name,
                c.name AS owner_clan_name,
                c.universe_clan_number AS owner_clan_number,
                CASE WHEN sf.drone_type = 'toll'
                     THEN sf.quantity * us.toll_credits_per_drone
                END AS toll
         FROM sector_drones sf
         JOIN sectors s ON sf.sector_id = s.id
         JOIN universe_settings us ON us.universe_id = s.universe_id
         LEFT JOIN players p ON sf.owner_player_id = p.id
         LEFT JOIN clans c ON sf.owner_clan_id = c.id
         WHERE s.sector_number = $1 AND s.universe_id = $2 AND sf.quantity > 0`,
        [sectorNumber, universeId],
    );
    const row = res.rows[0];
    if (!row) return null;
    const { ownershipFrom } = await import('../../services/owner-format.js');
    return {
        quantity: row.quantity,
        ownerId: row.owner_player_id,
        ownership: ownershipFrom(row),
        droneType: row.drone_type,
        ...(row.toll !== null ? { toll: row.toll } : {}),
    };
}

export async function getSectorDroneOwnerJoin(
    sectorDbId: number,
    db: Queryable = pool,
): Promise<
    | {
          owner_player_id: number | null;
          owner_clan_id: number | null;
          owner_player_name: string | null;
          owner_clan_name: string | null;
          owner_clan_number: number | null;
          quantity: number;
          drone_type: DroneType;
      }
    | undefined
> {
    const res = await db.query<{
        owner_player_id: number | null;
        owner_clan_id: number | null;
        owner_player_name: string | null;
        owner_clan_name: string | null;
        owner_clan_number: number | null;
        quantity: number;
        drone_type: DroneType;
    }>(
        `SELECT sf.owner_player_id, sf.owner_clan_id, sf.quantity, sf.drone_type,
                p.name AS owner_player_name,
                c.name AS owner_clan_name,
                c.universe_clan_number AS owner_clan_number
         FROM sector_drones sf
         LEFT JOIN players p ON sf.owner_player_id = p.id
         LEFT JOIN clans c ON sf.owner_clan_id = c.id
         WHERE sf.sector_id = $1 AND sf.quantity > 0`,
        [sectorDbId],
    );
    return res.rows[0];
}

export async function getTollCreditsPerDrone(
    universeId: number,
    db: Queryable = pool,
): Promise<number> {
    const res = await db.query<{ toll_credits_per_drone: number }>(
        'SELECT toll_credits_per_drone FROM universe_settings WHERE universe_id = $1',
        [universeId],
    );
    return res.rows[0]?.toll_credits_per_drone ?? 0;
}

export async function getSectorDroneOwners(
    sectorDbId: number,
    db: Queryable = pool,
): Promise<{ owner_player_id: number | null; owner_clan_id: number | null; quantity: number }[]> {
    const res = await db.query<{
        owner_player_id: number | null;
        owner_clan_id: number | null;
        quantity: number;
    }>(
        `SELECT owner_player_id, owner_clan_id, quantity
         FROM sector_drones
         WHERE sector_id = $1 AND quantity > 0`,
        [sectorDbId],
    );
    return res.rows;
}
