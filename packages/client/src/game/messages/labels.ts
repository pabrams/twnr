import type { SocketCloseReason, TurnReason } from '@twnr/shared';
import { makeDomain } from './_domain.js';

/** Player-facing names for the game vocabulary that arrives in refusal details. */
export const LABEL = makeDomain('LABEL', {
    fuel: 'Fuel Ore',
    organics: 'Organics',
    equipment: 'Equipment',
    proximity: 'Proximity',
    seeker: 'Limpet',
});

export const TURN_REASON_LABELS: Record<TurnReason, string> = {
    trading: 'trading',
    visualScan: 'visual scan',
    buyingHolds: 'buying cargo holds',
    hyperwarp: 'hyperspace jump',
    leavingPlanet: 'leaving planet',
    planetaryTransporter: 'planetary transporter',
    rejectedHaggle: 'rejected haggle',
    transporterPad: 'transporter pad',
    warping: 'warping',
};

/** respawnWait carries ':<seconds>' and is rendered separately. */
export const CLOSE_REASON_LABELS: Record<Exclude<SocketCloseReason, 'respawnWait'>, string> = {
    authRequired: 'Authentication required',
    universeRequired: 'Universe parameter required',
    universeInvalid: 'Invalid universe parameter',
    userNotFound: 'User not found',
    tokenRevoked: 'Token has been revoked',
    noPlayer: 'No player in this universe',
    shipDestroyed: 'Ship destroyed',
    sessionSuperseded: 'Session superseded by a newer login',
};

const LABELED_DETAIL_KEYS = new Set(['commodity', 'group', 'mineType']);

export function labelRefusalDetail(detail: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(detail)) {
        out[key] =
            LABELED_DETAIL_KEYS.has(key) && typeof value === 'string' && value in LABEL
                ? LABEL[value as keyof typeof LABEL]
                : value;
    }
    return out;
}
