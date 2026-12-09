import { Menu, Commands, command } from '@twnr/shared';
import type { TowedAlong, EncounterArrivalData } from '@twnr/shared';
import type { GameContext } from '../types.js';
import { render } from '../renderer.js';
import { COMBAT, COMMON, MOVEMENT, TOW } from '../messages/index.js';
import { showSectorDisplay, type DisplayCtx } from '../display.js';
import {
    showDroneEncounter,
    encounterCommandLabel,
    type DisplayCombatCtx,
} from '../display-combat.js';
import {
    refreshMinimap,
    renderAttributeChange,
    renderTowedAlong,
    shipDestroyedLine,
    type RefreshMinimapCtx,
} from './utils.js';
import type { ReplyHandler, EventHandler } from './index.js';

type CombatContext = Pick<
    GameContext,
    'autopilot' | 'catalogs' | 'encounter' | 'input' | 'io' | 'minimap' | 'world'
> &
    DisplayCtx &
    DisplayCombatCtx &
    RefreshMinimapCtx;

type EncounterArrivalCtx = Pick<
    GameContext,
    'autopilot' | 'encounter' | 'io' | 'minimap' | 'world'
> &
    DisplayCtx &
    DisplayCombatCtx &
    RefreshMinimapCtx;

function openEncounterMenu(ctx: EncounterArrivalCtx): void {
    const menu = ctx.catalogs.menus.get(Menu.DroneEncounter);
    if (!menu) return;
    const buttons = menu.commands
        .filter(
            (c) =>
                c.keyPattern.length === 1 &&
                (c.command !== 'payDroneToll' || ctx.encounter.droneType === 'toll'),
        )
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((c) => ({ label: encounterCommandLabel(ctx, c.command, c.label), key: c.keyPattern }));
    if (buttons.length === 0) return;
    ctx.minimap.handle?.openMenu({ title: 'Drone encounter', buttons });
}

/** Renders arrival in a hostile-drone sector: sector display, then the encounter menu. */
export function showEncounterArrival(
    ctx: EncounterArrivalCtx,
    msg: EncounterArrivalData & { towedAlong?: TowedAlong; freedFromTow?: true },
): void {
    ctx.world.mode = Menu.DroneEncounter;
    ctx.world.sectorPlayers = msg.players;
    ctx.encounter.ownerName = msg.ownerName;
    ctx.encounter.droneType = msg.sectorDrones?.droneType ?? 'defensive';
    ctx.encounter.toll = msg.sectorDrones?.toll ?? null;
    showSectorDisplay(ctx, msg);
    renderTowedAlong(ctx, msg.towedAlong);
    if (msg.freedFromTow) ctx.io.term.writeln(render(TOW.towFreedFromTow));
    refreshMinimap(ctx);
    if (ctx.autopilot.path.length > 0) {
        ctx.autopilot.paused = true;
        ctx.io.term.writeln(render(MOVEMENT.autopilotDisengaged));
    }
    showDroneEncounter(ctx, msg.sectorDrones, msg.shipDrones);
    openEncounterMenu(ctx);
}

export const attackShip: ReplyHandler<'AttackShip', CombatContext> = (ctx, msg) => {
    ctx.io.term.writeln(
        render(COMBAT.attackDronesLost, {
            lost: msg.attackerDronesLost,
            remaining: msg.attackerDronesRemaining,
        }),
    );
    ctx.io.term.writeln(
        render(COMBAT.attackDronesDestroyed, {
            destroyed: msg.defenderDronesLost,
            remaining: msg.defenderDronesRemaining,
        }),
    );
    if (msg.destroyed) {
        ctx.io.term.writeln(
            render(COMBAT.attackShipDestroyed, { name: msg.targetName, ship: msg.targetShipName }),
        );
    }
    renderAttributeChange(ctx, msg.expDelta ?? 0, msg.repDelta ?? 0, 'combat');
};

/** Leave encounter mode, resuming a paused autopilot or refreshing the sector. */
function endEncounterAndResume(ctx: CombatContext): void {
    ctx.world.mode = Menu.Sector;
    let resumedWithMove = false;
    if (ctx.autopilot.paused) {
        const atDestination = ctx.autopilot.step >= ctx.autopilot.path.length;
        ctx.autopilot.paused = false;
        if (atDestination) {
            const dest = ctx.autopilot.path[ctx.autopilot.path.length - 1];
            ctx.io.term.writeln(render(MOVEMENT.autopilotArrived, { sector: dest }));
            ctx.autopilot.path = [];
            ctx.autopilot.step = 0;
        } else {
            const nextSector = ctx.autopilot.path[ctx.autopilot.step];
            ctx.autopilot.step = ctx.autopilot.step + 1;
            ctx.io.term.writeln(render(MOVEMENT.autopilotResuming));
            ctx.io.term.writeln(render(MOVEMENT.autopilotWarping, { sector: nextSector }));
            ctx.io.sendMsg(command(Commands.Move, { sector: nextSector }));
            resumedWithMove = true;
        }
    }
    if (!resumedWithMove) {
        ctx.io.sendMsg(command(Commands.SectorDisplay, {}));
    }
}

