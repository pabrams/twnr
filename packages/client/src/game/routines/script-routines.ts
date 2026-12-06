import { Commands } from '@twnr/shared';
import type { GameContext } from '../types.js';
import { render } from '../renderer.js';
import { SCRIPT } from '../messages/index.js';
import { echoCommand } from '../display.js';
import { registerRoutine } from './types.js';
import { request } from './io.js';
import { askChar, askConfirm, askLine, askNumber } from './prompts.js';
import { startScript, stopScript } from '../scripts/engine.js';

registerRoutine('scripts', async (ctx: GameContext) => {
    echoCommand(ctx, 'scripts');

    const active = ctx.scripts.active;
    if (active) {
        ctx.io.term.writeln(render(SCRIPT.runningNotice, { name: active.def.name }));
        const stop = await askConfirm(ctx, render(SCRIPT.stopPrompt), { defaultValue: false });
        if (stop) stopScript(ctx);
        return;
    }

    const listed = await request(ctx, Commands.ListScripts, {});
    if (!listed) return;
    if (listed.scripts.length === 0) {
        ctx.io.term.writeln(render(SCRIPT.listEmpty));
        return;
    }

    ctx.io.term.writeln(render(SCRIPT.listHeader));
    listed.scripts.forEach((s, i) => {
        ctx.io.term.writeln(
            render(SCRIPT.listRow, {
                index: i + 1,
                name: s.name,
                description: s.description ?? '',
            }),
        );
    });

    const allowed = listed.scripts.map((_, i) => String(i + 1));
    const choice = await askChar(ctx, render(SCRIPT.pickPrompt), allowed);
    if (choice === null) return;
    const picked = listed.scripts[Number(choice) - 1];
    if (!picked) return;

    const got = await request(ctx, Commands.GetScript, { name: picked.name });
    if (!got) return;
    if (got.outcome === 'notFound') {
        ctx.io.term.writeln(render(SCRIPT.notFound));
        return;
    }

    const params: Record<string, unknown> = {};
    for (const param of got.script.params ?? []) {
        if (param.type === 'number') {
            const value = await askNumber(ctx, `\r\n${param.prompt}? `, { min: 1 });
            if (value === null) return;
            params[param.name] = value;
        } else {
            const value = await askLine(ctx, `\r\n${param.prompt}? `);
            if (value === null || value === '') return;
            params[param.name] = value;
        }
    }

    startScript(ctx, got.script, params);
});
