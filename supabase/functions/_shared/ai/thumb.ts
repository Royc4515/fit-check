import { cloudflareAllows, CLOUDFLARE_CUTOUT_MODEL, monthStart, thumbCloudflare, type ThumbResult } from "./cloudflare.ts";
import { countModelCalls, logAiCall } from "./log.ts";
import type { AiLogEntry } from "./types.ts";

/**
 * A thumbnail for a redraw whose white background the server already cleared (`whiteToTransparent`): such a redraw
 * never passed through background removal, which is where every other image gets its thumbnail, so the wardrobe grid
 * loaded its full 0.4-1.8 MB image (39 items until thumb-backfill, 2026-12-06).
 */

export type ThumbDeps = {
  /** Cloudflare transformations used this month; null when the count could not be read. */
  used: () => Promise<number | null>;
  thumb: (bytes: Uint8Array) => Promise<ThumbResult>;
  write: (path: string, bytes: Uint8Array) => Promise<boolean>;
  log: (entry: AiLogEntry) => Promise<void>;
};

/**
 * Makes the light picture (800 px WebP) of a transparent PNG and writes it to `thumbPath`. Returns the path, or null when it was
 * not made: the monthly Cloudflare cap reached or unknown (the money rule counts unknown as spent), the Worker
 * failing, or the write failing. A null is never an error for the caller: the item then shows its full image, as
 * before. Never throws. The Worker call is logged under the cutout model, so the monthly cap counts it.
 */
export async function makeThumb(png: Uint8Array, thumbPath: string, deps: ThumbDeps): Promise<string | null> {
  try {
    if (!cloudflareAllows(await deps.used())) return null;
    const thumb = await deps.thumb(png);
    await deps.log({
      provider: "cloudflare",
      // The model the monthly Cloudflare cap counts by: a thumbnail is one of the same free transformations.
      model: CLOUDFLARE_CUTOUT_MODEL,
      task: "thumb",
      images: 1,
      cost_usd: 0,
      latency_ms: thumb.latencyMs,
      ok: thumb.ok,
      ...(thumb.ok ? {} : { error: thumb.error.slice(0, 300) }),
    });
    if (!thumb.ok) return null;
    return (await deps.write(thumbPath, thumb.bytes)) ? thumbPath : null;
  } catch (error) {
    console.error("makeThumb", error instanceof Error ? error.message : String(error));
    return null;
  }
}

/**
 * The real dependencies: the `fit-check-cutout` Worker from the function env, the shared monthly count, `ai_calls`.
 * Without CLOUDFLARE_CUTOUT_URL / CLOUDFLARE_CUTOUT_TOKEN every call answers "not made".
 */
export function thumbDeps(userId: string, write: ThumbDeps["write"], env: (name: string) => string | undefined = (n) => Deno.env.get(n)): ThumbDeps {
  const url = env("CLOUDFLARE_CUTOUT_URL")?.trim();
  const token = env("CLOUDFLARE_CUTOUT_TOKEN")?.trim();
  return {
    used: () => (url && token ? countModelCalls(CLOUDFLARE_CUTOUT_MODEL, monthStart(new Date())) : Promise.resolve(null)),
    thumb: (bytes) => thumbCloudflare(bytes, "image/png", url ?? "", token ?? ""),
    write,
    log: (entry) => logAiCall(userId, entry),
  };
}

/** `<x>.png` → `<x>-thumb.png`, dropping a trailing `-cutout`: next to the image, as intake names them. */
export function thumbPathOf(imagePath: string): string {
  return imagePath.replace(/(-cutout)?\.png$/i, "-thumb.png");
}
