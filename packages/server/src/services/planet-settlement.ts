import { withTransaction } from '../db/index.js';
import { settlePlanetProduction, settlePlanetColonistGrowth } from '../db/queries/planet.js';
import { settleDueBaseConstruction } from './planet-base-construction.js';

/** Applies every time-based planet change that has come due: production, colonist growth, base construction. */
export async function settlePlanet(planetId: number): Promise<void> {
    await withTransaction(async (client) => {
        await settlePlanetProduction(planetId, client);
        await settlePlanetColonistGrowth(planetId, client);
    });
    await settleDueBaseConstruction(planetId);
}
