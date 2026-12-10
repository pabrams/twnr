import type { GameContext } from '../types.js';
import { render } from '../renderer.js';
import {
    COMMON,
    COMPUTER,
    MAIL,
    MOVEMENT,
    NEWS,
    NOTIFY,
    PANEL,
    PLANET,
    PORT,
    STARBASE,
    TOW,
    TURN_REASON_LABELS,
} from '../messages/index.js';
import { type DisplayCtx } from '../display.js';
import { type DisplayPortCtx } from '../display-port.js';
import { type DisplayStarbaseCtx } from '../display-starbase.js';
import { type DisplayComputerCtx } from '../display-computer.js';
import type { ReplyHandler, EventHandler } from './index.js';
import { Commands, Menu, command } from '@twnr/shared';
import { fmt, formatDuration, refreshMinimap, type RefreshMinimapCtx } from './utils.js';

type LifecycleContext = Pick<
    GameContext,
    'autopilot' | 'input' | 'io' | 'minimap' | 'player' | 'ship' | 'world'
> &
    DisplayCtx &
    DisplayPortCtx &
    DisplayStarbaseCtx &
    DisplayComputerCtx &
    RefreshMinimapCtx;

export const welcome: EventHandler<'Welcome', LifecycleContext> = (ctx, msg) => {
    ctx.player.name = msg.name;
    ctx.player.id = msg.playerId;
    ctx.world.totalSectors = msg.totalSectors;
    ctx.ship.currentShipTypeName = msg.shipTypeName ?? '';
    ctx.ship.currentColoredShipName = msg.coloredShipName;
    ctx.world.starbaseSector = msg.starbaseSector;
    ctx.player.isAdmin = msg.isAdmin;
    ctx.player.isGuest = !!msg.isGuest;
    ctx.player.clanId = msg.clanId ?? null;
    ctx.player.jumpPrompt = msg.jumpPrompt;
    ctx.world.mode = msg.location;
    if (msg.isAdmin) ctx.minimap.handle?.setAdminMode(true);
    ctx.io.term.writeln(render(NOTIFY.welcome, { name: msg.name }));
    if (msg.isGuest) {
        ctx.io.term.writeln(render(NOTIFY.welcomeGuest));
    }

    refreshMinimap(ctx);

    ctx.io.term.writeln(render(NEWS.connectHint));
    if (msg.newMailCount === 0) {
        ctx.io.term.writeln(render(MAIL.mailConnectNone));
    } else {
        ctx.io.term.writeln(
            render(MAIL.mailConnectHint, {
                count: msg.newMailCount,
                s: msg.newMailCount === 1 ? '' : 's',
            }),
        );
    }
    if (ctx.world.mode === Menu.DroneEncounter) {
        ctx.io.sendMsg(command(Commands.SectorDisplay, {}));
        return;
    }
    ctx.io.submitLineFromMap('');
};

export const playerMoved: EventHandler<'PlayerMoved', LifecycleContext> = (ctx, msg) => {
    ctx.io.term.writeln(
        render(msg.direction === 'in' ? MOVEMENT.playerIn : MOVEMENT.playerOut, {
            name: msg.playerName,
        }),
    );
    if (msg.towedAlong) {
        const tpl =
            msg.towedAlong.kind === 'manned'
                ? TOW.playerMovedTowedManned
                : TOW.playerMovedTowedUnmanned;
        const verb = msg.direction === 'in' ? 'enters' : 'leaves';
        ctx.io.term.writeln(
            render(tpl, {
                towedName: msg.towedAlong.name,
                verb,
                moverName: msg.playerName,
            }),
        );
    }
};

export const sectorActivity: EventHandler<'SectorActivity', LifecycleContext> = (ctx, msg) => {
    const name = msg.playerName;
    const target = msg.targetName;
    switch (msg.activity) {
        case 'land':
            ctx.io.term.writeln(
                target !== null
                    ? render(PLANET.playerLandsPlanet, { name, planet: target })
                    : render(PLANET.playerLandsPlanetUnknown, { name }),
            );
            break;
        case 'liftoff':
            ctx.io.term.writeln(
                target !== null
                    ? render(PLANET.playerLiftsOff, { name, planet: target })
                    : render(PLANET.playerLiftsOffUnknown, { name }),
            );
            break;
        case 'dock':
            ctx.io.term.writeln(
                target !== null
                    ? render(PORT.playerDocks, { name, port: target })
                    : render(PORT.playerDocksUnknown, { name }),
            );
            break;
        case 'undock':
            if (msg.shipName === null) {
                ctx.io.term.writeln(render(PORT.playerUndocksUnknownShip, { name }));
            } else if (target === null) {
                ctx.io.term.writeln(render(PORT.playerUndocksUnknownPort, { ship: msg.shipName }));
            } else {
                ctx.io.term.writeln(
                    render(PORT.playerUndocks, { ship: msg.shipName, port: target }),
                );
            }
            break;
    }
};

