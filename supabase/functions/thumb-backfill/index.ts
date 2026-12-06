import { adminClient } from "../_shared/auth.ts";
import { cloudflareAllows, CLOUDFLARE_CUTOUT_MODEL, MONTHLY_CLOUDFLARE_CUTOUTS, monthStart } from "../_shared/ai/cloudflare.ts";
import { countModelCalls, logAiCall } from "../_shared/ai/log.ts";
import { GARMENT_BUCKET, garmentStore } from "../_shared/objects.ts";
import { backfill, BackfillInputSchema, EXPIRES, thumbCloudflare, tokenMatches, type Row } from "./core.ts";

/**
 * thumb-backfill (one-off, 2026-12-06): a 400 px thumbnail for every item that has a cutout and no thumbnail, so
 * the wardrobe grid stops loading 0.4-1.8 MB cutouts for them. Made the way intake makes them (the Worker's
 * `?op=thumb`, a free Cloudflare Images transformation), written to R2 next to the cutout, then `thumb_path` set.
 *
 * Input: POST JSON { token, limit?: 1-12, dry_run?: boolean }. No JWT (config.toml): the token is checked against a
 * hash in core.ts. Each call does the next `limit` items still missing a thumbnail, oldest first; call again until
 * `remaining` is 0. Archived items are included: restoring one should not bring the heavy image back.
 *
 * Money: free. Every Worker call is logged in ai_calls under the cutout model, so the monthly Cloudflare cap in code
 * (MONTHLY_CLOUDFLARE_CUTOUTS) counts it, and a call stops when that cap is reached.
 *
 * Responses: 200 { ok: true, outcomes, remaining } | 401 { reason: "unauthorized" } (bad body, missing or wrong
 * token, all alike) | 405 | 410 after EXPIRES | 503 { reason: "not_configured" | "unavailable" } when the Worker
 * settings are missing or the database cannot be read.
 */

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { ok: false, reason: "method" });
  if (Date.now() > EXPIRES) return json(410, { ok: false, reason: "expired" });
  const input = BackfillInputSchema.safeParse(await req.json().catch(() => null));
  if (!input.success || !(await tokenMatches(input.data.token))) return json(401, { ok: false, reason: "unauthorized" });

  const url = Deno.env.get("CLOUDFLARE_CUTOUT_URL")?.trim();
  const token = Deno.env.get("CLOUDFLARE_CUTOUT_TOKEN")?.trim();
  if (!url || !token) return json(503, { ok: false, reason: "not_configured" });

  const db = adminClient();
  const missing = () => db.from("items").select("id,user_id,cutout_path", { count: "exact" }).is("thumb_path", null).not("cutout_path", "is", null);
  const { data, error } = await missing().order("created_at", { ascending: true }).limit(input.data.limit);
  const used = await countModelCalls(CLOUDFLARE_CUTOUT_MODEL, monthStart(new Date()));
  // An unknown count is spent (cloudflareAllows): nothing starts.
  if (error || !data || used === null) return json(503, { ok: false, reason: "unavailable" });
  const allowed = cloudflareAllows(used) ? MONTHLY_CLOUDFLARE_CUTOUTS - used : 0;

  const store = garmentStore(db.storage.from(GARMENT_BUCKET));
  const outcomes = await backfill(
    data as Row[],
    {
      read: (path) => store.read(path),
      thumb: (bytes, type) => thumbCloudflare(bytes, type, url, token),
      write: (path, bytes) => store.write(path, bytes, "image/png"),
      save: async (id, path) => {
        // Only where it is still null: a thumbnail written meanwhile (a recut) is not replaced.
        const { data: rows, error: e } = await db.from("items").update({ thumb_path: path }).eq("id", id).is("thumb_path", null).select("id");
        if (e) console.error("thumb-backfill save", id, e.message);
        return !e && (rows?.length ?? 0) === 1;
      },
      log: logAiCall,
    },
    Date.now(),
    allowed,
    input.data.dry_run,
  );
  const after = await missing().limit(1);
  console.log(JSON.stringify({ fn: "thumb-backfill", dry_run: input.data.dry_run, outcomes: outcomes.map((o) => o.result) }));
  return json(200, { ok: true, outcomes, remaining: after.count ?? null });
});
