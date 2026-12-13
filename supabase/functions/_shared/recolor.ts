/**
 * Recolours a garment cutout in code, free, for "I own this in another colour" (item_duplicate, item-variant).
 *
 * Why OKLab: a shift in a perceptual space moves every pixel by the same visible amount, so the shadows, folds,
 * ribbing and waffle cells of the source keep their contrast. An RGB or HSL shift crushes dark folds or blows out
 * highlights unevenly.
 *
 * How: the alpha-weighted mean colour of the opaque pixels is measured. Each pixel keeps its own deviation from that
 * mean (its texture), and the mean is replaced by the target: lightness moves by (target - source) and the a/b
 * plane (hue and chroma) is re-centred on the target. When the target is so dark or light that the lightness spread
 * would clip, the spread is compressed just enough to fit.
 *
 * Logos and labels: a near-neutral pixel far outside the fabric's own lightness spread (a white print on a light
 * blue tee, the black neck label) is not fabric. It keeps its own colour, blended in smoothly between OUTLIER_FROM
 * and OUTLIER_TO standard deviations, and by how grey it is, so no hard edge appears. Only on a clearly coloured
 * fabric: on a grey garment a grey print cannot be told from a highlight. A coloured outlier is fabric in
 * deep shadow or strong light (the inside of the collar on Roy's tee, 2026-12-13) and is recoloured like the rest.
 *
 * Pure: RGBA in, RGBA out, no decoding here, so it is tested on synthetic fixtures. Never throws on any input.
 */

export type Lab = { L: number; a: number; b: number };

/** How the source and the result compare to the target; the gate in `recolorQuality` reads it. */
export type RecolorStats = {
  /** Alpha-weighted mean of the source's opaque pixels. */
  sourceMean: Lab;
  /** The same mean of the result. */
  resultMean: Lab;
  target: Lab;
  /** OKLab distance between the result mean and the target (0.02 is barely visible, 0.05 clearly different). */
  deltaE: number;
  /** Standard deviation of lightness before and after: the texture. */
  sourceLightnessSd: number;
  resultLightnessSd: number;
  /** Standard deviation of chroma in the source: high for two-colour garments (stripes, colour blocks, prints). */
  sourceChromaSd: number;
  /** Pixels with alpha above OPAQUE_MIN that were recoloured. */
  opaquePixels: number;
};

export type RecolorResult = { pixels: Uint8Array; stats: RecolorStats } | null;

/** Below this alpha a pixel is the cutout's soft edge or background: it carries no garment colour. */
const OPAQUE_MIN = 16;
/** Above this result-to-target distance the recolour reads as a different colour. */
export const MAX_GOOD_DELTA_E = 0.045;
/** Above this chroma spread the source has two or more colours, which one shift cannot map. */
export const MAX_SOLID_CHROMA_SD = 0.035;
/** Lightness z-scores between which a pixel goes from fabric (recoloured) to print or label (kept). */
const OUTLIER_FROM = 3;
const OUTLIER_TO = 4.5;
/** Floor of the spread the z-score is measured against: a perfectly flat redraw would otherwise flag its own shading. */
const MIN_FABRIC_SD = 0.02;
/** Chroma below which an outlier counts as a neutral print or label, fully at NEUTRAL_FULL, not at all from NEUTRAL_NONE. */
const NEUTRAL_FULL = 0.02;
const NEUTRAL_NONE = 0.04;
/**
 * Mean chroma above which the fabric is clearly coloured. Only then does a grey pixel stand out as a print: on a grey
 * or white garment its highlights are as grey as any print, and keeping them would leave speckles.
 */
const CHROMATIC_FROM = 0.02;
const CHROMATIC_FULL = 0.035;
/** Patterns one global shift recolours well. Stripes, check, print and denim (blue warp, white weft) do not. */
const SAFE_PATTERNS = new Set(["solid", "melange"]);

