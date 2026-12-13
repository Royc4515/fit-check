import { recolorPixels } from "./recolor.ts";
import { liveCodec } from "./variantLive.ts";

// local helpers, like ops-stats/core_test.ts: no test library in the import map
function assert(condition: unknown, message = "assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

/** The real codec end to end on a PNG it made itself: decode, recolour, encode, thumbnail, alpha intact. */
Deno.test("live codec: a cutout PNG round-trips through the recolour and gets a 400 px thumbnail", async () => {
  const w = 900;
  const h = 1200;
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const inside = x > 150 && x < 750 && y > 150 && y < 1050;
      rgba.set(inside ? [x % 6 < 3 ? 160 : 140, 180, 215, 255] : [0, 0, 0, 0], (y * w + x) * 4);
    }
  }
  const png = await liveCodec.encodePng(w, h, rgba);
  const decoded = await liveCodec.decode(png);
  assert(decoded && decoded.width === w && decoded.height === h);
  const out = recolorPixels(decoded.rgba, "#6B4E37");
  assert(out && out.stats.deltaE < 0.045, `deltaE ${out?.stats.deltaE}`);
  const back = await liveCodec.decode(await liveCodec.encodePng(w, h, out.pixels));
  assert(back);
  for (let i = 3; i < rgba.length; i += 4 * 997) assert(back.rgba[i] === rgba[i], "alpha changed");
  const thumb = await liveCodec.decode((await liveCodec.thumb(png))!);
  assert(thumb && thumb.width === 400 && thumb.height === Math.round((400 * h) / w), `thumb ${thumb?.width}x${thumb?.height}`);
});
