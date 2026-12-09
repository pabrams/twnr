import { Commands, command } from '@twnr/shared';
import type { DestroyedCause, TowedAlong } from '@twnr/shared';
import { render } from '../renderer.js';
import { COMMON, TOW } from '../messages/index.js';
import type { GameContext } from '../types.js';

export type RefreshMinimapCtx = Pick<GameContext, 'io' | 'minimap'>;

export function fmt(n: number): string {
    return n.toLocaleString();
}

export function fmtCompact(n: number): string {
    if (n >= 10_000_000) {
        return `${(n / 1_000_000).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}M`;
    }
    return n.toLocaleString();
}

export function formatDuration(totalSeconds: number): string {
    if (totalSeconds < 60) return `${totalSeconds} second${totalSeconds === 1 ? '' : 's'}`;
    const minutes = Math.round(totalSeconds / 60);
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
    const hours = Math.round(totalSeconds / 3600);
    if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'}`;
    const days = Math.round(totalSeconds / 86400);
    return `${days} day${days === 1 ? '' : 's'}`;
}

const DESTROYED_CAUSE_TEMPLATES: Record<DestroyedCause, string> = {
    mine: COMMON.shipDestroyedByMine,
    drones: COMMON.shipDestroyedByDrones,
};

export function shipDestroyedLine(cause: DestroyedCause): string {
    return render(DESTROYED_CAUSE_TEMPLATES[cause]);
}

export function renderAttributeChange(
    ctx: Pick<GameContext, 'io'>,
    expDelta: number,
    repDelta: number,
    reason: string,
): void {
    if (expDelta === 0 && repDelta === 0) return;
    if (expDelta !== 0) {
        ctx.io.term.writeln(
            render(expDelta > 0 ? COMMON.expGained : COMMON.expLost, {
                amount: Math.abs(expDelta),
            }),
        );
    }
    if (repDelta !== 0) {
        ctx.io.term.writeln(
            render(repDelta > 0 ? COMMON.alignmentUp : COMMON.alignmentDown, {
                amount: Math.abs(repDelta),
                reason,
            }),
        );
    }
}

export function renderTowedAlong(
    ctx: Pick<GameContext, 'io'>,
    towed: TowedAlong | undefined,
): void {
    if (!towed) return;
    const tpl = towed.kind === 'manned' ? TOW.towedAlongManned : TOW.towedAlongUnmanned;
    ctx.io.term.writeln(render(tpl, { name: towed.name }));
}

export function refreshMinimap(ctx: RefreshMinimapCtx): void {
    if (!ctx.minimap.handle) return;
    const vp = ctx.minimap.handle.getViewport();
    ctx.io.sendMsg(
        command(Commands.Neighborhood, {
            halfWidthWorld: vp.halfWidthWorld,
            halfHeightWorld: vp.halfHeightWorld,
            centerXWorld: vp.centerXWorld,
            centerYWorld: vp.centerYWorld,
        }),
        { silent: true },
    );
}
