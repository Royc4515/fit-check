import type { CandidateOutfit, Item, Slot, StylingRequest } from "@fit-check/schema";
import {
  COLOUR_FIT,
  COMFORT,
  FUSION_WEIGHTS,
  OUTFIT_FORMALITY_TOLERANCE,
  PAIR_IMPORTANCE,
  RAIN,
  RECENCY,
  SHABBAT_COLOR,
  SLOT_FORMALITY_WEIGHT,
  TASTE,
  TOP_SHOWS_UNDER,
  WEAKEST_PAIR_SHARE,
  WEATHER_SLACK,
} from "./config";
import { slotOf } from "./filters";
import { pairFit, pairHarmony, slotPair, type PairFit } from "./pairing";
import { buildTaste, pairKey, pairTaste, type PairWeights, type TasteModel } from "./taste";
import { vectorOf, type GarmentVector } from "./vector";

export { pairKey, type PairWeights } from "./taste";

/**
 * Stage 2: scoring one combination (PRD section 5.2). Every garment is a vector (vector.ts); every two garments of
 * an outfit are compared dimension by dimension with weights that depend on their slots (pairing.ts); the pairs are
 * fused into the outfit's harmony, and harmony is fused with the day (formality band, weather) and with the owner's
 * taste into one score. All parts are 0..1 except taste (-1..1) and recency, which is a penalty.
 */

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Two garments compared: every dimension, and the one number the dimensions fuse into. */
export type PairReading = { fit: PairFit; score: number };

/**
 * The vectors and comparisons of one wardrobe, worked out on first use and remembered: scoring thousands of
 * combinations of the same garments compares each pair once.
 */
export type StyleModel = {
  vector: (item: Item) => GarmentVector;
  /** null when the two share a slot or one has none (outerwear, accessories). */
  pair: (a: Item, b: Item) => PairReading | null;
  /** `pairTaste` of the two, remembered. */
  pairTaste: (a: Item, b: Item) => number;
  taste: TasteModel;
};

/**
 * @param wardrobe - the garments the learned weights are generalised over (taste.ts). Garments scored later need not
 * be in it; they only miss the generalisation.
 * @param weights - learned pair weights.
 */
export function buildStyleModel(wardrobe: readonly Item[], weights: PairWeights): StyleModel {
  const vectors = new Map<string, GarmentVector>();
  // One cell per unordered pair, found by the two ids in two maps: no key string is built per lookup. Building
  // `pairKey` strings for the reading and again for the taste, for every pair of thousands of outfits, was a fifth of a
  // plan's time (2026-12-06). A cell keeps what the first call worked out, as the string-keyed cache did.
  const cells = new Map<string, Map<string, { reading?: PairReading | null; taste?: number }>>();
  const cellOf = (x: string, y: string) => {
    const lo = x < y ? x : y;
    const hi = x < y ? y : x;
    let row = cells.get(lo);
    if (!row) {
      row = new Map();
      cells.set(lo, row);
    }
    let cell = row.get(hi);
    if (!cell) {
      cell = {};
      row.set(hi, cell);
    }
    return cell;
  };
  const vector = (item: Item) => {
    let v = vectors.get(item.id);
    if (!v) {
      v = vectorOf(item);
      vectors.set(item.id, v);
    }
    return v;
  };
  const pair = (a: Item, b: Item) => {
    const cell = cellOf(a.id, b.id);
    let reading = cell.reading;
    if (reading === undefined) {
      const va = vector(a);
      const vb = vector(b);
      const fit = pairFit(va, vb);
      const score = pairHarmony(va, vb, fit);
      reading = score === null ? null : { fit, score };
      cell.reading = reading;
    }
    return reading;
  };
  const taste = buildTaste(wardrobe, weights);
  // Symmetric (an unordered key, and addition commutes), so one value per unordered pair is exact.
  const tasteOfPair = (a: Item, b: Item) => {
    const cell = cellOf(a.id, b.id);
    if (cell.taste === undefined) cell.taste = pairTaste(taste, a, b);
    return cell.taste;
  };
  return { vector, pair, pairTaste: tasteOfPair, taste };
}

