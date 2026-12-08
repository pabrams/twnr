// Connection lifecycle and transport-level pushes.

import { z } from 'zod';
import { Menu, type MenuName } from '../tags.js';

import { defineEvent } from './define.js';

import { Int, Num, Bool, Str, IntOrNull, StrOrNull, HardwareMap } from './common.js';

export const MenuNameSchema = z.enum(Object.values(Menu) as [MenuName, ...MenuName[]]);

export const Welcome = defineEvent('welcome', {
    playerId: Int,
    name: Str,
    sector: Int,
    token: Str,
    totalSectors: Int,
    shipTypeName: StrOrNull,
    coloredShipName: StrOrNull,
    starbaseSector: IntOrNull,
    location: MenuNameSchema,
    jumpPrompt: Bool,
    isGuest: Bool,
    isAdmin: Bool,
    clanId: IntOrNull,
    newMailCount: Int,
});

export const RateLimited = defineEvent('rateLimited', {});

/** The request itself was bad (client fault) or the server failed (server fault). */
export const ProtocolError = defineEvent('protocolError', {
    reason: z.enum(['rejected', 'exception']),
    message: Str,
});

export const TurnReasonSchema = z.enum([
    'trading',
    'visualScan',
    'buyingHolds',
    'hyperwarp',
    'leavingPlanet',
    'planetaryTransporter',
    'rejectedHaggle',
    'transporterPad',
    'warping',
]);

export type TurnReason = z.infer<typeof TurnReasonSchema>;

/** Positive delta = turns deducted, negative = turns granted. */
export const TurnsAdjusted = defineEvent('turnsAdjusted', {
    delta: Int,
    reason: TurnReasonSchema,
});

/** Machine reasons carried in the WS close frame; respawnWait appends ':<seconds>'. */
export const SOCKET_CLOSE_REASONS = [
    'authRequired',
    'universeRequired',
    'universeInvalid',
    'userNotFound',
    'tokenRevoked',
    'noPlayer',
    'shipDestroyed',
    'sessionSuperseded',
    'respawnWait',
] as const;

export type SocketCloseReason = (typeof SOCKET_CLOSE_REASONS)[number];

export const StatsSnapshot = defineEvent('statsSnapshot', {
    traderName: Str,
    sector: Int,
    turns: Num,
    experience: Num,
    alignment: Num,
    credits: Num,
    shipTypeName: Str,
    shipTypeDisplayName: StrOrNull,
    holds: z.object({
        fuel: Num,
        organics: Num,
        equipment: Num,
        colonists: Num,
        empty: Num,
        total: Num,
    }),
    ship: z.object({
        drones: Num,
        shields: Num,
        maxDroneAttack: Num,
    }),
    hardware: HardwareMap,
});
