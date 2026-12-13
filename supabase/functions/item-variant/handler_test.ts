import { OTHERS_TEE, ROY, TEE, world } from "../_shared/variant_testkit.ts";
import { handleItemVariant } from "./handler.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function assert(cond: unknown, msg = "assertion failed"): asserts cond {
  if (!cond) throw new Error(msg);
}

function call(w: ReturnType<typeof world>, body: unknown, signedIn = true) {
  const req = new Request("https://fn.test/item-variant", { method: "POST", body: JSON.stringify(body) });
  return handleItemVariant(req, {
    authenticate: () => Promise.resolve(signedIn ? { ok: true, userId: ROY } : { ok: false, detail: "no token" }),
    variant: () => w.deps,
  });
}
const brown = { source_id: TEE, color_name: "brown", color_hex: "#6B4E37" };

Deno.test("preview makes the picture and saves no item", async () => {
  const w = world();
  const res = await call(w, { action: "preview", ...brown });
  const body = await res.json();
  assertEquals([res.status, body.ok, body.image, body.recolor_quality], [200, true, "recolor", "good"]);
  assert(body.image_path.startsWith(`${ROY}/variants/v`));
  assertEquals(w.items.length, 0);
});

Deno.test("save reuses the previewed picture: nothing is recoloured or paid twice", async () => {
  const w = world();
  const preview = await (await call(w, { action: "preview", ...brown, image: "ai" })).json();
  assertEquals(w.enhanceCalls, 1);
  const res = await call(w, { action: "save", ...brown, name: "Brown T-Shirt", image: "ai", image_path: preview.image_path, thumb_path: preview.thumb_path });
  assertEquals([res.status, w.enhanceCalls, w.items[0]!.cutout_path, w.items[0]!.variant_of], [200, 1, preview.image_path, TEE]);
});

Deno.test("save refuses a picture path that is not this user's variant picture", async () => {
  const w = world();
  const res = await call(w, { action: "save", ...brown, name: "Brown T-Shirt", image: "recolor", image_path: `${ROY}/intake/1/1-cutout.png`, thumb_path: null });
  assertEquals([res.status, w.items.length], [500, 0]);
});

Deno.test("another user's garment is a 404, for preview and save", async () => {
  const w = world();
  assertEquals((await call(w, { action: "preview", ...brown, source_id: OTHERS_TEE })).status, 404);
  assertEquals((await call(w, { action: "save", ...brown, source_id: OTHERS_TEE, name: "x y", image: "none", image_path: null, thumb_path: null })).status, 404);
  assertEquals(w.items.length, 0);
});

Deno.test("AI preview at the cap: 402, nothing spent", async () => {
  const w = world({ spend: 8 });
  const res = await call(w, { action: "preview", ...brown, image: "ai" });
  assertEquals([res.status, (await res.json()).reason, w.enhanceCalls], [402, "budget", 0]);
});

Deno.test("no source picture: 422 no_picture, for the AI preview too (nothing to draw from, nothing spent)", async () => {
  const w = world({ source: { cutout_path: null } });
  const res = await call(w, { action: "preview", ...brown });
  assertEquals([res.status, (await res.json()).reason], [422, "no_picture"]);
  const ai = await call(w, { action: "preview", ...brown, image: "ai" });
  assertEquals([ai.status, (await ai.json()).reason, w.enhanceCalls], [422, "no_picture", 0]);
});

Deno.test("a source picture that still has its background: 422 has_background, the case the AI can draw", async () => {
  const w = world();
  w.files.set(`${ROY}/intake/1/1-cutout.png`, new Uint8Array(16 * 16 * 4).fill(255));
  const res = await call(w, { action: "preview", ...brown });
  assertEquals([res.status, (await res.json()).reason], [422, "has_background"]);
});

Deno.test("an unexpected throw is still a JSON 500 with CORS", async () => {
  const w = world();
  w.deps.store.read = () => Promise.reject(new Error("r2 down"));
  const res = await call(w, { action: "preview", ...brown });
  assertEquals([res.status, (await res.json()).reason, res.headers.get("access-control-allow-origin")], [500, "storage", "*"]);
});

Deno.test("a swatch save stores no picture even if paths are sent", async () => {
  const w = world();
  await call(w, { action: "save", ...brown, name: "Brown T-Shirt", image: "none", image_path: `${ROY}/variants/1-cutout.png`, thumb_path: null });
  assertEquals(w.items[0]!.cutout_path, null);
});

Deno.test("signed out, bad input, wrong method", async () => {
  const w = world();
  assertEquals((await call(w, { action: "preview", ...brown }, false)).status, 401);
  assertEquals((await call(w, { action: "preview", ...brown, color_hex: "brown" })).status, 400);
  const get = await handleItemVariant(new Request("https://fn.test", { method: "GET" }), { authenticate: () => Promise.resolve({ ok: true, userId: ROY }), variant: () => w.deps });
  assertEquals(get.status, 405);
});
