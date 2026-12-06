import { z } from "zod";
import { sniffImageType } from "../_shared/media.ts";
import { CLOUDFLARE_CUTOUT_MODEL } from "../_shared/ai/cloudflare.ts";
import type { AiLogEntry } from "../_shared/ai/types.ts";

/**
 * thumb-backfill, the testable part: gives a 400 px thumbnail to items that have a cutout and none (redraws made
 * before redraws wrote one). One-off: the function answers 410 after EXPIRES and is then replaced by a stub, as the
 * earlier one-off functions were.
 */

// don't touch / hard-coded on purpose: the function must close on its own even if nobody remembers to retire it.
export const EXPIRES = Date.parse("2026-12-13T00:00:00Z");

/**
 * SHA-256 of the run token. The token itself is in no file and no env: whoever runs the backfill holds it, and a
 * leaked hash opens nothing.
 */
export const TOKEN_SHA256 = "8959033ee54fd99ebca9971b891104272b028b40fc46869a745a279a038a6b92";

/** Items per call: each is a read of up to 2 MB, one Worker call and one write, inside the 150 s wall clock. */
export const MAX_BATCH = 12;

export const BackfillInputSchema = z.object({
  token: z.string().min(1).max(200),
  limit: z.number().int().min(1).max(MAX_BATCH).default(8),
  /** Lists what would be done; no Worker call, no write. */
  dry_run: z.boolean().default(false),
});
export type BackfillInput = z.infer<typeof BackfillInputSchema>;

/**
 * Whether `given` is the run token, in constant time over the two digests (a byte loop over the raw strings would
 * return sooner the earlier a character is wrong).
 */
export async function tokenMatches(given: string, expectedHex: string = TOKEN_SHA256): Promise<boolean> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(given)));
  const hex = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  if (hex.length !== expectedHex.length) return false;
  let diff = 0;
  // don't touch / no early exit: every character is compared whatever the earlier ones were.
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  return diff === 0;
}

/**
 * The thumbnail's key, next to the cutout: `<stem>-thumb-<stamp>.png`, where the stem drops a trailing `-cutout` and
 * the extension. A new key per run, never an existing one: images are served `immutable` for a year, so a key written
 * twice could stay stale in a cache (objects.ts). Null for a path that is not an image file.
 */
export function thumbPathFor(cutoutPath: string, stamp: number): string | null {
  const m = /^(.+?)(-cutout)?\.(png|jpe?g|webp)$/i.exec(cutoutPath);
  if (!m || !m[1] || !Number.isInteger(stamp) || stamp <= 0) return null;
  return `${m[1]}-thumb-${stamp}.png`;
}

export type Row = { id: string; user_id: string; cutout_path: string };

export type ThumbResult = { ok: true; bytes: Uint8Array; latencyMs: number } | { ok: false; error: string; quota: boolean; latencyMs: number };

export type Deps = {
  read: (path: string) => Promise<Uint8Array | null>;
  thumb: (bytes: Uint8Array, mediaType: string) => Promise<ThumbResult>;
  write: (path: string, bytes: Uint8Array) => Promise<boolean>;
  /** Sets the item's thumb_path, only where it is still null; false when the update failed or matched nothing. */
  save: (id: string, thumbPath: string) => Promise<boolean>;
  log: (userId: string, entry: AiLogEntry) => Promise<void>;
};

export type Outcome = { id: string; result: "done" | "would_do" | "bad_path" | "missing" | "thumb_failed" | "quota" | "write_failed" | "save_failed"; path?: string };

/**
 * Makes and saves the thumbnails for `rows`, one at a time, at most `allowed` Worker calls (what the monthly cap
 * leaves). Stops at the first quota refusal: the rest would be refused too. Every Worker call, ok or not, is logged
 * under CLOUDFLARE_CUTOUT_MODEL so the monthly cap counts it (as a whole cutout: over-counting is the safe side of the money rule).
 *
 * Never throws for one item: each ends in an outcome, and the caller reports them all.
 */
export async function backfill(rows: Row[], deps: Deps, stamp: number, allowed: number, dryRun: boolean): Promise<Outcome[]> {
  const out: Outcome[] = [];
  let calls = 0;
  for (const row of rows) {
    const path = thumbPathFor(row.cutout_path, stamp);
    if (!path) {
      out.push({ id: row.id, result: "bad_path" });
      continue;
    }
    if (dryRun) {
      out.push({ id: row.id, result: "would_do", path });
      continue;
    }
    if (calls >= allowed) {
      out.push({ id: row.id, result: "quota" });
      continue;
    }
    const bytes = await deps.read(row.cutout_path);
    if (!bytes || bytes.length === 0) {
      out.push({ id: row.id, result: "missing" });
      continue;
    }
    calls++;
    const thumb = await deps.thumb(bytes, sniffImageType(bytes, "image/png"));
    await deps.log(row.user_id, {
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
    if (!thumb.ok) {
      out.push({ id: row.id, result: thumb.quota ? "quota" : "thumb_failed" });
      // Images refuses the rest of the month the same way: stop rather than log a refusal per item.
      if (thumb.quota) allowed = calls;
      continue;
    }
    if (!(await deps.write(path, thumb.bytes))) {
      out.push({ id: row.id, result: "write_failed" });
      continue;
    }
    out.push({ id: row.id, result: (await deps.save(row.id, path)) ? "done" : "save_failed", path });
  }
  return out;
}

/**
 * One POST to the `fit-check-cutout` Worker's `?op=thumb` (worker/cloudflare): the image in, scaled to fit 400 x 400
 * out. A 429 is the month's free transformations used up. Never throws; 25 s timeout, no retry (the next run picks up
 * whatever failed, since only a saved thumbnail takes an item off the list).
 */
export async function thumbCloudflare(
  bytes: Uint8Array,
  mediaType: string,
  url: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<ThumbResult> {
  const started = now();
  const took = () => now() - started;
  try {
    const res = await fetchImpl(`${url.replace(/\/+$/, "")}/?op=thumb`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": mediaType },
      body: new Blob([bytes.slice()], { type: mediaType }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) {
      const text = (await res.text().catch(() => "")).slice(0, 200);
      return { ok: false, error: `HTTP ${res.status}: ${text}`, quota: res.status === 429, latencyMs: took() };
    }
    const out = new Uint8Array(await res.arrayBuffer());
    if (out.length === 0) return { ok: false, error: "empty thumb", quota: false, latencyMs: took() };
    return { ok: true, bytes: out, latencyMs: took() };
  } catch (error) {
    return { ok: false, error: `network: ${String(error)}`, quota: false, latencyMs: took() };
  }
}
