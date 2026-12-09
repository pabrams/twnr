import { makeDomain } from './_domain.js';

export const COMBAT = makeDomain('COMBAT', {
    attackNoTargets: '\r\n[br]No other players in this sector.[/br]',
    attackTargetPrompt:
        "[by]Attack {name}'s {ship} ({drones}-{targetDrones})[/by] [mg]([/mg][by]Y[/by]/[by]N[/by][mg])[/mg] [mg][[/mg][by]N[/by][mg]][/mg][by]?[/by] ",
    attackQtyPrompt:
        '[by]How many drones do you wish to use (0 to {max})[/by] [mg][[/mg][by]0[/by][mg]][/mg][by]?[/by] ',
    attackDronesLost: '[g]You lost [by]{lost}[/by] drone(s), [by]{remaining}[/by] remain.[/g]',
    attackDronesDestroyed:
        '[g]You destroyed [by]{destroyed}[/by] enemy drones, [by]{remaining}[/by] remain.[/g]',
    attackShipDestroyed: "[br]You destroyed {name}'s {ship}![/br]",

    droneEncounterIntro: '[br]You have to destroy the drones to remain in this sector.[/br]',
    tollEncounterIntro:
        '[br]The drones demand a toll of [by]{toll}[/by] credits for you to remain in this sector.[/br]',
    droneEncounterStatus:
        '[by]Your drones:[/by] [g]{ship}[/g] [by]vs. theirs:[/by] [br]{sector}[/br]',
    droneNoDrones: '[br]You have no drones! You must retreat or surrender.[/br]',
    droneNoDronesToll: '[br]You have no drones! You must pay the toll, retreat or surrender.[/br]',
    droneEncounterPrompt:
        '\r\n[mg]Option?[/mg] [mg]([/mg][by]A[/by][mg],[/mg][by]D[/by][mg],[/mg][by]I[/by][mg],[/mg][by]R[/by][mg],[/mg][by]S[/by][mg],[/mg][by]?[/by][mg])[/mg] [mg][[/mg][by]?[/by][mg]][/mg] ',
    tollEncounterPrompt:
        '\r\n[mg]Option?[/mg] [mg]([/mg][by]A[/by][mg],[/mg][by]D[/by][mg],[/mg][by]I[/by][mg],[/mg][by]R[/by][mg],[/mg][by]S[/by][mg],[/mg][by]T[/by][mg],[/mg][by]?[/by][mg])[/mg] [mg][[/mg][by]?[/by][mg]][/mg] ',

    offensiveAmbush: '[br]The drones in this sector swarm your ship![/br]',
    ambushLosses:
        '[g]You lost [by]{shields}[/by] shield(s) and [by]{drones}[/by] drone(s) to the ambush.[/g]',
    ambushDronesDestroyed:
        '[g]The attack cost them [by]{destroyed}[/by] drone(s); [by]{remaining}[/by] remain.[/g]',

    tollNotDemanded: '[br]These drones demand no toll.[/br]',
    tollConfirm:
        '[by]Pay the toll of {toll} credits?[/by] [mg]([/mg][by]Y[/by]/[by]N[/by][mg])[/mg] [mg][[/mg][by]N[/by][mg]][/mg][by]:[/by] ',
    tollPaid:
        '[g]You pay the toll of [by]{paid}[/by] credits. [by]{remaining}[/by] credits remain.[/g]',

    droneRoundLost: '[g]You lost [by]{lost}[/by] drone(s).[/g]',
    droneRoundDestroyed: '[g]You destroyed [by]{destroyed}[/by] enemy drones.[/g]',
    droneRoundVictory: '[bg]You destroyed all the drones.[/bg]',

    surrenderDronesLeft: '[br]You still have some drones left![/br]',
    surrenderConfirm:
        '[by]Are you sure you want to surrender?[/by] [mg]([/mg][by]Y[/by]/[by]N[/by][mg])[/mg] [mg][[/mg][by]N[/by][mg]][/mg][by]:[/by] ',
    surrendered: '[br]You surrender. Your ship is forfeit.[/br]',
    encounterOver: '[g]The hostile drones are gone.[/g]',

    selfDestructConfirm:
        '[by]Are you sure you want to self-destruct?[/by] [mg]([/mg][by]Y[/by]/[by]N[/by][mg])[/mg] [mg][[/mg][by]N[/by][mg]][/mg][by]:[/by] ',
    selfDestructed: '[br]Your ship explodes in a brilliant flash.[/br]',

    retreated: '\r\n[by]Retreated to sector[/by] [bc]{sector}[/bc]',

    weaponsPoweringUp: '\r\n[br][bm]{attacker}[/bm] is powering up their weapon systems![/br]',
    droneWaveLaunched:
        '\r\n[y][bm]{attacker}[/bm] launches a wave of drones at [bm]{defender}[/bm].[/y]',

    alertShipAttacked:
        '[bm]{attacker}[/bm] attacked your ship in sector [bc]{sector}[/bc]! You lost [by]{shields}[/by] shield(s) and [by]{drones}[/by] drone(s).',
    alertShipShieldsLost:
        '[bm]{attacker}[/bm] attacked your ship in sector [bc]{sector}[/bc]! You lost [by]{shields}[/by] shield(s).',
    alertShipDronesLost:
        '[bm]{attacker}[/bm] attacked your ship in sector [bc]{sector}[/bc]! You lost [by]{drones}[/by] drone(s).',
    alertShipDestroyed:
        '[br]*** [bm]{attacker}[/bm] destroyed your ship in sector [bc]{sector}[/bc]! ***[/br]',
});
