// The protocol registry. Everything below the two registries is derived.
import { z } from 'zod';
import type { MessageDef } from './define.js';
import * as session from './session.js';
import * as movement from './movement.js';
import * as port from './port.js';
import * as planet from './planet.js';
import * as base from './base.js';
import * as combat from './combat.js';
import * as ship from './ship.js';
import * as clan from './clan.js';
import * as messaging from './messaging.js';
import * as catalog from './catalog.js';
import * as scripts from './scripts.js';

export * from './common.js';
export { MenuNameSchema, TurnReasonSchema, SOCKET_CLOSE_REASONS } from './session.js';
export type { TurnReason, SocketCloseReason } from './session.js';
export {
    TowedAlongSchema,
    DensityScanEntrySchema,
    NeighborhoodSectorSchema,
    NeighborhoodWarpSchema,
    type TowedAlong,
    type DensityScanEntry,
    type NeighborhoodSector,
    type NeighborhoodWarp,
} from './movement.js';
export {
    CargoSchema,
    PortInfoSchema,
    type PortInfo,
    ShipInfoEmbedSchema,
    Class0PriceListSchema,
    HardwarePriceItemSchema,
    TradeAction,
    type Class0PriceList,
    type HardwarePriceItem,
} from './port.js';
export {
    Commodity4,
    PlanetDisplayDataSchema,
    SectorDisplayPartial,
    type PlanetDisplayData,
} from './planet.js';
export {
    DeployedMineEntrySchema,
    TrackedSeekerMineEntrySchema,
    type DeployedMineEntry,
    type TrackedSeekerMineEntry,
} from './combat.js';
export {
    HardwareStoreItemSchema,
    TowableMannedEntrySchema,
    TowableUnmannedEntrySchema,
    type HardwareStoreItem,
    type TowableMannedEntry,
    type TowableUnmannedEntry,
} from './ship.js';
export {
    ClanListEntrySchema,
    ClanMemberEntrySchema,
    ClanmateLocationEntrySchema,
    ClanTransferKindSchema,
    type ClanListEntry,
    type ClanMemberEntry,
    type ClanmateLocationEntry,
} from './clan.js';
export {
    GalacticNewsEntrySchema,
    MemoSchema,
    MailPayloadSchema,
    type GalacticNewsEntry,
    type Memo,
    type MailPayload,
} from './messaging.js';
export {
    ShipCatalogEntrySchema,
    PlanetCatalogEntrySchema,
    HardwareCatalogItemSchema,
    TraderListEntrySchema,
    type ShipCatalogEntry,
    type PlanetCatalogEntry,
    type HardwareCatalogItem,
    type TraderListEntry,
} from './catalog.js';
export {
    ScriptSchema,
    ScriptTriggerSchema,
    ScriptStepSchema,
    ScriptPredicateSchema,
    ScriptParamSchema,
    type Script,
    type ScriptTrigger,
    type ScriptStep,
    type ScriptPredicate,
    type ScriptParam,
} from './scripts.js';
export { defineCommand, defineQuery, defineEvent, outcomes } from './define.js';
export type { CommandKind } from './define.js';
export * from './refusal.js';
export type { CommandDef, MessageDef, ReplyEnvelope, EventEnvelope } from './define.js';

