import { cloudflareAllows, CLOUDFLARE_CUTOUT_MODEL, cutoutCloudflare, monthStart, type CutoutResult } from "./cloudflare.ts";
import { countModelCalls } from "./log.ts";
import type { AiLogEntry } from "./types.ts";

/** What a background removal came to, in the words intake-cutout answers the app with. */
export type BackgroundOutcome =
  | { ok: true; cutout: Uint8Array; thumb: Uint8Array }
  | { ok: false; reason: "not_configured" | "cutout_monthly_limit" | "ai_failed"; error: string };

/** The provider and the monthly count, injectable so the outcomes are tested without a network. */
export type BackgroundDeps = {
  cloudflare: (image: Uint8Array, mediaType: string) => Promise<CutoutResult>;
  /** Cloudflare cutouts this month, all users; null when it cannot be read. */
  cloudflareUsedThisMonth: () => Promise<number | null>;
};

const liveDeps: BackgroundDeps = {
  cloudflare: (image, mediaType) => cutoutCloudflare(image, mediaType),
  cloudflareUsedThisMonth: () => countModelCalls(CLOUDFLARE_CUTOUT_MODEL, monthStart(new Date())),
};

/**
 * removeBackground: the one way the Edge Functions cut a garment out of its crop (intake-cutout and the mcp tools).
 *
 * Runs on Cloudflare Images: free (2,400 a month, see cloudflare.ts), a few seconds, but it keeps clothes hanging
 * behind the garment. There is no second provider on purpose (Roy, 2026-12-29): a failure costs little, because the
 * caller keeps the plain crop and the user can try again. It cannot bill: past the quota Cloudflare refuses, and the
 * cap in code stops first.
 *
 * Inputs: the crop's bytes and media type; `log`: receives one ai_calls entry when the provider was actually called.
 * Failure modes, as `reason`: "not_configured" when the Worker's secrets are unset (the app keeps the plain crop),
 * "cutout_monthly_limit" when the monthly cap is reached or its count cannot be read, "ai_failed" otherwise.
 * Never throws.
 */
export async function removeBackground(
  image: Uint8Array,
  mediaType: string,
  log: (entry: AiLogEntry) => Promise<void>,
  deps: BackgroundDeps = liveDeps,
): Promise<BackgroundOutcome> {
  if (!cloudflareAllows(await deps.cloudflareUsedThisMonth())) {
    return { ok: false, reason: "cutout_monthly_limit", error: "monthly cap reached, or its count could not be read" };
  }
  const cut = await deps.cloudflare(image, mediaType);
  // Not configured is not a call; logging it would count against the caps for nothing.
  if (!cut.ok && cut.notConfigured) return { ok: false, reason: "not_configured", error: "no provider set up" };
  await log(cut.log);
  if (!cut.ok) return { ok: false, reason: "ai_failed", error: `cloudflare: ${cut.log.error ?? "failed"}` };
  return { ok: true, cutout: cut.cutout, thumb: cut.thumb };
}
