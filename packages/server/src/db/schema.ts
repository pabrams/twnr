import path from 'path';
import { z } from 'zod';
import { pool, ensureDatabase, databaseName } from './pool.js';
import { shipConfigs } from '../ship-config.js';
import { planetConfigs } from '../planet-config.js';
import { universeConfig } from '@twnr/shared';
import type { ShipConfig } from '@twnr/shared';
import { loadJsonFile } from '../util/load-json.js';
import { BotSpecListSchema } from '../bot-config.js';

const HardwareItemSchema = z.object({
    name: z.string(),
    label: z.string(),
    kind: z.enum(['stackable', 'toggle']),
    default_price: z.number(),
    result_msg_type: z.string(),
    result_extra: z.unknown(),
});
type HardwareItem = z.infer<typeof HardwareItemSchema>;

const StockTemplateMetaSchema = z.object({
    starter_ship_slug: z.string(),
    bots: BotSpecListSchema.default([]),
});

const STOCK_TEMPLATE_DIR = path.join(process.cwd(), 'config', 'templates', 'stock');

const hardwareItems: HardwareItem[] = loadJsonFile(
    path.join(STOCK_TEMPLATE_DIR, 'hardware.json'),
    z.array(HardwareItemSchema),
);
const stockTemplateMeta = loadJsonFile(
    path.join(STOCK_TEMPLATE_DIR, 'template.json'),
    StockTemplateMetaSchema,
);

let isConnected = false;

