import type { SupabaseClient } from "@supabase/supabase-js";
import { enhanceGarment } from "./ai/gemini.ts";
import { MONTHLY_GOOGLE_BUDGET_USD, monthlyGoogleSpend } from "./ai/budget.ts";
import { GARMENT_BUCKET, garmentStore } from "./objects.ts";
import { userAllows } from "./quota.ts";
import type { ImageCodec, SourceRow, VariantDb, VariantDeps } from "./variant.ts";
import { whiteToTransparent } from "./whitebg.ts";

/**
 * The real dependencies of the colour-variant core (variant.ts): the service-role database, the garment store,
 * Gemini, the Google budget and the user's allowance, and imagescript for pixels. Kept apart from the core so its
 * tests never load supabase-js, the network or a codec.
 */

/** Width of a variant's thumbnail. Half of the intake's light picture, which Cloudflare makes (_shared/ai/thumb.ts); as a
 *  PNG a larger one would be heavy. The app knows this size (`cutoutSource.ts`). */
const THUMB_WIDTH = 400;

// don't touch / the Deno build of imagescript (pure WASM), loaded lazily: the npm build's native codec crashed the
// Edge runtime at boot (mcp v4, 2026-11-17).
const imagescript = () => import("https://deno.land/x/imagescript@1.3.0/mod.ts");

export const liveCodec: ImageCodec = {
  async decode(bytes) {
    const { decode } = await imagescript();
    const img = await decode(bytes);
    if (!("bitmap" in img)) return null;
    // A copy: the recolour must not write into the codec's own buffer.
    return { width: img.width, height: img.height, rgba: new Uint8Array(img.bitmap) };
  },
  async encodePng(width, height, rgba) {
    const { Image } = await imagescript();
    const img = new Image(width, height);
    img.bitmap.set(rgba);
    return await img.encode(1);
  },
  async thumb(png) {
    const { decode, Image } = await imagescript();
    const img = await decode(png);
    if (!("bitmap" in img)) return null;
    if (img.width <= THUMB_WIDTH) return png;
    return await img.resize(THUMB_WIDTH, Image.RESIZE_AUTO).encode(1);
  },
  clearWhite: (png) => whiteToTransparent(png),
};

/** The three queries the core makes, each scoped to the user it is given. */
export function liveVariantDb(db: SupabaseClient): VariantDb {
  return {
    async loadSource(userId, id) {
      // don't touch / the user_id filter: the client is the service role and would read anyone's garment.
      const { data, error } = await db
        .from("items")
        .select("id,name,brand,tags,status,source,cutout_path,thumb_path")
        .eq("id", id)
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as SourceRow | null) ?? null;
    },
    async insertItem(row) {
      const { data, error } = await db.from("items").insert(row).select("id").single();
      return error ? { error: error.message } : { id: (data as { id: string }).id };
    },
    async logAiCall(userId, entry) {
      await db.from("ai_calls").insert({ user_id: userId, ...entry });
    },
  };
}

/** Everything the core needs for `userId`, live. */
export function liveVariantDeps(db: SupabaseClient, userId: string): VariantDeps {
  return {
    userId,
    db: liveVariantDb(db),
    store: garmentStore(db.storage.from(GARMENT_BUCKET)),
    now: () => Date.now(),
    googleSpend: () => monthlyGoogleSpend(),
    googleCapUsd: MONTHLY_GOOGLE_BUDGET_USD,
    aiAllowed: () => userAllows(userId, "ai"),
    enhance: enhanceGarment,
    codec: liveCodec,
  };
}
