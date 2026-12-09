// Ship-to-ship combat, sector drones, mines and beacons.

import { z } from 'zod';

import { defineCommand, defineEvent, outcomes, defineQuery } from './define.js';

import {
    Ownership,
    MineTypeSchema,
    Int,
    Num,
    Bool,
    Str,
    StrOrNull,
    OwnershipInfoSchema,
    SectorDisplayDataSchema,
    EncounterArrivalSchema,
    PositiveInt,
    Id,
    SectorNumber,
    TargetOrDefault,
    BeaconMessage,
    DestroyedCauseSchema,
    DroneTypeSchema,
} from './common.js';

export const DeployedMineEntrySchema = z.object({
    sectorNumber: Int,
    mineType: MineTypeSchema,
    quantity: Num,
    ownerLabel: Str,
    ownership: OwnershipInfoSchema,
});

export type DeployedMineEntry = z.infer<typeof DeployedMineEntrySchema>;

export const TrackedSeekerMineEntrySchema = z.object({
    targetShipId: Int,
    targetShipName: Str,
    targetOwnerName: Str,
    sectorNumber: Int,
    ownership: OwnershipInfoSchema,
});

export type TrackedSeekerMineEntry = z.infer<typeof TrackedSeekerMineEntrySchema>;

export const SectorDronesReported = defineEvent('sectorDronesReported', {
    event: z.enum(['intrusion', 'attacked', 'destroyed', 'retreated', 'ambushed', 'tollPaid']),
    sector: Int,
    dronesLost: Num,
    dronesRemaining: Num,
    intruderName: Str,
    victimDestroyed: Bool.optional(),
    tollCredits: Num.optional(),
});

export const OffensiveDronesAttack = defineEvent('offensiveDronesAttack', {
    sector: Int,
    waveSize: Num,
    shieldsLost: Num,
    dronesLost: Num,
    sectorDronesDestroyed: Num,
    sectorDronesRemaining: Num,
    destroyed: Bool,
});

export const SectorMinesReported = defineEvent('sectorMinesReported', {
    event: z.enum(['detonated', 'disrupted']),
    sector: Int,
    minesLost: Num,
    minesRemaining: Num,
    intruderName: Str,
    victimDestroyed: Bool.optional(),
});

export const ShipAttacked = defineEvent('shipAttacked', {
    sector: Int,
    attackerName: Str,
    destroyed: Bool,
    attackerDronesLost: Num,
    defenderShieldsLost: Num,
    defenderDronesLost: Num,
    expDelta: Num.optional(),
    repDelta: Num.optional(),
});

export const WeaponsPoweringUp = defineEvent('weaponsPoweringUp', {
    attackerName: Str,
});

export const DroneWaveLaunched = defineEvent('droneWaveLaunched', {
    attackerName: Str,
    defenderName: Str,
});

export const SectorDefensesChanged = defineEvent('sectorDefensesChanged', {
    playerName: Str,
    subject: z.enum(['drones', 'mines']),
    change: z.enum(['deployed', 'collectedSome', 'collectedAll']),
});

export const AttackTargets = defineQuery('attackTargets', {
    request: {},
    reply: outcomes({
        ok: {
            players: z.array(
                z.object({
                    id: Int,
                    name: Str,
                    shipTypeName: Str,
                    shipTypeDisplayName: StrOrNull,
                    drones: Num,
                }),
            ),
            shipDrones: Num,
            beaconPresent: Bool,
        },
    }),
});

export const PowerUpWeapons = defineCommand('powerUpWeapons', {
    request: {
        targetPlayerId: Id,
    },
    reply: outcomes({
        ok: {
            maxWaveDrones: Num,
        },
    }),
});

export const AttackShip = defineCommand('attackShip', {
    request: {
        targetPlayerId: Id,
        drones: PositiveInt,
    },
    reply: outcomes({
        ok: {
            destroyed: Bool,
            targetName: Str,
            targetShipName: Str,
            attackerDronesLost: Num,
            attackerDronesRemaining: Num,
            defenderDronesLost: Num,
            defenderDronesRemaining: Num,
            expDelta: Num.optional(),
            repDelta: Num.optional(),
        },
    }),
});

