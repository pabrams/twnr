import { Menu } from '@twnr/shared';
import type { GameContext } from '../types.js';
import { showSectorDisplay, type DisplayCtx } from '../display.js';
import { showDroneEncounter } from '../display-combat.js';
import type { ReplyHandler } from './index.js';
import { refreshMinimap, type RefreshMinimapCtx } from './utils.js';

type SectorContext = Pick<GameContext, 'io' | 'ship' | 'world'> & DisplayCtx & RefreshMinimapCtx;

export const sectorDisplay: ReplyHandler<'SectorDisplay', SectorContext> = (ctx, msg) => {
    ctx.world.sectorPlayers = msg.players;
    showSectorDisplay(ctx, msg);
    if (ctx.world.mode === Menu.DroneEncounter) {
        showDroneEncounter(ctx, msg.sectorDrones?.quantity ?? 0, ctx.ship.shipDrones);
    }
    refreshMinimap(ctx);
};