/** An outfit as numbers: what `scoreOutfit` fuses. Kept apart from the score so tests and tools can read the parts. */
export type OutfitVector = {
  /** How well the garments go with each other, all dimensions, the weakest pair counted extra. 0..1. */
  harmony: number;
  /** The colour dimension alone, over the pairs. 0..1. */
  colour: number;
  /** The formality dimension alone: do the garments belong to one register. 0..1. */
  formality: number;
  /** 1 while the outfit's formality is inside the day's band, falling off outside it. */
  context: number;
  /** Comfort and rain inside the hard weather limits. 0..1. */
  weather: number;
  /** What the owner's answers say, after the gain. -1..1. */
  taste: number;
};

type Pairing = { a: Item; b: Item; reading: PairReading; importance: number; shows: number };

function pairings(items: readonly Item[], model: StyleModel): Pairing[] {
  const layer = items.find((i) => slotOf(i) === "layer");
  const topShows = layer ? (TOP_SHOWS_UNDER[layer.tags.subcategory] ?? 1) : 1;
  const out: Pairing[] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!;
      const b = items[j]!;
      const reading = model.pair(a, b);
      const sa = slotOf(a);
      const sb = slotOf(b);
      if (!reading || !sa || !sb) continue;
      const key = slotPair(sa, sb);
      if (!key) continue;
      // The top's pairs with the bottom and the shoes count as far as the top still shows under the layer. Its pair
      // with the layer itself is not about showing: it is whether the one is worn over the other.
      const shows = (sa === "top" || sb === "top") && sa !== "layer" && sb !== "layer" ? topShows : 1;
      out.push({ a, b, reading, importance: PAIR_IMPORTANCE[key] * shows, shows });
    }
  }
  return out;
}

/** The share of the score an outfit keeps for its colour families beyond the neutrals (COLOUR_FIT.accent_*). */
function accentFactor(items: readonly Item[], model: StyleModel): number {
  const hues: number[] = [];
  for (const item of items) {
    const v = model.vector(item);
    if (v.neutral >= 0.5) continue;
    const known = hues.some((h) => {
      const d = Math.abs(h - v.lab.h);
      return Math.min(d, 360 - d) < COLOUR_FIT.accent_family_deg;
    });
    if (!known) hues.push(v.lab.h);
  }
  return 1 - COLOUR_FIT.accent_penalty * Math.max(0, hues.length - COLOUR_FIT.accent_free);
}

function weightedMean(ps: readonly Pairing[], value: (p: Pairing) => number): number {
  let total = 0;
  let weight = 0;
  for (const p of ps) {
    total += p.importance * value(p);
    weight += p.importance;
  }
  return weight === 0 ? 1 : total / weight;
}

/** Slot-weighted mean formality: what people see first (top, bottom) counts more than shoes or a layer. */
export function outfitFormality(items: readonly Item[]): number {
  let total = 0;
  let weight = 0;
  for (const item of items) {
    const slot = slotOf(item);
    if (!slot) continue;
    total += SLOT_FORMALITY_WEIGHT[slot] * item.tags.formality;
    weight += SLOT_FORMALITY_WEIGHT[slot];
  }
  return weight === 0 ? 0 : total / weight;
}

/**
 * Colour harmony of an outfit, 0..1: the colour dimension over its pairs, less the charge for too many colour
 * families. An outfit with no pair (one garment) is 1.
 */
export function colorHarmony(items: readonly Item[], model: StyleModel = buildStyleModel(items, new Map())): number {
  return weightedMean(pairings(items, model), (p) => p.reading.fit.colour) * accentFactor(items, model);
}