export const DeployDronesInfo = defineQuery('deployDronesInfo', {
    request: {},
    reply: outcomes({
        ok: {
            sectorDrones: Num,
            shipDrones: Num,
            shipMaxDrones: Num,
        },
        noShip: {},
    }),
});

export const DeployDrones = defineCommand('deployDrones', {
    request: {
        quantity: TargetOrDefault,
        ownership: Ownership.optional(),
        droneType: DroneTypeSchema.optional(),
    },
    reply: outcomes({
        ok: {
            sectorDrones: Num,
            shipDrones: Num,
        },
        noShip: {},
    }),
});

export const AttackSectorDrones = defineCommand('attackSectorDrones', {
    request: {
        drones: PositiveInt,
    },
    reply: outcomes({
        ok: {
            victory: Bool,
            dronesLost: Num,
            sectorDronesRemaining: Num,
            shipDrones: Num,
            expDelta: Num.optional(),
            repDelta: Num.optional(),
        },
        noShip: {},
    }),
});

export const PayDroneToll = defineCommand('payDroneToll', {
    request: {},
    reply: outcomes({
        ok: {
            paid: Num,
            creditsRemaining: Num,
        },
        encounterOver: {},
    }),
});

/** Give up a drone encounter: the ship is destroyed and the session ends. */
export const Surrender = defineCommand('surrender', {
    request: {},
    reply: outcomes({
        destroyed: {
            expDelta: Num,
            repDelta: Num,
        },
        encounterOver: {},
    }),
});

export const SelfDestruct = defineCommand('selfDestruct', {
    request: {},
    reply: outcomes({
        destroyed: {
            expDelta: Num,
            repDelta: Num,
        },
    }),
});

/** The sector the player retreated into, as a full sector display. */
export const RetreatFromDrones = defineCommand('retreatFromDrones', {
    request: {},
    reply: outcomes({
        ok: SectorDisplayDataSchema.extend({
            turnsUsed: Num.optional(),
        }),
        encounter: EncounterArrivalSchema.extend({
            turnsUsed: Num.optional(),
        }),
        destroyed: { cause: DestroyedCauseSchema },
    }),
});

export const ListDeployedDrones = defineQuery('listDeployedDrones', {
    request: {},
    reply: outcomes({
        ok: {
            drones: z.array(
                z.object({
                    sectorId: Int,
                    quantity: Num,
                    ownerLabel: Str,
                    ownership: OwnershipInfoSchema,
                }),
            ),
        },
    }),
});

export const DeployMineInfo = defineQuery('deployMineInfo', {
    request: {
        mineType: MineTypeSchema,
    },
    reply: outcomes({
        ok: {
            mineType: MineTypeSchema,
            sectorMines: Num,
            shipMines: Num,
            shipMaxMines: Num,
        },
    }),
});

export const DeployMine = defineCommand('deployMine', {
    request: {
        mineType: MineTypeSchema,
        quantity: TargetOrDefault,
        ownership: Ownership.optional(),
    },
    reply: outcomes({
        ok: {
            mineType: MineTypeSchema,
            sectorMines: Num,
            shipMines: Num,
        },
    }),
});

export const ListDeployedMines = defineQuery('listDeployedMines', {
    request: {},
    reply: outcomes({
        ok: {
            mines: z.array(DeployedMineEntrySchema),
        },
    }),
});

export const TrackSeekerMines = defineQuery('trackSeekerMines', {
    request: {},
    reply: outcomes({
        ok: {
            targets: z.array(TrackedSeekerMineEntrySchema),
        },
    }),
});

export const MineDisruptor = defineCommand('mineDisruptor', {
    request: {
        targetSector: SectorNumber,
    },
    reply: outcomes({
        ok: {
            targetSector: Int,
            minesDisrupted: Num,
            proximityMinesRemaining: Num,
        },
    }),
});

export const ReleaseBeacon = defineCommand('releaseBeacon', {
    request: {
        message: BeaconMessage,
    },
    reply: outcomes({
        launched: { sector: Int, beaconsRemaining: Num },
        collision: { sector: Int, beaconsRemaining: Num },
    }),
});

export const AttackBeacon = defineCommand('attackBeacon', {
    request: {},
    reply: outcomes({
        ok: {
            destroyed: Bool,
            shipDrones: Num,
        },
    }),
});
