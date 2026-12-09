import type { CommandRequest } from '@twnr/shared';
import type { CommandResult, HandlerSlice } from './command.js';
import { listLibraryScripts, loadLibraryScript } from '../services/script-library.js';

export async function serveListScripts(): Promise<CommandResult<'ListScripts'>> {
    const scripts = await listLibraryScripts();
    return {
        outcome: 'ok',
        scripts: scripts.map((s) => ({ name: s.name, description: s.description ?? null })),
    };
}

export async function serveGetScript(
    _playerId: number,
    data: CommandRequest<'GetScript'>,
): Promise<CommandResult<'GetScript'>> {
    const script = await loadLibraryScript(data.name);
    return script ? { outcome: 'ok', script } : { outcome: 'notFound' };
}

export const scriptsHandlers = {
    ListScripts: serveListScripts,
    GetScript: serveGetScript,
} satisfies HandlerSlice;
