import { Commands, command } from '@twnr/shared';
import type { GameContext } from '../types.js';
import { render } from '../renderer.js';
import { COMMON, COMPUTER, MOVEMENT, TOW } from '../messages/index.js';
import { showSectorDisplay, type DisplayCtx } from '../display.js';
import { type DisplayPortCtx } from '../display-port.js';
import { type DisplayCombatCtx } from '../display-combat.js';
import type { ReplyHandler, RefusalHandler } from './index.js';
import { showEncounterArrival } from './combat.js';
import { refreshMinimap, renderTowedAlong, type RefreshMinimapCtx } from './utils.js';

type MovementContext = Pick<
    GameContext,
    'autopilot' | 'encounter' | 'input' | 'io' | 'minimap' | 'player' | 'world'
> &
    DisplayCtx &
    DisplayPortCtx &
    DisplayCombatCtx &
    RefreshMinimapCtx;

export const move: ReplyHandler<'Move', MovementContext> = (ctx, msg) => {
    switch (msg.outcome) {
        case 'success': {
            ctx.world.sectorPlayers = msg.players;
            const inAutopilot = ctx.autopilot.path.length > 0;
            const moreHops = inAutopilot && ctx.autopilot.step < ctx.autopilot.path.length;
            showSectorDisplay(ctx, msg);
            renderTowedAlong(ctx, msg.towedAlong);
            if (msg.freedFromTow) ctx.io.term.writeln(render(TOW.towFreedFromTow));
            refreshMinimap(ctx);
            if (moreHops) {
                const nextSector = ctx.autopilot.path[ctx.autopilot.step];
                ctx.autopilot.step = ctx.autopilot.step + 1;
                ctx.io.term.writeln(render(MOVEMENT.autopilotWarping, { sector: nextSector }));
                ctx.io.sendMsg(command(Commands.Move, { sector: nextSector }));
            } else if (inAutopilot) {
                ctx.io.term.writeln(render(MOVEMENT.autopilotArrived, { sector: msg.sector }));
                ctx.autopilot.path = [];
                ctx.autopilot.step = 0;
            }
            break;
        }
        case 'encounter': {
            showEncounterArrival(ctx, msg);
            break;
        }
        // 'nonAdjacent' is consumed by the move routine, which owns the path/jump prompts.
        case 'noShip':
            if (ctx.autopilot.path.length > 0) {
                ctx.autopilot.path = [];
                ctx.autopilot.step = 0;
                ctx.autopilot.paused = false;
                ctx.io.term.writeln(render(MOVEMENT.autopilotCancelled));
            }
            ctx.io.term.writeln(render(COMMON.noShip));
            break;
        case 'destroyed':
            if (ctx.autopilot.path.length > 0) {
                ctx.autopilot.path = [];
                ctx.autopilot.step = 0;
                ctx.autopilot.paused = false;
            }
            ctx.io.term.writeln(render(COMMON.shipDestroyed, { reason: msg.reason }));
            break;
    }
};

/** A refused warp ends any autopilot run; the refusal itself has already been rendered. */
export const moveRefused: RefusalHandler<'Move', MovementContext> = (ctx) => {
    if (ctx.autopilot.path.length > 0) {
        ctx.autopilot.path = [];
        ctx.autopilot.step = 0;
        ctx.autopilot.paused = false;
        ctx.io.term.writeln(render(MOVEMENT.autopilotCancelled));
    }
};

export const hyperspaceJump: ReplyHandler<'HyperspaceJump', MovementContext> = (ctx, msg) => {
    if (msg.outcome === 'destroyed') {
        ctx.io.term.writeln(render(COMMON.shipDestroyed, { reason: msg.reason }));
        return;
    }
    if (msg.outcome === 'encounter') {
        ctx.io.term.writeln(
            render(MOVEMENT.hyperspaceJump, {
                sector: msg.sector,
                fuel: msg.fuelUsed,
                turns: msg.turnsUsed,
            }),
        );
        showEncounterArrival(ctx, msg);
        return;
    }
    ctx.io.term.writeln(
        render(MOVEMENT.hyperspaceJump, {
            sector: msg.targetSector,
            fuel: msg.fuelUsed,
            turns: msg.turnsUsed,
        }),
    );
    ctx.io.sendMsg(command(Commands.SectorDisplay, {}));
};

export const previousSector: ReplyHandler<'MoveToPrevious', MovementContext> = (ctx, msg) => {
    if (msg.sector === null) {
        ctx.io.term.writeln(render(MOVEMENT.noPreviousSector));
    } else {
        ctx.io.sendMsg(command(Commands.Move, { sector: msg.sector }));
    }
};

export const setJumpPreference: ReplyHandler<'SetJumpPreference', MovementContext> = (ctx, msg) => {
    ctx.player.jumpPrompt = msg.enabled;
    ctx.io.term.writeln(
        render(msg.enabled ? COMPUTER.jumpPreferenceOn : COMPUTER.jumpPreferenceOff),
    );
};
