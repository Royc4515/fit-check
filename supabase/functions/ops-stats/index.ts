import { adminClient } from "../_shared/auth.ts";
import {
  MONTHLY_ANTHROPIC_BUDGET_USD,
  MONTHLY_GOOGLE_BUDGET_USD,
  monthlyAnthropicSpend,
  monthlyGoogleSpend,
} from "../_shared/ai/budget.ts";
import { budgetWindow, RangeSchema, safeEqual, type StatsPayload, withBudgets } from "./core.ts";

/**
 * ops-stats: the numbers Roy's central dashboard (ops-hub) shows for Fit Check, in its ops-stats v1 contract.
 * Reads only; no AI call, no write.
 *
 * Input: GET ?from=YYYY-MM-DD&to=YYYY-MM-DD (Israeli days, inclusive), `Authorization: Bearer <OPS_STATS_TOKEN>`.
 * The caller is the hub's server, not a user, so the JWT gate is off (config.toml) and this token is the only door:
 * the answer lists every user's email. No CORS: browsers have no business here.
 *
 * Responses: 200 payload | 400 { ok: false, reason: "range" } | 401 { reason: "unauthorized" } | 405 |
 * 503 { reason: "not_configured" } when the token secret is unset or short | 503 { reason: "unavailable" } when the
 * database read fails.
 */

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
  const [stats, google, anthropic] = await Promise.all([
    adminClient().rpc("ops_stats", { p_from: range.data.from, p_to: range.data.to }),
    monthlyGoogleSpend(win.month, win.until),
    monthlyAnthropicSpend(win.month, win.until),
  ]);
  if (stats.error || !stats.data) {
    console.error(JSON.stringify({ fn: "ops-stats", error: stats.error?.message ?? "empty" }));
    return json(503, { ok: false, reason: "unavailable" });
  }
  return json(
    200,
    withBudgets(stats.data as StatsPayload, [
      { label: "Anthropic", spent: anthropic, cap: MONTHLY_ANTHROPIC_BUDGET_USD },
      { label: "Google", spent: google, cap: MONTHLY_GOOGLE_BUDGET_USD },
    ], win),
  );
});
