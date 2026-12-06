/**
 * Colour as numbers the engine can compare: CIELAB coordinates of a garment's hex, and the harmony of two colours
 * by the published model of Ou & Luo (2006), "A colour harmony model for two-colour combinations", Color Research
 * and Application 31(3). Pure maths, no tables of "what goes with what".
 */

/** A colour in CIELAB (D65): lightness 0..100, chroma 0..~130, hue angle in degrees 0..360. */
export type Lab = { L: number; a: number; b: number; C: number; h: number };

const D65 = { x: 0.95047, y: 1, z: 1.08883 };

function srgbToLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function labF(t: number): number {
  return t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116;
}

/**
 * @param hex - `#RRGGBB` (the tag schema guarantees the shape).
 * @returns the colour in CIELAB under D65, with chroma and hue angle worked out.
 */
export function hexToLab(hex: string): Lab {
  const r = srgbToLinear(parseInt(hex.slice(1, 3), 16) / 255);
  const g = srgbToLinear(parseInt(hex.slice(3, 5), 16) / 255);
  const bl = srgbToLinear(parseInt(hex.slice(5, 7), 16) / 255);
  const fx = labF((0.4124564 * r + 0.3575761 * g + 0.1804375 * bl) / D65.x);
  const fy = labF((0.2126729 * r + 0.7151522 * g + 0.072175 * bl) / D65.y);
  const fz = labF((0.0193339 * r + 0.119192 * g + 0.9503041 * bl) / D65.z);
  const L = 116 * fy - 16;
  const a = 500 * (fx - fy);
  const b = 200 * (fy - fz);
  const C = Math.hypot(a, b);
  const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return { L, a, b, C, h };
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/** The hue term of one colour in the pair (Ou & Luo eq. for H_SY): blues help harmony, reds hurt, bright yellows help. */
function hueTerm(c: Lab): number {
  const eC = 0.5 + 0.5 * Math.tanh(-2 + 0.5 * c.C);
  const hS = -0.08 - 0.14 * Math.sin(rad(c.h + 50)) - 0.07 * Math.sin(rad(2 * c.h + 90));
  const x = (90 - c.h) / 10;
  const eY = ((0.22 * c.L - 12.8) / 10) * Math.exp(x - Math.exp(x));
  return eC * (hS + eY);
}

/** The three parts of the Ou & Luo score, kept apart because clothes weigh them differently from flat patches. */
export type HarmonyParts = {
  /** Chromatic difference: close in hue and chroma reads as harmonious. About -0.49..0.39. */
  chroma: number;
  /** Lightness difference alone: two colours of nearly the same lightness lose harmony. About -0.01..0.29. */
  lightnessGap: number;
  /** Lightness sum: lighter pairs score higher. About -0.26..0.82. */
  lightnessSum: number;
  /** Hue effect of both colours. */
  hue: number;
};

/**
 * The Ou & Luo two-colour harmony model, in its parts.
 * @returns each term in the paper's own units (the paper's CH is their sum, roughly -1.3..1.5).
 */
export function harmonyParts(p: Lab, q: Lab): HarmonyParts {
  const dC = p.C - q.C;
  // ΔH*ab from Δa, Δb and ΔC: the part of the chromatic difference that is not a chroma difference.
  const dH2 = Math.max(0, (p.a - q.a) ** 2 + (p.b - q.b) ** 2 - dC ** 2);
  const deltaC = Math.sqrt(dH2 + (dC / 1.46) ** 2);
  return {
    chroma: 0.04 + 0.53 * Math.tanh(0.8 - 0.045 * deltaC),
    lightnessGap: 0.14 + 0.15 * Math.tanh(-2 + 0.2 * Math.abs(p.L - q.L)),
    lightnessSum: 0.28 + 0.54 * Math.tanh(-3.88 + 0.029 * (p.L + q.L)),
    hue: hueTerm(p) + hueTerm(q),
  };
}
