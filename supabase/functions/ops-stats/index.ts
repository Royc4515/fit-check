import { adminClient } from "../_shared/auth.ts";
import {
  MONTHLY_ANTHROPIC_BUDGET_USD,
  MONTHLY_GOOGLE_BUDGET_USD,
  monthlyAnthropicSpend,
  monthlyGoogleSpend,
} from "../_shared/ai/budget.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  budgetWindow,
  FEATURES,
  featureHealth,
  type FeatureHealth,
  israelDayStart,
  RangeSchema,
  safeEqual,
  type StatsPayload,
  type TaskCounts,
  withBudgets,
} from "./core.ts";

/**
 * ops-stats: the numbers Roy's central dashboard (ops-hub) shows for Fit Check, in its ops-stats v1 contract.
 * Reads only; no AI call, no write. Also counts each AI feature's successes and failures (`features`), so the hub
 * can alert the same day a feature keeps failing.
 *
 * Input: GET ?from=YYYY-MM-DD&to=YYYY-MM-DD (Israeli days, inclusive), `Authorization: Bearer <OPS_STATS_TOKEN>`.
 * The caller is the hub's server, not a user, so the JWT gate is off (config.toml) and this token is the only door:
 * the answer lists every user's email. No CORS: browsers have no business here.
 *
 * Responses: 200 payload | 400 { ok: false, reason: "range" } | 401 { reason: "unauthorized" } | 405 |
 * 503 { reason: "not_configured" } when the token secret is unset or short | 503 { reason: "unavailable" } when the
 * database read fails.
 */

/**
 * Per watched task: successes, failures and the last failure, from `ai_calls` in [start, end). Head counts, not
 * rows, so a 90-day range is exact (a row read stops at the API's 1,000-row limit). 15 small reads.
 * Null on any error: the hub then shows no feature block, and the rest of the answer still goes out.
 */
async function readFeatures(start: Date, end: Date): Promise<FeatureHealth[] | null> {
  let db: SupabaseClient;
  try {
    db = adminClient();
  } catch {
    return null;
  }
  const inRange = (task: string) =>
    db.from("ai_calls").select("id", { count: "exact", head: true }).eq("task", task)
      .gte("created_at", start.toISOString()).lt("created_at", end.toISOString());
  try {
    const counts: TaskCounts[] = await Promise.all(FEATURES.map(async ({ task }) => {
      const [ok, failed, last] = await Promise.all([
        inRange(task).eq("ok", true),
        inRange(task).eq("ok", false),
        db.from("ai_calls").select("error, created_at").eq("task", task).eq("ok", false)
          .gte("created_at", start.toISOString()).lt("created_at", end.toISOString())
          .order("created_at", { ascending: false }).limit(1),
      ]);
      if (ok.error || failed.error || last.error) throw new Error(ok.error?.message ?? failed.error?.message ?? last.error?.message);
      const row = last.data?.[0];
      return {
        task,
        ok: ok.count ?? 0,
        failed: failed.count ?? 0,
        last: row ? { error: row.error ?? null, at: String(row.created_at) } : null,
      };
    }));
    return featureHealth(counts);
  } catch (e) {
    console.error(JSON.stringify({ fn: "ops-stats", features: e instanceof Error ? e.message : "unknown" }));
    return null;
  }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method !== "GET") return json(405, { ok: false, reason: "method" });
  const token = Deno.env.get("OPS_STATS_TOKEN") ?? "";
  // don't touch / an unset secret must close the door; a short token would be guessable
  if (token.length < 32) return json(503, { ok: false, reason: "not_configured" });
  const auth = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!safeEqual(auth, token)) return json(401, { ok: false, reason: "unauthorized" });

  const params = new URL(req.url).searchParams;
  const range = RangeSchema.safeParse({ from: params.get("from"), to: params.get("to") });
  if (!range.success) return json(400, { ok: false, reason: "range" });

  const win = budgetWindow(range.data.to, new Date());
  // the day after `to`, as a date: adding 24 hours would be an hour off on the night the clocks change
  const after = new Date(`${range.data.to}T00:00:00Z`);
  after.setUTCDate(after.getUTCDate() + 1);
  const end = israelDayStart(after.toISOString().slice(0, 10));
  const [stats, google, anthropic, features] = await Promise.all([
    adminClient().rpc("ops_stats", { p_from: range.data.from, p_to: range.data.to }),
    monthlyGoogleSpend(win.month, win.until),
    monthlyAnthropicSpend(win.month, win.until),
    readFeatures(israelDayStart(range.data.from), end),
  ]);
  if (stats.error || !stats.data) {
    console.error(JSON.stringify({ fn: "ops-stats", error: stats.error?.message ?? "empty" }));
    return json(503, { ok: false, reason: "unavailable" });
  }
  const payload = withBudgets(stats.data as StatsPayload, [
    { label: "Anthropic", spent: anthropic, cap: MONTHLY_ANTHROPIC_BUDGET_USD },
    { label: "Google", spent: google, cap: MONTHLY_GOOGLE_BUDGET_USD },
  ], win);
  return json(200, features ? { ...payload, features } : payload);
});
