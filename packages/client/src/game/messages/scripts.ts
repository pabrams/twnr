import { makeDomain } from './_domain.js';

export const SCRIPT = makeDomain('SCRIPT', {
    armed: '\r\n[bc]<Script {name}>[/bc] [g]armed.[/g]',
    stopped: '\r\n[bc]<Script {name}>[/bc] [y]stopped.[/y]',
    finished: '\r\n[bc]<Script {name}>[/bc] [bg]finished.[/bg]',
    print: '\r\n[bc]<Script {name}>[/bc] [g]{text}[/g]',
    sending: '\r\n[bc]<Script {name}>[/bc] [y]-> {command}[/y][g]{args}[/g]',
    timedOut: '\r\n[bc]<Script {name}>[/bc] [br]timed out waiting for {type}.[/br]',
    refused: '\r\n[bc]<Script {name}>[/bc] [y]{type} refused: {reason}.[/y]',
    badCommand: '\r\n[bc]<Script {name}>[/bc] [br]unknown command "{command}".[/br]',

    listHeader: '\r\n[bc]=== Scripts ===[/bc]',
    listRow: '  [by]{index}[/by]  [bc]{name}[/bc] [g]{description}[/g]',
    listEmpty: '[g]No scripts available.[/g]',
    runningNotice: '\r\n[y]Script [bc]{name}[/bc] is running.[/y]',
    stopPrompt: '[by]Stop it?[/by] [mg]([/mg][by]Y[/by]/[by]N[/by][mg]) [N][/mg] ',
    pickPrompt:
        '\r\n[mg]Run which script? ([/mg][by]#[/by][mg],[/mg][by]Q[/by][mg])[/mg] [by]?[/by] ',
    notFound: '[br]Script not found.[/br]',
});
