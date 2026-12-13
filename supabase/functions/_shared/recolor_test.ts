import { deltaE, hexToOklab, MAX_GOOD_DELTA_E, recolorPixels, recolorQuality, rgbToOklab } from "./recolor.ts";


// local helpers, like ops-stats/core_test.ts: no test library in the import map
function assert(condition: unknown, message = "assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}
function assertEquals(actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`expected ${e}, got ${a}`);
}
function assertAlmostEquals(actual: number, expected: number, tolerance: number) {
  if (Math.abs(actual - expected) > tolerance) throw new Error(`expected ${expected} +/- ${tolerance}, got ${actual}`);
}

/**
 * Fixtures: a 64x64 cutout with a transparent border (the background removal's work), a soft one-pixel edge, and a
 * garment inside. The "waffle" is a light blue grid of darker cells, the texture that must survive.
 */
const W = 64;
const H = 64;

function cutout(paint: (x: number, y: number) => [number, number, number]): Uint8Array {
  const px = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const inside = x >= 8 && x < 56 && y >= 8 && y < 56;
      const edge = !inside && x >= 7 && x < 57 && y >= 7 && y < 57;
      const [r, g, b] = inside || edge ? paint(x, y) : [0, 0, 0];
      px[i] = r;
      px[i + 1] = g;
      px[i + 2] = b;
      px[i + 3] = inside ? 255 : edge ? 96 : 0;
    }
  }
  return px;
}

// Light blue waffle: cells 4 px wide, their walls lighter, a soft vertical fold shading the right half.
const waffle = cutout((x, y) => {
  const wall = x % 4 === 0 || y % 4 === 0;
  const fold = x > 32 ? 0.85 : 1;
  const base = wall ? [176, 205, 232] : [140, 172, 204];
  return base.map((c) => Math.round(c * fold)) as [number, number, number];
});
// Navy and white stripes, 4 px each.
const stripes = cutout((_x, y) => (Math.floor(y / 4) % 2 === 0 ? [30, 40, 80] : [240, 240, 240]));

const BROWN = "#6B4E37";
const BLUE_GREY = "#6E8299";

Deno.test("alpha is copied byte for byte", () => {
  const out = recolorPixels(waffle, BROWN)!;
  for (let i = 3; i < waffle.length; i += 4) assertEquals(out.pixels[i], waffle[i]);
});

Deno.test("fully transparent pixels are left as they were", () => {
  const out = recolorPixels(waffle, BROWN)!;
  for (let i = 0; i < waffle.length; i += 4) {
    if (waffle[i + 3] === 0) assertEquals([...out.pixels.subarray(i, i + 3)], [...waffle.subarray(i, i + 3)]);
  }
});

Deno.test("the mean colour lands near the target on a solid garment", () => {
  for (const hex of [BROWN, BLUE_GREY, "#1C1C1C", "#F2EEE6", "#2E7D32"]) {
    const out = recolorPixels(waffle, hex)!;
    assert(out.stats.deltaE < MAX_GOOD_DELTA_E, `${hex}: deltaE ${out.stats.deltaE}`);
    assertAlmostEquals(deltaE(out.stats.resultMean, hexToOklab(hex)!), out.stats.deltaE, 1e-9);
  }
});

Deno.test("the texture survives: lightness spread stays within 20% for a mid-tone target", () => {
  const out = recolorPixels(waffle, BROWN)!;
  const ratio = out.stats.resultLightnessSd / out.stats.sourceLightnessSd;
  assert(ratio > 0.8 && ratio < 1.2, `ratio ${ratio}`);
  // And locally: a wall pixel stays lighter than the cell next to it.
  const at = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    return rgbToOklab(out.pixels[i]!, out.pixels[i + 1]!, out.pixels[i + 2]!).L;
  };
  assert(at(12, 12) > at(13, 13));
  // The fold still shades the right half.
  assert(at(13, 13) > at(45, 13));
});

