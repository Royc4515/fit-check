import { hexToOklab, inSrgbGamut, oklabToHex, type Oklab } from "@fit-check/schema";

/**
 * Shades of any palette colour, for the colour-variant sheet (Roy, 2026-12-13: the palette has one hex per colour
 * name, and a real garment is often darker or lighter than it). A shade keeps the colour name, and so every rule the
 * engine reads from it; only the exact hex changes. The same rules for every colour: nothing here knows any colour.
 *
 * Steps are in OKLab lightness, so each one is the same visible step whatever the colour. The colour maths is the
 * shared one (packages/schema/src/color.ts). Pure: the same input always gives the same output.
 */

/** Which of the five named shades a swatch is: 0 very dark, 2 the palette's own, 4 very light. */
export type ShadeLevel = 0 | 1 | 2 | 3 | 4;
export type Shade = { hex: string; level: ShadeLevel };

/** Every number the shades depend on, with why. Tuned on the 16 palette colours (shades.test.ts runs them all). */
export const SHADE_RULES = {
  /**
   * How far the farthest dark and light shades move in OKLab lightness; the near ones move half as far. Darker reaches
   * further than lighter because garments are more often a darker take on their colour (Roy's darker browns), and a
   * light step of 0.16 already turns a mid colour pastel.
   */
  darkestStep: 0.2,
  lightestStep: 0.16,
  /** Lightness a shade is kept within: below the floor every colour reads black, above the ceiling white. */
  lightnessFloor: 0.18,
  lightnessCeiling: 0.93,
  /** Closer than this in lightness, two swatches read as the same colour, so the nearer one is left out. */
  minStep: 0.03,
  /** Halvings of the chroma search that fits a shade into the screen's gamut: 2^-20 of the base chroma is invisible. */
  gamutSearchSteps: 20,
} as const;

/**
 * The colour at lightness `L` with the base's hue. On the dark side chroma shrinks with lightness (a dark colour cannot
 * hold the base's saturation); then chroma is reduced only as far as needed to fit sRGB, so no channel is clipped and
 * the hue never shifts.
 */
function shadeAt(base: Oklab, L: number): Oklab {
  const start = L < base.L ? L / base.L : 1;
  const at = (k: number): Oklab => ({ L, a: base.a * k, b: base.b * k });
  if (inSrgbGamut(at(start))) return at(start);
  let fits = 0;
  let clips = start;
  for (let i = 0; i < SHADE_RULES.gamutSearchSteps; i++) {
    const mid = (fits + clips) / 2;
    if (inSrgbGamut(at(mid))) fits = mid;
    else clips = mid;
  }
  return at(fits);
}

/**
 * The shades of `hex`, darkest first; the level-2 one is `hex` itself, upper-cased. The steps spread over the room the
 * colour actually has between the floor and the ceiling, so a colour near black gets fewer darker shades and one near
 * white fewer lighter ones; a shade within `minStep` of its neighbour is left out. The row therefore never repeats a
 * colour or runs the wrong way (review of #107). An invalid hex gives just itself.
 */
export function shadesOf(hex: string): Shade[] {
  const base = hexToOklab(hex);
  if (!base) return [{ hex, level: 2 }];
  const down = Math.min(SHADE_RULES.darkestStep, Math.max(0, base.L - SHADE_RULES.lightnessFloor));
  const up = Math.min(SHADE_RULES.lightestStep, Math.max(0, SHADE_RULES.lightnessCeiling - base.L));
  const wanted: { L: number; level: ShadeLevel }[] = [
    { L: base.L - down, level: 0 },
    { L: base.L - down / 2, level: 1 },
    { L: base.L, level: 2 },
    { L: base.L + up / 2, level: 3 },
    { L: base.L + up, level: 4 },
  ];
  const shades: Shade[] = [];
  let previousL = -Infinity;
  for (const { L, level } of wanted) {
    const isBase = level === 2;
    if (!isBase && Math.abs(L - base.L) < SHADE_RULES.minStep) continue;
    if (L - previousL < SHADE_RULES.minStep) continue;
    const shadeHex = oklabToHex(isBase ? base : shadeAt(base, L));
    if (shades.some((s) => s.hex === shadeHex)) continue;
    shades.push({ hex: shadeHex, level });
    previousL = L;
  }
  return shades;
}
