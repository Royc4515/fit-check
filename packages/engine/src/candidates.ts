import type { CandidateOutfit, Item, Slot, StylingRequest } from "@fit-check/schema";
import { DIVERSITY, NO_REPEAT_LAST_WEARS, OUTERWEAR_RESCORE, OUTFIT_FORMALITY_TOLERANCE, PER_SLOT_LIMIT, REST } from "./config";
import { hardFilter, layerBand, slotOf, topWarmAlone } from "./filters";
import { buildStyleModel, outfitFormality, scoreOutfit, type PairWeights } from "./scoring";

export { outfitFormality } from "./scoring";

/**
 * Stage 2: build and rank combinations. Pure; deterministic for the same inputs, whatever their order.
 *
 * 1. Pre-rank each slot by a cheap per-item score and keep a few per subcategory (round-robin), so the
 *    combinatorial step stays small without starving whole kinds of garment.
 * 2. Score every surviving combination and drop those whose weighted formality leaves the context band.
 * 3. Pick the final set by reuse cost, per-slot caps and a unique top and trousers (selectDiverse), so the stylist
 *    gets genuinely different options, not eight near-copies.
 *
 * Vector similarity (pgvector) is a caller concern: the Edge Function may pass an already-narrowed `items` list.
 */

/**
 * Days since the item was last worn on or before req.today, or null when the recent wears never mention it.
 * Pure: both dates come from the request.
 */
function daysSinceWorn(item: Item, req: StylingRequest): number | null {
  let latest: string | null = null;
  // don't touch / wears dated after req.today are skipped, as recencyPenalty skips them: a Shabbat outfit recorded on
  // Friday is ahead of Friday's plan, and counting it pushed its garments out of Friday's pre-rank (a hidden reserve
  // the screen never explained). ISO dates compare as strings.
  for (const w of req.recent_wears) {
    if (w.date <= req.today && w.item_ids.includes(item.id) && (latest === null || w.date > latest)) latest = w.date;
  }
  if (latest === null) return null;
  return Math.round((Date.parse(req.today) - Date.parse(latest)) / 86_400_000);
}

/**
 * 0..1: how long the item has rested, for the pre-rank. Never worn (in the wears passed in) is fully rested; a wear
 * dated after req.today does not count. Exported for tests.
 * @param item - any garment.
 * @param req - supplies today and the recent wears; nothing else is read.
 *
 * don't touch / counted in days up to REST.full_days, not in wears up to seven: the old count called everything worn
 * seven or more wears ago fully rested, so after a week a shirt worn last week tied with one not worn for a month and
 * formality alone decided who entered the pool. On the fixture wardrobe 16 of 34 weekday tops never reached the
 * candidates in 40 simulated days (2026-12-19).
 */
export function restedness(item: Item, req: StylingRequest): number {
  const days = daysSinceWorn(item, req);
  return days === null ? 1 : Math.min(1, Math.max(0, days) / REST.full_days);
}

/** 0..1: how well one item suits the context on its own, and how long it has rested. */
function itemPrior(item: Item, req: StylingRequest): number {
  const [lo, hi] = req.context.formality_range;
  const center = (lo + hi) / 2;
  const half = Math.max(0.5, (hi - lo) / 2);
  const fit = Math.max(0, 1 - Math.abs(item.tags.formality - center) / (half + 2));
  return (1 - REST.prior_share) * fit + REST.prior_share * restedness(item, req);
}

/**
 * Keeps `limit` items, taking turns between subcategories (best subcategory first). Ranking by recency alone,
 * then id, used to fill all six top slots with T-shirts on a fresh account, so button-downs were never offered.
 */
function preRank(items: Item[], req: StylingRequest, limit: number): Item[] {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const g = groups.get(item.tags.subcategory) ?? [];
    g.push(item);
    groups.set(item.tags.subcategory, g);
  }
  const byPrior = (a: Item, b: Item) => itemPrior(b, req) - itemPrior(a, req) || a.id.localeCompare(b.id);
  const ordered = [...groups.entries()]
    .map(([sub, g]) => ({ sub, g: g.sort(byPrior) }))
    .sort((a, b) => itemPrior(b.g[0]!, req) - itemPrior(a.g[0]!, req) || a.sub.localeCompare(b.sub));

  const out: Item[] = [];
  for (let round = 0; out.length < limit; round++) {
    let added = false;
    for (const { g } of ordered) {
      const next = g[round];
      if (next && out.length < limit) {
        out.push(next);
        added = true;
      }
    }
    if (!added) break;
  }
  return out;
}