export const Commands = {
    Move: movement.Move,
    MoveToPrevious: movement.MoveToPrevious,
    SectorDisplay: movement.SectorDisplay,
    WarpsOut: movement.WarpsOut,
    ShortestPath: movement.ShortestPath,
    HyperspaceJump: movement.HyperspaceJump,
    SetJumpPreference: movement.SetJumpPreference,
    Neighborhood: movement.Neighborhood,
    VisitedSectors: movement.VisitedSectors,
    DensityScan: movement.DensityScan,
    VisualScan: movement.VisualScan,
    PortInfo: port.PortInfo,
    Dock: port.Dock,
    Undock: port.Undock,
    Jettison: port.Jettison,
    PortTransaction: port.PortTransaction,
    DockStarbase: port.DockStarbase,
    RemoveLimpet: port.RemoveLimpet,
    LeaveStarbase: port.LeaveStarbase,
    HaggleOpen: port.HaggleOpen,
    HaggleCounter: port.HaggleCounter,
    HaggleAccept: port.HaggleAccept,
    HaggleQuit: port.HaggleQuit,
    ConstructPortInfo: port.ConstructPortInfo,
    BuildPort: port.BuildPort,
    UpgradePort: port.UpgradePort,
    SectorPlanets: planet.SectorPlanets,
    LandOnPlanet: planet.LandOnPlanet,
    PlanetDisplay: planet.PlanetDisplay,
    LeavePlanet: planet.LeavePlanet,
    DestroyPlanet: planet.DestroyPlanet,
    TerraformInfo: planet.TerraformInfo,
    UseTerraformDevice: planet.UseTerraformDevice,
    SetTerraformedPlanet: planet.SetTerraformedPlanet,
    TakeColonists: planet.TakeColonists,
    LeaveColonists: planet.LeaveColonists,
    TakeCommodity: planet.TakeCommodity,
    LeaveCommodity: planet.LeaveCommodity,
    ChangePopulation: planet.ChangePopulation,
    ListPlanets: planet.ListPlanets,
    ClaimPlanet: planet.ClaimPlanet,
    BaseInfo: base.BaseInfo,
    BuildBase: base.BuildBase,
    ExitBase: base.ExitBase,
    TreasuryInfo: base.TreasuryInfo,
    TreasuryTransfer: base.TreasuryTransfer,
    BwarpInfo: base.BwarpInfo,
    BwarpInstall: base.BwarpInstall,
    BwarpUpgrade: base.BwarpUpgrade,
    BwarpBeam: base.BwarpBeam,
    AttackTargets: combat.AttackTargets,
    PowerUpWeapons: combat.PowerUpWeapons,
    AttackShip: combat.AttackShip,
    DeployDronesInfo: combat.DeployDronesInfo,
    DeployDrones: combat.DeployDrones,
    AttackSectorDrones: combat.AttackSectorDrones,
    RetreatFromDrones: combat.RetreatFromDrones,
    PayDroneToll: combat.PayDroneToll,
    Surrender: combat.Surrender,
    SelfDestruct: combat.SelfDestruct,
    ListDeployedDrones: combat.ListDeployedDrones,
    DeployMineInfo: combat.DeployMineInfo,
    DeployMine: combat.DeployMine,
    ListDeployedMines: combat.ListDeployedMines,
    TrackSeekerMines: combat.TrackSeekerMines,
    MineDisruptor: combat.MineDisruptor,
    ReleaseBeacon: combat.ReleaseBeacon,
    AttackBeacon: combat.AttackBeacon,
    ShipInfo: ship.ShipInfo,
    BuyDrones: ship.BuyDrones,
    BuyShields: ship.BuyShields,
    BuyHolds: ship.BuyHolds,
    BuyShipNew: ship.BuyShipNew,
    BuyShipTradein: ship.BuyShipTradein,
    HardwareStoreInfo: ship.HardwareStoreInfo,
    BuyHardware: ship.BuyHardware,
    ListOwnedShips: ship.ListOwnedShips,
    ShipDetail: ship.ShipDetail,
    TransportToShip: ship.TransportToShip,
    ChangeShipOwnership: ship.ChangeShipOwnership,
    TowSpacecraft: ship.TowSpacecraft,
    TowAttach: ship.TowAttach,
    ClanCreate: clan.ClanCreate,
    ClanJoin: clan.ClanJoin,
    ClanLeave: clan.ClanLeave,
    ClanList: clan.ClanList,
    ClanInfo: clan.ClanInfo,
    ClanTransfer: clan.ClanTransfer,
    ClanMemo: clan.ClanMemo,
    ClanSetPassword: clan.ClanSetPassword,
    ClanDropMember: clan.ClanDropMember,
    ClanmateLocations: clan.ClanmateLocations,
    ReadMail: messaging.ReadMail,
    DeleteAllMail: messaging.DeleteAllMail,
    HailResolve: messaging.HailResolve,
    HailSend: messaging.HailSend,
    GetNewsRange: messaging.GetNewsRange,
    ReadGalacticNews: messaging.ReadGalacticNews,
    PlayersOnline: catalog.PlayersOnline,
    StarbaseInfo: catalog.StarbaseInfo,
    TraderList: catalog.TraderList,
    ShipCatalog: catalog.ShipCatalog,
    PlanetCatalog: catalog.PlanetCatalog,
    HardwareCatalog: catalog.HardwareCatalog,
    ListScripts: scripts.ListScripts,
    GetScript: scripts.GetScript,
} as const;

