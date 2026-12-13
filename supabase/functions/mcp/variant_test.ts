import type { ItemTags } from "@fit-check/schema/item-tags.ts";
import type { AiLogEntry } from "../_shared/ai/types.ts";
import type { EnhanceResult } from "../_shared/ai/gemini.ts";
import type { GarmentStore } from "../_shared/objects.ts";
import type { ImageCodec, SourceRow, VariantDb, VariantDeps } from "../_shared/variant.ts";
import type { ToolContext, ToolResult } from "./tools.ts";
import { itemDuplicate } from "./variant.ts";

// local helpers, like ops-stats/core_test.ts: no test library in the import map
function assert(condition: unknown, message = "assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}
function assertEquals(actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`expected ${e}, got ${a}`);
}

const ROY = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const TEE = "8f613ffe-cf2c-4de6-b399-90aa00c5682d";
const OTHERS_TEE = "33333333-3333-4333-8333-333333333333";

const tags: ItemTags = {
  category: "top",
  subcategory: "tshirt",
  color_hex: "#A9C6E8",
  color_name: "light_blue",
  secondary_color_hex: null,
  pattern: "solid",
  material: "cotton",
  fit: "regular",
  sleeve: "short",
  formality: 2,
  seasons: ["summer", "transition"],
  temp_min_c: 18,
  temp_max_c: 35,
  modesty_flags: [],
  style_tags: [],
} as ItemTags;

/** A 16x16 cutout: transparent border, light blue garment with a lighter rib every other column. */
function cutoutRgba(paint: (x: number, y: number) => [number, number, number] = (x) => (x % 2 ? [150, 180, 210] : [170, 198, 232])) {
  const px = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4;
      const inside = x >= 3 && x < 13 && y >= 3 && y < 13;
      const [r, g, b] = inside ? paint(x, y) : [0, 0, 0];
      px.set([r, g, b, inside ? 255 : 0], i);
    }
  }
  return px;
}

/** "PNG" bytes in the fake store are raw RGBA with a 16x16 frame; the fake codec reads them back as is. */
const fakeCodec: ImageCodec = {
  decode: (bytes) => Promise.resolve(bytes.length === 16 * 16 * 4 ? { width: 16, height: 16, rgba: bytes.slice() } : null),
  encodePng: (_w, _h, rgba) => Promise.resolve(rgba.slice()),
  thumb: (png) => Promise.resolve(png.slice()),
  clearWhite: (png) => Promise.resolve(png),
};

type World = {
  items: Record<string, unknown>[];
  files: Map<string, Uint8Array>;
  aiLog: AiLogEntry[];
  enhanceCalls: number;
  deps: VariantDeps;
};

function world(opts: { spend?: number | null; allowed?: boolean; source?: Partial<SourceRow> } = {}): World {
  const files = new Map<string, Uint8Array>([
    [`${ROY}/intake/1/1-cutout.png`, cutoutRgba()],
    [`${OTHER}/intake/9/1-cutout.png`, cutoutRgba()],
  ]);
  const rows: (SourceRow & { user_id: string })[] = [
    { id: TEE, user_id: ROY, name: "Light Blue T-Shirt", brand: "Uniqlo", tags, status: "active", source: "photo", cutout_path: `${ROY}/intake/1/1-cutout.png`, thumb_path: null, ...opts.source },
    { id: OTHERS_TEE, user_id: OTHER, name: "Light Blue T-Shirt", brand: null, tags, status: "active", source: "photo", cutout_path: `${OTHER}/intake/9/1-cutout.png`, thumb_path: null },
  ];
  const w: World = { items: [], files, aiLog: [], enhanceCalls: 0, deps: undefined as unknown as VariantDeps };
  const db: VariantDb = {
    // The real adapter filters on both id and user_id; so does this one, which is what the isolation test checks.
    loadSource: (userId, id) => Promise.resolve(rows.find((r) => r.id === id && r.user_id === userId) ?? null),
    insertItem: (row) => {
      w.items.push(row);
      return Promise.resolve({ id: "44444444-4444-4444-8444-444444444444" });
    },
    logAiCall: (_u, entry) => {
      w.aiLog.push(entry);
      return Promise.resolve();
    },
  };
  const store: GarmentStore = {
    read: (path) => Promise.resolve(files.get(path) ?? null),
    write: (path, bytes) => {
      files.set(path, bytes);
      return Promise.resolve(true);
    },
    publicUrl: (path) => `https://r2.test/${path}`,
  };
  const log: AiLogEntry = { provider: "google", model: "gemini-test", task: "separate", latency_ms: 1, ok: true, images: 1, cost_usd: 0.034 };
  w.deps = {
    userId: ROY,
    db,
    store,
    now: () => 1_700_000_000_000,
    googleSpend: () => Promise.resolve(opts.spend === undefined ? 1 : opts.spend),
    googleCapUsd: 8,
    aiAllowed: () => Promise.resolve(opts.allowed ?? true),
    enhance: (): Promise<EnhanceResult> => {
      w.enhanceCalls++;
      return Promise.resolve({ png: cutoutRgba(() => [107, 78, 55]), billingRequired: false, log });
    },
    codec: fakeCodec,
  };
  return w;
}

const ctx = { userId: ROY } as unknown as ToolContext;
const body = (r: ToolResult) => {
  const t = (r.content[0] as { text: string }).text;
  if (r.isError) throw new Error(t);
  return JSON.parse(t);
};
const brown = { source_id: TEE, color_name: "brown", color_hex: "#6B4E37" };

