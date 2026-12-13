import type { ColorName } from "./item-tags.ts";

/**
 * Colour maths shared by the app, the engine and the Edge Functions: the palette's hex per colour name, hex parsing,
 * sRGB to linear light, and OKLab (Björn Ottosson's matrices) both ways. One copy, so a garment's colour is read the
 * same everywhere: the tile ground, the free recolour of a variant, the shades of the variant sheet.
 *
 * Pure: no I/O, no allocation on the per-pixel paths beyond the returned object.
 */

/**
 * The hex a colour name stands for when no photo says better: a colour picked by hand, an imported sheet row, the
 * middle shade of the variant sheet. One table, so hand-picked and imported items match in the engine.
 */
export const PALETTE_HEX: Record<ColorName, string> = {
  navy: "#1F2A44",
  white: "#F4F1EA",
  black: "#1B1A17",
  grey: "#8A8780",
  beige: "#C9B99A",
  brown: "#6B4A2B",
  olive: "#6B6B3A",
  burgundy: "#6E1F2B",
  blue: "#3B5B8C",
  light_blue: "#9DB9D8",
  red: "#A3282E",
  green: "#3F6B4A",
  orange: "#D2691E",
  yellow: "#D4A827",
  pink: "#E3A7B0",
  cream: "#EFE6D2",
};

/** A colour in OKLab: L lightness 0..1, a green-red, b blue-yellow (both roughly -0.4..0.4). */
export type Oklab = { L: number; a: number; b: number };

/**
 * How far outside [0, 1] a linear channel may fall and still count as inside sRGB: the matrices round-trip with an
 * error of about 1e-7, and a colour taken straight from a hex must never read as out of gamut.
 */
export const GAMUT_TOLERANCE = 1e-4;

/** `#RGB` or `#RRGGBB` (hash optional, any case) to 0-255 channels; null for anything else. */
export function parseHex(input: string): [number, number, number] | null {
  const s = input.trim().replace(/^#/, "");
  if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s)) return null;
  const full = s.length === 3 ? s.replace(/./g, (ch) => ch + ch) : s;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** sRGB value 0..1 to linear light. */
export const srgbToLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** Linear light 0..1 to sRGB value. */
export const linearToSrgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** sRGB byte to linear light, precomputed: the per-pixel pow was most of the recolour's CPU time. */
const BYTE_TO_LINEAR = (() => {
  const t = new Float64Array(256);
  for (let i = 0; i < 256; i++) t[i] = srgbToLinear(i / 255);
  return t;
})();

/** sRGB bytes (0-255) to OKLab. */
export function rgbToOklab(r: number, g: number, b: number): Oklab {
  const lr = BYTE_TO_LINEAR[r & 255]!;
  const lg = BYTE_TO_LINEAR[g & 255]!;
  const lb = BYTE_TO_LINEAR[b & 255]!;
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

/** A hex to OKLab; null when it is not a hex. */
export function hexToOklab(hex: string): Oklab | null {
  const rgb = parseHex(hex);
  return rgb ? rgbToOklab(rgb[0], rgb[1], rgb[2]) : null;
}

/** OKLab to linear sRGB, unclamped: a channel outside [0, 1] means the colour is out of the sRGB gamut. */
export function oklabToLinear({ L, a, b }: Oklab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** OKLab to sRGB bytes, clamped into the gamut channel by channel. */
export function oklabToRgb(lab: Oklab): [number, number, number] {
  const [r, g, b] = oklabToLinear(lab);
  const to8 = (c: number) => Math.round(clamp01(linearToSrgb(clamp01(c))) * 255);
  return [to8(r), to8(g), to8(b)];
}

/** OKLab to `#RRGGBB` (upper case). */
export function oklabToHex(lab: Oklab): string {
  return `#${oklabToRgb(lab)
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

/** Whether the colour fits sRGB without clipping a channel. */
export const inSrgbGamut = (lab: Oklab) => oklabToLinear(lab).every((c) => c >= -GAMUT_TOLERANCE && c <= 1 + GAMUT_TOLERANCE);

/** Euclidean distance in OKLab (0.02 is barely visible, 0.05 clearly different). */
export const oklabDistance = (x: Oklab, y: Oklab) => Math.hypot(x.L - y.L, x.a - y.a, x.b - y.b);

/** A hex to OKLCH: `{ L: 0..1, C: >= 0, h: 0..360 }`; null when it is not a hex. */
export function hexToOklch(hex: string): { L: number; C: number; h: number } | null {
  const lab = hexToOklab(hex);
  if (!lab) return null;
  const h = (Math.atan2(lab.b, lab.a) * 180) / Math.PI;
  return { L: lab.L, C: Math.hypot(lab.a, lab.b), h: h < 0 ? h + 360 : h };
}