/** Do the garments belong to one register, 0..1: the formality dimension over the outfit's pairs. */
export function formalityConsistency(items: readonly Item[], model: StyleModel = buildStyleModel(items, new Map())): number {
  return weightedMean(pairings(items, model), (p) => p.reading.fit.formality);
}

/**
 * Where the outfit's slot-weighted formality sits against the day's band: 1 anywhere inside the band (PRD 5.2: the
 * distance from the RANGE, not from its middle), falling linearly outside it to 0 at three times the tolerance the
 * candidates step allows. Inside the band no formality is "more right" than another; that is the other parts' job.
 *
 * don't touch / distance from the band's centre (the first version) made the few garments tagged exactly at the
 * centre win every weekday: one polo and two shirts were in most suggestions for weeks.
 */
export function contextFit(items: readonly Item[], req: StylingRequest): number {
  const [lo, hi] = req.context.formality_range;
  const f = outfitFormality(items);
  const outside = f < lo ? lo - f : f > hi ? f - hi : 0;
  return clamp01(1 - outside / (3 * OUTFIT_FORMALITY_TOLERANCE));
}

/**
 * The forecast inside the hard limits, 0..1: comfort (a garment the day only reaches through the filter's slack is
 * a compromise) times rain (suede, canvas and pale trousers on a wet day).
 */
export function weatherFit(items: readonly Item[], req: StylingRequest, model: StyleModel = buildStyleModel(items, new Map())): number {
  const { temp_min_c: dayMin, temp_max_c: dayMax, rain_probability: rain } = req.weather;
  const layered = items.some((i) => slotOf(i) === "layer");
  let comfort = 1;
  let wet = 1;
  for (const item of items) {
    const slot: Slot | null = slotOf(item);
    if (!slot) continue;
    const v = model.vector(item);
    wet = Math.min(wet, v.wet);
    // A layer or a coat comes off, and a top under a layer is not what keeps you warm (filters.ts passesWeather): no
    // cold side.
    const comesOff = slot === "layer" || slot === "outerwear";
    const coldSide = comesOff || (slot === "top" && layered) ? 0 : clamp01((item.tags.temp_min_c - dayMin) / WEATHER_SLACK.cold_c);
    const warmSide = comesOff ? 0 : clamp01((dayMax - item.tags.temp_max_c) / WEATHER_SLACK.warm_c);
    comfort = Math.min(comfort, 1 - COMFORT.cold_edge_loss * coldSide - COMFORT.warm_edge_loss * warmSide);
  }
  const exposure = clamp01((rain - RAIN.from) / (RAIN.full - RAIN.from));
  return clamp01(comfort) * (1 - exposure * (1 - wet));
}

function daysBetween(a: string, b: string): number {
  // Dates are ISO yyyy-mm-dd; Date.UTC avoids any local-timezone drift in tests.
  const [ay, am, ad] = a.split("-").map(Number) as [number, number, number];
  const [by, bm, bd] = b.split("-").map(Number) as [number, number, number];
  return Math.round((Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd)) / 86_400_000);
}

/** A request's wears, worked out once: each one's age, and for each garment the wears it is in (one entry per time). */
type WearIndex = { today: string; length: number; ages: number[]; byItem: Map<string, number[]> };
// Remembered per wear list. A request is scored for thousands of outfits, and parsing the same two dates for every
// outfit and every wear, then scanning every wear for the outfit's garments, was most of a skip's time (profile,
// 2026-12-06: 8.2 of 12 s in a benchmark of 30 plans with 60 wears). Keyed on the list itself; `today` and the length
// are checked as well, so a list reused for another day, or grown in place, is worked out again.
const WEAR_INDEX = new WeakMap<object, WearIndex>();
function wearIndex(req: StylingRequest): WearIndex {
  const hit = WEAR_INDEX.get(req.recent_wears);
  if (hit && hit.today === req.today && hit.length === req.recent_wears.length) return hit;
  const ages = req.recent_wears.map((wear) => daysBetween(req.today, wear.date));
  const byItem = new Map<string, number[]>();
  req.recent_wears.forEach((wear, w) => {
    for (const id of wear.item_ids) {
      const list = byItem.get(id);
      if (list) list.push(w);
      else byItem.set(id, [w]);
    }
  });
  const index = { today: req.today, length: req.recent_wears.length, ages, byItem };
  WEAR_INDEX.set(req.recent_wears, index);
  return index;
}

