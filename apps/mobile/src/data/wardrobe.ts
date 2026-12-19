import { pairKey, type DuelRecord, type PairWeights } from "@fit-check/engine";
import { ITEM_READ_COLUMNS, TASTE_ANSWER_READ_COLUMNS, itemFromRow, type Item } from "@fit-check/schema";
import { supabase } from "../lib/supabase";
import { getSnapshot, isPreview } from "./preview";
import { duelRecordsFromRows, previewDuelAnswers } from "./tasteAnswers";

export type WardrobeData = {
  items: Item[];
  pairWeights: PairWeights;
  /** The taste questionnaire's answers, oldest first (DESIGN.md "שלב 5.14"); Today adds what they taught. */
  duelAnswers: DuelRecord[];
};

/**
 * Loads the signed-in user's wardrobe, learned pair weights and taste answers. RLS scopes every query to `auth.uid()`,
 * so there is deliberately no user_id filter here: adding one would only hide a broken policy.
 *
 * A row that violates the frozen tag schema is skipped and logged with its id instead of failing the whole load:
 * one bad item must not blank the wardrobe, but it must also never render as garbage or vanish silently.
 *
 * The taste answers may fail on their own: they are logged and read as none, so the wardrobe still loads (and Today
 * scores as before any answer). The questionnaire reads them itself and says when it cannot.
 *
 * Throws on a network or permission error for the items or weights; callers decide whether stale cache is good enough.
 */
export async function fetchWardrobe(): Promise<WardrobeData> {
  // Design preview (web only, temporary): the same rows, from the read-only snapshot instead of the tables.
  if (isPreview()) {
    const snap = await getSnapshot();
    return { ...wardrobeFromRows(snap.items, snap.pair_weights), duelAnswers: previewDuelAnswers() };
  }
  const [itemsRes, pairsRes, answersRes] = await Promise.all([
    supabase.from("items").select(ITEM_READ_COLUMNS).order("created_at", { ascending: true }),
    supabase.from("pair_weights").select("item_a,item_b,weight"),
    supabase
      .from("taste_answers")
      .select(TASTE_ANSWER_READ_COLUMNS)
      .eq("mode", "duel")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
  ]);
  if (itemsRes.error) throw itemsRes.error;
  if (pairsRes.error) throw pairsRes.error;
  // don't touch / a failed answers read must not fail the wardrobe: before migration 0014 is applied the table does not
  // exist, and the answers only nudge the scores.
  if (answersRes.error) console.error("Taste answers not loaded with the wardrobe", answersRes.error);
  const duelAnswers = answersRes.error ? [] : duelRecordsFromRows(answersRes.data ?? []);
  return { ...wardrobeFromRows(itemsRes.data ?? [], pairsRes.data ?? []), duelAnswers };
}

/**
 * The items removed from the wardrobe (status `archived`), in load order. No query of its own: `fetchWardrobe`
 * (and the preview snapshot) read every status, and the screens list only `active`.
 */
export function archivedOf(items: readonly Item[]): Item[] {
  return items.filter((i) => i.status === "archived");
}

type PairRow = { item_a: string; item_b: string; weight: number | string };

/** Rows (from the tables or the preview snapshot) to wardrobe data, skipping and logging a malformed item. */
function wardrobeFromRows(itemRows: readonly unknown[], pairRows: readonly PairRow[]): Omit<WardrobeData, "duelAnswers"> {
  const items: Item[] = [];
  for (const row of itemRows) {
    try {
      items.push(itemFromRow(row));
    } catch (error) {
      console.error("Skipping malformed item row", (row as { id?: unknown }).id, error);
    }
  }

  const pairWeights: PairWeights = new Map(pairRows.map((p) => [pairKey(p.item_a, p.item_b), Number(p.weight)]));
  return { items, pairWeights };
}
