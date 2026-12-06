import { makeDomain } from './_domain.js';

export const MAIL = makeDomain('MAIL', {
    mailConnectHint:
        '[by]You have {count} new message{s}.[/by] [g]Press[/g] [by]C[/by][mg],[/mg][by]M[/by] [g]to read.[/g]',
    mailConnectNone: '[g]No new messages since your last visit.[/g]',
    mailReadHeader: '\r\n[bc]<Read messages>[/bc]',
    mailReadEmpty: '[g]Your inbox is empty.[/g]',
    mailReceivedFromHeader: 'Received from [by]{name}[/by] at [by]{time}[/by]:',
    mailBodyLine: '> {line}',
    mailDeletePrompt:
        '\r\n[mg][Pause][/mg] [by]- Delete messages?[/by] [mg]([/mg][by]Y[/by]/[by]N[/by][mg]) [N][/mg] ',
    hailWhoPrompt: '\r\n[by]Who do you want to send a message to?[/by]',
    hailNamePrompt: '[by]Which Trader ? (Full or Partial Name) - [/by]',
    hailRequesting: '\r\n[mg]Requesting comm-link with[/mg] [by]{name}[/by]',
    hailEstablished: '[bc]Secure comm-link established, Captain.[/bc]',
    hailNotResponding: '[mg]{name} is not responding, Captain.[/mg]',
    hailReroutingMail: '\r\n[mg]Rerouting message to Galactic M.A.I.L. Server.[/mg]',
    hailTypePrivateBanner:
        '\r\n[by]Type private message [<ENTER> to send line. Blank line to end transmission][/by]',
    hailTypeMailBanner:
        '\r\n[by]Type M.A.I.L. message [<ENTER> to send line. Blank line to end transmission][/by]',
    hailTerminated: '\r\n[bc]Secure comm-link terminated.[/bc]',
    hailQueued: '\r\n[bc]Message queued for delivery.[/bc]',
    hailEmpty: '[g]No message; comm-link aborted.[/g]',
    hailLinePromptOnline: '[by]P:[/by] ',
    hailLinePromptOffline: '[by]M:[/by] ',
    hailNotFound: '\r\n[br]No trader by that name.[/br]',
    hailAmbiguous: '\r\n[mg]Multiple matches:[/mg] [by]{matches}[/by]',
    hailSelf: '\r\n[mg]You cannot hail yourself, Captain.[/mg]',
    hailIncomingHeader: '\r\n[bc]<<< Incoming hail from[/bc] [by]{name}[/by] [bc]>>>[/bc]',
    hailIncomingBody: '[by]>[/by] {line}',
    clanMemoNotification: '\r\n[bc]You have a corporate memo from {name} in your inbox.[/bc]',
    clanMailServerEstablishing: '\r\n[mg]Establishing connection with Clan mail server.[/mg]',
    clanMemoTypeBanner:
        '\r\n[by]Type memo [<ENTER> to send line. Blank line to end transmission][/by]',
    clanMemoLinePrompt: '[by]M:[/by] ',
    noticeHeader: '\r\n[bc]Notice from[/bc] [by]{name}[/by][bc]:[/bc]',
    noticeBodyLine: '{line}',
});
