import { hexToOklch, type Subcategory } from "@fit-check/schema";
import type { ColorToken } from "./tokens";

/** The three tile grounds of DESIGN.md section 2. */
export type TileTone = Extract<ColorToken, "tile" | "tile-deep" | "tile-cool">;

/**
 * Bounds for {@link tileTone}, in OKLCH. Checked against the palette the app actually stores (features/intake/palette.ts
 * plus white, khaki, camel, tan, light brown); see the report in CHANGELOG 2026-11-18.
 */
const TONE = {
  /** Above this lightness a garment dissolves into the default tile (white, cream). */
  deepAboveL: 0.86,
  /** Sand and earth band: warm hue, mid-light, muted. */
  coolHue: [40, 110],
  coolL: [0.55, 0.86],
  // don't touch / the 0.02 floor keeps neutral grey (#8A8780, C 0.011, hue ~88 by rounding noise) on `tile`; without
  // it every grey garment lands on the cool stone. The 0.10 ceiling keeps saturated mustard (C 0.14) on `tile`.
  coolC: [0.02, 0.1],
} as const;

/** A hex to OKLCH, from the shared colour maths (packages/schema/src/color.ts). */
export const toOklch = hexToOklch;

const within = (v: number, [lo, hi]: readonly [number, number]) => v >= lo && v <= hi;

/**
 * Tile ground for a garment (DESIGN.md section 4 "אריח: בחירת הגוון"). Pure; safe to call per render.
 * @param colorHex - the item's `tags.color_hex`. Missing or malformed values are not an error: they get `tile`.
 * @returns `tile-deep` for very light garments, `tile-cool` for sand/earth tones, otherwise `tile`.
 */
export function tileTone(colorHex: string | null | undefined): TileTone {
  if (!colorHex) return "tile";
  const c = toOklch(colorHex);
  if (!c) return "tile";
  if (c.L > TONE.deepAboveL) return "tile-deep";
  if (within(c.h, TONE.coolHue) && within(c.L, TONE.coolL) && within(c.C, TONE.coolC)) return "tile-cool";
  return "tile";
}

/**
 * Height / width of a masonry tile by garment type (DESIGN.md section 3 "ארון" item 4). Keyed by the schema's
 * subcategory enum (packages/schema/src/item-tags.ts); the height is known before the image loads, so nothing jumps.
 */
const ASPECT = {
  jeans: 1.55,
  chinos: 1.55,
  trousers: 1.55,
  coat: 1.45,
  button_down: 1.25,
  overshirt: 1.25,
  knit: 1.25,
  sweatshirt: 1.25,
  jacket: 1.25,
  tshirt: 1.1,
  polo: 1.1,
  shorts: 1.1,
  boots: 1.05,
  sneakers: 0.85,
  dress_shoes: 0.85,
  sandals: 0.85,
  belt: 0.85,
  watch: 0.85,
  hat: 0.85,
} as const satisfies Record<Subcategory, number>;

/** Fallback for a subcategory added to the schema but not yet to the table: the most common garment shape. */
const DEFAULT_ASPECT = 1.25;

/**
 * Tile aspect (height / width) for a subcategory.
 * @param subcategory - `tags.subcategory`; unknown values get 1.25 rather than throwing.
 */
export function tileAspect(subcategory: string): number {
  // Widened to a string index: callers may hold a value from an older or newer schema than this table.
  const table: Readonly<Record<string, number | undefined>> = ASPECT;
  return table[subcategory] ?? DEFAULT_ASPECT;
}
