import { Commands } from '@twnr/shared';
import type {
    ClientEnvelope,
    Script,
    ScriptPredicate,
    ScriptStep,
    ServerEnvelope,
} from '@twnr/shared';
import type { GameContext } from '../types.js';
import { render } from '../renderer.js';
import { SCRIPT } from '../messages/index.js';

type ScriptsCtx = Pick<GameContext, 'io' | 'scripts'>;

type Waiter = {
    type: string;
    when?: ScriptPredicate[];
    resolve: (msg: ServerEnvelope | null) => void;
    timer: ReturnType<typeof setTimeout>;
};

export type ActiveScript = {
    def: Script;
    vars: Record<string, unknown>;
    /** A trigger body is executing; triggers don't re-arm until it finishes. */
    busy: boolean;
    stopped: boolean;
    waiter: Waiter | null;
};

export type ScriptsState = { active: ActiveScript | null };

const COMMAND_WIRE_TYPES: ReadonlySet<string> = new Set(
    Object.values(Commands).map((def) => def.name),
);

function getField(msg: unknown, path: string): unknown {
    let value: unknown = msg;
    for (const part of path.split('.')) {
        if (value === null || typeof value !== 'object') return undefined;
        value = (value as Record<string, unknown>)[part];
    }
    return value;
}

/** "{var}" alone keeps the variable's type; embedded placeholders interpolate as text. */
function subst(value: unknown, vars: Record<string, unknown>): unknown {
    if (typeof value !== 'string') return value;
    const whole = /^\{(\w+)\}$/.exec(value);
    if (whole) return vars[whole[1]] ?? value;
    return value.replace(/\{(\w+)\}/g, (raw, name: string) => {
        const v = vars[name];
        return v === undefined ? raw : String(v);
    });
}

function matches(
    msg: ServerEnvelope,
    when: ScriptPredicate[],
    vars: Record<string, unknown>,
): boolean {
    return when.every((p) => {
        const actual = getField(msg, p.field);
        if (p.eq !== undefined) return actual === subst(p.eq, vars);
        if (p.ne !== undefined) return actual !== subst(p.ne, vars);
        if (p.lt !== undefined)
            return typeof actual === 'number' && actual < Number(subst(p.lt, vars));
        if (p.gt !== undefined)
            return typeof actual === 'number' && actual > Number(subst(p.gt, vars));
        return true;
    });
}

function capture(
    msg: ServerEnvelope,
    spec: Record<string, string> | undefined,
    vars: Record<string, unknown>,
): void {
    if (!spec) return;
    for (const [name, path] of Object.entries(spec)) vars[name] = getField(msg, path);
}

function say(ctx: ScriptsCtx, template: string, extra: Record<string, unknown> = {}): void {
    const name = ctx.scripts.active?.def.name ?? '?';
    ctx.io.term.writeln(render(template, { name, ...extra }));
}

export function startScript(ctx: ScriptsCtx, def: Script, params: Record<string, unknown>): void {
    ctx.scripts.active = { def, vars: { ...params }, busy: false, stopped: false, waiter: null };
    say(ctx, SCRIPT.armed);
}

export function stopScript(ctx: ScriptsCtx): void {
    const active = ctx.scripts.active;
    if (!active) return;
    active.stopped = true;
    if (active.waiter) {
        clearTimeout(active.waiter.timer);
        active.waiter.resolve(null);
        active.waiter = null;
    }
    ctx.scripts.active = null;
    ctx.io.term.writeln(render(SCRIPT.stopped, { name: active.def.name }));
}

/** Feed every incoming envelope (including refusals) to the active script. */
export function scriptsOnEnvelope(ctx: ScriptsCtx, msg: ServerEnvelope): void {
    const active = ctx.scripts.active;
    if (!active || active.stopped) return;

    const waiter = active.waiter;
    if (waiter && msg.type === waiter.type) {
        if ('outcome' in msg && msg.outcome === 'refused') {
            clearTimeout(waiter.timer);
            active.waiter = null;
            waiter.resolve(null);
            return;
        }
        if (!waiter.when || matches(msg, waiter.when, active.vars)) {
            clearTimeout(waiter.timer);
            active.waiter = null;
            waiter.resolve(msg);
            return;
        }
    }

    if (active.busy) return;
    for (const trigger of active.def.triggers) {
        if (msg.type !== trigger.on) continue;
        if (trigger.when && !matches(msg, trigger.when, active.vars)) continue;
        capture(msg, trigger.capture, active.vars);
        active.busy = true;
        void runSteps(ctx, active, trigger.do)
            .catch(() => stopScript(ctx))
            .finally(() => {
                active.busy = false;
            });
        return;
    }
}

async function runSteps(ctx: ScriptsCtx, active: ActiveScript, steps: ScriptStep[]): Promise<void> {
    for (const step of steps) {
        if (active.stopped) return;
        if ('print' in step) {
            say(ctx, SCRIPT.print, { text: subst(step.print, active.vars) });
        } else if ('send' in step) {
            if (!COMMAND_WIRE_TYPES.has(step.send)) {
                say(ctx, SCRIPT.badCommand, { command: step.send });
                stopScript(ctx);
                return;
            }
            const args: Record<string, unknown> = {};
            for (const [key, value] of Object.entries(step.args ?? {})) {
                args[key] = subst(value, active.vars);
            }
            if (active.def.echoSends !== false) {
                const argText = Object.entries(args)
                    .map(([key, value]) => `${key}: ${String(value)}`)
                    .join(', ');
                say(ctx, SCRIPT.sending, {
                    command: step.send,
                    args: argText === '' ? '' : ` (${argText})`,
                });
            }
            ctx.io.sendMsg({ type: step.send, ...args } as ClientEnvelope);
        } else if ('waitFor' in step) {
            const msg = await new Promise<ServerEnvelope | null>((resolve) => {
                active.waiter = {
                    type: step.waitFor,
                    when: step.when,
                    resolve,
                    timer: setTimeout(() => {
                        if (active.waiter?.resolve === resolve) active.waiter = null;
                        say(ctx, SCRIPT.timedOut, { type: step.waitFor });
                        resolve(null);
                    }, step.timeoutMs ?? 10_000),
                };
            });
            if (active.stopped) return;
            if (msg === null) {
                stopScript(ctx);
                return;
            }
            capture(msg, step.capture, active.vars);
        } else if ('repeat' in step) {
            const times = Number(subst(step.repeat, active.vars));
            for (let i = 0; i < times; i++) {
                if (active.stopped) return;
                await runSteps(ctx, active, step.do);
            }
        } else if ('stop' in step) {
            say(ctx, SCRIPT.finished);
            active.stopped = true;
            ctx.scripts.active = null;
            return;
        }
    }
}
