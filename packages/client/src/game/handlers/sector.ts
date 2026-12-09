import { Menu } from '@twnr/shared';
import type { GameContext } from '../types.js';
import { render } from '../renderer.js';
import { COMPUTER, SECTOR } from '../messages/index.js';
import { showSectorDisplay, type DisplayCtx } from '../display.js';
import { showDroneEncounter } from '../display-combat.js';
import type { ReplyHandler } from './index.js';
import { refreshMinimap, type RefreshMinimapCtx } from './utils.js';

type SectorContext = Pick<GameContext, 'encounter' | 'io' | 'ship' | 'world'> &
    DisplayCtx &
    RefreshMinimapCtx;

export const sectorDisplay: ReplyHandler<'SectorDisplay', SectorContext> = (ctx, msg) => {
    ctx.world.sectorPlayers = msg.players;
    showSectorDisplay(ctx, msg);
    if (ctx.world.mode === Menu.DroneEncounter) {
        ctx.encounter.droneType = msg.sectorDrones?.droneType ?? 'defensive';
        ctx.encounter.toll = msg.sectorDrones?.toll ?? null;
        showDroneEncounter(ctx, msg.sectorDrones, ctx.ship.shipDrones);
    }
    refreshMinimap(ctx);
};

export const releaseBeacon: ReplyHandler<'ReleaseBeacon', SectorContext> = (ctx, msg) => {
    ctx.io.term.writeln(render(SECTOR.beaconLaunched));
    if (msg.outcome === 'collision') {
        ctx.io.term.writeln(render(SECTOR.beaconCollision));
    }
};

export const attackBeacon: ReplyHandler<'AttackBeacon', SectorContext> = (ctx, msg) => {
    if (msg.destroyed) ctx.io.term.writeln(render(SECTOR.attackBeaconDestroyed));
};

export const transportToShip: ReplyHandler<'TransportToShip', SectorContext> = (ctx, msg) => {
    ctx.world.currentSector = msg.targetSector;
    ctx.io.term.writeln('');
    ctx.io.term.writeln(render(COMPUTER.transporterSuccess));
    ctx.io.term.writeln('');
    ctx.io.term.writeln(render(COMPUTER.transporterTurnsLeft, { turns: msg.turnsRemaining }));
};
