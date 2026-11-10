import type { GameContext } from './types.js';
import { render } from './renderer.js';
import { COMBAT } from './messages/index.js';
import { type DisplayCtx } from './display.js';

export type DisplayCombatCtx = Pick<GameContext, 'io' | 'world'> & DisplayCtx;

export function showDroneEncounter(
    ctx: DisplayCombatCtx,
    sectorDrones: number,
    shipDrones: number,
) {
    ctx.io.term.writeln('');
    ctx.io.term.writeln(render(COMBAT.droneEncounterIntro));
    ctx.io.term.writeln(
        render(COMBAT.droneEncounterStatus, { ship: shipDrones, sector: sectorDrones }),
    );
    if (shipDrones === 0) {
        ctx.io.term.writeln(render(COMBAT.droneNoDrones));
    }
}

export function showDroneEncounterPrompt(ctx: DisplayCombatCtx) {
    ctx.io.term.write(render(COMBAT.droneEncounterPrompt));
}
