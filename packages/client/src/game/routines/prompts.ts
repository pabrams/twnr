import type { GameContext } from '../types.js';
import { render } from '../renderer.js';
import { COMMON } from '../messages/index.js';

export type PromptCtx = Pick<GameContext, 'io' | 'input'>;

function parkLine(ctx: PromptCtx): Promise<string | null> {
    const promise = new Promise<string | null>((resolve) => {
        ctx.input.pendingResolver = { mode: 'line', resolve };
    });
    // The prompt is parked: feed it any keystrokes buffered while the routine ran.
    ctx.input.requestDrain();
    return promise;
}

function parkChar(ctx: PromptCtx): Promise<string | null> {
    const promise = new Promise<string | null>((resolve) => {
        ctx.input.pendingResolver = { mode: 'char', resolve };
    });
    ctx.input.requestDrain();
    return promise;
}

export async function askLine(ctx: PromptCtx, prompt: string): Promise<string | null> {
    ctx.io.term.write(prompt);
    const line = await parkLine(ctx);
    if (line === null) return null;
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.toLowerCase() === 'q') return null;
    return trimmed;
}

/** Unlike askLine, 'q' and '' are legitimate values, not cancel; null only on connection drop. */
export async function askLineRaw(ctx: PromptCtx, prompt: string): Promise<string | null> {
    ctx.io.term.write(prompt);
    const line = await parkLine(ctx);
    if (line === null) return null;
    return line.trim();
}

/** Any single key, as typed (Enter as '\r'); null only on connection drop. */
export async function askKey(ctx: PromptCtx, prompt: string): Promise<string | null> {
    ctx.io.term.write(prompt);
    return parkChar(ctx);
}

export async function askMultiLine(ctx: PromptCtx, linePrompt: string): Promise<string | null> {
    const lines: string[] = [];
    while (true) {
        ctx.io.term.write(linePrompt);
        const raw = await parkLine(ctx);
        if (raw === null) return lines.length > 0 ? lines.join('\n') : null;
        if (raw === '') return lines.join('\n');
        lines.push(raw);
    }
}

export async function askLineWithShortcuts(
    ctx: PromptCtx,
    prompt: string,
    instantChars: string[],
): Promise<string | null> {
    const instantLower = new Set(instantChars.map((c) => c.toLowerCase()));
    ctx.io.term.write(prompt);
    const first = await parkChar(ctx);
    if (first === null) return null;
    const firstLower = first.toLowerCase();
    if (firstLower === 'q') return null;
    if (instantLower.has(firstLower)) {
        ctx.io.term.writeln(first);
        return firstLower;
    }
    if (first === '\r' || first === '\n') return null;
    ctx.io.term.write(first);
    ctx.input.inputAssembly = first;
    const full = await parkLine(ctx);
    if (full === null) return null;
    const trimmed = full.trim();
    if (trimmed === '' || trimmed.toLowerCase() === 'q') return null;
    return trimmed;
}

export async function askChar(
    ctx: PromptCtx,
    prompt: string,
    allowed: string[],
    opts?: { defaultChar?: string },
): Promise<string | null> {
    const allowedLower = allowed.map((k) => k.toLowerCase());
    const def = opts?.defaultChar?.toLowerCase();
    while (true) {
        ctx.io.term.write(prompt);
        const ch = await parkChar(ctx);
        if (ch === null) return null;
        if (ch === '\r' || ch === '\n') {
            ctx.io.term.writeln('');
            return def ?? null;
        }
        const lower = ch.toLowerCase();
        if (lower === 'q') return null;
        if (allowedLower.includes(lower)) {
            ctx.io.term.writeln(ch);
            return lower;
        }
        ctx.io.term.writeln('');
        ctx.io.term.writeln(render(COMMON.promptInvalidChoice, { allowed: allowed.join(', ') }));
    }
}

export async function askNumber(
    ctx: PromptCtx,
    prompt: string,
    opts?: { min?: number; max?: number; defaultValue?: number },
): Promise<number | null> {
    while (true) {
        ctx.io.term.write(prompt);
        const line = await parkLine(ctx);
        if (line === null) return null;
        const trimmed = line.trim();
        if (trimmed.toLowerCase() === 'q') return null;
        if (trimmed === '') {
            if (opts?.defaultValue !== undefined) return opts.defaultValue;
            return null;
        }
        const n = parseInt(trimmed, 10);
        if (isNaN(n) || !Number.isFinite(n)) {
            ctx.io.term.writeln(render(COMMON.promptEnterNumber));
            continue;
        }
        if (opts?.min !== undefined && n < opts.min) {
            ctx.io.term.writeln(render(COMMON.promptMinimum, { min: opts.min }));
            continue;
        }
        if (opts?.max !== undefined && n > opts.max) {
            ctx.io.term.writeln(render(COMMON.promptMaximum, { max: opts.max }));
            continue;
        }
        return n;
    }
}

export async function askDeployOwnership(
    ctx: PromptCtx & { player: { clanId: number | null } },
    promptText: string,
): Promise<'personal' | 'clan' | null> {
    if (ctx.player.clanId === null) return 'personal';
    const ch = await askChar(ctx, promptText, ['p', 'c']);
    if (ch === null) return null;
    return ch === 'c' ? 'clan' : 'personal';
}

export async function askConfirm(
    ctx: PromptCtx,
    prompt: string,
    opts?: { defaultValue?: boolean },
): Promise<boolean | null> {
    while (true) {
        ctx.io.term.write(prompt);
        const ch = await parkChar(ctx);
        if (ch === null) return null;
        const lower = ch.toLowerCase();
        if (lower === 'q') return null;
        if (lower === 'y') {
            ctx.io.term.writeln(ch);
            return true;
        }
        if (lower === 'n') {
            ctx.io.term.writeln(ch);
            return false;
        }
        if (lower === '\r' || lower === '\n') {
            if (opts?.defaultValue !== undefined) {
                ctx.io.term.writeln('');
                return opts.defaultValue;
            }
        }
        ctx.io.term.writeln('');
        ctx.io.term.writeln(render(COMMON.promptYesNo));
    }
}
