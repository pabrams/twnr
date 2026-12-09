import { Commands, commandNameByType, type ClientEnvelope, type CommandName } from '@twnr/shared';
import { sendEnvelope } from '../state/messaging.js';
import { movementHandlers } from './movement.js';
import { playersHandlers } from './players.js';
import { portHandlers } from './port.js';
import { shipInfoHandlers } from './ship-info.js';
import { shipUpgradesHandlers } from './ship-upgrades.js';
import { shipExchangeHandlers } from './ship-exchange.js';
import { combatHandlers } from './combat.js';
import { starbaseInfoHandlers } from './starbase-info.js';
import { planetHandlers } from './planet.js';
import { hardwareStoreHandlers } from './hardware-store.js';
import { shipCargoHandlers } from './ship-cargo.js';
import { clanHandlers } from './clan.js';
import { sectorDronesHandlers } from './sector-drones.js';
import { hyperwarpHandlers } from './hyperwarp.js';
import { visitedHandlers } from './visited.js';
import { minesHandlers } from './mines.js';
import { neighborhoodHandlers } from './neighborhood.js';
import { beaconHandlers } from './beacon.js';
import { longRangeScanHandlers } from './long-range-scan.js';
import { towHandlers } from './tow.js';
import { mailHandlers } from './mail.js';
import { hailHandlers } from './hail.js';
import { portConstructionHandlers } from './port-construction.js';
import { portHaggleHandlers } from './port-haggle.js';
import { baseHandlers } from './base.js';
import { catalogHandlers } from './catalog.js';
import { galacticNewsHandlers } from './galactic-news.js';
import { scriptsHandlers } from './scripts.js';
import { PlayerOffline, onlinePlayers } from '../state/players.js';
import { isInEncounter, leaveEncounter } from '../services/encounter.js';
import { hasEnemyDronesInSector } from '../db/queries/drones.js';
import { commandRefusal } from './command.js';
import type { CommandResult, Handler } from './command.js';

type HandlerMap = { [K in CommandName]: Handler<K> };

const handlers: HandlerMap = {
    ...movementHandlers,
    ...playersHandlers,
    ...portHandlers,
    ...shipInfoHandlers,
    ...shipUpgradesHandlers,
    ...shipExchangeHandlers,
    ...combatHandlers,
    ...starbaseInfoHandlers,
    ...planetHandlers,
    ...hardwareStoreHandlers,
    ...shipCargoHandlers,
    ...clanHandlers,
    ...sectorDronesHandlers,
    ...hyperwarpHandlers,
    ...visitedHandlers,
    ...minesHandlers,
    ...neighborhoodHandlers,
    ...beaconHandlers,
    ...longRangeScanHandlers,
    ...towHandlers,
    ...mailHandlers,
    ...hailHandlers,
    ...portConstructionHandlers,
    ...portHaggleHandlers,
    ...baseHandlers,
    ...catalogHandlers,
    ...galacticNewsHandlers,
    ...scriptsHandlers,
};

/** Commands that still work while the player is held at a drone encounter. */
const ENCOUNTER_ALLOWED: ReadonlySet<CommandName> = new Set<CommandName>([
    'AttackSectorDrones',
    'RetreatFromDrones',
    'PayDroneToll',
    'Surrender',
    'SectorDisplay',
    'ShipInfo',
    'Neighborhood',
    'WarpsOut',
    'PlayersOnline',
    'StarbaseInfo',
    'TraderList',
    'ShipCatalog',
    'PlanetCatalog',
    'HardwareCatalog',
    'ReadMail',
    'DeleteAllMail',
    'GetNewsRange',
    'ReadGalacticNews',
    'HailSend',
    'HailResolve',
    'VisitedSectors',
    'ClanmateLocations',
    'ListScripts',
    'GetScript',
]);

/** Dispatches one client command, sends its reply, and returns the outcome recorded in command_log. */
export async function routeMessage(playerId: number, data: ClientEnvelope): Promise<string> {
    const name = commandNameByType.get(data.type);
    if (name === undefined) throw new Error(`No handler registered for ${data.type}`);
    const reply = Commands[name].reply;

    if (isInEncounter(playerId)) {
        const player = onlinePlayers[playerId];
        if (player) {
            const hostile = await hasEnemyDronesInSector(
                player.sector,
                player.universeId,
                playerId,
            );
            const refusal = !hostile
                ? (await leaveEncounter(playerId), commandRefusal('encounterOver'))
                : !ENCOUNTER_ALLOWED.has(name)
                  ? commandRefusal('inEncounter')
                  : null;
            if (refusal) {
                if (reply !== null) {
                    sendEnvelope(playerId, { type: reply.name, ...refusal } as never);
                }
                return 'refused';
            }
        }
    }

    const handler = handlers[name] as Handler<CommandName>;
    let result: CommandResult<CommandName>;
    try {
        result = await handler(playerId, data as never);
    } catch (err) {
        if (err instanceof PlayerOffline) return 'noReply';
        throw err;
    }
    if (reply === null) return 'ok';
    sendEnvelope(playerId, { type: reply.name, ...result } as never);
    return (result as { outcome: string }).outcome;
}
