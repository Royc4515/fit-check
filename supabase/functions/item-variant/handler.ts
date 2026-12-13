import { ItemVariantInputSchema, type ItemVariantResult } from "@fit-check/schema/variant.ts";
import type { AuthResult } from "../_shared/auth.ts";
import { createVariant, variantImage, type VariantDeps } from "../_shared/variant.ts";

export const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};

export interface ItemVariantDeps {
  authenticate(req: Request): Promise<AuthResult>;
  /** The colour-variant core's dependencies for this user (live: _shared/variantLive.ts). */
  variant(userId: string): VariantDeps;
}

const json = (status: number, body: ItemVariantResult) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...cors } });
const STATUS: Record<string, number> = { not_found: 404, bad_tags: 400, budget: 402, quota: 402, ai_failed: 502, storage: 500, insert: 500 };

/**
 * item-variant: the app's "יש לי גם בצבע אחר" (Roy, 2026-12-13). Two steps, so the picture is seen before anything
 * is saved and is never made (or paid for) twice:
 * - `preview` (source_id, color_name, color_hex, image recolor|ai): makes the picture of the source in the new colour
 *   under `<uid>/variants/` and returns its paths, URL and the recolour quality. No item is written.
 * - `save` (source_id, color_name, color_hex, name, image, image_path, thumb_path): creates the variant, reusing the
 *   previewed paths, which must be this user's variant pictures.
 * Every query runs through the core with the caller's user id (_shared/variant.ts).
 *
 * Responses: 200 the preview or { ok, id, name } | 400 bad_input or bad_tags | 401 unauthorized | 402 budget (the
 * Google cap) or quota (the user's allowance), before any money is spent | 404 not_found | 405 | 500 storage or
 * insert, or an unexpected error (still JSON with CORS) | 422 has_background (the source picture still has its
 * background: the app offers the AI redraw or a colour swatch) or no_picture (nothing to recolour or draw from: a
 * colour swatch only) | 502 ai_failed.
 */
export async function handleItemVariant(req: Request, deps: ItemVariantDeps): Promise<Response> {
  try {
    return await handle(req, deps);
  } catch (e) {
    // A codec or storage throw would otherwise reach the runtime, whose bare 500 has no CORS headers: the browser
    // then reports a network error instead of a failure the app can word.
    console.error("item-variant", e);
    return json(500, { ok: false, reason: "storage", message: e instanceof Error ? e.message : "Unexpected error." });
  }
}

async function handle(req: Request, deps: ItemVariantDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { ok: false, reason: "method", message: "POST only" });
  const auth = await deps.authenticate(req);
  if (!auth.ok) return json(401, { ok: false, reason: "unauthorized", message: "Sign in again." });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(400, { ok: false, reason: "bad_input", message: "The request was not JSON." });
  }
  const parsed = ItemVariantInputSchema.safeParse(body);
  if (!parsed.success) return json(400, { ok: false, reason: "bad_input", message: parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ") });
  const input = parsed.data;
  const core = deps.variant(auth.userId);

  if (input.action === "preview") {
    // don't touch / the core's loadSource filters on the caller's user id: a source id from another wardrobe is a 404.
    const source = await core.db.loadSource(auth.userId, input.source_id);
    if (!source) return json(404, { ok: false, reason: "not_found", message: "No garment with that id in this wardrobe." });
    const pic = await variantImage(core, source, input.image, input.color_name, input.color_hex);
    if ("reason" in pic) return json(STATUS[pic.reason] ?? 500, pic);
    // has_background apart: only there can the paid AI redraw still draw the garment, so only there does the app offer it.
    if (pic.mode === "none" || !pic.image_path) return json(422, { ok: false, reason: pic.missing === "has_background" ? "has_background" : "no_picture", message: pic.note ?? "No picture could be made." });
    return json(200, {
      ok: true,
      image: pic.mode,
      image_path: pic.image_path,
      thumb_path: pic.thumb_path,
      url: core.store.publicUrl(pic.image_path),
      recolor_quality: pic.recolor_quality,
      reasons: pic.reasons,
    });
  }

  const created = await createVariant(
    core,
    { source_id: input.source_id, color_name: input.color_name, color_hex: input.color_hex, name: input.name, image: input.image },
    // A swatch save carries no picture, whatever paths came with it.
    input.image === "none"
      ? { mode: "none", image_path: null, thumb_path: null, recolor_quality: null, reasons: [], note: null }
      : { mode: input.image, image_path: input.image_path, thumb_path: input.thumb_path, recolor_quality: null, reasons: [], note: null },
  );
  if (!created.ok) return json(STATUS[created.reason] ?? 500, created);
  return json(200, { ok: true, id: created.id, name: created.name });
}
