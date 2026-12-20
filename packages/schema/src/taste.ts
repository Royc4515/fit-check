import { z } from "zod";

/**
 * The taste game's answers (`taste_answers`, migration 0014). One schema for the app and the MCP server, so both read
 * a row the same way; the engine turns parsed rows into its records (duel.ts `duelRecordsFromRows`).
 */

/** Columns read for the duels, oldest first by `created_at, id` (the replay order). */
export const TASTE_ANSWER_READ_COLUMNS = "id,mode,look_a,look_b,score_a,score_b,answer,repeat_of,answered_on";

/** A stored duel answer. numeric columns arrive as numbers or, when PostgREST cannot represent them exactly, strings. */
export const DuelAnswerRowSchema = z.object({
  id: z.string(),
  mode: z.literal("duel"),
  look_a: z.array(z.string()).min(2),
  look_b: z.array(z.string()).min(2),
  score_a: z.coerce.number().min(0).max(1),
  score_b: z.coerce.number().min(0).max(1),
  answer: z.enum(["a", "b", "neither", "both", "skip"]),
  repeat_of: z.string().nullable(),
  answered_on: z.string().date(),
});
export type DuelAnswerRow = z.infer<typeof DuelAnswerRowSchema>;