const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linearToSrgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** sRGB 0-255 to OKLab (Bjorn Ottosson's matrices). */
export function rgbToOklab(r: number, g: number, b: number): Lab {
  const lr = srgbToLinear(r / 255);
  const lg = srgbToLinear(g / 255);
  const lb = srgbToLinear(b / 255);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

/** OKLab to sRGB 0-255, clamped into the gamut channel by channel. */
export function oklabToRgb({ L, a, b }: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lr = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  const to8 = (c: number) => Math.round(Math.min(1, Math.max(0, linearToSrgb(Math.min(1, Math.max(0, c))))) * 255);
  return [to8(lr), to8(lg), to8(lb)];
}

/** `#RRGGBB` to OKLab; null for anything else. */
export function hexToOklab(hex: string): Lab | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return rgbToOklab((n >> 16) & 255, (n >> 8) & 255, n & 255);
}

export const deltaE = (x: Lab, y: Lab) => Math.hypot(x.L - y.L, x.a - y.a, x.b - y.b);

type Moments = { mean: Lab; lSd: number; chromaSd: number; lLow: number; lHigh: number; count: number };

/** Alpha-weighted mean and spreads of the opaque pixels; null when there are none. */
function moments(px: Uint8Array): Moments | null {
  let w = 0;
  let sL = 0;
  let sA = 0;
  let sB = 0;
  let count = 0;
  const ls: number[] = [];
  const cs: number[] = [];
  const ws: number[] = [];
  for (let i = 0; i < px.length; i += 4) {
    const alpha = px[i + 3]!;
    if (alpha <= OPAQUE_MIN) continue;
    const lab = rgbToOklab(px[i]!, px[i + 1]!, px[i + 2]!);
    const wt = alpha / 255;
    w += wt;
    sL += lab.L * wt;
    sA += lab.a * wt;
    sB += lab.b * wt;
    ls.push(lab.L);
    cs.push(Math.hypot(lab.a, lab.b));
    ws.push(wt);
    count++;
  }
  if (count === 0 || w === 0) return null;
  const mean = { L: sL / w, a: sA / w, b: sB / w };
  let vL = 0;
  let mC = 0;
  for (let i = 0; i < count; i++) mC += cs[i]! * ws[i]!;
  mC /= w;
  let vC = 0;
  for (let i = 0; i < count; i++) {
    vL += (ls[i]! - mean.L) ** 2 * ws[i]!;
    vC += (cs[i]! - mC) ** 2 * ws[i]!;
  }
  const sorted = [...ls].sort((x, y) => x - y);
  // 2nd and 98th percentiles: the real range of the fabric, ignoring a few specks at the cutout's edge.
  const lLow = sorted[Math.floor((sorted.length - 1) * 0.02)]!;
  const lHigh = sorted[Math.floor((sorted.length - 1) * 0.98)]!;
  return { mean, lSd: Math.sqrt(vL / w), chromaSd: Math.sqrt(vC / w), lLow, lHigh, count };
}

/**
 * Recolours `rgba` (row-major RGBA, 4 bytes a pixel) toward `targetHex`. Returns a new buffer and the stats, or null
 * when the target is not a hex colour or there is no opaque pixel to measure (an empty cutout).
 */
export function recolorPixels(rgba: Uint8Array | Uint8ClampedArray, targetHex: string): RecolorResult {
  const target = hexToOklab(targetHex);
  const px = rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  if (!target || px.length % 4 !== 0) return null;
  const src = moments(px);
  if (!src) return null;

  // Lightness spread that still fits [0.02, 0.98] around the target; 1 keeps the source texture exactly.
  const below = src.mean.L - src.lLow;
  const above = src.lHigh - src.mean.L;
  let scale = 1;
  if (below > 0) scale = Math.min(scale, (target.L - 0.02) / below);
  if (above > 0) scale = Math.min(scale, (0.98 - target.L) / above);
  // don't touch / never below 0.35: a near-black or near-white target would otherwise flatten the knit to a sticker.
  scale = Math.max(0.35, scale);

  const fabricChromatic = Math.min(1, Math.max(0, (Math.hypot(src.mean.a, src.mean.b) - CHROMATIC_FROM) / (CHROMATIC_FULL - CHROMATIC_FROM)));
  const out = new Uint8Array(px.length);
  for (let i = 0; i < px.length; i += 4) {
    const alpha = px[i + 3]!;
    // don't touch / alpha is copied byte for byte: the cutout's soft edge is the background removal's work, and a
    // recomputed alpha would bring back the halo it removed.
    out[i + 3] = alpha;
    if (alpha <= OPAQUE_MIN) {
      out[i] = px[i]!;
      out[i + 1] = px[i + 1]!;
      out[i + 2] = px[i + 2]!;
      continue;
    }
    const lab = rgbToOklab(px[i]!, px[i + 1]!, px[i + 2]!);
    const z = Math.abs(lab.L - src.mean.L) / Math.max(src.lSd, MIN_FABRIC_SD);
    const far = Math.min(1, Math.max(0, (z - OUTLIER_FROM) / (OUTLIER_TO - OUTLIER_FROM)));
    const neutral = Math.min(1, Math.max(0, (NEUTRAL_NONE - Math.hypot(lab.a, lab.b)) / (NEUTRAL_NONE - NEUTRAL_FULL)));
    const keep = far * neutral * fabricChromatic;
    if (keep >= 1) {
      out[i] = px[i]!;
      out[i + 1] = px[i + 1]!;
      out[i + 2] = px[i + 2]!;
      continue;
    }
    const shifted = { L: target.L + (lab.L - src.mean.L) * scale, a: target.a + (lab.a - src.mean.a), b: target.b + (lab.b - src.mean.b) };
    const [r, g, b] = oklabToRgb({
      L: shifted.L + (lab.L - shifted.L) * keep,
      a: shifted.a + (lab.a - shifted.a) * keep,
      b: shifted.b + (lab.b - shifted.b) * keep,
    });
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
  }

  const res = moments(out)!;
  return {
    pixels: out,
    stats: {
      sourceMean: src.mean,
      resultMean: res.mean,
      target,
      deltaE: deltaE(res.mean, target),
      sourceLightnessSd: src.lSd,
      resultLightnessSd: res.lSd,
      sourceChromaSd: src.chromaSd,
      opaquePixels: src.count,
    },
  };
}

export type RecolorQuality = { quality: "good" | "poor"; reasons: string[] };

/**
 * The gate: "poor" when the result mean is visibly off the target, when the item's tagged pattern is one a single
 * shift cannot map, or when the pixels themselves show two colours (a tag can be wrong). A poor result is still
 * saved; the caller suggests the paid AI redraw and never spends money on its own.
 */
export function recolorQuality(stats: RecolorStats, pattern: string): RecolorQuality {
  const reasons: string[] = [];
  if (stats.deltaE > MAX_GOOD_DELTA_E) reasons.push(`colour off target (deltaE ${stats.deltaE.toFixed(3)})`);
  if (!SAFE_PATTERNS.has(pattern)) reasons.push(`pattern "${pattern}" does not recolour well`);
  if (stats.sourceChromaSd > MAX_SOLID_CHROMA_SD) reasons.push("the garment has more than one colour");
  return { quality: reasons.length === 0 ? "good" : "poor", reasons };
}
