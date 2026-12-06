import type { Slot } from "@fit-check/schema";
import {
  COLOUR_FIT,
  FORMALITY_GAP_FIT,
  LAYER_OVER_TOP,
  PAIR_DIMENSION_WEIGHTS,
  PATTERN_FIT,
  SEASON_FIT,
  SHOE_FORMALITY_LEEWAY,
  SHOES_UNDER_BOTTOM,
  type PairDimension,
  type SlotPair,
} from "./config";
import { harmonyParts } from "./color";
import { styleAffinity, type GarmentVector } from "./vector";

/** Two garments compared on every dimension, each 0..1 (1 = nothing against the pair on that dimension). */
export type PairFit = Record<PairDimension, number>;

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** The unordered pair of two slots, as the key of the type-aware tables. */
export function slotPair(a: Slot, b: Slot): SlotPair | null {
  if (a === b) return null;
  return (a < b ? `${a}|${b}` : `${b}|${a}`) as SlotPair;
}

/**
 * Colour between two garments, 0..1.
 *
 * With a neutral in the pair the colours go together by definition (the menswear rule), and what is left to judge is
 * whether the two are told apart: the lightness-difference term of Ou & Luo (2006), from `flat_floor` for two pieces
 * of one lightness up to 1. Two real colours are judged by that model's chromatic, hue and lightness-difference
 * terms. Its lightness-SUM term is left out on purpose: it prefers pale pairs, and menswear is built on dark ones.
 * The two readings are blended by how neutral the more neutral garment is.
 */
export function colourFit(a: GarmentVector, b: GarmentVector): number {
  const parts = harmonyParts(a.lab, b.lab);
  // The paper's term runs from about -0.01 (same lightness) to 0.29 (far apart).
  const apart = clamp01((parts.lightnessGap + 0.01) / 0.3);
  const withNeutral = COLOUR_FIT.flat_floor + (1 - COLOUR_FIT.flat_floor) * apart;
  const raw = parts.chroma + parts.hue + parts.lightnessGap;
  const chromatic = clamp01((raw - COLOUR_FIT.chromatic_low) / (COLOUR_FIT.chromatic_high - COLOUR_FIT.chromatic_low));
  const neutral = Math.max(a.neutral, b.neutral);
  return neutral * withNeutral + (1 - neutral) * chromatic;
}

function formalityFit(a: GarmentVector, b: GarmentVector): number {
  const leeway = a.slot === "shoes" || b.slot === "shoes" ? SHOE_FORMALITY_LEEWAY : 0;
  const gap = Math.max(0, Math.abs(a.formality - b.formality) - leeway);
  return FORMALITY_GAP_FIT[Math.min(gap, FORMALITY_GAP_FIT.length - 1)]!;
}

function structureFit(a: GarmentVector, b: GarmentVector): number {
  const by = (slot: Slot) => (a.slot === slot ? a : b.slot === slot ? b : null);
  const layer = by("layer");
  const top = by("top");
  if (layer && top) return LAYER_OVER_TOP[layer.subcategory]?.[top.subcategory] ?? 1;
  const bottom = by("bottom");
  const shoes = by("shoes");
  if (bottom && shoes) return SHOES_UNDER_BOTTOM[bottom.subcategory]?.[shoes.subcategory] ?? 1;
  return 1;
}

function patternFit(a: GarmentVector, b: GarmentVector): number {
  if (a.loudness < PATTERN_FIT.loud_from || b.loudness < PATTERN_FIT.loud_from) return 1;
  return a.pattern === b.pattern ? PATTERN_FIT.same : PATTERN_FIT.mixed;
}

function seasonFit(a: GarmentVector, b: GarmentVector): number {
  const over = Math.abs(a.warmth - b.warmth) - SEASON_FIT.free;
  if (over <= 0) return 1;
  return 1 - (1 - SEASON_FIT.floor) * clamp01(over / (1 - SEASON_FIT.free));
}

/**
 * Compares two garments of different slots on every dimension.
 * @returns each dimension 0..1. Dimensions that do not apply to the two slots still come back (as 1 or as computed);
 * `pairHarmony` gives them weight 0.
 */
export function pairFit(a: GarmentVector, b: GarmentVector): PairFit {
  return {
    colour: colourFit(a, b),
    formality: formalityFit(a, b),
    style: styleAffinity(a.style, b.style),
    structure: structureFit(a, b),
    pattern: patternFit(a, b),
    season: seasonFit(a, b),
  };
}

/**
 * One number for a pair: the weighted geometric mean of its dimensions, with the weights of the two slots'
 * row in PAIR_DIMENSION_WEIGHTS. Geometric, so one dimension near zero cannot be bought back by the others.
 * @returns 0..1, or null when the garments share a slot or one has none (outerwear, accessories): not a pair the
 * engine composes.
 */
export function pairHarmony(a: GarmentVector, b: GarmentVector, fit: PairFit = pairFit(a, b)): number | null {
  if (!a.slot || !b.slot) return null;
  const key = slotPair(a.slot, b.slot);
  if (!key) return null;
  const weights = PAIR_DIMENSION_WEIGHTS[key];
  let log = 0;
  for (const dim of Object.keys(weights) as PairDimension[]) {
    if (weights[dim] === 0) continue;
    // A floor under the logarithm: a dimension at exactly 0 would make every such pair equal (0) and unsortable.
    log += weights[dim] * Math.log(Math.max(0.02, fit[dim]));
  }
  return Math.exp(log);
}
