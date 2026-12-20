import { FEEDBACK } from "./config";
import { pairKey, type PairWeights } from "./scoring";
import { offsetKey } from "./taste";

/**
 * What the engine needs of one saved outfit (DESIGN.md "שלב 5.2" item 8): its garments and whether it is a favourite.
 * The app's `SavedOutfit` already has this shape, so the caller passes its list as it is.
 */
export type SavedOutfitSignal = { readonly itemIds: readonly string[]; readonly isFavorite: boolean };

/** Same rounding as feedbackUpdates: a weight reads as the 3-decimal number the DB column would hold. */
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * The bonus every pair of garments earns from the saved outfits: `saved_pair_delta` for a pair inside a saved outfit,
 * `favorite_pair_delta` inside a favourite (instead, not on top). A pair inside several saved outfits gets the largest
 * single bonus, not the sum: saving near-copies of one outfit (same shirt and trousers, three pairs of shoes) must not
 * make that shirt and those trousers outweigh months of wears.
 *
 * Duplicate ids inside one outfit count once; an outfit with fewer than two distinct ids adds nothing.
 */
export function savedPairBonus(saved: readonly SavedOutfitSignal[]): Map<string, number> {
  const bonus = new Map<string, number>();
  for (const outfit of saved) {
    const delta = outfit.isFavorite ? FEEDBACK.favorite_pair_delta : FEEDBACK.saved_pair_delta;
    const ids = [...new Set(outfit.itemIds)];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const key = pairKey(ids[i]!, ids[j]!);
        bonus.set(key, Math.max(bonus.get(key) ?? 0, delta));
      }
    }
  }
  return bonus;
}

/**
 * The pair weights the engine scores with once the saved outfits are counted: each pair's saved bonus (savedPairBonus)
 * as an offset on what the engine already believes about the pair, its learned (worn and disliked) weight or, for a
 * pair with none, what it infers from the kinds and the garments (taste.ts `offsetKey`, `pairTaste`). `pairTaste`
 * bounds the sum by `FEEDBACK.max_pair_weight`, so worn and saved together never pass the bound that wears alone have.
 *
 * A saved outfit has no path of its own: it is scored like any candidate, and the hard filters (weather, context,
 * laundry, location), the formality band and the no-repeat and recency rules all still run on it. The bonus is small,
 * but candidate scores are often bunched (ties are common), so among candidates the engine scores (nearly) the same the
 * saved one comes first: on a day when a saved outfit is valid and was not worn recently it is often the suggestion.
 * That is wanted. Saving also offsets dislikes: one save cancels one dislike on a pair (0.1 against -0.1), a favourite
 * two. The score and breakdown stored with a wear include the bonus; the learned `pair_weights` never do.
 *
 * The bonus acts on the saved pairs alone: it does not move what the engine infers for other pairs of the same kinds
 * or garments, as the duels' offsets do not.
 *
 * An id that is not in the wardrobe (a deleted or archived garment) only adds an offset for a pair no candidate holds,
 * so it changes nothing and never throws.
 *
 * Pure. The result is computed from the list each time; nothing is stored, so removing an outfit from the collection
 * needs no "unlearn". Never write the result back as learned weights: it would bank the bonus as wears.
 *
 * @param weights The learned weights (`pair_weights` rows), possibly already carrying offsets (`withDuelPairs`); never
 * mutated. An offset already there is added to, not replaced.
 * @param saved The saved outfits; absent or empty returns `weights` itself, so a caller that passes none scores
 * exactly as before.
 * @returns A new map when there is any bonus, else the same `weights` instance.
 */
export function withSavedPairs(weights: PairWeights, saved: readonly SavedOutfitSignal[] | undefined): PairWeights {
  if (!saved || saved.length === 0) return weights;
  const bonus = savedPairBonus(saved);
  if (bonus.size === 0) return weights;
  const out = new Map(weights);
  // don't touch / an offset, never the exact key: written as the exact weight, a pair with no wears read 0.1 instead
  // of the larger value the engine inferred for it, and that 0.1 also pulled the kind and garment averages toward it,
  // so saving an outfit could lower its own score and the scores of outfits around it (thread "saved-outfit bug",
  // 2026-12-20: on a simulated 90-day wear history, 8 of 16 saves lowered the saved outfit's own score).
  for (const [key, add] of bonus) {
    const k = offsetKey(key);
    out.set(k, round3((weights.get(k) ?? 0) + add));
  }
  return out;
}
