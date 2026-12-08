import { Menu, Commands, command } from '@twnr/shared';
import type { GameContext } from '../types.js';
import { echoCommand } from '../display.js';
import { render } from '../renderer.js';
import { DEFENSES } from '../messages/index.js';
import { showHardwareItemDetail, showHardwareMenu } from '../display-starbase.js';
import { MENU_REGISTRY } from '../menu-registry.js';
import { registerRoutine, registerMenuRoutine } from './types.js';
import { askChar, askNumber } from './prompts.js';

/** Registry buy commands are 'buy' + CamelCase of the catalog item name. */
function itemNameOf(buyCommand: string): string {
    return buyCommand
        .slice(3)
        .replace(/(?<!^)[A-Z0-9]/g, (c) => `_${c}`)
        .toLowerCase();
}

async function buyHardware(ctx: GameContext, itemName: string): Promise<void> {
    echoCommand(ctx, 'buyHardware');
    const item = ctx.starbase.hardwareStoreItems.find((i) => i.name === itemName);
    const canBuy = showHardwareItemDetail(ctx, itemName);
    if (!item) return;
    if (item.kind === 'toggle') {
        ctx.io.sendMsg(command(Commands.BuyHardware, { itemName }));
        return;
    }
    if (canBuy <= 0) return;
    const qty = await askNumber(ctx, `How many ${item.label}? [${canBuy}] `, {
        min: 1,
        max: canBuy,
        defaultValue: canBuy,
    });
    if (qty === null) return;
    ctx.io.sendMsg(command(Commands.BuyHardware, { itemName, quantity: qty }));
}

const hardwareMenu = MENU_REGISTRY.find((m) => m.name === Menu.StarbaseHardware);
for (const entry of hardwareMenu?.commands ?? []) {
    if (!entry.command.startsWith('buy') || entry.command === 'buyMinesMenu') continue;
    const itemName = itemNameOf(entry.command);
    registerRoutine(entry.command, (ctx) => buyHardware(ctx, itemName));
}

registerRoutine('buyMinesMenu', async (ctx) => {
    const choice = await askChar(ctx, render(DEFENSES.buyMineTypePrompt), ['p', 'l']);
    if (choice === null) return;
    await buyHardware(ctx, choice === 'p' ? 'proximity_mine' : 'seeker_mine');
});

registerMenuRoutine(Menu.StarbaseHardware, 'helpMenu', (ctx) => {
    showHardwareMenu(ctx);
});
