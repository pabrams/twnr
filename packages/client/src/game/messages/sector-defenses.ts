import { makeDomain } from './_domain.js';

export const DEFENSES = makeDomain('DEFENSES', {
    deployDronesInfo:
        '[g]You have [by]{total}[/by] drones available.[/g]\r\n' +
        '[g]Your ship can support a maximum of [by]{max}[/by] drones, so you have to leave at least [by]{minInSector}[/by].[/g]',

    deployDronesPrompt: '[g]How many drones do you want defending this sector? [{minInSector}][/g]',
    deployOwnershipPrompt:
        '\r\n[mg]Deploy as ([/mg][by]P[/by][mg]ersonal, [/mg][by]C[/by][mg]lan, [/mg][by]Q[/by][mg]) [/mg][by]?[/by] ',
    droneTypePrompt:
        '\r\n[mg]Deployment: ([/mg][by]D[/by][mg])efensive, ([/mg][by]O[/by][mg])ffensive or ([/mg][by]T[/by][mg])oll?[/mg] [mg][[/mg][by]D[/by][mg]][/mg] ',

    deployDronesResult:
        '\r\n[bc]Done. You have [by]{ship}[/by] drones in close support and [by]{sector}[/by] defending the sector.[/bc]',

    handleMinesInfo:
        '[g]{label} mines — [by]{ship}[/by] on ship, [by]{sector}[/by] in sector ' +
        '([by]{total}[/by] total available, ship capacity [by]{max}[/by]).[/g]',
    handleMinesPrompt: '[g]How many {label} mines should be in this sector? (Q to cancel) [/g]',
    deployMineResult:
        '\r\n[bc]{label} mines — [by]{ship}[/by] on ship, [by]{sector}[/by] in sector.[/bc]',

    mineTypePrompt:
        '[mg]Handle ([/mg][by]P[/by][mg])roximity or ([/mg][by]L[/by][mg])impet mines?[/mg] ',
    buyMineTypePrompt:
        '[mg]Mines: ([/mg][by]P[/by][mg])roximity or ([/mg][by]L[/by][mg])impet?[/mg] ',
    disruptorTargetPrompt: '[mg]Mine disruptor — adjacent target sector? (Q to cancel)[/mg] ',
    disruptorPulse:
        '[g]Disruptor pulse to sector [bc]{sector}[/bc]: removed [bc]{removed}[/bc] proximity mine(s) ([bc]{remaining}[/bc] remaining).[/g]',
    proximityHitDestroyed:
        '[br]*** {detonations} proximity mine(s) detonated for {damage} damage. Ship destroyed! ***[/br]',
    proximityHit:
        '[y]{detonations} proximity mine(s) detonated for {damage} damage (drones -{drones}, shields -{shields}).[/y]',
    limpetLatched:
        '[g]One of your limpet mines latched onto [bc]{target}[/bc] in sector [bc]{sector}[/bc].[/g]',
    seekerVictimNotice: '\r\n[y]You hear a faint metallic thud...[/y]',

    alertIntrusion:
        'Deployed drones in sector [bc]{sector}[/bc] report [bm]{intruder}[/bm] warped into the sector.',
    alertAttacked:
        '[bm]{intruder}[/bm] destroyed [by]{lost}[/by] of your drones in sector [bc]{sector}[/bc]!',
    alertDestroyed: '[bm]{intruder}[/bm] destroyed all your drones in sector [bc]{sector}[/bc]!',
    alertRetreated:
        'Drones in sector [bc]{sector}[/bc] report [bm]{intruder}[/bm] retreated from the sector.',
    alertAmbushed:
        'Your drones ambushed [bm]{intruder}[/bm] in sector [bc]{sector}[/bc]! [by]{lost}[/by] drone(s) were spent; [by]{remaining}[/by] remain.',
    alertAmbushedKill:
        'Your drones ambushed and destroyed [bm]{intruder}[/bm] in sector [bc]{sector}[/bc]! [by]{lost}[/by] drone(s) were spent; [by]{remaining}[/by] remain.',
    alertTollPaid:
        '[bm]{intruder}[/bm] paid your drones a toll of [by]{toll}[/by] credits in sector [bc]{sector}[/bc].',
    alertMinesDetonated:
        '[bm]{intruder}[/bm] hit [by]{lost}[/by] of your mines in sector [bc]{sector}[/bc]. [by]{remaining}[/by] remain.',
    alertMinesDetonatedKill:
        '[bm]{intruder}[/bm] hit [by]{lost}[/by] of your mines in sector [bc]{sector}[/bc] and was destroyed! [by]{remaining}[/by] remain.',
    alertMinesDisrupted:
        '[bm]{intruder}[/bm] disrupted [by]{lost}[/by] of your mines in sector [bc]{sector}[/bc]. [by]{remaining}[/by] remain.',
    alertLimpetRemoved:
        "Your limpet mine attached to [bm]{name}[/bm]'s ship was removed at the starbase.",

    dronesDeployed: '\r\n[y][bm]{name}[/bm] deploys some drones.[/y]',
    dronesCollectedSome: '\r\n[y][bm]{name}[/bm] collects some of the deployed drones.[/y]',
    dronesCollectedAll: '\r\n[y][bm]{name}[/bm] collects the deployed drones.[/y]',
    minesDeployed: '\r\n[y][bm]{name}[/bm] deploys some mines.[/y]',
    minesCollectedSome: '\r\n[y][bm]{name}[/bm] collects some of the deployed mines.[/y]',
    minesCollectedAll: '\r\n[y][bm]{name}[/bm] collects the deployed mines.[/y]',
});