export const attackSectorDrones: ReplyHandler<'AttackSectorDrones', CombatContext> = (ctx, msg) => {
    if (msg.outcome === 'noShip') {
        ctx.io.term.writeln(render(COMMON.noShip));
        return;
    }
    ctx.io.term.writeln('');
    ctx.io.term.writeln(render(COMBAT.droneRoundLost, { lost: msg.dronesLost }));
    ctx.io.term.writeln(render(COMBAT.droneRoundDestroyed, { destroyed: msg.dronesLost }));
    renderAttributeChange(ctx, msg.expDelta ?? 0, msg.repDelta ?? 0, 'combat');
    refreshMinimap(ctx);
    if (msg.victory) {
        ctx.io.term.writeln(render(COMBAT.droneRoundVictory));
        endEncounterAndResume(ctx);
    } else {
        if (ctx.encounter.toll !== null) {
            const preQty = msg.sectorDronesRemaining + msg.dronesLost;
            const perDrone = preQty > 0 ? ctx.encounter.toll / preQty : 0;
            ctx.encounter.toll = msg.sectorDronesRemaining * perDrone;
        }
        showDroneEncounter(
            ctx,
            {
                quantity: msg.sectorDronesRemaining,
                droneType: ctx.encounter.droneType,
                toll: ctx.encounter.toll ?? undefined,
            },
            msg.shipDrones,
        );
        openEncounterMenu(ctx);
    }
};

export const payDroneToll: ReplyHandler<'PayDroneToll', CombatContext> = (ctx, msg) => {
    if (msg.outcome === 'encounterOver') {
        ctx.io.term.writeln(render(COMBAT.encounterOver));
        endEncounterAndResume(ctx);
        return;
    }
    ctx.io.term.writeln('');
    ctx.io.term.writeln(
        render(COMBAT.tollPaid, { paid: msg.paid, remaining: msg.creditsRemaining }),
    );
    endEncounterAndResume(ctx);
};

export const surrender: ReplyHandler<'Surrender', CombatContext> = (ctx, msg) => {
    if (msg.outcome === 'encounterOver') {
        ctx.world.mode = Menu.Sector;
        ctx.io.term.writeln(render(COMBAT.encounterOver));
        ctx.io.sendMsg(command(Commands.SectorDisplay, {}));
        return;
    }
    ctx.io.term.writeln(render(COMBAT.surrendered));
    renderAttributeChange(ctx, msg.expDelta, msg.repDelta, 'surrendering');
};

export const selfDestruct: ReplyHandler<'SelfDestruct', CombatContext> = (ctx, msg) => {
    ctx.io.term.writeln(render(COMBAT.selfDestructed));
    renderAttributeChange(ctx, msg.expDelta, msg.repDelta, 'self-destructing');
};

export const retreatFromDrones: ReplyHandler<'RetreatFromDrones', CombatContext> = (ctx, msg) => {
    ctx.world.mode = Menu.Sector;
    if (ctx.autopilot.paused) {
        ctx.autopilot.path = [];
        ctx.autopilot.step = 0;
        ctx.autopilot.paused = false;
        ctx.io.term.writeln(render(MOVEMENT.autopilotCancelled));
    }
    if (msg.outcome === 'destroyed') {
        ctx.io.term.writeln(shipDestroyedLine(msg.cause));
        return;
    }
    ctx.io.term.writeln(render(COMBAT.retreated, { sector: msg.sector }));
    if (msg.outcome === 'encounter') {
        showEncounterArrival(ctx, msg);
        return;
    }
    ctx.world.sectorPlayers = msg.players;
    showSectorDisplay(ctx, msg);
    refreshMinimap(ctx);
};

export const offensiveDronesAttack: EventHandler<'OffensiveDronesAttack', CombatContext> = (
    ctx,
    msg,
) => {
    ctx.io.term.writeln('');
    ctx.io.term.writeln(render(COMBAT.offensiveAmbush));
    ctx.io.term.writeln(
        render(COMBAT.ambushLosses, { shields: msg.shieldsLost, drones: msg.dronesLost }),
    );
    ctx.io.term.writeln(
        render(COMBAT.ambushDronesDestroyed, {
            destroyed: msg.sectorDronesDestroyed,
            remaining: msg.sectorDronesRemaining,
        }),
    );
};

export const weaponsPoweringUp: EventHandler<'WeaponsPoweringUp', CombatContext> = (ctx, msg) => {
    ctx.io.term.writeln(render(COMBAT.weaponsPoweringUp, { attacker: msg.attackerName }));
};

export const droneWaveLaunched: EventHandler<'DroneWaveLaunched', CombatContext> = (ctx, msg) => {
    ctx.io.term.writeln(
        render(COMBAT.droneWaveLaunched, {
            attacker: msg.attackerName,
            defender: msg.defenderName,
        }),
    );
};

export const shipAttacked: EventHandler<'ShipAttacked', CombatContext> = (ctx, msg) => {
    const attacker = msg.attackerName;
    const sector = msg.sector;
    const shields = msg.defenderShieldsLost;
    const drones = msg.defenderDronesLost;
    ctx.io.term.writeln('');
    if (msg.destroyed) {
        ctx.io.term.writeln(render(COMBAT.alertShipDestroyed, { attacker, sector }));
    } else if (shields > 0 && drones > 0) {
        ctx.io.term.writeln(
            render(COMBAT.alertShipAttacked, { attacker, sector, shields, drones }),
        );
    } else if (shields > 0) {
        ctx.io.term.writeln(render(COMBAT.alertShipShieldsLost, { attacker, sector, shields }));
    } else if (drones > 0) {
        ctx.io.term.writeln(render(COMBAT.alertShipDronesLost, { attacker, sector, drones }));
    }
    renderAttributeChange(ctx, msg.expDelta ?? 0, msg.repDelta ?? 0, 'losing your ship');
};
