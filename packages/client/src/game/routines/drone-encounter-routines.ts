import { Commands, command } from '@twnr/shared';
import { render } from '../renderer.js';
import { COMBAT } from '../messages/index.js';
import { echoCommand } from '../display.js';
import { registerRoutine } from './types.js';
import { askNumber, askConfirm } from './prompts.js';

registerRoutine('attackSectorDrones', async (ctx) => {
    echoCommand(ctx, 'attackSectorDrones');
    const max = Math.min(ctx.ship.shipDrones, ctx.ship.shipMaxDroneAttack);
    const qty = await askNumber(ctx, render(COMBAT.attackQtyPrompt, { max }), {
        min: 0,
        max,
        defaultValue: 0,
    });
    if (qty === null || qty === 0) return;
    ctx.io.sendMsg(command(Commands.AttackSectorDrones, { drones: qty }));
});

registerRoutine('retreatFromDrones', (ctx) => {
    echoCommand(ctx, 'retreatFromDrones');
    ctx.io.sendMsg(command(Commands.RetreatFromDrones, {}));
});

registerRoutine('payDroneToll', async (ctx) => {
    echoCommand(ctx, 'payDroneToll');
    if (ctx.encounter.droneType !== 'toll' || ctx.encounter.toll === null) {
        ctx.io.term.writeln(render(COMBAT.tollNotDemanded));
        return;
    }
    const ok = await askConfirm(ctx, render(COMBAT.tollConfirm, { toll: ctx.encounter.toll }), {
        defaultValue: false,
    });
    if (!ok) return;
    ctx.io.sendMsg(command(Commands.PayDroneToll, {}));
});

registerRoutine('surrenderToDrones', async (ctx) => {
    echoCommand(ctx, 'surrenderToDrones');
    if (ctx.ship.shipDrones > 0) {
        ctx.io.term.writeln(render(COMBAT.surrenderDronesLeft));
    }
    const ok = await askConfirm(ctx, render(COMBAT.surrenderConfirm), { defaultValue: false });
    if (!ok) return;
    ctx.io.sendMsg(command(Commands.Surrender, {}));
});

registerRoutine('selfDestruct', async (ctx) => {
    echoCommand(ctx, 'selfDestruct');
    const ok = await askConfirm(ctx, render(COMBAT.selfDestructConfirm), { defaultValue: false });
    if (!ok) return;
    ctx.io.sendMsg(command(Commands.SelfDestruct, {}));
});
