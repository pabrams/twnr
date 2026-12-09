import { Commands, Events } from '@twnr/shared';
import type {
    AcceptedReply,
    CommandName,
    CommandReply,
    EventName,
    EventPayload,
    Refusal,
    ServerEnvelope,
} from '@twnr/shared';
import type { GameContext } from '../types.js';

import * as lifecycle from './lifecycle.js';
import * as movement from './movement.js';
import * as sector from './sector.js';
import * as port from './port.js';
import * as hardwareStore from './hardware-store.js';
import * as combat from './combat.js';
import * as planet from './planet.js';
import * as shipExchange from './ship-exchange.js';
import * as sectorDefenses from './sector-defenses.js';
import * as clan from './clan.js';
import * as longRangeScan from './long-range-scan.js';
import * as tow from './tow.js';
import * as mail from './mail.js';

/** Renders an accepted reply; refusals are rendered centrally before dispatch. */
export type ReplyHandler<K extends CommandName, Context = GameContext> = (
    ctx: Context,
    msg: AcceptedReply<K>,
) => void;

export type EventHandler<K extends EventName, Context = GameContext> = (
    ctx: Context,
    msg: EventPayload<K>,
) => void;

/** Runs after a refusal has been rendered, for flows that must react to one (e.g. autopilot). */
export type RefusalHandler<K extends CommandName, Context = GameContext> = (
    ctx: Context,
    refusal: Extract<CommandReply<K>, { outcome: 'refused' }>,
) => void;

type Accepted<M> = Exclude<M, { outcome: 'refused' }>;

type HandlerMap = {
    [T in ServerEnvelope['type']]?: (
        ctx: GameContext,
        msg: Accepted<Extract<ServerEnvelope, { type: T }>>,
    ) => void;
};

