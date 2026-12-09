// The on-disk library of player automation scripts, served over the wire
// (listScripts/getScript) and run directly by the bot supervisor.

import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ScriptSchema } from '@twnr/shared';
import type { Script } from '@twnr/shared';

const SCRIPT_DIR = fileURLToPath(new URL('../../script-library/', import.meta.url));

export async function listLibraryScripts(): Promise<Script[]> {
    let files: string[];
    try {
        files = await readdir(SCRIPT_DIR);
    } catch {
        return [];
    }
    const scripts: Script[] = [];
    for (const file of files.filter((f) => f.endsWith('.json')).sort()) {
        try {
            scripts.push(ScriptSchema.parse(JSON.parse(await readFile(SCRIPT_DIR + file, 'utf8'))));
        } catch {
            // An invalid library file is a deploy problem; skip it rather than fail the list.
        }
    }
    return scripts;
}

export async function loadLibraryScript(name: string): Promise<Script | null> {
    try {
        const raw = await readFile(`${SCRIPT_DIR}${name}.json`, 'utf8');
        return ScriptSchema.parse(JSON.parse(raw));
    } catch {
        return null;
    }
}