function outfitId(items: Item[]): string {
  return items
    .map((i) => i.id)
    .sort()
    .join("+");
}

/**
 * A scored combination. The candidate the caller gets is built only for the ones picked (`candidateOf`): a plan scores
 * up to 20,160 combinations and returns 8, and building each one's garment list was a measurable part of a skip.
 */
type Scored = { combo: Item[]; id: string; score: number; breakdown: CandidateOutfit["breakdown"] };

/** A garment's slot as a candidate states it: its category (what `CandidateOutfit.items[].slot` has always carried). */
const tagSlot = (i: Item) => i.tags.category as Slot;

function candidateOf(s: Scored): CandidateOutfit {
  return {
    outfit_id: s.id,
    items: s.combo.map((i) => ({
      id: i.id,
      slot: tagSlot(i),
      name: i.name,
      subcategory: i.tags.subcategory,
      color_name: i.tags.color_name,
      formality: i.tags.formality,
    })),
    score: s.score,
    breakdown: s.breakdown,
  };
}

/**
 * Picks the final candidates: best score first, each next pick paying for the garments it reuses from the ones
 * already picked (DIVERSITY.reuse_penalty times the slot's weight, once per earlier use), so "the same shirt with
 * other trousers" is a weaker new option every time it comes back.
 *
 * Two candidates may never share both top and bottom (the user reads them as the same outfit). A garment is in at
 * most DIVERSITY.max_uses of them, and nothing more than DIVERSITY.score_window under the best is used while the
 * window still has candidates: a poor outfit is not worth showing just because it is different. Both limits are
 * relaxed, in that order, only when they would leave fewer candidates than asked for.
 *
 * don't touch / the first version (MMR on the MAX similarity to any chosen outfit) let one shirt sit in three of
 * eight candidates, each time with a new bottom: against any single earlier pick it looked new.
 */