const handlers: HandlerMap = {
    [Events.Welcome.name]: lifecycle.welcome,
    [Events.PlayerMoved.name]: lifecycle.playerMoved,
    [Events.SectorActivity.name]: lifecycle.sectorActivity,
    [Events.RateLimited.name]: lifecycle.rateLimited,
    [Events.TurnsAdjusted.name]: lifecycle.turnsAdjusted,
    [Commands.PlayersOnline.reply.name]: lifecycle.playersOnline,
    [Commands.Neighborhood.reply.name]: lifecycle.neighborhood,
    [Commands.StarbaseInfo.reply.name]: lifecycle.starbaseInfo,
    [Events.ProtocolError.name]: lifecycle.protocolError,

    [Commands.SectorDisplay.reply.name]: sector.sectorDisplay,
    [Commands.ReleaseBeacon.reply.name]: sector.releaseBeacon,
    [Commands.AttackBeacon.reply.name]: sector.attackBeacon,
    [Commands.TransportToShip.reply.name]: sector.transportToShip,
    [Commands.Move.reply.name]: movement.move,
    [Commands.HyperspaceJump.reply.name]: movement.hyperspaceJump,
    [Commands.SetJumpPreference.reply.name]: movement.setJumpPreference,
    [Commands.MoveToPrevious.reply.name]: movement.previousSector,

    [Commands.Undock.reply.name]: port.undock,
    [Commands.Jettison.reply.name]: port.jettison,
    [Commands.DockStarbase.reply.name]: port.dockStarbase,
    [Commands.RemoveLimpet.reply.name]: port.removeLimpet,
    [Commands.LeaveStarbase.reply.name]: port.leaveStarbase,
    [Commands.BuildPort.reply.name]: port.buildPort,
    [Commands.UpgradePort.reply.name]: port.upgradePort,
    [Events.PortConstructionReported.name]: port.portConstructionReported,

    [Commands.BuyDrones.reply.name]: hardwareStore.buyDrones,
    [Commands.BuyShields.reply.name]: hardwareStore.buyShields,
    [Commands.BuyHolds.reply.name]: hardwareStore.buyHolds,
    [Commands.BuyHardware.reply.name]: hardwareStore.buyHardware,
    [Commands.HardwareStoreInfo.reply.name]: hardwareStore.hardwareStoreInfo,

    [Commands.AttackShip.reply.name]: combat.attackShip,
    [Commands.AttackSectorDrones.reply.name]: combat.attackSectorDrones,
    [Commands.RetreatFromDrones.reply.name]: combat.retreatFromDrones,
    [Commands.PayDroneToll.reply.name]: combat.payDroneToll,
    [Commands.Surrender.reply.name]: combat.surrender,
    [Commands.SelfDestruct.reply.name]: combat.selfDestruct,
    [Events.ShipAttacked.name]: combat.shipAttacked,
    [Events.WeaponsPoweringUp.name]: combat.weaponsPoweringUp,
    [Events.DroneWaveLaunched.name]: combat.droneWaveLaunched,

    [Commands.TakeColonists.reply.name]: planet.takeColonists,
    [Commands.LeaveColonists.reply.name]: planet.leaveColonists,
    [Commands.TakeCommodity.reply.name]: planet.takeCommodity,
    [Commands.LeaveCommodity.reply.name]: planet.leaveCommodity,
    [Commands.ChangePopulation.reply.name]: planet.changePopulation,
    [Commands.LandOnPlanet.reply.name]: planet.landOnPlanet,
    [Commands.PlanetDisplay.reply.name]: planet.planetDisplay,
    [Commands.DestroyPlanet.reply.name]: planet.destroyPlanet,
    [Events.PlanetDestroyed.name]: planet.planetDestroyed,
    [Events.PlanetDestroyedReported.name]: planet.planetDestroyedReported,
    [Events.PlanetClaimedReported.name]: planet.planetClaimedReported,
    [Events.PlanetCollisionReported.name]: planet.planetCollisionReported,
    [Commands.LeavePlanet.reply.name]: planet.leavePlanet,
    [Commands.ListPlanets.reply.name]: planet.listPlanets,
    [Commands.ClaimPlanet.reply.name]: planet.claimPlanet,
    [Commands.BuildBase.reply.name]: planet.buildBase,
    [Commands.TreasuryTransfer.reply.name]: planet.treasuryTransfer,
    [Commands.BwarpInstall.reply.name]: planet.bwarpInstall,
    [Commands.BwarpUpgrade.reply.name]: planet.bwarpUpgrade,
    [Commands.BwarpBeam.reply.name]: planet.bwarpBeam,
    [Commands.UseTerraformDevice.reply.name]: planet.useTerraformDevice,
    [Commands.SetTerraformedPlanet.reply.name]: planet.setTerraformedPlanet,

    [Commands.ShipInfo.reply.name]: shipExchange.shipInfo,
    [Commands.BuyShipTradein.reply.name]: shipExchange.buyShipTradein,
    [Commands.BuyShipNew.reply.name]: shipExchange.buyShipNew,
    [Commands.ChangeShipOwnership.reply.name]: shipExchange.changeShipOwnership,

    [Commands.DeployDrones.reply.name]: sectorDefenses.deployDrones,
    [Commands.ListDeployedDrones.reply.name]: sectorDefenses.listDeployedDrones,
    [Commands.DeployMine.reply.name]: sectorDefenses.deployMine,
    [Commands.ListDeployedMines.reply.name]: sectorDefenses.listDeployedMines,
    [Commands.TrackSeekerMines.reply.name]: sectorDefenses.trackSeekerMines,
    [Commands.MineDisruptor.reply.name]: sectorDefenses.mineDisruptor,
    [Events.ProximityMineHit.name]: sectorDefenses.proximityMineHit,
    [Events.SeekerMineAttached.name]: sectorDefenses.seekerMineAttached,
    [Events.SeekerMinePickedUp.name]: sectorDefenses.seekerMinePickedUp,
    [Events.SeekerMineRemoved.name]: sectorDefenses.seekerMineRemoved,
    [Events.SectorDronesReported.name]: sectorDefenses.sectorDronesReported,
    [Events.OffensiveDronesAttack.name]: combat.offensiveDronesAttack,
    [Events.SectorMinesReported.name]: sectorDefenses.sectorMinesReported,
    [Events.SectorDefensesChanged.name]: sectorDefenses.sectorDefensesChanged,

    [Events.MailReceived.name]: mail.mailReceived,
    [Events.ClanMemoReceived.name]: mail.clanMemoReceived,
    [Events.HailReceived.name]: mail.hailReceived,
    [Commands.HailSend.reply.name]: mail.hailSend,
    [Events.ClanMembershipChanged.name]: clan.clanMembershipChanged,
    [Commands.ClanCreate.reply.name]: clan.clanCreate,
    [Commands.ClanJoin.reply.name]: clan.clanJoin,
    [Commands.ClanLeave.reply.name]: clan.clanLeave,
    [Commands.ClanDropMember.reply.name]: clan.clanDropMember,
    [Commands.ClanSetPassword.reply.name]: clan.clanSetPassword,
    [Commands.ClanMemo.reply.name]: clan.clanMemo,
    [Commands.ClanTransfer.reply.name]: clan.clanTransfer,
    [Events.ClanTransferReceived.name]: clan.clanTransferReceived,

    [Commands.DensityScan.reply.name]: longRangeScan.densityScan,
    [Commands.VisualScan.reply.name]: longRangeScan.visualScan,

    [Commands.TowAttach.reply.name]: tow.towAttach,
    [Commands.TowSpacecraft.reply.name]: tow.towSpacecraft,
    [Events.TowReleased.name]: tow.towReleased,
    [Events.TowAttached.name]: tow.towAttached,
    [Events.ShipTowed.name]: tow.shipTowed,
    [Events.ShipTowReleased.name]: tow.shipTowReleased,

    [Events.StatsSnapshot.name]: (ctx, msg) => {
        ctx.ship.shipDrones = msg.ship.drones;
        ctx.ship.shipMaxDroneAttack = msg.ship.maxDroneAttack;
        ctx.stats.handle?.update(msg);
    },
};

const refusalHandlers: {
    [T in ServerEnvelope['type']]?: (
        ctx: GameContext,
        msg: Extract<ServerEnvelope, { type: T }> & Refusal,
    ) => void;
} = {
    [Commands.Move.reply.name]: movement.moveRefused,
};

export function dispatchRefusal(ctx: GameContext, msg: ServerEnvelope & Refusal): void {
    const handler = refusalHandlers[msg.type] as
        ((ctx: GameContext, msg: ServerEnvelope & Refusal) => void) | undefined;
    handler?.(ctx, msg);
}

export function dispatch(ctx: GameContext, msg: ServerEnvelope): void {
    const handler = handlers[msg.type] as
        ((ctx: GameContext, msg: ServerEnvelope) => void) | undefined;
    handler?.(ctx, msg);
}
