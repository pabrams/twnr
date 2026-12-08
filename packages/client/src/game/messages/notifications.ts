import { makeDomain } from './_domain.js';

export const NOTIFY = makeDomain('NOTIFY', {
    connected: '[g]Connected to TWNR.[/g]',
    connectionError: '\r\n[br]Connection error.[/br]',
    connectionDropped: '\r\n[br]*** Connection dropped: {reason} ***[/br]',
    connectionDroppedNoReason: '\r\n[br]*** Connection dropped ***[/br]',
    respawnWait: 'Ship destroyed; respawn in {duration}',
    reconnectPrompt:
        '\r\n[y]Press [by]<Enter>[/by] to re-enter the universe, or [by]<Esc>[/by] to leave.[/y]',
    leavePrompt: '\r\n[y]Press [by]<Esc>[/by] to leave.[/y]',
    reconnecting: '\r\n[bc]Reconnecting...[/bc]',
    deletingGuest:
        '\r\n[by]*** Your guest account ([bm]{name}[/bm]) may be deleted at any time ***[/by]',

    welcome: '\r\n[bg]Welcome, {name}.[/bg]',
    welcomeGuest:
        '\r\n[by]*** Guest demo account ***[/by]' +
        '\r\n[y]This account and its progress may be deleted at any time after you log out or disconnect.[/y]' +
        '\r\n[y]Register an email account to keep your progress.[/y]',
    goodbye: '\r\n[br]Disconnecting...[/br]',

    quitConfirm:
        '\r\n[by]Are you sure you want to quit?[/by] [mg]([/mg][by]Y[/by]/[by]N[/by][mg])[/mg] [mg][[/mg][by]N[/by][mg]][/mg] ',
});
