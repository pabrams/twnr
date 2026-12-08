// Client-agnostic script engine: observes server envelopes, fires triggers, runs steps.
// Presentation goes through ScriptHost.print as semantic events; the host owns wording and color.

import { Commands } from './protocol/index.js';
import type {
    ClientEnvelope,
    Script,
    ScriptPredicate,
    ScriptStep,
    ServerEnvelope,
} from './protocol/index.js';

export type ScriptEvent = { script: string } & (
    | { kind: 'armed' }
    | { kind: 'stopped' }
    | { kind: 'finished' }
    | { kind: 'print'; text: string }
    | { kind: 'sending'; command: string; args: Record<string, unknown> }
    | { kind: 'badCommand'; command: string }
    | { kind: 'timedOut'; waitType: string }
);

export type ScriptHost = {
    send: (msg: ClientEnvelope) => void;
    print: (event: ScriptEvent) => void;
};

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

/** A `?` segment picks a random element of an array. */
function getField(msg: unknown, path: string): unknown {
    let value: unknown = msg;
    for (const part of path.split('.')) {
        if (value === null || typeof value !== 'object') return undefined;
        if (part === '?') {
            if (!Array.isArray(value) || value.length === 0) return undefined;
            value = value[Math.floor(Math.random() * value.length)];
            continue;
        }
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

export function startScript(
    host: ScriptHost,
    state: ScriptsState,
    def: Script,
    params: Record<string, unknown>,
): void {
    const active: ActiveScript = {
        def,
        vars: { ...params },
        busy: false,
        stopped: false,
        waiter: null,
    };
    state.active = active;
    host.print({ script: def.name, kind: 'armed' });
    if (def.init && def.init.length > 0) {
        active.busy = true;
        void runSteps(host, state, active, def.init)
            .catch(() => stopScript(host, state))
            .finally(() => {
                active.busy = false;
            });
    }
}

export function stopScript(host: ScriptHost, state: ScriptsState): void {
    const active = state.active;
    if (!active) return;
    active.stopped = true;
    if (active.waiter) {
        clearTimeout(active.waiter.timer);
        active.waiter.resolve(null);
        active.waiter = null;
    }
    state.active = null;
    host.print({ script: active.def.name, kind: 'stopped' });
}

/** Feed every incoming envelope (including refusals) to the active script. */
export function scriptsOnEnvelope(
    host: ScriptHost,
    state: ScriptsState,
    msg: ServerEnvelope,
): void {
    const active = state.active;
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
        void runSteps(host, state, active, trigger.do)
            .catch(() => stopScript(host, state))
            .finally(() => {
                active.busy = false;
            });
        return;
    }
}

async function runSteps(
    host: ScriptHost,
    state: ScriptsState,
    active: ActiveScript,
    steps: ScriptStep[],
): Promise<void> {
    const name = active.def.name;
    for (const step of steps) {
        if (active.stopped) return;
        if ('print' in step) {
            host.print({
                script: name,
                kind: 'print',
                text: String(subst(step.print, active.vars)),
            });
        } else if ('send' in step) {
            if (!COMMAND_WIRE_TYPES.has(step.send)) {
                host.print({ script: name, kind: 'badCommand', command: step.send });
                stopScript(host, state);
                return;
            }
            const args: Record<string, unknown> = {};
            for (const [key, value] of Object.entries(step.args ?? {})) {
                args[key] = subst(value, active.vars);
            }
            if (active.def.echoSends !== false) {
                host.print({ script: name, kind: 'sending', command: step.send, args });
            }
            host.send({ type: step.send, ...args } as ClientEnvelope);
        } else if ('waitFor' in step) {
            const msg = await new Promise<ServerEnvelope | null>((resolve) => {
                active.waiter = {
                    type: step.waitFor,
                    when: step.when,
                    resolve,
                    timer: setTimeout(() => {
                        if (active.waiter?.resolve === resolve) active.waiter = null;
                        host.print({ script: name, kind: 'timedOut', waitType: step.waitFor });
                        resolve(null);
                    }, step.timeoutMs ?? 10_000),
                };
            });
            if (active.stopped) return;
            if (msg === null) {
                stopScript(host, state);
                return;
            }
            capture(msg, step.capture, active.vars);
        } else if ('delay' in step) {
            const ms = Number(subst(step.delay, active.vars));
            await new Promise((resolve) => setTimeout(resolve, ms));
        } else if ('repeat' in step) {
            const times = Number(subst(step.repeat, active.vars));
            for (let i = 0; i < times; i++) {
                if (active.stopped) return;
                await runSteps(host, state, active, step.do);
            }
        } else if ('stop' in step) {
            host.print({ script: name, kind: 'finished' });
            active.stopped = true;
            state.active = null;
            return;
        }
    }
}
