// Moving between sectors and looking at them.

import { z } from 'zod';

import { defineCommand, defineEvent, outcomes, defineQuery } from './define.js';

import {
    Int,
    Num,
    Bool,
    Str,
    NumOrNull,
    IntOrNull,
    StrOrNull,
    SectorRefSchema,
    SectorDisplayDataSchema,
    EncounterArrivalSchema,
    SectorNumber,
    DestroyedCauseSchema,
} from './common.js';

export const TowedAlongSchema = z.object({
    kind: z.enum(['manned', 'unmanned']),
    name: Str,
    shipTypeDisplayName: StrOrNull,
    shipTypeName: Str,
});

export type TowedAlong = z.infer<typeof TowedAlongSchema>;

export const DensityScanEntrySchema = z.object({
    sector: Int,
    visited: Bool,
    density: Num,
    warps: Num,
    navHaz: Num,
    anom: Bool,
});

export type DensityScanEntry = z.infer<typeof DensityScanEntrySchema>;

export const NeighborhoodSectorSchema = z.object({
    id: Int,
    sector_number: Int,
    x: NumOrNull,
    y: NumOrNull,
    visibility: z.enum(['visited', 'glimpsed']),
    fringe: Bool,
    port: z.object({ class: Int, observed_at: Str }).nullable(),
    planets: z.array(z.object({ name: Str, type: StrOrNull, observed_at: Str })),
    /** Player-perspective snapshot; all false when the player has never observed the sector. */
    observations: z
        .object({
            friendlyDrones: Bool,
            enemyDrones: Bool,
            friendlyProxMines: Bool,
            enemyProxMines: Bool,
            friendlySeekerMines: Bool,
        })
        .optional(),
});

export type NeighborhoodSector = z.infer<typeof NeighborhoodSectorSchema>;

export const NeighborhoodWarpSchema = z.object({
    from_sector_id: Int,
    to_sector_id: Int,
    known_two_way: Bool,
});

export type NeighborhoodWarp = z.infer<typeof NeighborhoodWarpSchema>;

export const PlayerMoved = defineEvent('playerMoved', {
    playerId: Int,
    playerName: Str,
    sector: Int,
    direction: z.enum(['in', 'out']),
    towedAlong: TowedAlongSchema.optional(),
});

export const SectorActivity = defineEvent('sectorActivity', {
    playerId: Int,
    playerName: Str,
    activity: z.enum(['land', 'liftoff', 'dock', 'undock']),
    targetName: Str.nullable(),
    shipName: Str.nullable(),
});

export const PlayerLeft = defineEvent('playerLeft', {
    playerId: Int,
});

export const ProximityMineHit = defineEvent('proximityMineHit', {
    sector: Int,
    detonations: Num,
    damage: Num,
    shieldsLost: Num,
    dronesLost: Num,
    destroyed: Bool,
});

export const SeekerMineAttached = defineEvent('seekerMineAttached', {
    sector: Int,
    droppedPrevious: Bool,
});

export const SeekerMinePickedUp = defineEvent('seekerMinePickedUp', {
    sector: Int,
    targetShipName: Str,
    targetOwnerName: Str,
});

/** Sent to the limpet's owner when a starbase attendant removes it from a ship. */
export const SeekerMineRemoved = defineEvent('seekerMineRemoved', {
    victimName: Str,
});

export const Move = defineCommand('move', {
    request: {
        sector: SectorNumber,
    },
    reply: outcomes({
        success: SectorDisplayDataSchema.extend({
            turnsUsed: Num.optional(),
            towedAlong: TowedAlongSchema.optional(),
            freedFromTow: z.literal(true).optional(),
        }),
        encounter: EncounterArrivalSchema.extend({
            turnsUsed: Num.optional(),
            towedAlong: TowedAlongSchema.optional(),
            freedFromTow: z.literal(true).optional(),
        }),
        nonAdjacent: {
            sector: Int,
        },
        noShip: {},
        destroyed: {
            cause: DestroyedCauseSchema,
        },
    }),
});

export const MoveToPrevious = defineCommand('moveToPrevious', {
    request: {},
    reply: outcomes({
        ok: {
            sector: IntOrNull,
        },
    }),
});

export const SectorDisplay = defineQuery('sectorDisplay', {
    request: {},
    reply: outcomes({
        ok: SectorDisplayDataSchema,
    }),
});

export const WarpsOut = defineQuery('warpsOut', {
    request: {
        id: SectorNumber,
    },
    reply: outcomes({
        ok: {
            id: Int,
            warps: z.array(SectorRefSchema),
        },
    }),
});

export const ShortestPath = defineQuery('shortestPath', {
    request: {
        from: SectorNumber,
        to: SectorNumber,
    },
    reply: outcomes({
        ok: {
            path: z.array(SectorRefSchema),
            hops: Int,
            turns: Num,
        },
    }),
});

export const HyperspaceJump = defineCommand('hyperspaceJump', {
    request: {
        targetSector: SectorNumber,
    },
    reply: outcomes({
        ok: {
            targetSector: Int,
            fuelUsed: Num,
            turnsUsed: Num,
        },
        encounter: EncounterArrivalSchema.extend({
            fuelUsed: Num,
            turnsUsed: Num,
        }),
        destroyed: { cause: DestroyedCauseSchema },
    }),
});

export const SetJumpPreference = defineCommand('setJumpPreference', {
    request: {
        enabled: Bool,
    },
    reply: outcomes({
        ok: {
            enabled: Bool,
        },
    }),
});

// Dimensions and center are floats in world units, not sector ints.
export const Neighborhood = defineQuery('neighborhood', {
    request: {
        halfWidthWorld: z.number(),
        halfHeightWorld: z.number(),
        centerXWorld: z.number().optional(),
        centerYWorld: z.number().optional(),
    },
    reply: outcomes({
        ok: {
            topology: z.enum(['random', 'proximal']),
            current_sector_id: Int,
            sectors: z.array(NeighborhoodSectorSchema),
            warps: z.array(NeighborhoodWarpSchema),
        },
    }),
});

export const VisitedSectors = defineQuery('visitedSectors', {
    request: {},
    reply: outcomes({
        ok: {
            sectors: z.array(Int),
            totalSectors: Int,
        },
    }),
});

export const DensityScan = defineCommand('densityScan', {
    request: {},
    reply: outcomes({
        ok: {
            entries: z.array(DensityScanEntrySchema),
            hasVisualScanner: Bool,
        },
    }),
});

export const VisualScan = defineCommand('visualScan', {
    request: {},
    reply: outcomes({
        ok: {
            sectors: z.array(SectorDisplayDataSchema),
        },
    }),
});
