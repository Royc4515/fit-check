import type { Item, Slot, StylingRequest } from "@fit-check/schema";
import { OUTFIT_FORMALITY_TOLERANCE } from "./config";
import { outfitFormality } from "./candidates";
import { hardFilter, slotOf } from "./filters";
import { buildStyleModel, scoreOutfit, type PairWeights } from "./scoring";

/** One garment the user could put in a slot instead of the one there, and whether today's rules would offer it. */
export type SwapChoice = {
  item: Item;
  /** True when the garment passes today's hard filters and the outfit it makes stays inside the formality band. */
  fits: boolean;
};

/**
 * Every garment that can replace one slot of an outfit, best first (Roy, 2026-12-06: "replace any garment with any
 * available garment, not only specific ones"). Available = active and at home, the same availability the daily
 * suggestion uses; what today's weather and context rules think of it only decides the ORDER, never whether it is
 * listed: the engine suggests, the user decides.
 *
 * Order: the garments today's rules would offer first (`fits`), then the rest; inside each group by the score of the
 * whole outfit the garment would make, so a shirt that is fine alone but clashes with these trousers ranks low; ties
 * by id, so the same inputs always give the same list.
 *
 * @param items the garments the day may offer (Today passes the day's pool: garments kept for a later day are out).
 * @param current the outfit on screen; its own garments are never listed.
 * @returns [] when the slot is not in the outfit (nothing to replace). Pure; never throws.
 */
export function swapChoices(items: Item[], req: StylingRequest, weights: PairWeights, current: Item[], slot: Slot): SwapChoice[] {
  const rest = current.filter((i) => slotOf(i) !== slot);
  if (rest.length === current.length) return [];
  const currentIds = new Set(current.map((i) => i.id));
  const [lo, hi] = req.context.formality_range;
  const allowed = new Set(hardFilter(items, req)[slot].map((i) => i.id));
  const model = buildStyleModel(items, weights);

  const scored: Array<SwapChoice & { score: number }> = [];
  for (const item of items) {
    if (slotOf(item) !== slot || currentIds.has(item.id)) continue;
    // don't touch / the hard filter's own answer comes first: it admits a `virtual` anchor (pre-purchase check) that
    // the plain "active and at home" test below would drop.
    const passes = allowed.has(item.id);
    if (!passes && (item.status !== "active" || item.availability !== "home")) continue;
    const combo = [...rest, item];
    const f = outfitFormality(combo);
    const inBand = f >= lo - OUTFIT_FORMALITY_TOLERANCE && f <= hi + OUTFIT_FORMALITY_TOLERANCE;
    scored.push({ item, fits: passes && inBand, score: scoreOutfit(combo, req, weights, model).score });
  }
  scored.sort((a, b) => Number(b.fits) - Number(a.fits) || b.score - a.score || a.item.id.localeCompare(b.item.id));
  return scored.map(({ item, fits }) => ({ item, fits }));
}

/**
 * Up to `max` recommended replacements for one slot of an outfit, best first: the head of `swapChoices`, narrowed to
 * what today's rules would offer.
 *
 * Only items that pass today's hard filters are recommended, and the swapped outfit must stay inside the formality
 * band (same rule as generateCandidates). Alternatives that look the same as one already offered (same subcategory
 * and colour) are skipped: three navy chinos are one choice, not three.
 *
 * Returns [] when the slot is not in the outfit or nothing else qualifies; the UI says so instead of offering junk.
 */
export function swapOptions(items: Item[], req: StylingRequest, weights: PairWeights, current: Item[], slot: Slot, max = 3): Item[] {
  const out: Item[] = [];
  const looks = new Set<string>();
  for (const { item, fits } of swapChoices(items, req, weights, current, slot)) {
    if (!fits) break;
    const look = `${item.tags.subcategory}:${item.tags.color_name}`;
    if (looks.has(look)) continue;
    looks.add(look);
    out.push(item);
    if (out.length === max) break;
  }
  return out;
}
