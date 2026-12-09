// Client-agnostic script engine: observes server envelopes, fires triggers, runs steps.
// Presentation goes through ScriptHost.print as semantic events; the host owns wording and color.
//
// Refusal policy: a refusal that lands on a waitFor aborts the running sequence and is
// offered to the script's triggers, so scripts can react per reason; if no trigger claims
// it, the script stops. Hosts that own the connection (bots) also stop on unclaimed
// refusals outside a waitFor, since every refusal there is the script's own doing.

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
    | { kind: 'refused'; replyType: string; reason: string }
);

/** Default plain-text rendering of a script event, for hosts without their own styling. */
export function formatScriptEvent(ev: ScriptEvent): string {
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

export type ScriptHost = {
    send: (msg: ClientEnvelope) => void;
    print: (event: ScriptEvent) => void;
    /** The script is this connection's only command sender (e.g. a bot). */
    ownsConnection?: boolean;
};

type WaitResult =
    | { got: ServerEnvelope }
    | { refused: ServerEnvelope }
    | { timedOut: true }
    | { cancelled: true };

type Waiter = {
    type: string;
    when?: ScriptPredicate[];
    resolve: (result: WaitResult) => void;
    timer: ReturnType<typeof setTimeout>;
};

export type ActiveScript = {
    def: Script;
    vars: Record<string, unknown>;
    /** A trigger body is executing; triggers don't re-arm until it finishes. */
    busy: boolean;
    stopped: boolean;
    waiter: Waiter | null;
    timers: ReturnType<typeof setInterval>[];
    /** A refusal cancels the running steps; it's held here until they return, then triggers may react to it. */
    pendingRefusal: ServerEnvelope | null;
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
        if (p.in !== undefined) return p.in.some((v) => actual === subst(v, vars));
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

function refusalReason(msg: ServerEnvelope): string {
    const reason = (msg as { reason?: unknown }).reason;
    return typeof reason === 'string' ? reason : 'unknown';
}

function clearTimers(active: ActiveScript): void {
    for (const timer of active.timers) clearInterval(timer);
    active.timers = [];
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
        timers: [],
        pendingRefusal: null,
    };
    state.active = active;
    host.print({ script: def.name, kind: 'armed' });
    for (const trigger of def.triggers) {
        if (!('everyMs' in trigger)) continue;
        active.timers.push(
            setInterval(() => {
                if (active.stopped || active.busy) return;
                runBody(host, state, active, trigger.do);
            }, trigger.everyMs),
        );
    }
    if (def.init && def.init.length > 0) runBody(host, state, active, def.init);
}

export function stopScript(host: ScriptHost, state: ScriptsState): void {
    const active = state.active;
    if (!active) return;
    active.stopped = true;
    clearTimers(active);
    if (active.waiter) {
        clearTimeout(active.waiter.timer);
        active.waiter.resolve({ cancelled: true });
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
            host.print({
                script: active.def.name,
                kind: 'refused',
                replyType: msg.type,
                reason: refusalReason(msg),
            });
            waiter.resolve({ refused: msg });
            return;
        }
        if (!waiter.when || matches(msg, waiter.when, active.vars)) {
            clearTimeout(waiter.timer);
            active.waiter = null;
            waiter.resolve({ got: msg });
            return;
        }
    }

    if (active.busy) return;
    if (dispatchTriggers(host, state, active, msg)) return;
    if (host.ownsConnection && 'outcome' in msg && msg.outcome === 'refused') {
        host.print({
            script: active.def.name,
            kind: 'refused',
            replyType: msg.type,
            reason: refusalReason(msg),
        });
        stopScript(host, state);
    }
}

function dispatchTriggers(
    host: ScriptHost,
    state: ScriptsState,
    active: ActiveScript,
    msg: ServerEnvelope,
): boolean {
    for (const trigger of active.def.triggers) {
        if (!('on' in trigger)) continue;
        if (msg.type !== trigger.on) continue;
        if (trigger.when && !matches(msg, trigger.when, active.vars)) continue;
        capture(msg, trigger.capture, active.vars);
        runBody(host, state, active, trigger.do);
        return true;
    }
    return false;
}

function runBody(
    host: ScriptHost,
    state: ScriptsState,
    active: ActiveScript,
    steps: ScriptStep[],
): void {
    active.busy = true;
    void runSteps(host, state, active, steps)
        .catch(() => {
            stopScript(host, state);
            return 'done' as const;
        })
        .then((result) => {
            active.busy = false;
            if (result !== 'abort') return;
            const msg = active.pendingRefusal;
            active.pendingRefusal = null;
            if (!msg || active.stopped) return;
            if (!dispatchTriggers(host, state, active, msg)) stopScript(host, state);
        });
}

async function runSteps(
    host: ScriptHost,
    state: ScriptsState,
    active: ActiveScript,
    steps: ScriptStep[],
): Promise<'done' | 'abort'> {
    const name = active.def.name;
    for (const step of steps) {
        if (active.stopped) return 'done';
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
                return 'done';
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
            const result = await new Promise<WaitResult>((resolve) => {
                active.waiter = {
                    type: step.waitFor,
                    when: step.when,
                    resolve,
                    timer: setTimeout(() => {
                        if (active.waiter?.resolve === resolve) active.waiter = null;
                        host.print({ script: name, kind: 'timedOut', waitType: step.waitFor });
                        resolve({ timedOut: true });
                    }, step.timeoutMs ?? 10_000),
                };
            });
            if (active.stopped || 'cancelled' in result) return 'done';
            if ('timedOut' in result) {
                stopScript(host, state);
                return 'done';
            }
            if ('refused' in result) {
                active.pendingRefusal = result.refused;
                return 'abort';
            }
            capture(result.got, step.capture, active.vars);
        } else if ('delay' in step) {
            const ms = Number(subst(step.delay, active.vars));
            await new Promise((resolve) => setTimeout(resolve, ms));
        } else if ('repeat' in step) {
            const times = Number(subst(step.repeat, active.vars));
            for (let i = 0; i < times; i++) {
                if (active.stopped) return 'done';
                if ((await runSteps(host, state, active, step.do)) === 'abort') return 'abort';
            }
        } else if ('stop' in step) {
            host.print({ script: name, kind: 'finished' });
            active.stopped = true;
            clearTimers(active);
            state.active = null;
            return 'done';
        }
    }
    return 'done';
}
