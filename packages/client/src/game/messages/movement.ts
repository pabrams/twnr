import { makeDomain } from './_domain.js';

export const MOVEMENT = makeDomain('MOVEMENT', {
    autopilotEngaged: '\r\n[bg:b]<Autopilot engaging>[/bg:b]',
    autopilotDisengaged: '\r\n[br]Autopilot disengaged — hostile drones![/br]',
    autopilotCancelled: '\r\n[br]Autopilot cancelled.[/br]',
    autopilotResuming: '[bc]Autopilot resuming...[/bc]',
    autopilotWarping: '\r\n[y]Auto-warping to sector [by]{sector}[/by][/y]',
    autopilotArrived: '\r\n[bc]Arriving at sector [by]{sector}[/by]. Autopilot disengaging.[/bc]',
    noPathFound: '\r\n[br]No path found to that sector.[/br]',
    alreadyInSector: '\r\n[y]You are already in that sector.[/y]',

    hyperspaceJump:
        '\r\n[bg]Hyperspace jump![/bg] Arrived in sector [bc]{sector}[/bc]. Fuel used: [by]{fuel}[/by], Turns: [by]{turns}[/by]',

    noPreviousSector: '\r\n[br]No previous sector to return to.[/br]',

    playerIn: '\r\n[by][bm]{name}[/bm] warps into the sector.[/by]',
    playerOut: '\r\n[y][bm]{name}[/bm] warps out of the sector.[/y]',
});
