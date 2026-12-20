import type { Item } from "@fit-check/schema";
import { FEEDBACK, TASTE } from "./config";

/** Learned weight per pair of item ids, -1..1. Key: `pairKey(a, b)`. */
export type PairWeights = Map<string, number>;

/** The key of an unordered pair of item ids in a PairWeights map. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

// don't touch / an offset is added to whatever the engine already believes about a pair, exact or inferred, and is
// never generalised. Written as an exact weight instead, a small step replaced a larger inferred value and dragged the
// kind and garment averages toward zero, so choosing a look in a duel could lower that look's score (review of the
// taste duels, 2026-12-19). Item ids are uuids, so no real pair key starts with this.
const OFFSET = "+";

/**
 * The key under which a PairWeights map carries an offset for the pair `key` (a `pairKey`); `pairTaste` adds it to the
 * pair's taste. Only scoring weights hold offsets (`withDuelPairs`, `withSavedPairs`); learned weights never do, and scoring weights are
 * never written back.
 */
export function offsetKey(key: string): string {
  return OFFSET + key;
}

/**
 * The owner's taste beyond the exact pairs he answered about: what his answers say about pairs of KINDS (a polo
 * under a knit) and about single garments. Built once per wardrobe from the pair weights.
 */
export type TasteModel = {
  pairs: PairWeights;
  /** `kindKey` -> shrunk mean weight of the answered pairs of those two kinds. */
  kinds: ReadonlyMap<string, number>;
  /** item id -> shrunk mean weight of the answered pairs the garment is in. */
  items: ReadonlyMap<string, number>;
};

const kindOf = (item: Item) => item.tags.subcategory;

function kindKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * @param wardrobe - the garments the pair weights may mention; a weight whose garments are not both here is still
 * used as an exact pair, only not generalised.
 * @param weights - learned pair weights (worn, disliked); offsets (duels, saved outfits) are skipped here and added
 * per pair by `pairTaste`.
 */
export function buildTaste(wardrobe: readonly Item[], weights: PairWeights): TasteModel {
  const byId = new Map(wardrobe.map((i) => [i.id, i]));
  const kindSum = new Map<string, { sum: number; n: number }>();
  const itemSum = new Map<string, { sum: number; n: number }>();
  const add = (map: Map<string, { sum: number; n: number }>, key: string, w: number) => {
    const cell = map.get(key) ?? { sum: 0, n: 0 };
    cell.sum += w;
    cell.n += 1;
    map.set(key, cell);
  };
  // Sorted, so the sums do not depend on the order the rows came back from the database (float addition).
  for (const [key, w] of [...weights.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (key.startsWith(OFFSET)) continue;
    const [idA, idB] = key.split("|") as [string, string];
    const a = byId.get(idA);
    const b = byId.get(idB);
    // don't touch / only pairs whose two garments are in the wardrobe generalise: a saved outfit that still names a
    // deleted garment would otherwise change the averages of the real garments next to it.
    if (!a || !b) continue;
    add(itemSum, idA, w);
    add(itemSum, idB, w);
    add(kindSum, kindKey(kindOf(a), kindOf(b)), w);
  }
  const shrink = (map: Map<string, { sum: number; n: number }>, prior: number) =>
    new Map([...map.entries()].map(([key, { sum, n }]) => [key, sum / (n + prior)]));
  return { pairs: weights, kinds: shrink(kindSum, TASTE.kind_prior), items: shrink(itemSum, TASTE.item_prior) };
}

/**
 * What the owner's answers say about two garments together, -1..1 before the gain. The exact pair when he answered
 * about it; otherwise what he said about the two kinds and about each garment, each already shrunk. An offset for the
 * pair (`offsetKey`) is added on top, bounded by `FEEDBACK.max_pair_weight`.
 */
export function pairTaste(model: TasteModel, a: Item, b: Item): number {
  const offset = model.pairs.get(offsetKey(pairKey(a.id, b.id)));
  const base = basePairTaste(model, a, b);
  if (offset === undefined) return base;
  const cap = FEEDBACK.max_pair_weight;
  return Math.max(-cap, Math.min(cap, base + offset));
}

function basePairTaste(model: TasteModel, a: Item, b: Item): number {
  const exact = model.pairs.get(pairKey(a.id, b.id));
  if (exact !== undefined) return exact;
  const kind = model.kinds.get(kindKey(kindOf(a), kindOf(b))) ?? 0;
  const items = ((model.items.get(a.id) ?? 0) + (model.items.get(b.id) ?? 0)) / 2;
  return TASTE.kind_share * kind + TASTE.item_share * items;
}
