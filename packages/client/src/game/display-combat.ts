import type { DroneType, SectorDroneInfo } from '@twnr/shared';
import type { GameContext } from './types.js';
import { render } from './renderer.js';
import { COMBAT } from './messages/index.js';
import { type DisplayCtx } from './display.js';

export type DisplayCombatCtx = Pick<GameContext, 'encounter' | 'io' | 'world'> & DisplayCtx;

export function showDroneEncounter(
    ctx: DisplayCombatCtx,
    sectorDrones: Pick<SectorDroneInfo, 'quantity' | 'droneType' | 'toll'> | null | undefined,
    shipDrones: number,
) {
    const quantity = sectorDrones?.quantity ?? 0;
    const droneType: DroneType = sectorDrones?.droneType ?? 'defensive';
    ctx.io.term.writeln('');
    if (droneType === 'toll') {
        ctx.io.term.writeln(render(COMBAT.tollEncounterIntro, { toll: sectorDrones?.toll ?? 0 }));
    } else {
        ctx.io.term.writeln(render(COMBAT.droneEncounterIntro));
    }
    ctx.io.term.writeln(
        render(COMBAT.droneEncounterStatus, { ship: shipDrones, sector: quantity }),
    );
    if (shipDrones === 0) {
        ctx.io.term.writeln(
            render(droneType === 'toll' ? COMBAT.droneNoDronesToll : COMBAT.droneNoDrones),
        );
    }
}

export function showDroneEncounterPrompt(ctx: DisplayCombatCtx) {
    ctx.io.term.write(
        render(
            ctx.encounter.droneType === 'toll'
                ? COMBAT.tollEncounterPrompt
                : COMBAT.droneEncounterPrompt,
        ),
    );
}

export function encounterCommandLabel(
    ctx: Pick<GameContext, 'encounter'>,
    commandName: string,
    label: string,
): string {
    if (commandName === 'payDroneToll' && ctx.encounter.toll !== null) {
        return `${label} (${ctx.encounter.toll} cr)`;
    }
    return label;
}
