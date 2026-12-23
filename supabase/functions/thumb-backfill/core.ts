import { z } from "zod";
import { sniffImageType } from "../_shared/media.ts";
import { CLOUDFLARE_CUTOUT_MODEL, type ThumbResult } from "../_shared/ai/cloudflare.ts";
import type { AiLogEntry } from "../_shared/ai/types.ts";

/**
 * thumb-backfill, the testable part: gives a light picture (800 px WebP, about 35 KB) to items whose `thumb_path` is
 * empty or still a 400 px PNG (about 150 KB). One-off: the function answers 410 after EXPIRES and is then replaced by
 * a stub, as the earlier one-off functions were.
 */

// don't touch / hard-coded on purpose: the function must close on its own even if nobody remembers to retire it.
export const EXPIRES = Date.parse("2026-12-27T00:00:00Z");

/**
 * SHA-256 of the run token. The token itself is in no file and no env: whoever runs the backfill holds it, and a
 * leaked hash opens nothing.
 */
export const TOKEN_SHA256 = "c96e35261834b0b3353d6879c0300802c97fcdfddd2a0eb475038024d5731b94";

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
 * The thumbnail's key, next to the cutout: `<stem>-thumb-<stamp>.webp`, where the stem drops a trailing `-cutout` and
 * the extension. A new key per run, never an existing one: images are served `immutable` for a year, so a key written
 * twice could stay stale in a cache (objects.ts). Null for a path that is not an image file.
 */
export function thumbPathFor(cutoutPath: string, stamp: number): string | null {
  const m = /^(.+?)(-cutout)?\.(png|jpe?g|webp)$/i.exec(cutoutPath);
  if (!m || !m[1] || !Number.isInteger(stamp) || stamp <= 0) return null;
  return `${m[1]}-thumb-${stamp}.webp`;
}

export type Row = { id: string; user_id: string; cutout_path: string; thumb_path: string | null };

// The Worker call moved to _shared/ai/cloudflare.ts on 2026-12-06, when redraws started making thumbnails too.
export { thumbCloudflare, type ThumbResult } from "../_shared/ai/cloudflare.ts";

export type Deps = {
  read: (path: string) => Promise<Uint8Array | null>;
  thumb: (bytes: Uint8Array, mediaType: string) => Promise<ThumbResult>;
  write: (path: string, bytes: Uint8Array) => Promise<boolean>;
  /** Sets the item's thumb_path, only where the row is still as it was read; false when the update failed or matched nothing. */
  save: (row: Row, thumbPath: string) => Promise<boolean>;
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
    out.push({ id: row.id, result: (await deps.save(row, path)) ? "done" : "save_failed", path });
  }
  return out;
}