export const turnsAdjusted: EventHandler<'TurnsAdjusted', LifecycleContext> = (ctx, msg) => {
    ctx.io.term.writeln(
        render(msg.delta > 0 ? COMMON.turnsDeducted : COMMON.turnsGranted, {
            count: Math.abs(msg.delta),
            reason: TURN_REASON_LABELS[msg.reason],
        }),
    );
};

export const rateLimited: EventHandler<'RateLimited', LifecycleContext> = (ctx) => {
    // RateLimited means the server discarded our last command without routing it.
    // If a routine is awaiting that command's reply, it would wait forever: abort it.
    if (ctx.input.pendingResponse) {
        const r = ctx.input.pendingResponse;
        ctx.input.pendingResponse = null;
        r.resolve(null);
    }
    if (ctx.autopilot.path.length > 0) {
        const retrySector = ctx.autopilot.path[ctx.autopilot.step - 1];
        if (retrySector !== undefined) {
            setTimeout(() => {
                ctx.io.sendMsg(command(Commands.Move, { sector: retrySector }));
            }, 200);
        }
    }
};

export const playersOnline: ReplyHandler<'PlayersOnline', LifecycleContext> = (ctx, msg) => {
    ctx.io.term.writeln('');
    ctx.io.term.writeln(render(PANEL.playersOnlineHeader, { count: msg.players.length }));
    for (const p of msg.players) {
        const suffix = p.id === ctx.player.id ? render(PANEL.playersOnlineYouTag) : '';
        ctx.io.term.writeln(render(PANEL.playersOnlineRow, { name: p.name, suffix }));
    }
};

export const neighborhood: ReplyHandler<'Neighborhood', LifecycleContext> = (ctx, msg) => {
    ctx.minimap.handle?.update(msg, ctx.world.currentSector);
};

export const starbaseInfo: ReplyHandler<'StarbaseInfo', LifecycleContext> = (ctx, msg) => {
    ctx.world.starbaseSector = msg.sector;
    if (msg.sector != null) {
        ctx.io.term.writeln(render(STARBASE.starbaseLocation, { sector: msg.sector }));
    } else {
        ctx.io.term.writeln(render(STARBASE.noStarbase));
    }
    ctx.io.term.writeln(render(COMPUTER.universeStatsHeader, { name: msg.universeName }));
    const createdDate = (() => {
        try {
            return new Date(msg.createdAt).toLocaleString();
        } catch {
            return msg.createdAt;
        }
    })();
    ctx.io.term.writeln(
        render(COMPUTER.universeStatsCreated, { date: createdDate, days: msg.daysElapsed }),
    );
    ctx.io.term.writeln(
        render(COMPUTER.universeStatsLine, {
            label: 'Sectors           ',
            value: fmt(msg.sectorCount),
        }),
    );
    ctx.io.term.writeln(
        render(COMPUTER.universeStatsLine, {
            label: 'Ports at creation ',
            value: fmt(msg.portCount),
        }),
    );
    ctx.io.term.writeln(
        render(COMPUTER.universeStatsLine, {
            label: 'Max planets/sector',
            value: fmt(msg.maxPlanetsPerSector),
        }),
    );
    ctx.io.term.writeln(
        render(COMPUTER.universeStatsLine, {
            label: 'Starting credits  ',
            value: fmt(msg.startingCredits),
        }),
    );
    ctx.io.term.writeln(
        render(COMPUTER.universeStatsLine, {
            label: 'Starting turns    ',
            value: fmt(msg.startingTurns),
        }),
    );
    ctx.io.term.writeln(
        render(COMPUTER.universeStatsLine, {
            label: 'Starting drones   ',
            value: fmt(msg.startingDrones),
        }),
    );
    ctx.io.term.writeln(
        render(COMPUTER.universeStatsLine, {
            label: 'Starting holds    ',
            value: fmt(msg.startingHolds),
        }),
    );
    if (msg.respawnDelaySeconds <= 0) {
        ctx.io.term.writeln(render(COMPUTER.universeStatsRespawnNone));
    } else {
        ctx.io.term.writeln(
            render(COMPUTER.universeStatsRespawnSeconds, {
                value: formatDuration(msg.respawnDelaySeconds),
            }),
        );
    }
    ctx.io.term.writeln(render(COMPUTER.universeStatsDegHeader));
    for (let deg = 1; deg <= 6; deg++) {
        const count = msg.outWarpDistribution[deg] ?? 0;
        if (count === 0) continue;
        ctx.io.term.writeln(
            render(COMPUTER.universeStatsDegRow, {
                degree: deg,
                s: deg === 1 ? '' : 's',
                count: fmt(count),
                ss: count === 1 ? '' : 's',
            }),
        );
    }
};

export const protocolError: EventHandler<'ProtocolError', LifecycleContext> = (ctx, msg) => {
    ctx.io.term.writeln(render(COMMON.error, { message: msg.message }));
};
