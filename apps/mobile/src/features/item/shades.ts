/**
 * Shades of one palette colour, for the colour-variant sheet (Roy, 2026-12-13: "darker browns are missing"). The
 * palette has one hex per colour name; a garment's real colour is often lighter or darker than it. The shades keep the
 * colour name (and so every rule the engine reads from it) and change only the exact hex.
 *
 * Steps are in OKLab lightness, so each one looks like the same visible step whatever the colour. Chroma is scaled
 * with lightness on the dark side: a very dark colour cannot hold the base's saturation inside sRGB, and clamping
 * channel by channel would shift its hue. Pure: no I/O, the same input always gives the same output.
 */

type Lab = { L: number; a: number; b: number };

/** The five steps, darkest first. The middle one is the base colour itself. */
export const SHADE_STEPS = [-0.2, -0.1, 0, 0.08, 0.16] as const;
export type ShadeIndex = 0 | 1 | 2 | 3 | 4;
/** Lightness range a shade is kept in: below it every colour reads black, above it white. */
const L_MIN = 0.18;
const L_MAX = 0.93;

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function hexToLab(hex: string): Lab | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => toLinear(v / 255)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.793617785 * mm - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * mm + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * mm - 0.808675766 * s,
  };
}

function labToHex({ L, a, b }: Lab): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${rgb
    .map((c) => Math.round(Math.min(1, Math.max(0, toSrgb(Math.min(1, Math.max(0, c))))) * 255))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

/** Lab to linear sRGB, unclamped: a channel outside [0, 1] means the colour is out of the sRGB gamut. */
function labToLinear({ L, a, b }: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (lab: Lab) => labToLinear(lab).every((c) => c >= -1e-4 && c <= 1 + 1e-4);

/**
 * The colour at lightness `L` with the base's hue: chroma scaled with lightness on the dark side, then reduced only as
 * far as needed to fit sRGB (binary search), so no channel is clipped and the hue never shifts.
 */
function shadeAt(base: Lab, L: number): Lab {
  const k0 = L < base.L ? L / base.L : 1;
  const at = (k: number): Lab => ({ L, a: base.a * k, b: base.b * k });
  if (inGamut(at(k0))) return at(k0);
  let lo = 0;
  let hi = k0;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(at(mid))) lo = mid;
    else hi = mid;
  }
  return at(lo);
}

/** Smallest lightness step between neighbours: closer than this, two swatches read as the same colour. */
const MIN_STEP = 0.03;

export type Shade = {
  hex: string;
  /** Which of the five named shades it is (0 very dark, 2 the palette's own, 4 very light), for its label. */
  level: ShadeIndex;
};

/**
 * Shades of `hex`, darkest first; the one at level 2 is `hex` itself (upper-cased). The steps are spread over the room
 * the colour actually has: a colour near black gets fewer darker shades, one near white fewer lighter ones, and a
 * shade that would sit within MIN_STEP of its neighbour is left out, so the row never shows two copies or runs the
 * wrong way (review of #107: white's "lighter" shades came out darker, black's two darker ones identical). An invalid
 * hex gives just itself.
 */
export function shadesOf(hex: string): Shade[] {
  const base = hexToLab(hex);
  if (!base) return [{ hex, level: 2 }];
  const darkRoom = Math.max(0, base.L - L_MIN);
  const lightRoom = Math.max(0, L_MAX - base.L);
  const down = Math.min(-SHADE_STEPS[0], darkRoom);
  const up = Math.min(SHADE_STEPS[4], lightRoom);
  const wanted: { L: number; level: ShadeIndex }[] = [
    { L: base.L - down, level: 0 },
    { L: base.L - down / 2, level: 1 },
    { L: base.L, level: 2 },
    { L: base.L + up / 2, level: 3 },
    { L: base.L + up, level: 4 },
  ];
  const out: Shade[] = [];
  let lastL = -Infinity;
  for (const w of wanted) {
    if (w.level !== 2 && Math.abs(w.L - base.L) < MIN_STEP) continue;
    if (w.L - lastL < MIN_STEP) continue;
    const shadeHex = w.level === 2 ? labToHex(base) : labToHex(shadeAt(base, w.L));
    if (out.some((o) => o.hex === shadeHex)) continue;
    out.push({ hex: shadeHex, level: w.level });
    lastL = w.L;
  }
  return out;
}

/** OKLab lightness of a hex, for tests and ordering; null when it is not a hex. */
export function lightnessOf(hex: string): number | null {
  return hexToLab(hex)?.L ?? null;
}