export const Events = {
    Welcome: session.Welcome,
    RateLimited: session.RateLimited,
    ProtocolError: session.ProtocolError,
    StatsSnapshot: session.StatsSnapshot,
    TurnsAdjusted: session.TurnsAdjusted,
    PlayerMoved: movement.PlayerMoved,
    SectorActivity: movement.SectorActivity,
    PlayerLeft: movement.PlayerLeft,
    ProximityMineHit: movement.ProximityMineHit,
    SeekerMineAttached: movement.SeekerMineAttached,
    SeekerMinePickedUp: movement.SeekerMinePickedUp,
    SeekerMineRemoved: movement.SeekerMineRemoved,
    PlanetDestroyed: planet.PlanetDestroyed,
    PlanetDestroyedReported: planet.PlanetDestroyedReported,
    PlanetClaimedReported: planet.PlanetClaimedReported,
    PlanetCollisionReported: planet.PlanetCollisionReported,
    SectorDronesReported: combat.SectorDronesReported,
    OffensiveDronesAttack: combat.OffensiveDronesAttack,
    SectorMinesReported: combat.SectorMinesReported,
    ShipAttacked: combat.ShipAttacked,
    WeaponsPoweringUp: combat.WeaponsPoweringUp,
    DroneWaveLaunched: combat.DroneWaveLaunched,
    SectorDefensesChanged: combat.SectorDefensesChanged,
    TowReleased: ship.TowReleased,
    TowAttached: ship.TowAttached,
    ShipTowed: ship.ShipTowed,
    ShipTowReleased: ship.ShipTowReleased,
    ClanMembershipChanged: clan.ClanMembershipChanged,
    ClanTransferReceived: clan.ClanTransferReceived,
    ClanMemoReceived: clan.ClanMemoReceived,
    PortConstructionReported: port.PortConstructionReported,
    MailReceived: messaging.MailReceived,
    HailReceived: messaging.HailReceived,
} as const;

type C = typeof Commands;
type E = typeof Events;
export type CommandName = keyof C;
export type EventName = keyof E;

// Distributive over K so ReplyDefOf<CommandName> is the union of every reply definition.
type ReplyDefOf<K extends CommandName> = K extends CommandName
    ? C[K]['reply'] extends MessageDef<string, z.ZodType>
        ? C[K]['reply']
        : never
    : never;

export type AnyCommandDef = C[CommandName];
export type AnyEventDef = E[EventName];

export type CommandRequest<K extends CommandName> = z.infer<C[K]['Request']>;
export type CommandReply<K extends CommandName> = z.infer<ReplyDefOf<K>['Schema']>;
/** A reply that actually answered the command — everything except `outcome: 'refused'`. */
export type AcceptedReply<K extends CommandName> = Exclude<CommandReply<K>, { outcome: 'refused' }>;
export type EventPayload<K extends EventName> = z.infer<E[K]['Schema']>;

/** Request payload for a definition, minus the `type` the builder adds. */
export type RequestBody<D extends AnyCommandDef> = Omit<z.infer<D['Request']>, 'type'>;
/** The wire reply type for a definition with a reply. */
export type ReplyOf<D extends AnyCommandDef> =
    D['reply'] extends MessageDef<string, infer S> ? z.infer<S> : never;

/** Builds the request envelope for a command. */
export function command<D extends AnyCommandDef>(
    def: D,
    body: RequestBody<D>,
): z.infer<D['Request']> {
    return { type: def.name, ...body } as z.infer<D['Request']>;
}

/** Registry key of the command whose request carries this wire `type`. */
export const commandNameByType = new Map<string, CommandName>(
    (Object.entries(Commands) as [CommandName, C[CommandName]][]).map(([key, def]) => [
        def.name,
        key,
    ]),
);

type RequestSchemas = C[CommandName]['Request'];
type ReplySchemas = ReplyDefOf<CommandName>['Schema'];
type EventSchemas = E[EventName]['Schema'];

const requestSchemas = Object.values(Commands).map((def) => def.Request);
const serverSchemasByType = new Map<string, ReplySchemas | EventSchemas>();
for (const def of Object.values(Commands)) {
    if (def.reply) serverSchemasByType.set(def.reply.name, def.reply.Schema);
}
for (const def of Object.values(Events)) serverSchemasByType.set(def.name, def.Schema);
const serverSchemas = [...serverSchemasByType.values()];

export const ClientEnvelopeSchema = z.discriminatedUnion(
    'type',
    requestSchemas as [RequestSchemas, ...RequestSchemas[]],
);
export type ClientEnvelope = z.infer<typeof ClientEnvelopeSchema>;

export const ServerEnvelopeSchema = z.discriminatedUnion(
    'type',
    serverSchemas as [ReplySchemas | EventSchemas, ...(ReplySchemas | EventSchemas)[]],
);
export type ServerEnvelope = z.infer<typeof ServerEnvelopeSchema>;
