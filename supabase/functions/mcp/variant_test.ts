import type { ItemTags } from "@fit-check/schema/item-tags.ts";
import type { ToolContext, ToolResult } from "./tools.ts";
import { itemDuplicate } from "./variant.ts";
import { cutoutRgba, OTHER, OTHERS_TEE, ROY, TEE, tags, world } from "../_shared/variant_testkit.ts";

// local helpers, like ops-stats/core_test.ts: no test library in the import map
function assert(condition: unknown, message = "assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}
function assertEquals(actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`expected ${e}, got ${a}`);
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
