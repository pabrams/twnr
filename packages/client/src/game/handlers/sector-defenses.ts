import type { GameContext } from '../types.js';
import type { ReplyHandler, EventHandler } from './index.js';
import { render } from '../renderer.js';
import { COMMON, DEFENSES, PANEL } from '../messages/index.js';
import { refreshMinimap, type RefreshMinimapCtx } from './utils.js';

type SectorDefensesContext = Pick<GameContext, 'io' | 'minimap' | 'world'> & RefreshMinimapCtx;

export const deployDrones: ReplyHandler<'DeployDrones', SectorDefensesContext> = (ctx, msg) => {
    if (msg.outcome === 'noShip') {
        ctx.io.term.writeln(render(COMMON.noShip));
        return;
    }
    ctx.io.term.writeln(
        render(DEFENSES.deployDronesResult, {
            sector: msg.sectorDrones,
            ship: msg.shipDrones,
        }),
    );
    refreshMinimap(ctx);
};

export const deployMine: ReplyHandler<'DeployMine', SectorDefensesContext> = (ctx, msg) => {
    const label = msg.mineType === 'seeker' ? 'Limpet' : 'Proximity';
    ctx.io.term.writeln(
        render(DEFENSES.deployMineResult, {
            label,
            ship: msg.shipMines,
            sector: msg.sectorMines,
        }),
    );

    refreshMinimap(ctx);
};

export const listDeployedDrones: ReplyHandler<'ListDeployedDrones', SectorDefensesContext> = (
    ctx,
    msg,
) => {
    const { term } = ctx.io;
    term.writeln('');
    if (msg.drones.length === 0) {
        term.writeln(render(PANEL.deployedDronesEmpty));
        return;
    }
    term.writeln(render(PANEL.deployedDronesTitle));
    term.writeln('');
    term.writeln(render(PANEL.deployedDronesColumns));
    term.writeln(render(PANEL.deployedDronesRule));
    let totalDrones = 0;
    const totalTolls = 0;
    for (const d of msg.drones) {
        const kind =
            d.ownership.kind === 'player'
                ? 'Personal'
                : d.ownership.kind === 'clan'
                  ? 'Clan'
                  : 'Rogue';
        term.writeln(
            render(PANEL.deployedDronesRow, {
                sector: String(d.sectorId).padStart(6),
                qty: String(d.quantity).padStart(4),
                kind: kind.padEnd(8),
                mode: 'Defensive'.padEnd(11),
                tolls: 'N/A'.padStart(5),
            }),
        );
        totalDrones += d.quantity;
    }
    term.writeln(
        render(PANEL.deployedDronesTotalsRow, {
            qty: String(totalDrones).padStart(4),
            tolls: String(totalTolls).padStart(3),
        }),
    );
};

export const listDeployedMines: ReplyHandler<'ListDeployedMines', SectorDefensesContext> = (
    ctx,
    msg,
) => {
    ctx.io.term.writeln('');
    const filter = ctx.world.mineScanFilter ?? null;
    const rows = filter ? msg.mines.filter((m) => m.mineType === filter) : msg.mines;
    if (rows.length === 0) {
        ctx.io.term.writeln(render(PANEL.deployedMinesEmpty));
        return;
    }
    const label = filter === 'seeker' ? 'Limpet' : filter === 'proximity' ? 'Proximity' : 'Mine';
    ctx.io.term.writeln(render(PANEL.deployedMinesTitle, { label }));
    ctx.io.term.writeln('');
    ctx.io.term.writeln(render(PANEL.deployedMinesColumns));
    ctx.io.term.writeln(render(PANEL.deployedMinesRule));
    let total = 0;
    for (const m of rows) {
        const kind =
            m.ownership.kind === 'player'
                ? 'Personal'
                : m.ownership.kind === 'clan'
                  ? 'Clan'
                  : 'Rogue';
        ctx.io.term.writeln(
            render(PANEL.deployedMinesRow, {
                sector: String(m.sectorNumber).padStart(6),
                qty: String(m.quantity).padStart(4),
                kind,
            }),
        );
        total += m.quantity;
    }
    ctx.io.term.writeln(render(PANEL.deployedMinesTotalsRow, { qty: String(total).padStart(4) }));
};

export const trackSeekerMines: ReplyHandler<'TrackSeekerMines', SectorDefensesContext> = (
    ctx,
    msg,
) => {
    ctx.io.term.writeln('');
    ctx.io.term.writeln(render(PANEL.limpetScanTitle));
    ctx.io.term.writeln('');
    ctx.io.term.writeln(render(PANEL.limpetScanColumns));
    ctx.io.term.writeln(render(PANEL.limpetScanRule));
    for (const t of msg.targets) {
        const kind = t.ownership.kind === 'clan' ? `Clan #${t.ownership.clanNumber}` : 'Personal';
        ctx.io.term.writeln(
            render(PANEL.limpetScanRow, {
                sector: String(t.sectorNumber).padStart(6),
                kind,
            }),
        );
    }
    ctx.io.term.writeln(
        render(PANEL.limpetScanTotalsRow, { qty: String(msg.targets.length).padStart(4) }),
    );
};