/** Negative number: items worn recently and full outfits repeated recently. */
export function recencyPenalty(items: Item[], req: StylingRequest): number {
  let penalty = 0;
  const ids = new Set(items.map((i) => i.id));
  const { ages, byItem } = wearIndex(req);
  // Only the wears that share a garment with the outfit can change the penalty. Counted per entry, as the wear lists
  // them, and visited in the list's order: the same subtractions in the same order, so the same number to the bit.
  // One entry per shared garment, sorted: a wear's entries sit together and their count is its overlap.
  const hits: number[] = [];
  for (const id of ids) {
    const list = byItem.get(id);
    if (list) for (const w of list) hits.push(w);
  }
  hits.sort((a, b) => a - b);
  // An outfit with no garments shares nothing yet is "the same outfit" as a wear with none: the plain scan keeps that.
  const visit = ids.size === 0 ? req.recent_wears.map((_, w) => w) : hits.filter((w, k) => k === 0 || hits[k - 1] !== w);
  for (const w of visit) {
    const wear = req.recent_wears[w]!;
    const age = ages[w]!;
    if (age < 0) continue;
    let overlap = 0;
    for (const id of wear.item_ids) if (ids.has(id)) overlap++;
    if (age <= RECENCY.item_window_days) penalty -= overlap * RECENCY.item_penalty;
    const sameOutfit = overlap === ids.size && wear.item_ids.length === ids.size;
    if (sameOutfit && age <= RECENCY.outfit_window_days) penalty -= RECENCY.outfit_penalty;
  }
  return penalty;
}

/**
 * What the owner's answers say about this outfit, -1..1: the mean over its pairs of the learned weight (or, for a
 * pair he never answered about, what he said about the two kinds and the two garments), stretched by TASTE.gain
 * through tanh. Negative means he disliked these together; the sign must survive, so this is NOT clamped to 0.
 *
 * don't touch / tanh, not a clamp: with a clamp the gain saturated, and a pair he wore and a pair only inferred from
 * it both read 1, so the learned weights stopped deciding between two otherwise equal garments.
 */
export function tasteScore(items: readonly Item[], taste: TasteModel): number {
  return tasteOver(items, (a, b) => pairTaste(taste, a, b));
}

/** `tasteScore` with the pair's taste from anywhere (a model that remembers it). Same pairs, same order, same sum. */
function tasteOver(items: readonly Item[], pairOf: (a: Item, b: Item) => number): number {
  let total = 0;
  let pairs = 0;
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      pairs++;
      total += pairOf(items[i]!, items[j]!);
    }
  }
  return pairs === 0 ? 0 : Math.tanh((TASTE.gain * total) / pairs);
}

/**
 * Mean learned pair weight over all pairs in the outfit, in -1..1, exact pairs only and with no gain: the raw
 * learned signal, as stored. `tasteScore` is what the score uses.
 */
export function pairScore(items: readonly Item[], weights: PairWeights): number {
  let total = 0;
  let pairs = 0;
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      pairs++;
      total += weights.get(pairKey(items[i]!.id, items[j]!.id)) ?? 0;
    }
  }
  return pairs === 0 ? 0 : Math.max(-1, Math.min(1, total / pairs));
}

/** HSL lightness 0..1 of a hex. SHABBAT_COLOR.dark_lightness was set on this scale; kept so its numbers stay true. */
function hslLightness(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
}

/**
 * The Shabbat colour term (config SHABBAT_COLOR): white top bonus, dark or loud top penalty, 0 for anything else and
 * for every context outside SHABBAT_COLOR.contexts. Read from the top only: the shirt is what reads as "Shabbat".
 * @returns a small signed number added to the weighted score.
 */
