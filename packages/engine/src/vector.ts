import { STYLE_TAGS, type Item, type Slot, type StyleTag, type Subcategory } from "@fit-check/schema";
import {
  CHROMA_NEUTRAL,
  DENIM_NEUTRALITY,
  NEUTRAL_COLORS,
  PATTERN_LOUDNESS,
  STYLE_AFFINITY,
  STYLE_DEFAULT,
  STYLE_PRIOR,
  WARMTH_SCALE,
  WET_BY_MATERIAL,
  WET_LIGHT_BOTTOM,
} from "./config";
import { hexToLab, type Lab } from "./color";
import { shoeWetness, slotOf } from "./filters";

/**
 * A garment as numbers (PRD section 5.2): everything the engine compares, worked out once from the item's tags.
 * Nothing here is learned or fetched; the same tags always give the same vector.
 */
export type GarmentVector = {
  id: string;
  slot: Slot | null;
  subcategory: Subcategory;
  /** The main colour in CIELAB. */
  lab: Lab;
  /** 0..1: how much the colour behaves as a menswear neutral (1 = goes with anything). */
  neutral: number;
  /** The formality tag, 1..10. */
  formality: number;
  /** 0 (a garment for hot days) .. 1 (for cold days), from the middle of the temperature range. */
  warmth: number;
  /** 0..1: how loud the pattern reads. */
  loudness: number;
  /** The pattern tag itself, to tell check-on-check from check-with-stripes. */
  pattern: Item["tags"]["pattern"];
  /** Weights over STYLE_TAGS, in that order, summing to 1. */
  style: readonly number[];
  /** 0..1: how the garment takes a wet day. 1 for slots rain does not decide (top, layer). */
  wet: number;
};

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

function neutrality(item: Item, lab: Lab): number {
  const byName = NEUTRAL_COLORS[item.tags.color_name] ?? 0;
  const denim = item.tags.pattern === "denim" || item.tags.material === "denim" ? DENIM_NEUTRALITY : 0;
  // A hex with almost no chroma is a neutral whatever the tagger called it (a "blue" that is really slate).
  const byChroma = clamp01((CHROMA_NEUTRAL.none - lab.C) / (CHROMA_NEUTRAL.none - CHROMA_NEUTRAL.full));
  return Math.max(byName, denim, byChroma);
}

function styleVector(item: Item): number[] {
  const weights: Partial<Record<StyleTag, number>> = {};
  if (item.tags.style_tags.length > 0) for (const tag of item.tags.style_tags) weights[tag] = 1;
  else Object.assign(weights, STYLE_PRIOR[item.tags.subcategory] ?? STYLE_DEFAULT);
  const raw = STYLE_TAGS.map((tag) => weights[tag] ?? 0);
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((w) => w / sum);
}

function wetness(item: Item, slot: Slot | null, lab: Lab): number {
  if (slot === "shoes") return shoeWetness(item);
  if (slot === "bottom") return lab.L > WET_LIGHT_BOTTOM.lightness ? WET_LIGHT_BOTTOM.factor : 1;
  // The coat is what the rain lands on: in rain a shell ranks over a wool coat. Before, only the gate in filters.ts
  // read its material, so every coat that passed scored the same on a wet day.
  if (slot === "outerwear") return WET_BY_MATERIAL[item.tags.material];
  return 1;
}

/**
 * @param item - any item; only its tags are read.
 * @returns the garment's vector. Pure and total: every valid item has one.
 */
export function vectorOf(item: Item): GarmentVector {
  const lab = hexToLab(item.tags.color_hex);
  const slot = slotOf(item);
  const mid = (item.tags.temp_min_c + item.tags.temp_max_c) / 2;
  return {
    id: item.id,
    slot,
    subcategory: item.tags.subcategory,
    lab,
    neutral: neutrality(item, lab),
    formality: item.tags.formality,
    warmth: clamp01((WARMTH_SCALE.hot_c - mid) / (WARMTH_SCALE.hot_c - WARMTH_SCALE.cold_c)),
    loudness: PATTERN_LOUDNESS[item.tags.pattern],
    pattern: item.tags.pattern,
    style: styleVector(item),
    wet: wetness(item, slot, lab),
  };
}

/** STYLE_AFFINITY as a full symmetric matrix in STYLE_TAGS order, built once. */
const AFFINITY: readonly (readonly number[])[] = STYLE_TAGS.map((a) =>
  STYLE_TAGS.map((b) => (a === b ? 1 : (STYLE_AFFINITY[a]?.[b] ?? STYLE_AFFINITY[b]?.[a] ?? 0.5)))
);

/**
 * How well two style vectors sit together: the bilinear form sᵃ · A · sᵇ over the affinity matrix.
 * @returns 0..1; 1 for two garments of one and the same family.
 */
export function styleAffinity(a: readonly number[], b: readonly number[]): number {
  let total = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === 0) continue;
    for (let j = 0; j < b.length; j++) total += a[i]! * b[j]! * AFFINITY[i]![j]!;
  }
  return total;
}
