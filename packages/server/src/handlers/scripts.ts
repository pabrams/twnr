import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ScriptSchema } from '@twnr/shared';
import type { CommandRequest } from '@twnr/shared';
import type { CommandResult, HandlerSlice } from './command.js';

/** Resolves to packages/server/script-library whether running from src or dist. */
const SCRIPT_DIR = fileURLToPath(new URL('../../script-library/', import.meta.url));

export async function serveListScripts(): Promise<CommandResult<'ListScripts'>> {
    let files: string[];
    try {
        files = await readdir(SCRIPT_DIR);
    } catch {
        return { outcome: 'ok', scripts: [] };
    }
    const scripts: { name: string; description: string | null }[] = [];
    for (const file of files.filter((f) => f.endsWith('.json')).sort()) {
        try {
            const parsed = ScriptSchema.parse(
                JSON.parse(await readFile(SCRIPT_DIR + file, 'utf8')),
            );
            scripts.push({ name: parsed.name, description: parsed.description ?? null });
        } catch {
            // An invalid library file is a deploy problem; skip it rather than fail the list.
        }
    }
    return { outcome: 'ok', scripts };
}

export async function serveGetScript(
    _playerId: number,
    data: CommandRequest<'GetScript'>,
): Promise<CommandResult<'GetScript'>> {
    try {
        const raw = await readFile(`${SCRIPT_DIR}${data.name}.json`, 'utf8');
        return { outcome: 'ok', script: ScriptSchema.parse(JSON.parse(raw)) };
    } catch {
        return { outcome: 'notFound' };
    }
}

export const scriptsHandlers = {
    ListScripts: serveListScripts,
    GetScript: serveGetScript,
} satisfies HandlerSlice;