function selectDiverse(scored: Scored[], count: number): CandidateOutfit[] {
  // Built on first use and remembered: `pick` reads it on every pass, and only for the few candidates it reaches.
  const keys = new Map<Scored, string>();
  const topBottom = (s: Scored) => {
    let key = keys.get(s);
    if (key === undefined) {
      key = s.combo
        .filter((i) => tagSlot(i) === "top" || tagSlot(i) === "bottom")
        .map((i) => i.id)
        .sort()
        .join("+");
      keys.set(s, key);
    }
    return key;
  };
  const best = scored[0]?.score ?? 0;

  const pick = (windowed: boolean, capped: boolean, chosen: Scored[]): Scored[] => {
    const uses = new Map<string, number>();
    const pairKeys = new Set<string>();
    for (const c of chosen) {
      pairKeys.add(topBottom(c));
      for (const i of c.combo) uses.set(i.id, (uses.get(i.id) ?? 0) + 1);
    }
    const out = [...chosen];
    const pool = scored.filter((s) => !chosen.includes(s) && (!windowed || s.score >= best - DIVERSITY.score_window));
    while (out.length < count) {
      let bestIdx = -1;
      let bestValue = -Infinity;
      for (let i = 0; i < pool.length; i++) {
        const s = pool[i]!;
        // don't touch / the pool is sorted by score, best first, and a reuse cost is never negative (DIVERSITY), so
        // nothing after this one can beat the best value found. The full scan, eight times over thousands of
        // candidates, was a quarter of a skip's time once the recency term was fast (2026-12-06).
        if (s.score <= bestValue) break;
        if (pairKeys.has(topBottom(s))) continue;
        let cost = 0;
        let over = false;
        for (const item of s.combo) {
          const n = uses.get(item.id) ?? 0;
          if (capped && n >= DIVERSITY.max_uses[tagSlot(item)]) over = true;
          cost += n * DIVERSITY.reuse_penalty * DIVERSITY.slot_weight[tagSlot(item)];
        }
        if (over) continue;
        const value = s.score - cost;
        // `pool` is sorted by score then outfit_id, so a strict > keeps ties deterministic.
        if (value > bestValue) {
          bestValue = value;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      const [p] = pool.splice(bestIdx, 1);
      out.push(p!);
      pairKeys.add(topBottom(p!));
      for (const i of p!.combo) uses.set(i.id, (uses.get(i.id) ?? 0) + 1);
    }
    return out;
  };

  let chosen = pick(true, true, []);
  if (chosen.length < count) chosen = pick(false, true, chosen);
  if (chosen.length < count) chosen = pick(false, false, chosen);
  return chosen.map(candidateOf);
}

/**
 * Outfit ids (sorted item ids joined) that this context may not offer again: the complete outfits of the last
 * NO_REPEAT_LAST_WEARS wears of the same context, when its rules ask for it (`no_repeat_with_key`, set for `date`).
 * Wears dated after req.today have not happened yet and do not count. Empty for every other context.
 */
export function noRepeatOutfits(req: StylingRequest): Set<string> {
  if (!req.context.no_repeat_with_key) return new Set();
  return new Set(
    req.recent_wears
      .filter((w) => w.context_type === req.context.type && w.date <= req.today)
      // don't touch / newest first by date here, not by trusting the caller's order: "the last three" is about dates.
      // Array.prototype.sort is stable, so two wears on one date keep the order they came in.
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
      .slice(0, NO_REPEAT_LAST_WEARS)
      .map((w) => [...w.item_ids].sort().join("+"))
  );
}

/**
 * Whether a candidate is, to the eye, a look already answered: it wears the same top and the same trousers (other
 * shoes or another layer do not make a new look), or it differs from the answered look in at most one piece (the look
 * that was on screen before one of its pieces was swapped and the result skipped: the skip records only the swapped
 * look). Pure.
 *
 * @param candidate the candidate's garment ids.
 * @param answered the garment ids of one answered look; ids unknown to `slotById` still count as pieces.
 * @param slotById the slot of every garment of the wardrobe.
 */
export function isSameLook(candidate: readonly string[], answered: readonly string[], slotById: ReadonlyMap<string, Slot>): boolean {
  const pieceOf = (slot: Slot, ids: readonly string[]) => ids.find((id) => slotById.get(id) === slot);
  const ids = candidate;
  const top = pieceOf("top", ids);
  const bottom = pieceOf("bottom", ids);
  if (top !== undefined && bottom !== undefined && top === pieceOf("top", answered) && bottom === pieceOf("bottom", answered)) return true;
  const shared = ids.filter((id) => answered.includes(id)).length;
  // don't touch / "at most one piece apart" counts from both sides: a candidate with a layer the answered look lacked
  // (or the reverse) is one piece apart only when everything else is shared.
  return Math.max(ids.length, answered.length) - shared <= 1;
}

/**
 * Stage 2's entry point: up to `req.max_candidates` outfits, best first and different from each other.
 *
 * @param avoid looks already answered today (garment ids of each): no candidate is the same look as one of them
 * (`isSameLook`). They are left out before the final pick, so the day never runs dry after a few skips while other
 * combinations remain. Default none.
 */
export function generateCandidates(items: Item[], req: StylingRequest, weights: PairWeights, avoid: readonly (readonly string[])[] = []): CandidateOutfit[] {
  const blocked = noRepeatOutfits(req);
  const slotById = new Map<string, Slot>();
  for (const item of items) {
    const slot = slotOf(item);
    if (slot) slotById.set(item.id, slot);
  }
  const model = buildStyleModel(items, weights);
  const bySlot = hardFilter(items, req);

  let tops = preRank(bySlot.top, req, PER_SLOT_LIMIT.top);
  if (req.anchor_item_id) {
    const anchor = items.find((i) => i.id === req.anchor_item_id);
    // slotOf returns null for accessories; an anchor there is ignored rather than silently dropped from every
    // candidate.
    const slot = anchor ? slotOf(anchor) : null;
    if (anchor && slot) {
      // The anchor replaces its whole slot so every candidate includes it, even if the hard
      // filter would have cut it: "build around this shirt" is an explicit override.
      if (slot === "top") tops = [anchor];
      else if (slot === "bottom") bySlot.bottom = [anchor];
      else if (slot === "shoes") bySlot.shoes = [anchor];
      else if (slot === "layer" && bySlot.layer.length > 0) bySlot.layer = [anchor];
      else if (slot === "outerwear" && bySlot.outerwear.length > 0) bySlot.outerwear = [anchor];
    }
  }
  const bottoms = bySlot.bottom.length === 1 ? bySlot.bottom : preRank(bySlot.bottom, req, PER_SLOT_LIMIT.bottom);
  // An optional shoe slot with nothing in it (Yom Kippur with no non-leather shoe) yields outfits without shoes; the
  // caller says so. Never a shoe the rules ruled out.
  const shoes: Array<Item | null> =
    bySlot.shoes.length === 0 && req.context.shoes.optional
      ? [null]
      : bySlot.shoes.length === 1
        ? bySlot.shoes
        : preRank(bySlot.shoes, req, PER_SLOT_LIMIT.shoes);
  const ranked: Item[] = bySlot.layer.length <= 1 ? bySlot.layer : preRank(bySlot.layer, req, PER_SLOT_LIMIT.layer);
  // On an optional-layer day the outfits without a layer compete with the layered ones (null = no layer). An anchored
  // layer stays in every outfit: "build around this sweater" is an explicit ask.
  const optional = layerBand(req.weather) === "optional" && !(req.anchor_item_id && ranked.length === 1 && ranked[0]!.id === req.anchor_item_id);
  const layers: Array<Item | null> = ranked.length === 0 ? [null] : optional ? [...ranked, null] : ranked;

  const [lo, hi] = req.context.formality_range;
  const scored: Scored[] = [];
  for (const t of tops) {
    for (const b of bottoms) {
      for (const s of shoes) {
        for (const l of layers) {
          // don't touch / hardFilter admitted the tops by the layered rule; one worn alone must also be warm enough
          // for the morning, or "no layer" would put a T-shirt on a 15-degree morning.
          if (l === null && optional && !topWarmAlone(t, req)) continue;
          const combo = [t, b, s, l].filter((i): i is Item => i !== null);
          const id = outfitId(combo);
          if (blocked.has(id)) continue;
          // The band is enforced on the whole outfit: a casual shoe is fine under a formal shirt and trousers.
          const f = outfitFormality(combo);
          if (f < lo - OUTFIT_FORMALITY_TOLERANCE || f > hi + OUTFIT_FORMALITY_TOLERANCE) continue;
          if (avoid.length > 0) {
            const look = combo.map((i) => i.id);
            if (avoid.some((ids) => isSameLook(look, ids, slotById))) continue;
          }
          const { score, ...breakdown } = scoreOutfit(combo, req, weights, model);
          scored.push({ combo, id, score, breakdown });
        }
      }
    }
  }

  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  if (bySlot.outerwear.length === 0) return selectDiverse(scored, req.max_candidates);

  // A coat day: each of the best four-piece outfits gets the coat that suits it best, and only outfits with a coat
  // are offered. Choosing it per outfit after scoring keeps the work at OUTERWEAR_RESCORE times the coats, where
  // a fifth loop would multiply every combination by them.
  const coats = bySlot.outerwear.length <= 1 ? bySlot.outerwear : preRank(bySlot.outerwear, req, PER_SLOT_LIMIT.outerwear);
  const coated: Scored[] = [];
  for (const base of scored.slice(0, OUTERWEAR_RESCORE)) {
    let best: Scored | null = null;
    for (const c of coats) {
      const combo = [...base.combo, c];
      const id = outfitId(combo);
      if (blocked.has(id)) continue;
      const f = outfitFormality(combo);
      if (f < lo - OUTFIT_FORMALITY_TOLERANCE || f > hi + OUTFIT_FORMALITY_TOLERANCE) continue;
      if (avoid.length > 0) {
        const look = combo.map((i) => i.id);
        if (avoid.some((ids) => isSameLook(look, ids, slotById))) continue;
      }
      const { score, ...breakdown } = scoreOutfit(combo, req, weights, model);
      if (!best || score > best.score || (score === best.score && id < best.id)) best = { combo, id, score, breakdown };
    }
    if (best) coated.push(best);
  }
  coated.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return selectDiverse(coated, req.max_candidates);
}
