import { Commands, commandNameByType, type ClientEnvelope, type CommandName } from '@twnr/shared';
import { sendEnvelope } from '../state/messaging.js';
import { serveTowSpacecraft, serveTowAttach } from './tow.js';
import { serveReadMail, serveDeleteAllMail } from './mail.js';
import { serveHailResolve, serveHailSend } from './hail.js';
import { serveGalacticNewsRange, serveReadGalacticNews } from './galactic-news.js';
import { serveVisitedSectors } from './visited.js';
import { servePlayersOnline, serveTraderList } from './players.js';
import { serveShipCatalog, servePlanetCatalog, serveHardwareCatalog } from './catalog.js';
import {
    serveMove,
    serveMoveToPrevious,
    serveSectorDisplay,
    serveWarpsOut,
    serveShortestPath,
    serveSetJumpPreference,
} from './movement.js';
import {
    servePortInfo,
    serveDock,
    serveUndock,
    servePortTransaction,
    serveDockStarbase,
    serveLeaveStarbase,
    serveRemoveLimpet,
} from './port.js';
import { serveConstructPortInfo, serveBuildPort, serveUpgradePort } from './port-construction.js';
import {
    serveHaggleOpen,
    serveHaggleCounter,
    serveHaggleAccept,
    serveHaggleQuit,
} from './port-haggle.js';
import {
    serveBaseInfo,
    serveBuildBase,
    serveExitBase,
    serveTreasuryInfo,
    serveTreasuryTransfer,
    serveBwarpInfo,
    serveBwarpInstall,
    serveBwarpUpgrade,
    serveBwarpBeam,
} from './base.js';
import {
    serveShipInfo,
    serveListOwnedShips,
    serveTransportToShip,
    serveChangeShipOwnership,
    serveShipDetail,
} from './ship-info.js';
import { serveStarbaseInfo } from './starbase-info.js';
import { serveBuyDrones, serveBuyShields, serveBuyHolds } from './ship-upgrades.js';
import { serveBuyShipTradein, serveBuyShipNew } from './ship-exchange.js';
import { serveJettison } from './ship-cargo.js';
import {
    serveAttackTargets,
    servePowerUpWeapons,
    serveAttackShip,
    serveSelfDestruct,
} from './combat.js';
import {
    serveSectorPlanets,
    serveLandOnPlanet,
    servePlanetDisplay,
    serveLeavePlanet,
    serveDestroyPlanet,
    serveUseTerraformDevice,
    serveSetTerraformedPlanet,
    serveTerraformInfo,
    serveTakeColonists,
    serveLeaveColonists,
    serveTakeCommodity,
    serveLeaveCommodity,
    serveChangePopulation,
    serveListPlanets,
    serveClaimPlanet,
} from './planet.js';
import {
    serveDeployDronesInfo,
    serveDeployDrones,
    serveAttackSectorDrones,
    serveRetreatFromDrones,
    serveSurrender,
    serveListDeployedDrones,
} from './sector-drones.js';
import { serveHyperspaceJump } from './hyperwarp.js';
import { serveBuyHardware, serveHardwareStoreInfo } from './hardware-store.js';
import { serveNeighborhood } from './neighborhood.js';
import {
    serveDeployMine,
    serveDeployMineInfo,
    serveListDeployedMines,
    serveTrackSeekerMines,
    serveMineDisruptor,
} from './mines.js';
import {
    serveClanCreate,
    serveClanJoin,
    serveClanLeave,
    serveClanList,
    serveClanInfo,
    serveClanTransfer,
    serveClanMemo,
    serveClanSetPassword,
    serveClanDropMember,
    serveClanmateLocations,
} from './clan.js';
import { serveReleaseBeacon, serveAttackBeacon } from './beacon.js';
import { serveDensityScan, serveVisualScan } from './long-range-scan.js';
import { serveListScripts, serveGetScript } from './scripts.js';
import { PlayerOffline, onlinePlayers } from '../state/players.js';
import { isInEncounter, leaveEncounter } from '../services/encounter.js';
import { hasEnemyDronesInSector } from '../db/queries/drones.js';
import { commandRefusal } from './command.js';
import type { CommandResult, Handler } from './command.js';

type HandlerMap = { [K in CommandName]: Handler<K> };

