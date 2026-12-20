import type { DuelRecord } from "@fit-check/engine";
import { CONTEXT_TYPES, type ContextType } from "@fit-check/schema";
import { z } from "zod";
import { supabase } from "../lib/supabase";
import { isPreview } from "./preview";

/** Columns read from `taste_answers` (migration 0014). */
const COLUMNS = "id,mode,look_a,look_b,score_a,score_b,answer,repeat_of,answered_on,created_at";

/** A stored duel answer as it comes back. numeric columns arrive as strings or numbers depending on the client. */
const DuelRowSchema = z.object({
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

/**
 * Rows to the engine's records, in the order given (the query's: oldest first, the replay order). Swipe rows (stage 2)
 * and malformed rows are left out; a malformed one is logged, since one bad row must not cost the owner the rest.
 */
export function duelRecordsFromRows(rows: readonly unknown[]): DuelRecord[] {
  const out: DuelRecord[] = [];
  for (const raw of rows) {
    if (typeof raw === "object" && raw !== null && "mode" in raw && raw.mode !== "duel") continue;
    const parsed = DuelRowSchema.safeParse(raw);
    if (!parsed.success) {
      console.error("Skipping malformed taste answer", parsed.error);
      continue;
    }
    const r = parsed.data;
    out.push({
      id: r.id,
      a: { itemIds: r.look_a, score: r.score_a },
      b: { itemIds: r.look_b, score: r.score_b },
      answer: r.answer,
      repeatOf: r.repeat_of,
      answeredOn: r.answered_on,
    });
  }
  return out;
}

/**
 * The design preview cannot write; its answers live here for the page's life so the questionnaire still plays (the
 * screen says they are not saved). Never in local storage: nothing of the owner's outlives the tab.
 */
const previewAnswers: DuelRecord[] = [];

/**
 * All of the user's duel answers, oldest first. Throws on a failed read; the screen offers a retry.
 * In the design preview: the answers given on this page so far.
 */
export async function loadDuelAnswers(userId: string): Promise<DuelRecord[]> {
  if (isPreview()) return [...previewAnswers];
  const { data, error } = await supabase
    .from("taste_answers")
    .select(COLUMNS)
    .eq("user_id", userId)
    .eq("mode", "duel")
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) throw error;
  return duelRecordsFromRows(data ?? []);
}

/** The scores are numeric(5,4) in the table: rounded here so what is replayed later is what was stored. */
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/**
 * Stores one answer. The record's id is made by the caller, so a repeat can name its original before the write returns.
 * Throws on a failed write (the screen keeps the answer and offers to send it again).
 * @param contextType - the occasion stated on the card.
 */
export async function saveDuelAnswer(userId: string, record: DuelRecord, contextType: ContextType): Promise<void> {
  if (!CONTEXT_TYPES.includes(contextType)) throw new Error(`unknown context type ${contextType}`);
  if (isPreview()) {
    if (!previewAnswers.some((r) => r.id === record.id)) previewAnswers.push(record);
    return;
  }
  const { error } = await supabase.from("taste_answers").upsert(
    {
      id: record.id,
      user_id: userId,
      mode: "duel",
      look_a: [...record.a.itemIds],
      look_b: [...record.b.itemIds],
      score_a: round4(record.a.score),
      score_b: round4(record.b.score),
      answer: record.answer,
      repeat_of: record.repeatOf,
      context_type: contextType,
      answered_on: record.answeredOn,
    },
    // A retry after a write that did reach the table must not fail on the primary key or store the answer twice.
    { onConflict: "id", ignoreDuplicates: true }
  );
  if (error) throw error;
}
