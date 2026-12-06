import type { Item } from "@fit-check/schema";
import { FUSION_WEIGHTS } from "./config";
import { buildStyleModel, outfitVector, type PairWeights, type StyleModel } from "./scoring";
import { StylingRequestSchema } from "@fit-check/schema";
import { DEFAULT_CONTEXT_RULES } from "./config";

// Only the garments are judged here, never a day: a fixed request is needed by outfitVector's signature, and its
// context and weather parts are not read below.
const NO_DAY = StylingRequestSchema.parse({
  today: "2000-01-01",
  context: DEFAULT_CONTEXT_RULES.weekday,
  weather: { temp_min_c: 15, temp_max_c: 20, rain_probability: 0 },
  recent_wears: [],
});

/**
 * How well a garment goes with garments already chosen, with no day attached: the outfit's harmony (every pair on
 * every dimension, vector.ts / pairing.ts) and the owner's taste, fused with the same FUSION_WEIGHTS as the daily
 * score and renormalised to 0..1. Context fit, weather and recency are left out on purpose: an outfit built by hand
 * is saved for any day, not suggested for today (DESIGN.md "שלב 5.2" item 5).
 * @param candidate - the garment being considered.
 * @param chosen - the garments already in the outfit (other slots). Empty = no signal: 0.5, the "unknown" baseline.
 * @param weights - learned pair weights; a missing pair counts as 0.
 * @param model - the wardrobe's style model, to reuse comparisons across many candidates.
 */
export function compatibilityScore(candidate: Item, chosen: readonly Item[], weights: PairWeights, model?: StyleModel): number {
  if (chosen.length === 0) return 0.5;
  const outfit = [...chosen, candidate];
  const v = outfitVector(outfit, NO_DAY, weights, model ?? buildStyleModel(outfit, weights));
  const w = FUSION_WEIGHTS;
  // Taste is -1..1; mapped to 0..1 exactly as scoreOutfit does, so a disliked pair sinks below the baseline.
  return (v.harmony * w.harmony + ((v.taste + 1) / 2) * w.taste) / (w.harmony + w.taste);
}

/**
 * Candidates for one slot ordered by how well each goes with the garments already chosen, best first. Deterministic:
 * equal scores keep the order they came in (the caller's order, e.g. the wardrobe's), so the same inputs always give
 * the same list. With nothing chosen the input order is returned unchanged.
 * Pure: no I/O, no clock. Never drops or adds a candidate.
 */
export function orderByCompatibility(candidates: readonly Item[], chosen: readonly Item[], weights: PairWeights): Item[] {
  if (chosen.length === 0) return [...candidates];
  const model = buildStyleModel([...candidates, ...chosen], weights);
  return candidates
    .map((item, index) => ({ item, index, score: compatibilityScore(item, chosen, weights, model) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((s) => s.item);
}