export function shabbatColor(items: Item[], req: StylingRequest): number {
  if (!SHABBAT_COLOR.contexts.includes(req.context.type)) return 0;
  const top = items.find((i) => i.tags.category === "top");
  if (!top) return 0;
  let term = 0;
  if (top.tags.color_name === "white") term += SHABBAT_COLOR.white_top;
  else if (hslLightness(top.tags.color_hex) < SHABBAT_COLOR.dark_lightness) term += SHABBAT_COLOR.dark_top;
  if (SHABBAT_COLOR.loud_patterns.includes(top.tags.pattern)) term += SHABBAT_COLOR.loud_top;
  return term;
}

/**
 * The parts of an outfit's score, before they are fused.
 * @param model - the wardrobe's style model; without one the outfit's own garments are the wardrobe (no
 * generalised taste, same vectors).
 */
export function outfitVector(items: readonly Item[], req: StylingRequest, weights: PairWeights, model: StyleModel = buildStyleModel(items, weights)): OutfitVector {
  const ps = pairings(items, model);
  const accents = accentFactor(items, model);
  const mean = weightedMean(ps, (p) => p.reading.score);
  // The weakest pair, softened for the top's pairs by how little of the top shows.
  const worst = ps.reduce((m, p) => Math.min(m, 1 - p.shows * (1 - p.reading.score)), 1);
  return {
    harmony: ((1 - WEAKEST_PAIR_SHARE) * mean + WEAKEST_PAIR_SHARE * worst) * accents,
    colour: weightedMean(ps, (p) => p.reading.fit.colour) * accents,
    formality: weightedMean(ps, (p) => p.reading.fit.formality),
    context: contextFit(items, req),
    weather: weatherFit(items, req, model),
    taste: tasteOver(items, model.pairTaste),
  };
}

/**
 * The score of one outfit for one day, with the breakdown the stylist is shown.
 * @param items - the outfit's garments, any order.
 * @param weights - learned pair weights.
 * @param model - pass the wardrobe's model (buildStyleModel) when scoring many outfits of one wardrobe: it remembers
 * every comparison and lets taste generalise beyond the outfit's own pairs. Omitted, a model of these garments alone
 * is built.
 * @returns `score` 0..1 and the breakdown: colour_harmony and formality_consistency are those dimensions of the
 * harmony, context_fit the band, pair_weight the taste term (-1..1), recency_penalty as before. Harmony's other
 * dimensions (style, structure, pattern, season) and the weather are in the score and not in the breakdown.
 */
export function scoreOutfit(
  items: Item[],
  req: StylingRequest,
  weights: PairWeights,
  model: StyleModel = buildStyleModel(items, weights)
): CandidateOutfit["breakdown"] & { score: number } {
  const v = outfitVector(items, req, weights, model);
  const breakdown = {
    color_harmony: v.colour,
    formality_consistency: v.formality,
    context_fit: v.context,
    recency_penalty: recencyPenalty(items, req),
    pair_weight: v.taste,
  };
  // Taste is -1..1; mapped to 0..1 so the weighted sum stays in range, and a disliked pair (negative) pulls below
  // the 0.5 "unknown" baseline instead of being floored to 0.
  const weighted =
    v.harmony * FUSION_WEIGHTS.harmony + v.context * FUSION_WEIGHTS.context + v.weather * FUSION_WEIGHTS.weather + ((v.taste + 1) / 2) * FUSION_WEIGHTS.taste;
  // Penalty is applied after weighting so a repeated outfit drops out regardless of how good it is. The Shabbat colour
  // term is not in `breakdown`: that object is the stylist's frozen input schema (packages/schema stylist.ts).
  const score = clamp01(weighted + breakdown.recency_penalty * 0.25 + shabbatColor(items, req));
  return { ...breakdown, score };
}