export const connectDB = async (): Promise<void> => {
    if (isConnected) return;

    await ensureDatabase();
    console.log(`Using database: ${databaseName}`);

    try {
        const client = await pool.connect();
        await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email VARCHAR(255) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        role VARCHAR(50) NOT NULL DEFAULT 'player',
        token_version INTEGER NOT NULL DEFAULT 1,
        last_connected_at TIMESTAMPTZ,
        is_guest BOOLEAN NOT NULL DEFAULT FALSE
      );

      -- Named presets used to create a new universe. Column DEFAULTs
      -- interpolate from universeConfig on boot; the 'stock' row is re-synced
      -- from universeConfig on every boot. Once a universe is created, its
      -- frozen universe_settings row never reads from this table again.
      CREATE TABLE IF NOT EXISTS universe_template (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL,
        max_planets_per_sector SMALLINT NOT NULL DEFAULT ${universeConfig.maxPlanetsPerSector},
        planet_collision_likelihood SMALLINT NOT NULL DEFAULT ${universeConfig.planetCollisionLikelihood},
        planet_collision_min_hours SMALLINT NOT NULL DEFAULT ${universeConfig.planetCollisionMinHours},
        planet_collision_max_hours SMALLINT NOT NULL DEFAULT ${universeConfig.planetCollisionMaxHours},
        turns_per_day INTEGER NOT NULL DEFAULT ${universeConfig.turnsPerDay},
        starting_turns INTEGER NOT NULL DEFAULT ${universeConfig.startingTurns},
        max_turns INTEGER NOT NULL DEFAULT 2000,
        starter_ship_slug VARCHAR(255) NOT NULL DEFAULT 'Vulpeculan Cruiser',
        starting_drones INTEGER NOT NULL DEFAULT 100,
        starting_credits INTEGER NOT NULL DEFAULT 10000,
        starting_port_density SMALLINT NOT NULL DEFAULT 50,
        max_port_density SMALLINT NOT NULL DEFAULT 100,
        port_production_rate SMALLINT NOT NULL DEFAULT 50,
        port_memory_hours INTEGER NOT NULL DEFAULT 48,
        max_players INTEGER NOT NULL DEFAULT 100,
        max_age_days INTEGER NOT NULL DEFAULT 0,
        max_planets INTEGER NOT NULL DEFAULT 500,
        turn_delay INTEGER NOT NULL DEFAULT ${universeConfig.turnDelay},
        is_speed_warp_delay_on BOOLEAN NOT NULL DEFAULT TRUE,
        photons_allowed BOOLEAN NOT NULL DEFAULT TRUE,
        photon_blast_time_seconds INTEGER NOT NULL DEFAULT 5,
        planet_spawn_density SMALLINT NOT NULL DEFAULT 10,
        max_ships_allowed INTEGER NOT NULL DEFAULT 500,
        max_clan_size SMALLINT NOT NULL DEFAULT 4,
        max_ships_in_protected_space SMALLINT NOT NULL DEFAULT 1,
        truce_time_hours SMALLINT NOT NULL DEFAULT 0,
        is_automation_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        starting_shields INTEGER NOT NULL DEFAULT ${universeConfig.startingShields},
        starting_earth_colonists INTEGER NOT NULL DEFAULT 1000000,
        proximity_mine_damage INTEGER NOT NULL DEFAULT ${universeConfig.proximityMineDamage},
        proximity_detonation_pct SMALLINT NOT NULL DEFAULT ${universeConfig.proximityDetonationPct},
        seeker_victim_notice_pct SMALLINT NOT NULL DEFAULT ${universeConfig.seekerVictimNoticePct},
        mine_disruptor_min SMALLINT NOT NULL DEFAULT ${universeConfig.mineDisruptorMin},
        mine_disruptor_max SMALLINT NOT NULL DEFAULT ${universeConfig.mineDisruptorMax},
        limpet_removal_fee INTEGER NOT NULL DEFAULT ${universeConfig.limpetRemovalFee},
        toll_credits_per_drone INTEGER NOT NULL DEFAULT ${universeConfig.tollCreditsPerDrone},
        respawn_delay_seconds INTEGER NOT NULL DEFAULT ${universeConfig.respawnDelaySeconds},
        colos_to_produce_one_unit_per_hour INTEGER NOT NULL DEFAULT ${universeConfig.colosToProduceOneUnitPerHour},
        daily_reproduction_per_1000_colos INTEGER NOT NULL DEFAULT ${universeConfig.dailyReproductionPer1000Colos},
        sector_count INTEGER NOT NULL DEFAULT ${universeConfig.sectorCount},
        warp_dist JSONB NOT NULL DEFAULT '${JSON.stringify(universeConfig.warpDist)}'::jsonb,
        two_way_pct SMALLINT NOT NULL DEFAULT ${universeConfig.twoWayPct},
        port_spawn_density SMALLINT NOT NULL DEFAULT ${universeConfig.portSpawnDensity},
        wormholes_always_two_way BOOLEAN NOT NULL DEFAULT ${universeConfig.wormholesAlwaysTwoWay},
        bots JSONB NOT NULL DEFAULT '[]'::jsonb
      );

      CREATE TABLE IF NOT EXISTS universes (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        seed INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        template_id INTEGER REFERENCES universe_template(id) ON DELETE SET NULL,
        topology VARCHAR(16) NOT NULL DEFAULT 'random'
      );

      -- Frozen per-universe settings. Populated exactly once at universe
      -- creation by cloning the chosen template's column values. Never
      -- updated by template edits afterwards. Cascades on universe delete
      -- so there are no orphan rows.
      CREATE TABLE IF NOT EXISTS universe_settings (
        universe_id INTEGER PRIMARY KEY REFERENCES universes(id) ON DELETE CASCADE,
        max_planets_per_sector SMALLINT NOT NULL,
        planet_collision_likelihood SMALLINT NOT NULL,
        planet_collision_min_hours SMALLINT NOT NULL,
        planet_collision_max_hours SMALLINT NOT NULL,
        turns_per_day INTEGER NOT NULL,
        starting_turns INTEGER NOT NULL,
        max_turns INTEGER NOT NULL,
        starter_ship_slug VARCHAR(255) NOT NULL,
        starting_drones INTEGER NOT NULL,
        starting_credits INTEGER NOT NULL,
        starting_port_density SMALLINT NOT NULL,
        max_port_density SMALLINT NOT NULL,
        port_production_rate SMALLINT NOT NULL,
        port_memory_hours INTEGER NOT NULL,
        max_players INTEGER NOT NULL,
        max_age_days INTEGER NOT NULL,
        max_planets INTEGER NOT NULL,
        turn_delay INTEGER NOT NULL,
        is_speed_warp_delay_on BOOLEAN NOT NULL,
        photons_allowed BOOLEAN NOT NULL,
        photon_blast_time_seconds INTEGER NOT NULL,
        planet_spawn_density SMALLINT NOT NULL,
        max_ships_allowed INTEGER NOT NULL,
        max_clan_size SMALLINT NOT NULL,
        max_ships_in_protected_space SMALLINT NOT NULL,
        truce_time_hours SMALLINT NOT NULL,
        is_automation_enabled BOOLEAN NOT NULL,
        starting_shields INTEGER NOT NULL,
        starting_earth_colonists INTEGER NOT NULL,
        proximity_mine_damage INTEGER NOT NULL DEFAULT ${universeConfig.proximityMineDamage},
        proximity_detonation_pct SMALLINT NOT NULL DEFAULT ${universeConfig.proximityDetonationPct},
        seeker_victim_notice_pct SMALLINT NOT NULL DEFAULT ${universeConfig.seekerVictimNoticePct},
        mine_disruptor_min SMALLINT NOT NULL DEFAULT ${universeConfig.mineDisruptorMin},
        mine_disruptor_max SMALLINT NOT NULL DEFAULT ${universeConfig.mineDisruptorMax},
        limpet_removal_fee INTEGER NOT NULL DEFAULT ${universeConfig.limpetRemovalFee},
        toll_credits_per_drone INTEGER NOT NULL DEFAULT ${universeConfig.tollCreditsPerDrone},
        respawn_delay_seconds INTEGER NOT NULL DEFAULT ${universeConfig.respawnDelaySeconds},
        colos_to_produce_one_unit_per_hour INTEGER NOT NULL DEFAULT ${universeConfig.colosToProduceOneUnitPerHour},
        daily_reproduction_per_1000_colos INTEGER NOT NULL DEFAULT ${universeConfig.dailyReproductionPer1000Colos},
        sector_count INTEGER NOT NULL DEFAULT ${universeConfig.sectorCount},
        warp_dist JSONB NOT NULL DEFAULT '${JSON.stringify(universeConfig.warpDist)}'::jsonb,
        two_way_pct SMALLINT NOT NULL DEFAULT ${universeConfig.twoWayPct},
        port_spawn_density SMALLINT NOT NULL DEFAULT ${universeConfig.portSpawnDensity},
        wormholes_always_two_way BOOLEAN NOT NULL DEFAULT ${universeConfig.wormholesAlwaysTwoWay},
        bots JSONB NOT NULL DEFAULT '[]'::jsonb
      );

      CREATE TABLE IF NOT EXISTS sectors (
        id SERIAL PRIMARY KEY,
        universe_id INTEGER NOT NULL REFERENCES universes(id) ON DELETE CASCADE,
        sector_number INTEGER NOT NULL,
        name VARCHAR(255),
        is_protected BOOLEAN NOT NULL DEFAULT FALSE,
        x DOUBLE PRECISION,
        y DOUBLE PRECISION,
        UNIQUE (universe_id, sector_number)
      );

      CREATE TABLE IF NOT EXISTS warps (
        from_sector_id INTEGER NOT NULL REFERENCES sectors(id) ON DELETE CASCADE,
        to_sector_id INTEGER NOT NULL REFERENCES sectors(id) ON DELETE CASCADE,
        PRIMARY KEY (from_sector_id, to_sector_id),
        CONSTRAINT warps_no_self_loop CHECK (from_sector_id <> to_sector_id)
      );

      -- Template tier: editable per-template ship catalog. Stock seeded
      -- from config/templates/stock/ships/*.json at boot.
      CREATE TABLE IF NOT EXISTS template_ship_types (
        template_id INTEGER NOT NULL REFERENCES universe_template(id) ON DELETE CASCADE,
        slug VARCHAR(255) NOT NULL,
        display_name VARCHAR(512),
        make VARCHAR(255),
        sort_order SMALLINT NOT NULL DEFAULT 0,
        max_drones INTEGER NOT NULL DEFAULT 0,
        max_shields INTEGER NOT NULL DEFAULT 0,
        starting_holds INTEGER NOT NULL DEFAULT 5,
        max_holds INTEGER NOT NULL DEFAULT 20,
        odds_offensive REAL NOT NULL DEFAULT 1.0,
        odds_defensive REAL NOT NULL DEFAULT 1.0,
        has_pod BOOLEAN NOT NULL DEFAULT TRUE,
        can_land BOOLEAN NOT NULL DEFAULT TRUE,
        has_interdictor BOOLEAN NOT NULL DEFAULT FALSE,
        has_planetary_defense_bonus BOOLEAN NOT NULL DEFAULT FALSE,
        planetary_defense_odds REAL,
        speed SMALLINT NOT NULL DEFAULT 10,
        turns_per_warp INTEGER NOT NULL DEFAULT 2,
        cost_drive INTEGER NOT NULL DEFAULT 0,
        cost_computer INTEGER NOT NULL DEFAULT 0,
        cost_hull INTEGER NOT NULL DEFAULT 0,
        hold_cost INTEGER NOT NULL DEFAULT 0,
        max_drone_attack INTEGER NOT NULL DEFAULT 0,
        transporter_range SMALLINT NOT NULL DEFAULT 0,
        has_tractor BOOLEAN NOT NULL DEFAULT FALSE,
        piloting_restriction VARCHAR(100),
        notes TEXT,
        basic_hold_cost INTEGER GENERATED ALWAYS AS (starting_holds * hold_cost) STORED,
        base_cost INTEGER GENERATED ALWAYS AS (cost_drive + cost_computer + cost_hull + starting_holds * hold_cost) STORED,
        PRIMARY KEY (template_id, slug)
      );

      -- Universe tier: frozen per-universe ship catalog. Cloned from
      -- template_ship_types at universe creation; never updated thereafter.
      CREATE TABLE IF NOT EXISTS universe_ship_types (
        universe_id INTEGER NOT NULL REFERENCES universes(id) ON DELETE CASCADE,
        slug VARCHAR(255) NOT NULL,
        display_name VARCHAR(512),
        make VARCHAR(255),
        sort_order SMALLINT NOT NULL DEFAULT 0,
        max_drones INTEGER NOT NULL DEFAULT 0,
        max_shields INTEGER NOT NULL DEFAULT 0,
        starting_holds INTEGER NOT NULL DEFAULT 5,
        max_holds INTEGER NOT NULL DEFAULT 20,
        odds_offensive REAL NOT NULL DEFAULT 1.0,
        odds_defensive REAL NOT NULL DEFAULT 1.0,
        has_pod BOOLEAN NOT NULL DEFAULT TRUE,
        can_land BOOLEAN NOT NULL DEFAULT TRUE,
        has_interdictor BOOLEAN NOT NULL DEFAULT FALSE,
        has_planetary_defense_bonus BOOLEAN NOT NULL DEFAULT FALSE,
        planetary_defense_odds REAL,
        speed SMALLINT NOT NULL DEFAULT 10,
        turns_per_warp INTEGER NOT NULL DEFAULT 2,
        cost_drive INTEGER NOT NULL DEFAULT 0,
        cost_computer INTEGER NOT NULL DEFAULT 0,
        cost_hull INTEGER NOT NULL DEFAULT 0,
        hold_cost INTEGER NOT NULL DEFAULT 0,
        max_drone_attack INTEGER NOT NULL DEFAULT 0,
        transporter_range SMALLINT NOT NULL DEFAULT 0,
        has_tractor BOOLEAN NOT NULL DEFAULT FALSE,
        piloting_restriction VARCHAR(100),
        notes TEXT,
        basic_hold_cost INTEGER GENERATED ALWAYS AS (starting_holds * hold_cost) STORED,
        base_cost INTEGER GENERATED ALWAYS AS (cost_drive + cost_computer + cost_hull + starting_holds * hold_cost) STORED,
        PRIMARY KEY (universe_id, slug)
      );

      CREATE TABLE IF NOT EXISTS hardware_item (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) UNIQUE NOT NULL,
        label VARCHAR(255) NOT NULL,
        kind VARCHAR(10) NOT NULL,
        default_price INTEGER NOT NULL,
        result_msg_type VARCHAR(100) NOT NULL,
        result_extra JSONB
      );

      CREATE TABLE IF NOT EXISTS hardware_price (
        template_id INTEGER NOT NULL REFERENCES universe_template(id) ON DELETE CASCADE,
        hardware_item_id INTEGER NOT NULL REFERENCES hardware_item(id) ON DELETE CASCADE,
        price INTEGER NOT NULL,
        PRIMARY KEY (template_id, hardware_item_id)
      );

      -- Per-universe frozen clone of hardware_price. Populated at universe
      -- creation from the chosen template's rows; never updated thereafter.
      CREATE TABLE IF NOT EXISTS universe_hardware_price (
        universe_id INTEGER NOT NULL REFERENCES universes(id) ON DELETE CASCADE,
        hardware_item_id INTEGER NOT NULL REFERENCES hardware_item(id) ON DELETE CASCADE,
        price INTEGER NOT NULL,
        PRIMARY KEY (universe_id, hardware_item_id)
      );

      CREATE TABLE IF NOT EXISTS template_ship_type_hardware (
        template_id INTEGER NOT NULL REFERENCES universe_template(id) ON DELETE CASCADE,
        ship_type_slug VARCHAR(255) NOT NULL,
        hardware_item_id INTEGER NOT NULL REFERENCES hardware_item(id) ON DELETE CASCADE,
        max_quantity INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (template_id, ship_type_slug, hardware_item_id),
        FOREIGN KEY (template_id, ship_type_slug)
          REFERENCES template_ship_types (template_id, slug) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS universe_ship_type_hardware (
        universe_id INTEGER NOT NULL REFERENCES universes(id) ON DELETE CASCADE,
        ship_type_slug VARCHAR(255) NOT NULL,
        hardware_item_id INTEGER NOT NULL REFERENCES hardware_item(id) ON DELETE CASCADE,
        max_quantity INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (universe_id, ship_type_slug, hardware_item_id),
        FOREIGN KEY (universe_id, ship_type_slug)
          REFERENCES universe_ship_types (universe_id, slug) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS template_planet_types (
        template_id INTEGER NOT NULL REFERENCES universe_template(id) ON DELETE CASCADE,
        slug VARCHAR(255) NOT NULL,
        display_name VARCHAR(512),
        description TEXT,
        class CHAR(1) NOT NULL DEFAULT 'M',
        base_requirements JSONB NOT NULL DEFAULT '[]'::jsonb,
        max_fuel_colos INTEGER NOT NULL DEFAULT 0,
        max_org_colos INTEGER NOT NULL DEFAULT 0,
        max_equ_colos INTEGER NOT NULL DEFAULT 0,
        max_fuel INTEGER NOT NULL DEFAULT 0,
        max_org INTEGER NOT NULL DEFAULT 0,
        max_equ INTEGER NOT NULL DEFAULT 0,
        max_drones INTEGER NOT NULL DEFAULT 0,
        max_citadel SMALLINT NOT NULL DEFAULT 0,
        fuel_production SMALLINT NOT NULL DEFAULT 0,
        organics_production SMALLINT NOT NULL DEFAULT 0,
        equipment_production SMALLINT NOT NULL DEFAULT 0,
        fig_factor_fuel INTEGER NOT NULL DEFAULT 0,
        fig_factor_org INTEGER NOT NULL DEFAULT 0,
        fig_factor_equ INTEGER NOT NULL DEFAULT 0,
        danger SMALLINT NOT NULL DEFAULT 0,
        PRIMARY KEY (template_id, slug)
      );

      CREATE TABLE IF NOT EXISTS universe_planet_types (
        universe_id INTEGER NOT NULL REFERENCES universes(id) ON DELETE CASCADE,
        slug VARCHAR(255) NOT NULL,
        display_name VARCHAR(512),
        description TEXT,
        class CHAR(1) NOT NULL DEFAULT 'M',
        base_requirements JSONB NOT NULL DEFAULT '[]'::jsonb,
        max_fuel_colos INTEGER NOT NULL DEFAULT 0,
        max_org_colos INTEGER NOT NULL DEFAULT 0,
        max_equ_colos INTEGER NOT NULL DEFAULT 0,
        max_fuel INTEGER NOT NULL DEFAULT 0,
        max_org INTEGER NOT NULL DEFAULT 0,
        max_equ INTEGER NOT NULL DEFAULT 0,
        max_drones INTEGER NOT NULL DEFAULT 0,
        max_citadel SMALLINT NOT NULL DEFAULT 0,
        fuel_production SMALLINT NOT NULL DEFAULT 0,
        organics_production SMALLINT NOT NULL DEFAULT 0,
        equipment_production SMALLINT NOT NULL DEFAULT 0,
        fig_factor_fuel INTEGER NOT NULL DEFAULT 0,
        fig_factor_org INTEGER NOT NULL DEFAULT 0,
        fig_factor_equ INTEGER NOT NULL DEFAULT 0,
        danger SMALLINT NOT NULL DEFAULT 0,
        PRIMARY KEY (universe_id, slug)
      );

      CREATE TABLE IF NOT EXISTS players (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255),
        user_id INTEGER NOT NULL REFERENCES users(id),
        universe_id INTEGER NOT NULL REFERENCES universes(id),
        current_sector_id INTEGER REFERENCES sectors(id),
        previous_sector_id INTEGER REFERENCES sectors(id),
        ship_id INTEGER,
        clan_id INTEGER,
        credits INTEGER NOT NULL DEFAULT 10000,
        reputation INTEGER NOT NULL DEFAULT 0,
        experience INTEGER NOT NULL DEFAULT 0,
        ship_destroyed_date TIMESTAMPTZ,
        towed_ship_id INTEGER,
        last_login_at TIMESTAMPTZ,
        last_logout_at TIMESTAMPTZ,
        docked BOOLEAN NOT NULL DEFAULT FALSE,
        in_drone_encounter BOOLEAN NOT NULL DEFAULT FALSE,
        jump_prompt BOOLEAN NOT NULL DEFAULT FALSE,
        on_planet_id INTEGER DEFAULT NULL,
        turns INTEGER NOT NULL DEFAULT 0,
        last_turns_granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_colos_jettison_at TIMESTAMPTZ,
        is_knighted BOOLEAN NOT NULL DEFAULT FALSE,
        is_bot BOOLEAN NOT NULL DEFAULT FALSE,
        UNIQUE (user_id, universe_id)
      );

      CREATE TABLE IF NOT EXISTS clans (
        id SERIAL PRIMARY KEY,
        universe_clan_number INTEGER NOT NULL,
        name VARCHAR(255) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        leader_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        universe_id INTEGER NOT NULL REFERENCES universes(id) ON DELETE CASCADE,
        UNIQUE (name, universe_id),
        UNIQUE (universe_id, universe_clan_number)
      );

      CREATE TABLE IF NOT EXISTS ships (
        id SERIAL PRIMARY KEY,
        universe_id INTEGER NOT NULL REFERENCES universes(id) ON DELETE CASCADE,
        universe_ship_number INTEGER NOT NULL,
        name TEXT NOT NULL,
        owner_player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
        owner_clan_id INTEGER REFERENCES clans(id) ON DELETE SET NULL,
        ship_type_slug VARCHAR(255) NOT NULL,
        sector_id INTEGER REFERENCES sectors(id),
        drones INTEGER NOT NULL DEFAULT 0,
        shields INTEGER NOT NULL DEFAULT 0,
        holds INTEGER NOT NULL,
        turns_per_warp INTEGER NOT NULL DEFAULT 2,
        has_density_scanner BOOLEAN NOT NULL DEFAULT TRUE,
        fuel INTEGER NOT NULL DEFAULT 0,
        organics INTEGER NOT NULL DEFAULT 0,
        equipment INTEGER NOT NULL DEFAULT 0,
        colonists INTEGER NOT NULL DEFAULT 0,
        UNIQUE (universe_id, universe_ship_number),
        CONSTRAINT ships_single_owner_type
          CHECK (NOT (owner_player_id IS NOT NULL AND owner_clan_id IS NOT NULL)),
        FOREIGN KEY (universe_id, ship_type_slug)
          REFERENCES universe_ship_types(universe_id, slug)
      );

      CREATE TABLE IF NOT EXISTS ship_hardware (
        ship_id INTEGER NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
        hardware_item_id INTEGER NOT NULL REFERENCES hardware_item(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (ship_id, hardware_item_id)
      );

      -- Circular FKs from players that can't be inlined: players.ship_id
      -- depends on ships (which already references players.id via
      -- owner_player_id), and players.clan_id depends on clans (which
      -- references players.id via leader_id).
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'players_ship_id_fkey' AND table_name = 'players'
        ) THEN
          ALTER TABLE players ADD CONSTRAINT players_ship_id_fkey
            FOREIGN KEY (ship_id) REFERENCES ships(id) ON DELETE SET NULL;
        END IF;
      END $$;
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'players_clan_id_fkey' AND table_name = 'players'
        ) THEN
          ALTER TABLE players ADD CONSTRAINT players_clan_id_fkey
            FOREIGN KEY (clan_id) REFERENCES clans(id) ON DELETE SET NULL;
        END IF;
      END $$;
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'players_towed_ship_id_fkey' AND table_name = 'players'
        ) THEN
          ALTER TABLE players ADD CONSTRAINT players_towed_ship_id_fkey
            FOREIGN KEY (towed_ship_id) REFERENCES ships(id) ON DELETE SET NULL;
        END IF;
      END $$;

      -- Port columns store physical commodity stock: for an S-action
      -- commodity this is inventory available for sale, for a B-action it is
      -- stock the port has accumulated by buying (or via upgrades), which
      -- regenerates back toward 0 over time. Per-commodity MCIC ("Maximum
      -- Change In Cost") drives the dynamic price curve and haggle headroom;
      -- price is computed at trade time, never stored. See
      -- shared/port-pricing.ts. Owner columns mirror ships/planets: both null
      -- = NPC port (bigbang); XOR otherwise. Player-built ports start with
      -- prod=100 per commodity and fixed-magnitude MCIC.
      CREATE TABLE IF NOT EXISTS ports (
        id SERIAL PRIMARY KEY,
        sector_id INTEGER NOT NULL UNIQUE REFERENCES sectors(id) ON DELETE CASCADE,
        class INTEGER NOT NULL,
        name VARCHAR(255) NOT NULL,
        owner_player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
        owner_clan_id INTEGER REFERENCES clans(id) ON DELETE SET NULL,
        fuel INTEGER NOT NULL DEFAULT 1000,
        fuel_max INTEGER NOT NULL DEFAULT 1000,
        fuel_prod INTEGER NOT NULL DEFAULT 100,
        fuel_mcic INTEGER NOT NULL DEFAULT 0,
        organics INTEGER NOT NULL DEFAULT 1000,
        org_max INTEGER NOT NULL DEFAULT 1000,
        org_prod INTEGER NOT NULL DEFAULT 100,
        org_mcic INTEGER NOT NULL DEFAULT 0,
        equipment INTEGER NOT NULL DEFAULT 1000,
        equ_max INTEGER NOT NULL DEFAULT 1000,
        equ_prod INTEGER NOT NULL DEFAULT 100,
        equ_mcic INTEGER NOT NULL DEFAULT 0,
        last_production_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        fuel_prod_accrual DOUBLE PRECISION NOT NULL DEFAULT 0,
        org_prod_accrual DOUBLE PRECISION NOT NULL DEFAULT 0,
        equ_prod_accrual DOUBLE PRECISION NOT NULL DEFAULT 0,
        CONSTRAINT ports_single_owner_type
          CHECK (NOT (owner_player_id IS NOT NULL AND owner_clan_id IS NOT NULL))
      );

      -- In-progress port construction. One row per sector currently being
      -- built; sector PK guarantees only one build per sector.
      -- Hourly job attempts one "advance" every 24h: drains daily-quantity
      -- commodities from a planet in the sector and bumps days_completed.
      -- If the sector has no planet with enough stock, the day skips
      -- (last_advance_attempt_at still moves so we don't retry within 24h).
      -- When days_completed reaches days_required, the row is promoted to a
      -- ports row and deleted.
      CREATE TABLE IF NOT EXISTS port_construction (
        sector_id INTEGER PRIMARY KEY REFERENCES sectors(id) ON DELETE CASCADE,
        builder_player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
        owner_player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
        owner_clan_id INTEGER REFERENCES clans(id) ON DELETE SET NULL,
        port_class SMALLINT NOT NULL,
        port_name VARCHAR(255) NOT NULL,
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        days_required SMALLINT NOT NULL,
        days_completed SMALLINT NOT NULL DEFAULT 0,
        last_advance_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT port_construction_single_owner_type
          CHECK (NOT (owner_player_id IS NOT NULL AND owner_clan_id IS NOT NULL))
      );

      CREATE TABLE IF NOT EXISTS planets (
        id SERIAL PRIMARY KEY,
        sector_id INTEGER NOT NULL REFERENCES sectors(id) ON DELETE CASCADE,
        universe_id INTEGER NOT NULL REFERENCES universes(id) ON DELETE CASCADE,
        universe_planet_number INTEGER NOT NULL,
        name VARCHAR(255) NOT NULL,
        type VARCHAR(255) NOT NULL DEFAULT 'Terran',
        FOREIGN KEY (universe_id, type) REFERENCES universe_planet_types(universe_id, slug),
        UNIQUE (universe_id, universe_planet_number),
        drones INTEGER NOT NULL DEFAULT 0,
        shields INTEGER NOT NULL DEFAULT 0,
        has_base BOOLEAN NOT NULL DEFAULT FALSE,
        owner_player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
        owner_clan_id INTEGER REFERENCES clans(id) ON DELETE SET NULL,
        fuel INTEGER NOT NULL DEFAULT 0,
        organics INTEGER NOT NULL DEFAULT 0,
        equipment INTEGER NOT NULL DEFAULT 0,
        colonists_fuel INTEGER NOT NULL DEFAULT 0,
        colonists_organics INTEGER NOT NULL DEFAULT 0,
        colonists_equipment INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ,
        last_production_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_colonist_event_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        fuel_production_accrual DOUBLE PRECISION NOT NULL DEFAULT 0,
        org_production_accrual DOUBLE PRECISION NOT NULL DEFAULT 0,
        equ_production_accrual DOUBLE PRECISION NOT NULL DEFAULT 0,
        drn_production_accrual DOUBLE PRECISION NOT NULL DEFAULT 0,
        fuel_birth_accrual DOUBLE PRECISION NOT NULL DEFAULT 0,
        org_birth_accrual DOUBLE PRECISION NOT NULL DEFAULT 0,
        equ_birth_accrual DOUBLE PRECISION NOT NULL DEFAULT 0,
        fuel_death_accrual DOUBLE PRECISION NOT NULL DEFAULT 0,
        org_death_accrual DOUBLE PRECISION NOT NULL DEFAULT 0,
        equ_death_accrual DOUBLE PRECISION NOT NULL DEFAULT 0,
        CONSTRAINT planets_single_owner_type
          CHECK (NOT (owner_player_id IS NOT NULL AND owner_clan_id IS NOT NULL))
      );

      CREATE OR REPLACE FUNCTION trigger_set_timestamp()
      RETURNS TRIGGER AS $$
      BEGIN
        NEW.updated_at = NOW();
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS set_timestamp_planets ON planets;
      CREATE TRIGGER set_timestamp_planets
      BEFORE UPDATE ON planets
      FOR EACH ROW
      EXECUTE FUNCTION trigger_set_timestamp();

      -- Deferred like players_ship_id_fkey above: players is created before
      -- planets, so the FK is added here. Destroying a planet automatically
      -- lifts everyone off it.
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'players_on_planet_id_fkey' AND table_name = 'players'
        ) THEN
          ALTER TABLE players ADD CONSTRAINT players_on_planet_id_fkey
            FOREIGN KEY (on_planet_id) REFERENCES planets(id) ON DELETE SET NULL;
        END IF;
      END $$;

      CREATE TABLE IF NOT EXISTS planet_collisions (
        collision_planet INTEGER NOT NULL REFERENCES planets(id) ON DELETE CASCADE,
        colliding_with INTEGER NOT NULL REFERENCES planets(id) ON DELETE CASCADE,
        collision_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (collision_planet, colliding_with)
      );

      -- Planetary Defense Bastion (PDB / "base", legacy "citadel"). One row
      -- per planet with a completed base or in-progress construction. level
      -- = 0 means no base yet (construction in progress); level >= 1 means
      -- active base at that level. When construction_target_level IS NOT
      -- NULL, construction is in progress (initial build OR upgrade to that
      -- level) and will complete at construction_completes_at. Lazy
      -- promotion on read.
      CREATE TABLE IF NOT EXISTS planet_bases (
        planet_id INTEGER PRIMARY KEY REFERENCES planets(id) ON DELETE CASCADE,
        universe_id INTEGER NOT NULL REFERENCES universes(id) ON DELETE CASCADE,
        level SMALLINT NOT NULL DEFAULT 0,
        treasury BIGINT NOT NULL DEFAULT 0,
        transporter_range SMALLINT NOT NULL DEFAULT 0,
        construction_target_level SMALLINT,
        construction_started_at TIMESTAMPTZ,
        construction_completes_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS sector_drones (
        sector_id INTEGER NOT NULL REFERENCES sectors(id) ON DELETE CASCADE,
        owner_player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
        owner_clan_id INTEGER REFERENCES clans(id) ON DELETE SET NULL,
        quantity INTEGER NOT NULL,
        drone_type VARCHAR(10) NOT NULL DEFAULT 'defensive'
          CHECK (drone_type IN ('defensive', 'offensive', 'toll')),
        PRIMARY KEY (sector_id),
        CONSTRAINT sector_drones_single_owner_type
          CHECK (NOT (owner_player_id IS NOT NULL AND owner_clan_id IS NOT NULL))
      );

      -- Mutating commands only; queries (kind 'query') are not logged unless they crash.
      CREATE TABLE IF NOT EXISTS command_log (
        id BIGSERIAL PRIMARY KEY,
        player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
        universe_id INTEGER NOT NULL REFERENCES universes(id) ON DELETE CASCADE,
        command_type VARCHAR(100) NOT NULL,
        payload JSONB,
        outcome VARCHAR(32) NOT NULL,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_command_log_player_created
        ON command_log (player_id, created_at);

      DROP TABLE IF EXISTS audit_log;

      CREATE TABLE IF NOT EXISTS sector_mines (
        sector_id INTEGER NOT NULL REFERENCES sectors(id) ON DELETE CASCADE,
        mine_type VARCHAR(20) NOT NULL CHECK (mine_type IN ('proximity', 'seeker')),
        quantity INTEGER NOT NULL DEFAULT 0,
        owner_player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
        owner_clan_id INTEGER REFERENCES clans(id) ON DELETE SET NULL,
        PRIMARY KEY (sector_id, mine_type),
        CHECK (NOT (owner_player_id IS NOT NULL AND owner_clan_id IS NOT NULL))
      );

      -- One row per ship that currently has a seeker mine attached. The
      -- owner columns identify the deployer (personal OR clan, same XOR
      -- pattern as sector_mines / sector_drones) so the tracker query can
      -- show clan members the attachments their clan deployed. At most
      -- one attachment per ship; new attachments dislodge the previous
      -- mine entirely.
      CREATE TABLE IF NOT EXISTS seeker_attachments (
        ship_id INTEGER PRIMARY KEY REFERENCES ships(id) ON DELETE CASCADE,
        owner_player_id INTEGER REFERENCES players(id) ON DELETE CASCADE,
        owner_clan_id INTEGER REFERENCES clans(id) ON DELETE CASCADE,
        attached_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CHECK (NOT (owner_player_id IS NOT NULL AND owner_clan_id IS NOT NULL)),
        CHECK (owner_player_id IS NOT NULL OR owner_clan_id IS NOT NULL)
      );
      CREATE INDEX IF NOT EXISTS idx_seeker_attachments_owner_player
        ON seeker_attachments (owner_player_id);
      CREATE INDEX IF NOT EXISTS idx_seeker_attachments_owner_clan
        ON seeker_attachments (owner_clan_id);

      CREATE TABLE IF NOT EXISTS sector_beacons (
        sector_id INTEGER PRIMARY KEY REFERENCES sectors(id) ON DELETE CASCADE,
        owner_player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
        owner_clan_id INTEGER REFERENCES clans(id) ON DELETE SET NULL,
        message VARCHAR(41) NOT NULL,
        deployed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CHECK (NOT (owner_player_id IS NOT NULL AND owner_clan_id IS NOT NULL))
      );

      CREATE TABLE IF NOT EXISTS visited_ports (
        player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        port_id INTEGER NOT NULL REFERENCES ports(id) ON DELETE CASCADE,
        visited_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        snapshot JSONB,
        PRIMARY KEY (player_id, port_id)
      );

      -- Clan memos + automatic transfer notifications. recipient_player_id
      -- always set; sender_player_id null for system-generated memos.
      -- Unread messages (read_at IS NULL) are delivered to the recipient on
      -- WS connect and immediately marked read.
      CREATE TABLE IF NOT EXISTS messages (
        id BIGSERIAL PRIMARY KEY,
        recipient_player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        sender_player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
        sender_label TEXT,
        clan_id INTEGER REFERENCES clans(id) ON DELETE SET NULL,
        kind VARCHAR(30) NOT NULL,
        -- Structured mail stores the typed event envelope in payload; body is
        -- only for player-authored prose (hails, clan memos).
        body TEXT,
        payload JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        read_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_messages_recipient_unread
        ON messages (recipient_player_id) WHERE read_at IS NULL;

      CREATE TABLE IF NOT EXISTS news (
        id BIGSERIAL PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        universe_id INTEGER NOT NULL REFERENCES universes(id) ON DELETE CASCADE,
        text TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_news_universe ON news (universe_id, created_at);

      -- Append-only record of notable happenings. 'galactic' rows feed the
      -- Galactic News; 'admin' rows are forensic-only. payload carries every
      -- id and name needed to render the event so rows stay readable after
      -- the players/clans/planets they mention are gone.
      CREATE TABLE IF NOT EXISTS game_events (
        id BIGSERIAL PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        universe_id INTEGER NOT NULL REFERENCES universes(id) ON DELETE CASCADE,
        kind VARCHAR(64) NOT NULL,
        visibility VARCHAR(16) NOT NULL CHECK (visibility IN ('galactic', 'admin')),
        payload JSONB NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_game_events_universe_visibility
        ON game_events (universe_id, visibility, id);

      -- Forensic before/after snapshots written by record_row_history() triggers.
      -- Each trigger names the row's primary-key column and, optionally, the
      -- columns whose change is worth recording; updates touching none of
      -- them are skipped. Rows outlive what they describe (no FKs). Every
      -- tracked table carries universe_id, copied here. A transaction can
      -- opt out with SET LOCAL app.row_history_skip = 'on' (universe deletion).
      CREATE TABLE IF NOT EXISTS row_history (
        id BIGSERIAL PRIMARY KEY,
        changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        universe_id INTEGER NOT NULL,
        table_name TEXT NOT NULL,
        row_id INTEGER NOT NULL,
        operation TEXT NOT NULL CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
        changed_columns TEXT[],
        old_row JSONB,
        new_row JSONB
      );
      CREATE INDEX IF NOT EXISTS idx_row_history_table_row
        ON row_history (table_name, row_id, id);
      CREATE INDEX IF NOT EXISTS idx_row_history_universe
        ON row_history (universe_id, id);

      -- TG_ARGV[0]: primary-key column. TG_ARGV[1]: comma-separated tracked
      -- columns for UPDATE (omitted or empty = any column).
      CREATE OR REPLACE FUNCTION record_row_history()
      RETURNS TRIGGER AS $$
      DECLARE
        pk_column TEXT := TG_ARGV[0];
        tracked_columns TEXT[] :=
          CASE WHEN TG_NARGS > 1 AND TG_ARGV[1] <> '' THEN string_to_array(TG_ARGV[1], ',') END;
        old_json JSONB;
        new_json JSONB;
        changed TEXT[];
      BEGIN
        IF current_setting('app.row_history_skip', true) = 'on' THEN RETURN NULL; END IF;
        IF TG_OP IN ('UPDATE', 'DELETE') THEN old_json := to_jsonb(OLD); END IF;
        IF TG_OP IN ('UPDATE', 'INSERT') THEN new_json := to_jsonb(NEW); END IF;
        IF TG_OP = 'UPDATE' THEN
          SELECT array_agg(key ORDER BY key) INTO changed
          FROM jsonb_each(new_json)
          WHERE (tracked_columns IS NULL OR key = ANY (tracked_columns))
            AND old_json -> key IS DISTINCT FROM value;
          IF changed IS NULL THEN RETURN NULL; END IF;
        END IF;
        INSERT INTO row_history (universe_id, table_name, row_id, operation, changed_columns, old_row, new_row)
        VALUES (
          (COALESCE(new_json, old_json) ->> 'universe_id')::int,
          TG_TABLE_NAME,
          (COALESCE(new_json, old_json) ->> pk_column)::int,
          TG_OP,
          changed,
          old_json,
          new_json
        );
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS row_history_players ON players;
      CREATE TRIGGER row_history_players
      AFTER UPDATE ON players
      FOR EACH ROW EXECUTE FUNCTION record_row_history('id', 'credits');

      DROP TRIGGER IF EXISTS row_history_ships ON ships;
      CREATE TRIGGER row_history_ships
      AFTER UPDATE OR DELETE ON ships
      FOR EACH ROW EXECUTE FUNCTION record_row_history('id', 'holds,shields,owner_player_id,owner_clan_id');

      DROP TRIGGER IF EXISTS row_history_planet_bases ON planet_bases;
      CREATE TRIGGER row_history_planet_bases
      AFTER UPDATE OR DELETE ON planet_bases
      FOR EACH ROW EXECUTE FUNCTION record_row_history('planet_id', 'treasury,transporter_range,level');

      DROP TRIGGER IF EXISTS row_history_planets ON planets;
      CREATE TRIGGER row_history_planets
      AFTER UPDATE OR DELETE ON planets
      FOR EACH ROW EXECUTE FUNCTION record_row_history('id', 'owner_player_id,owner_clan_id');

      DROP TRIGGER IF EXISTS row_history_clans ON clans;
      CREATE TRIGGER row_history_clans
      AFTER INSERT OR UPDATE OR DELETE ON clans
      FOR EACH ROW EXECUTE FUNCTION record_row_history('id');

      CREATE TABLE IF NOT EXISTS player_visited_sectors (
        player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        sector_id INTEGER NOT NULL REFERENCES sectors(id) ON DELETE CASCADE,
        first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (player_id, sector_id)
      );

      CREATE TABLE IF NOT EXISTS player_port_observations (
        player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        sector_id INTEGER NOT NULL REFERENCES sectors(id) ON DELETE CASCADE,
        port_class INTEGER NOT NULL,
        observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (player_id, sector_id)
      );

      CREATE TABLE IF NOT EXISTS player_planet_observations (
        player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        sector_id INTEGER NOT NULL REFERENCES sectors(id) ON DELETE CASCADE,
        planet_name TEXT NOT NULL,
        planet_type TEXT,
        observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (player_id, sector_id, planet_name)
      );

      -- Per-player snapshot of drones/mines/limpets known to be in a sector.
      -- Decoupled from live state so the minimap reflects what the player has
      -- observed, not what's actually there now. Updated on sector entry, on
      -- own deployments, and on receive of "your drones destroyed"-style
      -- notifications. Limpet (seeker) enemy presence is intentionally not
      -- tracked — players can't see enemy limpets.
      CREATE TABLE IF NOT EXISTS player_sector_observations (
        player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        sector_id INTEGER NOT NULL REFERENCES sectors(id) ON DELETE CASCADE,
        friendly_drones BOOLEAN NOT NULL DEFAULT FALSE,
        enemy_drones BOOLEAN NOT NULL DEFAULT FALSE,
        friendly_prox_mines BOOLEAN NOT NULL DEFAULT FALSE,
        enemy_prox_mines BOOLEAN NOT NULL DEFAULT FALSE,
        friendly_seeker_mines BOOLEAN NOT NULL DEFAULT FALSE,
        last_observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (player_id, sector_id)
      );
    `);

        for (const hw of hardwareItems) {
            await client.query(
                `INSERT INTO hardware_item (name, label, kind, default_price, result_msg_type, result_extra)
                 VALUES ($1, $2, $3, $4, $5, $6::jsonb)
                 ON CONFLICT (name) DO UPDATE SET
                    label = EXCLUDED.label,
                    kind = EXCLUDED.kind,
                    default_price = EXCLUDED.default_price,
                    result_msg_type = EXCLUDED.result_msg_type,
                    result_extra = EXCLUDED.result_extra`,
                [
                    hw.name,
                    hw.label,
                    hw.kind,
                    hw.default_price,
                    hw.result_msg_type,
                    hw.result_extra === null ? null : JSON.stringify(hw.result_extra),
                ],
            );
        }

        await client.query(
            `INSERT INTO universe_template (name) VALUES ('stock') ON CONFLICT (name) DO NOTHING`,
        );

        await client.query(
            `UPDATE universe_template
             SET starting_credits = $1,
                 starting_drones = $2,
                 starting_shields = $3,
                 starter_ship_slug = $4,
                 starting_turns = $5,
                 turns_per_day = $6,
                 turn_delay = $7,
                 max_planets_per_sector = $8,
                 planet_collision_likelihood = $9,
                 planet_collision_min_hours = $10,
                 planet_collision_max_hours = $11,
                 respawn_delay_seconds = $12,
                 colos_to_produce_one_unit_per_hour = $13,
                 daily_reproduction_per_1000_colos = $14,
                 sector_count = $15,
                 warp_dist = $16::jsonb,
                 two_way_pct = $17,
                 port_spawn_density = $18,
                 wormholes_always_two_way = $19,
                 bots = $20::jsonb
             WHERE name = 'stock'`,
            [
                universeConfig.startingCredits,
                universeConfig.startingDrones,
                universeConfig.startingShields,
                stockTemplateMeta.starter_ship_slug,
                universeConfig.startingTurns,
                universeConfig.turnsPerDay,
                universeConfig.turnDelay,
                universeConfig.maxPlanetsPerSector,
                universeConfig.planetCollisionLikelihood,
                universeConfig.planetCollisionMinHours,
                universeConfig.planetCollisionMaxHours,
                universeConfig.respawnDelaySeconds,
                universeConfig.colosToProduceOneUnitPerHour,
                universeConfig.dailyReproductionPer1000Colos,
                universeConfig.sectorCount,
                JSON.stringify(universeConfig.warpDist),
                universeConfig.twoWayPct,
                universeConfig.portSpawnDensity,
                universeConfig.wormholesAlwaysTwoWay,
                JSON.stringify(stockTemplateMeta.bots),
            ],
        );

        const HW_CONFIG_MAP: Record<string, { configKey: string; isToggle?: boolean }> = {
            planet_buster: { configKey: 'maxPlanetBusters' },
            terraform_device: { configKey: 'maxTerraformDevices' },
            buoy: { configKey: 'maxBuoy' },
            proximity_mine: { configKey: 'maxProximity' },
            seeker_mine: { configKey: 'maxSeeker' },
            mine_disruptor: { configKey: 'maxDisruptors' },
            cloaking_device: { configKey: 'maxCloaking' },
            corbomite: { configKey: 'maxCorbomite' },
            photon_torpedo: { configKey: 'maxPhoton' },
            recon_drone: { configKey: 'maxReconDrones' },
            visual_scanner: { configKey: 'canHaveVisualScanner', isToggle: true },
            planet_scanner: { configKey: 'canHavePlanetScanner', isToggle: true },
            hyperspace_1: { configKey: 'canHaveHyperspace1', isToggle: true },
            hyperspace_2: { configKey: 'canHaveHyperspace2', isToggle: true },
        };

        const stockTemplateIdRes = await client.query<{ id: number }>(
            `SELECT id FROM universe_template WHERE name = 'stock'`,
        );
        const stockTemplateId = stockTemplateIdRes.rows[0].id;

        for (const ship of Object.values(shipConfigs)) {
            await client.query(
                `INSERT INTO template_ship_types (
                    template_id, slug, display_name, make, sort_order,
                    max_drones, max_shields, starting_holds, max_holds,
                    odds_offensive, odds_defensive,
                    has_pod, can_land, has_interdictor,
                    has_planetary_defense_bonus, planetary_defense_odds,
                    speed, turns_per_warp,
                    cost_drive, cost_computer, cost_hull, hold_cost,
                    max_drone_attack, transporter_range,
                    has_tractor,
                    piloting_restriction, notes
                 ) VALUES (
                    $1, $2, $3, $4, $5,
                    $6, $7, $8, $9,
                    $10, $11,
                    $12, $13, $14,
                    $15, $16,
                    $17, $18,
                    $19, $20, $21, $22,
                    $23, $24,
                    $25,
                    $26, $27
                 ) ON CONFLICT (template_id, slug) DO UPDATE SET
                    display_name = EXCLUDED.display_name,
                    make = EXCLUDED.make,
                    sort_order = EXCLUDED.sort_order,
                    max_drones = EXCLUDED.max_drones,
                    max_shields = EXCLUDED.max_shields,
                    starting_holds = EXCLUDED.starting_holds,
                    max_holds = EXCLUDED.max_holds,
                    odds_offensive = EXCLUDED.odds_offensive,
                    odds_defensive = EXCLUDED.odds_defensive,
                    has_pod = EXCLUDED.has_pod,
                    can_land = EXCLUDED.can_land,
                    has_interdictor = EXCLUDED.has_interdictor,
                    has_planetary_defense_bonus = EXCLUDED.has_planetary_defense_bonus,
                    planetary_defense_odds = EXCLUDED.planetary_defense_odds,
                    speed = EXCLUDED.speed,
                    turns_per_warp = EXCLUDED.turns_per_warp,
                    cost_drive = EXCLUDED.cost_drive,
                    cost_computer = EXCLUDED.cost_computer,
                    cost_hull = EXCLUDED.cost_hull,
                    hold_cost = EXCLUDED.hold_cost,
                    max_drone_attack = EXCLUDED.max_drone_attack,
                    transporter_range = EXCLUDED.transporter_range,
                    has_tractor = EXCLUDED.has_tractor,
                    piloting_restriction = EXCLUDED.piloting_restriction,
                    notes = EXCLUDED.notes`,
                [
                    stockTemplateId,
                    ship.slug,
                    ship.displayName ?? null,
                    ship.make || null,
                    ship.sortOrder ?? 0,
                    ship.maxDrones ?? 0,
                    ship.maxShields ?? 0,
                    ship.startingHolds ?? 5,
                    ship.maxHolds ?? 20,
                    ship.oddsOffensive ?? 1.0,
                    ship.oddsDefensive ?? 1.0,
                    ship.hasPod ?? true,
                    ship.canLand ?? true,
                    ship.hasInterdictor ?? false,
                    ship.hasPlanetaryDefenseBonus ?? false,
                    ship.planetaryDefenseOdds ?? null,
                    ship.speed ?? 10,
                    ship.turnsPerWarp ?? 2,
                    ship.costDrive ?? 0,
                    ship.costComputer ?? 0,
                    ship.costHull ?? 0,
                    ship.holdCost ?? 0,
                    ship.maxDroneAttack ?? 0,
                    ship.transporterRange ?? 0,
                    ship.hasTractor ?? false,
                    ship.pilotingRestriction ?? null,
                    ship.notes ?? null,
                ],
            );

            for (const [hwName, mapping] of Object.entries(HW_CONFIG_MAP)) {
                const val = ship[mapping.configKey as keyof ShipConfig] as
                    number | boolean | undefined;
                const maxQty = mapping.isToggle ? (val ? 1 : 0) : ((val as number) ?? 0);
                if (maxQty > 0) {
                    await client.query(
                        `INSERT INTO template_ship_type_hardware (template_id, ship_type_slug, hardware_item_id, max_quantity)
                         VALUES ($1, $2, (SELECT id FROM hardware_item WHERE name = $3), $4)
                         ON CONFLICT (template_id, ship_type_slug, hardware_item_id) DO UPDATE SET max_quantity = EXCLUDED.max_quantity`,
                        [stockTemplateId, ship.slug, hwName, maxQty],
                    );
                }
            }
        }

        await client.query(`
            INSERT INTO hardware_price (template_id, hardware_item_id, price)
            SELECT ut.id, hi.id, hi.default_price
            FROM universe_template ut, hardware_item hi
            WHERE ut.name = 'stock'
            ON CONFLICT (template_id, hardware_item_id) DO UPDATE SET price = EXCLUDED.price
        `);

        for (const planet of Object.values(planetConfigs)) {
            await client.query(
                `INSERT INTO template_planet_types (template_id, slug, display_name, description, class, base_requirements, max_fuel_colos, max_org_colos, max_equ_colos, max_fuel, max_org, max_equ, max_drones, max_citadel, fuel_production, organics_production, equipment_production, fig_factor_fuel, fig_factor_org, fig_factor_equ, danger)
                 VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
                 ON CONFLICT (template_id, slug) DO UPDATE SET
                    display_name = EXCLUDED.display_name,
                    description = EXCLUDED.description,
                    class = EXCLUDED.class,
                    base_requirements = EXCLUDED.base_requirements,
                    max_fuel_colos = EXCLUDED.max_fuel_colos,
                    max_org_colos = EXCLUDED.max_org_colos,
                    max_equ_colos = EXCLUDED.max_equ_colos,
                    max_fuel = EXCLUDED.max_fuel,
                    max_org = EXCLUDED.max_org,
                    max_equ = EXCLUDED.max_equ,
                    max_drones = EXCLUDED.max_drones,
                    max_citadel = EXCLUDED.max_citadel,
                    fuel_production = EXCLUDED.fuel_production,
                    organics_production = EXCLUDED.organics_production,
                    equipment_production = EXCLUDED.equipment_production,
                    fig_factor_fuel = EXCLUDED.fig_factor_fuel,
                    fig_factor_org = EXCLUDED.fig_factor_org,
                    fig_factor_equ = EXCLUDED.fig_factor_equ,
                    danger = EXCLUDED.danger`,
                [
                    stockTemplateId,
                    planet.slug,
                    planet.displayName ?? null,
                    planet.description ?? null,
                    planet.class ?? 'M',
                    JSON.stringify(planet.baseRequirements ?? []),
                    planet.maxFuelColos ?? 0,
                    planet.maxOrgColos ?? 0,
                    planet.maxEquColos ?? 0,
                    planet.maxFuel ?? 0,
                    planet.maxOrg ?? 0,
                    planet.maxEqu ?? 0,
                    planet.maxDrones ?? 0,
                    planet.maxCitadel ?? 0,
                    planet.fuelProduction ?? 0,
                    planet.organicsProduction ?? 0,
                    planet.equipmentProduction ?? 0,
                    planet.figFactorFuel ?? 0,
                    planet.figFactorOrg ?? 0,
                    planet.figFactorEqu ?? 0,
                    planet.danger ?? 0,
                ],
            );
        }

        // Added here, not at CREATE TABLE: universe_template is declared before template_ship_types.
        await client.query(`
            DO $$ BEGIN
                IF NOT EXISTS (
                    SELECT 1 FROM pg_constraint WHERE conname = 'universe_template_starter_ship_fk'
                ) THEN
                    ALTER TABLE universe_template
                        ADD CONSTRAINT universe_template_starter_ship_fk
                        FOREIGN KEY (id, starter_ship_slug)
                        REFERENCES template_ship_types(template_id, slug);
                END IF;
            END $$;
        `);

        client.release();
        isConnected = true;
        console.log('PostgreSQL connected and schema verified');
    } catch (error) {
        console.error('PostgreSQL connection error:', error);
        throw error;
    }
};
