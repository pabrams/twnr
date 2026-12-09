// Shape of the `bots` block in a universe template: which library scripts to run
// as bot players, and how many of each. Stored as JSONB through universe_template
// -> universe_settings; the bot supervisor reads the frozen per-universe copy.

import { z } from 'zod';

export const BotSpecSchema = z.object({
    script: z.string().min(1),
    count: z.number().int().min(0),
    params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});
export type BotSpec = z.infer<typeof BotSpecSchema>;

export const BotSpecListSchema = z.array(BotSpecSchema);
