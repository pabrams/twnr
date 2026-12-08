// Headless bot: connects over the normal wire, fetches a script from the server
// library, and runs it with the shared engine. Output is plain text lines.

import { WebSocket } from 'ws';
import { Commands, ScriptSchema, scriptsOnEnvelope, startScript } from '@twnr/shared';
import type {
    ClientEnvelope,
    Script,
    ScriptEvent,
    ScriptHost,
    ScriptsState,
    ServerEnvelope,
} from '@twnr/shared';
import type { Session } from './session.js';
import { AUTH_COOKIE_NAME, toWsUrl } from './connect.js';

function formatEvent(ev: ScriptEvent): string {
    switch (ev.kind) {
        case 'armed':
            return `[${ev.script}] armed`;
        case 'stopped':
            return `[${ev.script}] stopped`;
        case 'finished':
            return `[${ev.script}] finished`;
        case 'print':
            return `[${ev.script}] ${ev.text}`;
        case 'sending': {
            const args = Object.entries(ev.args)
                .map(([k, v]) => `${k}: ${String(v)}`)
                .join(', ');
            return `[${ev.script}] -> ${ev.command}${args ? ` (${args})` : ''}`;
        }
        case 'badCommand':
            return `[${ev.script}] unknown command "${ev.command}"`;
        case 'timedOut':
            return `[${ev.script}] timed out waiting for ${ev.waitType}`;
        case 'refused':
            return `[${ev.script}] ${ev.replyType} refused: ${ev.reason}`;
    }
}

function resolveParams(script: Script, given: Record<string, string>): Record<string, unknown> {
    const params: Record<string, unknown> = { ...given };
    for (const p of script.params ?? []) {
        const raw = given[p.name];
        if (raw === undefined) {
            throw new Error(`missing --param ${p.name}=... (${p.prompt})`);
        }
        if (p.type === 'number') {
            const n = Number(raw);
            if (Number.isNaN(n)) throw new Error(`--param ${p.name} must be a number`);
            params[p.name] = n;
        }
    }
    return params;
}

export type BotOpts = {
    params: Record<string, string>;
    debug?: boolean;
    /** Prefix for every output line; the supervisor passes the bot's name. */
    label?: string;
};

export async function runBot(
    session: Session,
    universeId: number,
    scriptName: string,
    opts: BotOpts,
): Promise<number> {
    const ws = new WebSocket(toWsUrl(session.host, universeId), {
        headers: { Cookie: `${AUTH_COOKIE_NAME}=${session.token}` },
    });
    const state: ScriptsState = { active: null };
    let exitCode = 0;
    let phase: 'connecting' | 'fetching' | 'running' = 'connecting';
    const tag = opts.label ? `[${opts.label}] ` : '';

    const host: ScriptHost = {
        ownsConnection: true,
        send: (msg) => {
            if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
        },
        print: (ev) => {
            process.stdout.write(tag + formatEvent(ev) + '\n');
            if (ev.kind === 'stopped' || ev.kind === 'finished') {
                // Give the last send's reply a beat to land in the server log, then leave.
                setTimeout(() => {
                    if (ws.readyState === WebSocket.OPEN) ws.close(1000);
                }, 250);
            }
        },
    };

    return new Promise((resolve) => {
        ws.on('message', (data) => {
            const raw = data.toString();
            if (opts.debug) process.stderr.write(`${tag}[recv] ${raw}\n`);
            let msg: ServerEnvelope;
            try {
                msg = JSON.parse(raw) as ServerEnvelope;
            } catch {
                return;
            }

            if (phase === 'connecting') {
                phase = 'fetching';
                host.send({ type: Commands.GetScript.name, name: scriptName } as ClientEnvelope);
                return;
            }
            if (phase === 'fetching') {
                if (msg.type !== Commands.GetScript.reply.name) return;
                const body = msg as unknown as { outcome: string; script?: unknown };
                if (body.outcome !== 'ok') {
                    process.stderr.write(`${tag}script not on server: ${scriptName}\n`);
                    exitCode = 1;
                    ws.close(1000);
                    return;
                }
                const parsed = ScriptSchema.safeParse(body.script);
                if (!parsed.success) {
                    process.stderr.write(`${tag}server script failed validation: ${scriptName}\n`);
                    exitCode = 1;
                    ws.close(1000);
                    return;
                }
                let params: Record<string, unknown>;
                try {
                    params = resolveParams(parsed.data, opts.params);
                } catch (err) {
                    process.stderr.write(`${tag}${err instanceof Error ? err.message : err}\n`);
                    exitCode = 1;
                    ws.close(1000);
                    return;
                }
                phase = 'running';
                startScript(host, state, parsed.data, params);
                return;
            }
            scriptsOnEnvelope(host, state, msg);
        });

        ws.on('close', (code, reason) => {
            const reasonStr = reason.toString();
            if (reasonStr) process.stderr.write(`${tag}[ws closed] ${reasonStr}\n`);
            resolve(exitCode !== 0 ? exitCode : code === 1000 ? 0 : 1);
        });

        ws.on('error', (err) => {
            process.stderr.write(`${tag}[ws error] ${err.message}\n`);
            exitCode = 1;
        });
    });
}