Deno.test("cannot duplicate another user's garment", async () => {
  const w = world();
  const r = await itemDuplicate({ ...brown, source_id: OTHERS_TEE }, ctx, w.deps);
  assert(r.isError);
  assertEquals(w.items.length, 0);
  assertEquals([...w.files.keys()].filter((k) => k.includes("/variants/")).length, 0);
});

Deno.test("the variant copies the source, takes the new colour, and links back", async () => {
  const w = world();
  const r = await itemDuplicate({ ...brown, name: "Brown T-Shirt" }, ctx, w.deps);
  assert(!r.isError, JSON.stringify(r.content));
  const row = w.items[0]!;
  assertEquals(row.user_id, ROY);
  assertEquals(row.variant_of, TEE);
  assertEquals(row.brand, "Uniqlo");
  assertEquals(row.notes, null);
  assertEquals(row.status, "active");
  assertEquals(row.availability, "home");
  assertEquals(row.source, "photo");
  assertEquals(row.name, "Brown T-Shirt");
  assertEquals([row.color_name, row.color_hex, row.subcategory, row.material], ["brown", "#6B4E37", "tshirt", "cotton"]);
  assertEquals((row.tags as ItemTags).color_name, "brown");
  assertEquals(body(r).image_mode, "recolor");
  assertEquals(body(r).recolor_quality, "good");
  assert(String(row.cutout_path).startsWith(`${ROY}/variants/`));
  // The picture comes back so Claude can show it.
  assert(r.content.some((c) => c.type === "image"));
});

Deno.test("the default name swaps the colour word", async () => {
  const w = world();
  await itemDuplicate(brown, ctx, w.deps);
  assertEquals(w.items[0]!.name, "Brown T-Shirt");
});

Deno.test("tags: a patch is merged and validated like item_update", async () => {
  const w = world();
  const ok = await itemDuplicate({ ...brown, tags: { material: "linen", sleeve: "long" } }, ctx, w.deps);
  assert(!ok.isError);
  assertEquals([w.items[0]!.material, (w.items[0]!.tags as ItemTags).sleeve], ["linen", "long"]);

  const bad = await itemDuplicate({ ...brown, tags: { temp_min_c: 30, temp_max_c: 10 } }, ctx, w.deps);
  assert(bad.isError);
  assert((bad.content[0] as { text: string }).text.includes("temp_min_c"));
  const enumBad = await itemDuplicate({ ...brown, tags: { material: "kevlar" } }, ctx, w.deps);
  assert(enumBad.isError);
  // Colour is not patchable through tags: it would contradict color_name / color_hex.
  const colourPatch = await itemDuplicate({ ...brown, tags: { color_name: "red" } }, ctx, w.deps);
  assert(colourPatch.isError);
  assertEquals(w.items.length, 1);
});

Deno.test("'ai' is refused at the Google cap, with nothing spent or saved", async () => {
  for (const spend of [8, 9.5, null]) {
    const w = world({ spend });
    const r = await itemDuplicate({ ...brown, image: "ai" }, ctx, w.deps);
    assert(r.isError);
    assert((r.content[0] as { text: string }).text.includes("budget"));
    assertEquals([w.enhanceCalls, w.items.length], [0, 0]);
  }
});

Deno.test("'ai' is refused at the user's allowance", async () => {
  const w = world({ allowed: false });
  const r = await itemDuplicate({ ...brown, image: "ai" }, ctx, w.deps);
  assert(r.isError);
  assertEquals([w.enhanceCalls, w.items.length], [0, 0]);
});

Deno.test("'ai' under the cap draws, logs the call and saves", async () => {
  const w = world();
  const r = await itemDuplicate({ ...brown, image: "ai" }, ctx, w.deps);
  assert(!r.isError);
  assertEquals([w.enhanceCalls, w.aiLog.length, body(r).image_mode], [1, 1, "ai"]);
});

Deno.test("a striped source is saved but flagged poor, with the AI hint", async () => {
  const w = world({ source: { tags: { ...tags, pattern: "stripes" } as ItemTags } });
  const r = await itemDuplicate(brown, ctx, w.deps);
  assert(!r.isError);
  assertEquals(body(r).recolor_quality, "poor");
  assert(body(r).notes.join(" ").includes("AI redraw"));
  assertEquals([w.items.length, w.enhanceCalls], [1, 0]);
});

Deno.test("no source picture, or one with its background: saved with no picture and a note", async () => {
  const missing = world({ source: { cutout_path: null } });
  const a = await itemDuplicate(brown, ctx, missing.deps);
  assertEquals([body(a).image_mode, missing.items[0]!.cutout_path], ["none", null]);
  assert(body(a).notes.length === 1);

  const opaque = world();
  opaque.files.set(`${ROY}/intake/1/1-cutout.png`, cutoutRgba().map((v, i) => (i % 4 === 3 ? 255 : v)));
  const b = await itemDuplicate(brown, ctx, opaque.deps);
  assertEquals(body(b).image_mode, "none");
  assert(body(b).notes[0].includes("background"));
});

Deno.test("a path outside the user's folder is never read", async () => {
  const w = world({ source: { cutout_path: `${OTHER}/intake/9/1-cutout.png` } });
  const r = await itemDuplicate(brown, ctx, w.deps);
  assertEquals(body(r).image_mode, "none");
});

Deno.test("an archived source is allowed, and said", async () => {
  const w = world({ source: { status: "archived" } });
  const r = await itemDuplicate(brown, ctx, w.deps);
  assert(!r.isError);
  assert(body(r).notes[0].includes("archived"));
});

Deno.test("image none: no picture, no money", async () => {
  const w = world();
  const r = await itemDuplicate({ ...brown, image: "none" }, ctx, w.deps);
  assertEquals([body(r).image_mode, w.items[0]!.cutout_path, w.enhanceCalls], ["none", null, 0]);
});