const handlers: HandlerMap = {
    Move: serveMove,
    MoveToPrevious: serveMoveToPrevious,
    SectorDisplay: serveSectorDisplay,
    PlayersOnline: servePlayersOnline,
    WarpsOut: serveWarpsOut,
    ShortestPath: serveShortestPath,
    PortInfo: servePortInfo,
    ShipInfo: serveShipInfo,
    PortTransaction: servePortTransaction,
    BuyDrones: serveBuyDrones,
    BuyShields: serveBuyShields,
    BuyHolds: serveBuyHolds,
    BuyShipTradein: serveBuyShipTradein,
    AttackTargets: serveAttackTargets,
    PowerUpWeapons: servePowerUpWeapons,
    StarbaseInfo: serveStarbaseInfo,
    TerraformInfo: serveTerraformInfo,
    HardwareStoreInfo: serveHardwareStoreInfo,
    AttackShip: serveAttackShip,
    Dock: serveDock,
    Undock: serveUndock,
    Jettison: serveJettison,
    SectorPlanets: serveSectorPlanets,
    LandOnPlanet: serveLandOnPlanet,
    PlanetDisplay: servePlanetDisplay,
    LeavePlanet: serveLeavePlanet,
    DestroyPlanet: serveDestroyPlanet,
    UseTerraformDevice: serveUseTerraformDevice,
    SetTerraformedPlanet: serveSetTerraformedPlanet,
    DockStarbase: serveDockStarbase,
    RemoveLimpet: serveRemoveLimpet,
    LeaveStarbase: serveLeaveStarbase,
    BuyHardware: serveBuyHardware,
    TakeColonists: serveTakeColonists,
    LeaveColonists: serveLeaveColonists,
    TakeCommodity: serveTakeCommodity,
    LeaveCommodity: serveLeaveCommodity,
    ChangePopulation: serveChangePopulation,
    ListPlanets: serveListPlanets,
    ListOwnedShips: serveListOwnedShips,
    ShipDetail: serveShipDetail,
    TransportToShip: serveTransportToShip,
    ClanCreate: serveClanCreate,
    ClanJoin: serveClanJoin,
    ClanLeave: serveClanLeave,
    ClanList: serveClanList,
    ClanInfo: serveClanInfo,
    ChangeShipOwnership: serveChangeShipOwnership,
    ClaimPlanet: serveClaimPlanet,
    ClanTransfer: serveClanTransfer,
    ClanMemo: serveClanMemo,
    ClanSetPassword: serveClanSetPassword,
    ClanDropMember: serveClanDropMember,
    ClanmateLocations: serveClanmateLocations,
    DeployDronesInfo: serveDeployDronesInfo,
    DeployDrones: serveDeployDrones,
    AttackSectorDrones: serveAttackSectorDrones,
    RetreatFromDrones: serveRetreatFromDrones,
    Surrender: serveSurrender,
    SelfDestruct: serveSelfDestruct,
    BuyShipNew: serveBuyShipNew,
    ListDeployedDrones: serveListDeployedDrones,
    HyperspaceJump: serveHyperspaceJump,
    SetJumpPreference: serveSetJumpPreference,
    VisitedSectors: serveVisitedSectors,
    DeployMineInfo: serveDeployMineInfo,
    DeployMine: serveDeployMine,
    ListDeployedMines: serveListDeployedMines,
    TrackSeekerMines: serveTrackSeekerMines,
    MineDisruptor: serveMineDisruptor,
    Neighborhood: serveNeighborhood,
    ReleaseBeacon: serveReleaseBeacon,
    AttackBeacon: serveAttackBeacon,
    DensityScan: serveDensityScan,
    VisualScan: serveVisualScan,
    TowSpacecraft: serveTowSpacecraft,
    TowAttach: serveTowAttach,
    ReadMail: serveReadMail,
    DeleteAllMail: serveDeleteAllMail,
    HailResolve: serveHailResolve,
    HailSend: serveHailSend,
    ConstructPortInfo: serveConstructPortInfo,
    BuildPort: serveBuildPort,
    UpgradePort: serveUpgradePort,
    HaggleOpen: serveHaggleOpen,
    HaggleCounter: serveHaggleCounter,
    HaggleAccept: serveHaggleAccept,
    HaggleQuit: serveHaggleQuit,
    BaseInfo: serveBaseInfo,
    BuildBase: serveBuildBase,
    ExitBase: serveExitBase,
    TreasuryInfo: serveTreasuryInfo,
    TreasuryTransfer: serveTreasuryTransfer,
    BwarpInfo: serveBwarpInfo,
    BwarpInstall: serveBwarpInstall,
    BwarpUpgrade: serveBwarpUpgrade,
    BwarpBeam: serveBwarpBeam,
    ShipCatalog: serveShipCatalog,
    PlanetCatalog: servePlanetCatalog,
    HardwareCatalog: serveHardwareCatalog,
    TraderList: serveTraderList,
    GalacticNewsRange: serveGalacticNewsRange,
    ReadGalacticNews: serveReadGalacticNews,
    ListScripts: serveListScripts,
    GetScript: serveGetScript,
};

/** Commands that still work while the player is held at a drone encounter. */
const ENCOUNTER_ALLOWED: ReadonlySet<CommandName> = new Set<CommandName>([
    'AttackSectorDrones',
    'RetreatFromDrones',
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
    'GalacticNewsRange',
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
