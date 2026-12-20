import { duelRecordsFromRows as parseDuelRows, type DuelRecord } from "@fit-check/engine";
import { CONTEXT_TYPES, TASTE_ANSWER_READ_COLUMNS, type ContextType } from "@fit-check/schema";
import { supabase } from "../lib/supabase";
import { isPreview } from "./preview";

/**
 * Rows to the engine's records, in the order given (the query's: oldest first, the replay order). Swipe rows (stage 2)
 * are left out; malformed rows are left out and logged, since one bad row must not cost the owner the rest.
 */
export function duelRecordsFromRows(rows: readonly unknown[]): DuelRecord[] {
  const { records, skipped } = parseDuelRows(rows);
  if (skipped > 0) console.error(`Skipping ${skipped} malformed taste answer(s)`);
  return records;
}

/**
 * The design preview cannot write; its answers live here for the page's life so the questionnaire still plays (the
 * screen says they are not saved). Never in local storage: nothing of the owner's outlives the tab.
 */
const previewAnswers: DuelRecord[] = [];

/** The design preview's answers so far (see `previewAnswers`); the wardrobe load reads them too. */
export function previewDuelAnswers(): DuelRecord[] {
  return [...previewAnswers];
}

/**
 * All of the user's duel answers, oldest first. Throws on a failed read; the screen offers a retry.
 * In the design preview: the answers given on this page so far.
 */
export async function loadDuelAnswers(userId: string): Promise<DuelRecord[]> {
  if (isPreview()) return previewDuelAnswers();
  const { data, error } = await supabase
    .from("taste_answers")
    .select(TASTE_ANSWER_READ_COLUMNS)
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
 * A record as its stored row (the columns `duelRecordsFromRows` reads back), scores rounded as the table keeps them.
 * The wardrobe cache stores answers in this shape too, so they come back through the same parser.
 */
export function duelRowOf(record: DuelRecord) {
  return {
    id: record.id,
    mode: "duel" as const,
    look_a: [...record.a.itemIds],
    look_b: [...record.b.itemIds],
    score_a: round4(record.a.score),
    score_b: round4(record.b.score),
    answer: record.answer,
    repeat_of: record.repeatOf,
    answered_on: record.answeredOn,
  };
}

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
    { ...duelRowOf(record), user_id: userId, context_type: contextType },
    // A retry after a write that did reach the table must not fail on the primary key or store the answer twice.
    { onConflict: "id", ignoreDuplicates: true }
  );
  if (error) throw error;
}
