import { Menu, Commands, command } from '@twnr/shared';
import { echoCommand } from '../display.js';
import { encounterCommandLabel } from '../display-combat.js';
import { render } from '../renderer.js';
import { HELP } from '../messages/index.js';
import { registerRoutine } from './types.js';

function backEcho(label: string | undefined): string {
    return `[bg:b]<${label ?? 'Back'}>[/bg:b]`;
}

registerRoutine('back', (ctx) => {
    const menu = ctx.catalogs.menus.get(ctx.world.mode);
    const backRow = menu?.commands.find((c) => c.command === 'back');
    ctx.io.term.writeln(render(backEcho(backRow?.label), {}));
    if (ctx.world.mode === Menu.Starbase) {
        ctx.io.sendMsg(command(Commands.LeaveStarbase, {}));
    } else if (ctx.world.mode === Menu.Shipyards) {
        ctx.world.mode = Menu.Starbase;
    } else if (ctx.world.mode === Menu.ShipyardsClass0) {
        ctx.world.mode = Menu.Shipyards;
    } else if (ctx.world.mode === Menu.StarbaseHardware) {
        ctx.world.mode = Menu.Starbase;
    } else if (ctx.world.mode === Menu.Clan) {
        ctx.world.mode = Menu.Sector;
    } else if (ctx.world.mode === Menu.Computer) {
        ctx.world.mode = Menu.Sector;
        ctx.io.sendMsg(command(Commands.SectorDisplay, {}));
    } else if (ctx.world.mode === Menu.BaseComputer) {
        ctx.world.mode = Menu.Base;
    } else if (ctx.world.mode === Menu.PlanetEarth) {
        ctx.io.sendMsg(command(Commands.LeavePlanet, {}));
    }
});

registerRoutine('helpMenu', (ctx) => {
    const menu = ctx.catalogs.menus.get(ctx.world.mode);
    if (!menu) return;
    const term = ctx.io.term;
    term.writeln('');
    term.writeln(render(HELP.header));
    for (const cmd of menu.commands) {
        const k = cmd.keyPattern;
        if (k === '?') continue;
        if (cmd.command === 'payDroneToll' && ctx.encounter.droneType !== 'toll') continue;
        const display =
            k === '<enter>'
                ? '↵'
                : k === '<number>'
                  ? '\u{29E3}'
                  : k.startsWith('<')
                    ? k
                    : k.toUpperCase();
        term.writeln(
            render(HELP.lineKey, {
                key: display,
                text: encounterCommandLabel(ctx, cmd.command, cmd.label),
            }),
        );
    }
});

registerRoutine('listDeployedDrones', (ctx) => {
    echoCommand(ctx, 'listDeployedDrones');
    ctx.io.sendMsg(command(Commands.ListDeployedDrones, {}));
});