export const mineDisruptor: ReplyHandler<'MineDisruptor', SectorDefensesContext> = (ctx, msg) => {
    ctx.io.term.writeln('');
    ctx.io.term.writeln(
        render(DEFENSES.disruptorPulse, {
            sector: msg.targetSector,
            removed: msg.minesDisrupted,
            remaining: msg.proximityMinesRemaining,
        }),
    );
    refreshMinimap(ctx);
};

export const proximityMineHit: EventHandler<'ProximityMineHit', SectorDefensesContext> = (
    ctx,
    msg,
) => {
    ctx.io.term.writeln('');
    if (msg.destroyed) {
        ctx.io.term.writeln(
            render(DEFENSES.proximityHitDestroyed, {
                detonations: msg.detonations,
                damage: msg.damage,
            }),
        );
    } else {
        ctx.io.term.writeln(
            render(DEFENSES.proximityHit, {
                detonations: msg.detonations,
                damage: msg.damage,
                drones: msg.dronesLost,
                shields: msg.shieldsLost,
            }),
        );
    }
    refreshMinimap(ctx);
};

export const seekerMineAttached: EventHandler<'SeekerMineAttached', SectorDefensesContext> = (
    ctx,
) => {
    ctx.io.term.writeln(render(DEFENSES.seekerVictimNotice));
};

export const seekerMinePickedUp: EventHandler<'SeekerMinePickedUp', SectorDefensesContext> = (
    ctx,
    msg,
) => {
    ctx.io.term.writeln('');
    ctx.io.term.writeln(
        render(DEFENSES.limpetLatched, { target: msg.targetOwnerName, sector: msg.sector }),
    );
};

export const seekerMineRemoved: EventHandler<'SeekerMineRemoved', SectorDefensesContext> = (
    ctx,
    msg,
) => {
    ctx.io.term.writeln('');
    ctx.io.term.writeln(render(DEFENSES.alertLimpetRemoved, { name: msg.victimName }));
};

export const sectorDronesReported: EventHandler<'SectorDronesReported', SectorDefensesContext> = (
    ctx,
    msg,
) => {
    ctx.io.term.writeln('');
    const tpl =
        msg.event === 'intrusion'
            ? DEFENSES.alertIntrusion
            : msg.event === 'attacked'
              ? DEFENSES.alertAttacked
              : msg.event === 'destroyed'
                ? DEFENSES.alertDestroyed
                : msg.event === 'retreated'
                  ? DEFENSES.alertRetreated
                  : msg.event === 'ambushed'
                    ? msg.victimDestroyed
                        ? DEFENSES.alertAmbushedKill
                        : DEFENSES.alertAmbushed
                    : msg.event === 'tollPaid'
                      ? DEFENSES.alertTollPaid
                      : null;
    if (tpl) {
        const vars: Record<string, unknown> = {
            intruder: msg.intruderName,
            sector: msg.sector,
        };
        if (msg.event === 'attacked' || msg.event === 'ambushed') {
            vars.lost = msg.dronesLost;
            vars.remaining = msg.dronesRemaining;
        }
        if (msg.event === 'tollPaid') {
            vars.toll = msg.tollCredits ?? 0;
        }
        ctx.io.term.writeln(render(tpl, vars));
    }
};

export const sectorMinesReported: EventHandler<'SectorMinesReported', SectorDefensesContext> = (
    ctx,
    msg,
) => {
    ctx.io.term.writeln('');
    const tpl =
        msg.event === 'disrupted'
            ? DEFENSES.alertMinesDisrupted
            : msg.victimDestroyed
              ? DEFENSES.alertMinesDetonatedKill
              : DEFENSES.alertMinesDetonated;
    ctx.io.term.writeln(
        render(tpl, {
            intruder: msg.intruderName,
            sector: msg.sector,
            lost: msg.minesLost,
            remaining: msg.minesRemaining,
        }),
    );
    refreshMinimap(ctx);
};

const DEFENSE_CHANGE_NOTICES = {
    drones: {
        deployed: DEFENSES.dronesDeployed,
        collectedSome: DEFENSES.dronesCollectedSome,
        collectedAll: DEFENSES.dronesCollectedAll,
    },
    mines: {
        deployed: DEFENSES.minesDeployed,
        collectedSome: DEFENSES.minesCollectedSome,
        collectedAll: DEFENSES.minesCollectedAll,
    },
} as const;

export const sectorDefensesChanged: EventHandler<'SectorDefensesChanged', SectorDefensesContext> = (
    ctx,
    msg,
) => {
    ctx.io.term.writeln(
        render(DEFENSE_CHANGE_NOTICES[msg.subject][msg.change], { name: msg.playerName }),
    );
};