Deno.test("a near-black target compresses the spread but keeps some texture", () => {
  const out = recolorPixels(waffle, "#111111")!;
  assert(out.stats.resultLightnessSd > 0.2 * out.stats.sourceLightnessSd);
});

Deno.test("the gate passes a solid recolour", () => {
  const out = recolorPixels(waffle, BLUE_GREY)!;
  assertEquals(recolorQuality(out.stats, "solid"), { quality: "good", reasons: [] });
});

Deno.test("the gate flags a striped garment, tagged or not", () => {
  const out = recolorPixels(stripes, BROWN)!;
  assertEquals(recolorQuality(out.stats, "stripes").quality, "poor");
  // Mis-tagged as solid: the pixels still show two colours.
  const mistagged = recolorQuality(out.stats, "solid");
  assertEquals(mistagged.quality, "poor");
  assert(mistagged.reasons.some((r) => r.includes("more than one colour")));
});

Deno.test("the gate flags denim and prints by their tag", () => {
  const out = recolorPixels(waffle, BROWN)!;
  for (const p of ["denim", "print", "check"]) assertEquals(recolorQuality(out.stats, p).quality, "poor");
  assertEquals(recolorQuality(out.stats, "melange").quality, "good");
});

Deno.test("a logo far outside the fabric's spread keeps its colour", () => {
  // A plain light blue tee (lightness spread about 0.03, as measured on Roy's real one) with a white 6x6 print.
  const printed = cutout((x, y) => ((x + y) % 3 === 0 ? [160, 182, 210] : [168, 190, 218]));
  for (let y = 29; y < 35; y++) for (let x = 29; x < 35; x++) printed.set([250, 250, 250], (y * W + x) * 4);
  const out = recolorPixels(printed, BROWN)!;
  const i = (31 * W + 31) * 4;
  assertEquals([...out.pixels.subarray(i, i + 3)], [250, 250, 250]);
  // The fabric around it is still recoloured onto the target.
  assert(out.stats.deltaE < MAX_GOOD_DELTA_E, `deltaE ${out.stats.deltaE}`);
});

Deno.test("a coloured outlier is fabric in shadow, not a print: it is recoloured", () => {
  // The same tee with a deep blue shadow patch, as far from the mean as the print but clearly blue.
  const shaded = cutout((x, y) => ((x + y) % 3 === 0 ? [160, 182, 210] : [168, 190, 218]));
  for (let y = 29; y < 35; y++) for (let x = 29; x < 35; x++) shaded.set([60, 90, 140], (y * W + x) * 4);
  const out = recolorPixels(shaded, BROWN)!;
  const i = (31 * W + 31) * 4;
  const lab = rgbToOklab(out.pixels[i]!, out.pixels[i + 1]!, out.pixels[i + 2]!);
  const brown = hexToOklab(BROWN)!;
  // Its hue moved to brown's (a and b both positive), not left blue (b negative).
  assert(lab.b > 0 && Math.sign(lab.a) === Math.sign(brown.a), JSON.stringify(lab));
});

Deno.test("on a grey garment nothing is kept: every pixel is recoloured", () => {
  const grey = cutout((x, y) => ((x + y) % 3 === 0 ? [120, 120, 120] : [128, 128, 128]));
  for (let y = 29; y < 35; y++) for (let x = 29; x < 35; x++) grey.set([250, 250, 250], (y * W + x) * 4);
  const out = recolorPixels(grey, BROWN)!;
  const i = (31 * W + 31) * 4;
  assert(out.pixels[i] !== 250 || out.pixels[i + 2] !== 250, "the light patch stayed untouched on a grey garment");
});

Deno.test("no target or nothing opaque: null, never a throw", () => {
  assertEquals(recolorPixels(waffle, "brown"), null);
  assertEquals(recolorPixels(new Uint8Array(16), BROWN), null);
  assertEquals(recolorPixels(new Uint8Array(5), BROWN), null);
});
