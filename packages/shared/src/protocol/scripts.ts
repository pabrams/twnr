// Player automation scripts: declarative trigger/step definitions served to clients.
// The engine runs client-side; a script is just another command-sender on the wire.

import { z } from 'zod';

import { outcomes, defineQuery } from './define.js';

import { Str, StrOrNull } from './common.js';

const Scalar = z.union([z.string(), z.number(), z.boolean()]);

/** `field` is a dot path into the envelope; values may reference script vars as "{name}". */
export const ScriptPredicateSchema = z.object({
    field: z.string(),
    eq: Scalar.optional(),
    ne: Scalar.optional(),
    lt: z.union([z.number(), z.string()]).optional(),
    gt: z.union([z.number(), z.string()]).optional(),
    in: z.array(Scalar).optional(),
});
export type ScriptPredicate = z.infer<typeof ScriptPredicateSchema>;

export const ScriptParamSchema = z.object({
    name: z.string(),
    type: z.enum(['string', 'number']),
    prompt: z.string(),
});
export type ScriptParam = z.infer<typeof ScriptParamSchema>;

export type ScriptStep =
    | { send: string; args?: Record<string, unknown> }
    | {
          waitFor: string;
          when?: ScriptPredicate[];
          capture?: Record<string, string>;
          timeoutMs?: number;
      }
    | { repeat: number | string; do: ScriptStep[] }
    | { print: string }
    | { delay: number | string }
    | { stop: true };

export const ScriptStepSchema: z.ZodType<ScriptStep> = z.lazy(() =>
    z.union([
        z.object({
            send: z.string(),
            args: z.record(z.string(), z.unknown()).optional(),
        }),
        z.object({
            waitFor: z.string(),
            when: z.array(ScriptPredicateSchema).optional(),
            capture: z.record(z.string(), z.string()).optional(),
            timeoutMs: z.number().optional(),
        }),
        z.object({
            repeat: z.union([z.number(), z.string()]),
            do: z.array(ScriptStepSchema),
        }),
        z.object({ print: z.string() }),
        z.object({ delay: z.union([z.number(), z.string()]) }),
        z.object({ stop: z.literal(true) }),
    ]),
);

export const ScriptEnvelopeTriggerSchema = z.object({
    /** Wire type of the envelope that arms this trigger. */
    on: z.string(),
    when: z.array(ScriptPredicateSchema).optional(),
    /** var name -> dot path into the triggering envelope; a `?` segment picks a random array element. */
    capture: z.record(z.string(), z.string()).optional(),
    do: z.array(ScriptStepSchema).min(1),
});
export type ScriptEnvelopeTrigger = z.infer<typeof ScriptEnvelopeTriggerSchema>;

export const ScriptTimerTriggerSchema = z.object({
    everyMs: z.number().int().positive(),
    do: z.array(ScriptStepSchema).min(1),
});
export type ScriptTimerTrigger = z.infer<typeof ScriptTimerTriggerSchema>;

export const ScriptTriggerSchema = z.union([ScriptEnvelopeTriggerSchema, ScriptTimerTriggerSchema]);
export type ScriptTrigger = z.infer<typeof ScriptTriggerSchema>;

export const ScriptSchema = z.object({
    name: z.string(),
    description: z.string().optional(),
    /** false silences the automatic "-> command (args)" echo; print steps still show. */
    echoSends: z.boolean().optional(),
    params: z.array(ScriptParamSchema).optional(),
    init: z.array(ScriptStepSchema).optional(),
    triggers: z.array(ScriptTriggerSchema).min(1),
});
export type Script = z.infer<typeof ScriptSchema>;

export const ListScripts = defineQuery('listScripts', {
    request: {},
    reply: outcomes({
        ok: {
            scripts: z.array(z.object({ name: Str, description: StrOrNull })),
        },
    }),
});

export const GetScript = defineQuery('getScript', {
    request: {
        name: z
            .string()
            .trim()
            .min(1)
            .regex(/^[a-z0-9_-]+$/i),
    },
    reply: outcomes({
        ok: { script: ScriptSchema },
        notFound: {},
    }),
});
