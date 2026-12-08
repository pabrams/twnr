// Thin adapter over the shared script engine: wires it to the socket and renders its events.

import {
    startScript as engineStart,
    stopScript as engineStop,
    scriptsOnEnvelope as engineOnEnvelope,
} from '@twnr/shared';
import type { Script, ScriptEvent, ScriptHost, ServerEnvelope } from '@twnr/shared';
import type { GameContext } from '../types.js';
import { render } from '../renderer.js';
import { SCRIPT } from '../messages/index.js';

export type { ActiveScript, ScriptsState } from '@twnr/shared';

type ScriptsCtx = Pick<GameContext, 'io' | 'scripts'>;

function renderEvent(ev: ScriptEvent): string {
    const name = ev.script;
    switch (ev.kind) {
        case 'armed':
            return render(SCRIPT.armed, { name });
        case 'stopped':
            return render(SCRIPT.stopped, { name });
        case 'finished':
            return render(SCRIPT.finished, { name });
        case 'print':
            return render(SCRIPT.print, { name, text: ev.text });
        case 'sending': {
            const argText = Object.entries(ev.args)
                .map(([key, value]) => `${key}: ${String(value)}`)
                .join(', ');
            return render(SCRIPT.sending, {
                name,
                command: ev.command,
                args: argText === '' ? '' : ` (${argText})`,
            });
        }
        case 'badCommand':
            return render(SCRIPT.badCommand, { name, command: ev.command });
        case 'timedOut':
            return render(SCRIPT.timedOut, { name, type: ev.waitType });
        case 'refused':
            return render(SCRIPT.refused, { name, type: ev.replyType, reason: ev.reason });
    }
}

function hostFor(ctx: ScriptsCtx): ScriptHost {
    return {
        send: (msg) => ctx.io.sendMsg(msg),
        print: (ev) => ctx.io.term.writeln(renderEvent(ev)),
    };
}

export function startScript(ctx: ScriptsCtx, def: Script, params: Record<string, unknown>): void {
    engineStart(hostFor(ctx), ctx.scripts, def, params);
}

export function stopScript(ctx: ScriptsCtx): void {
    engineStop(hostFor(ctx), ctx.scripts);
}

export function scriptsOnEnvelope(ctx: ScriptsCtx, msg: ServerEnvelope): void {
    engineOnEnvelope(hostFor(ctx), ctx.scripts, msg);
}
