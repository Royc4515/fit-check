import { z } from "zod";

/**
 * Pure parts of ops-stats, so they are tested without Deno.serve or a database.
 */

const Day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  // don't touch / Date accepts 2026-02-30 and rolls it into March; the round trip rejects it
  .refine((d) => new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d, "not a real day");

/** The query: two real days, in order, at most 400 apart (the hub's widest view is 90). */
export const RangeSchema = z
  .object({ from: Day, to: Day })
  .refine((r) => r.from <= r.to, "from after to")
  .refine((r) => (Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 < 400, "range too long");

export type Range = z.infer<typeof RangeSchema>;

/** Constant-time comparison so the token cannot be found one character at a time. Empty never matches. */
export function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export interface Kpi {
  key: string;
  label: string;
  value: number;
  previous?: number | null;
  format?: "int" | "usd" | "pct";
  hint?: string;
}

export interface Alert {
  level: "info" | "warn" | "bad";
  text: string;
}

export interface StatsPayload {
  version: 1;
  kpis: Kpi[];
  alerts?: Alert[];
  [k: string]: unknown;
}

export interface Budget {
  label: string;
  spent: number | null;
  cap: number;
}

/**
 * Which month's spend a report shows, and up to when. A report that ends in the current month shows the live meter
 * (the caps act on it). One that ends in a past month shows that month up to the report's last day: a weekly email
 * sent on December 1st about November 22-28 used to show December's 0%, which said nothing about that week.
 * `to` is an Israeli day; the caps count UTC months, so the window ends at UTC midnight after `to`.
 */
export function budgetWindow(to: string, now: Date): { month: Date; until?: Date; current: boolean; monthName: string } {
  const until = new Date(`${to}T00:00:00Z`);
  until.setUTCDate(until.getUTCDate() + 1);
  const current = to.slice(0, 7) === now.toISOString().slice(0, 7);
  const month = new Date(`${to.slice(0, 7)}-01T00:00:00Z`);
  const monthName = new Intl.DateTimeFormat("he-IL", { month: "long", timeZone: "UTC" }).format(month);
  // don't touch / the current month reads to `now`, not to midnight after `to`, so the dashboard meter matches the cap
  return current ? { month: now, current, monthName } : { month, until, current, monthName };
}

/** Above this share of a monthly cap the dashboard warns, before the feature actually stops. */
export const BUDGET_WARN_SHARE = 0.8;

/**
 * Adds the AI budget meters (from _shared/ai/budget.ts) to the SQL function's payload, for the month `budgetWindow`
 * chose. Unknown spend shows as a "bad" alert, matching the money rule: unknown counts as spent. The cap alerts say
 * features are stopping, which is only true of the current month, so a past month gets the meter without them.
 */
export function withBudgets(
  stats: StatsPayload,
  budgets: Budget[],
  window: { current: boolean; monthName: string } = { current: true, monthName: "" },
): StatsPayload {
  const kpis = [...stats.kpis];
  const alerts = [...(stats.alerts ?? [])];
  for (const b of budgets) {
    if (b.spent === null) {
      if (!window.current) continue;
      alerts.push({ level: "bad", text: `לא ניתן לקרוא את הוצאת ${b.label} החודש: הפיצ'רים שלה עצורים עד שזה נפתר.` });
      continue;
    }
    const pct = Math.round((b.spent / b.cap) * 100);
    kpis.push({
      key: `budget_${b.label.toLowerCase()}`,
      label: window.current ? `תקציב ${b.label} החודש` : `תקציב ${b.label} ב${window.monthName}`,
      value: pct,
      format: "pct",
      hint: `$${b.spent.toFixed(2)} מתוך $${b.cap}`,
    });
    if (!window.current) continue;
    if (b.spent >= b.cap) alerts.push({ level: "bad", text: `תקרת ${b.label} החודשית נוצלה ($${b.cap}). הפיצ'רים שלה עצורים.` });
    else if (b.spent >= b.cap * BUDGET_WARN_SHARE)
      alerts.push({ level: "warn", text: `${pct}% מתקרת ${b.label} החודשית ($${b.spent.toFixed(2)} מתוך $${b.cap}).` });
  }
  return { ...stats, kpis, alerts };
}

/**
 * The features ops-hub watches, one per AI task in `ai_calls` that a user waits for. Late November the Gemini
 * separation failed for days and nobody noticed; the hub now alerts the same day (its `features` field, ops-stats
 * v1). `thumb`, `embed` and `receipt` are left out: a backfill nobody waits on, and two tasks not in use.
 */
export const FEATURES = [
  { task: "separate", label: "הפרדת בגדים מתמונה (Gemini)" },
  { task: "cutout", label: "הסרת רקע" },
  { task: "tag", label: "תיוג פריטים (Claude)" },
  { task: "style", label: "המלצת לבוש (Claude)" },
  { task: "tryon", label: "מדידה על דמות" },
] as const;

export interface FeatureHealth {
  key: string;
  label: string;
  ok: number;
  failed: number;
  lastError?: string;
  lastFailedAt?: string;
}

/** One task's counts in the range, as index.ts reads them. */
export interface TaskCounts {
  task: string;
  ok: number;
  failed: number;
  last: { error: string | null; at: string } | null;
}

/**
 * Every watched feature in FEATURES order; one with no row is 0 and 0, which the hub reads as unused. The error is
 * cut short: the hub shows it as is, and a provider message can run long.
 */
export function featureHealth(counts: TaskCounts[]): FeatureHealth[] {
  const byTask = new Map(counts.map((c) => [c.task, c]));
  return FEATURES.map(({ task, label }) => {
    const c = byTask.get(task);
    return {
      key: task,
      label,
      ok: c?.ok ?? 0,
      failed: c?.failed ?? 0,
      lastError: c?.last?.error ? c.last.error.slice(0, 120) : undefined,
      lastFailedAt: c?.last?.at,
    };
  });
}

/**
 * The UTC instant an Israeli calendar day starts, as ops_stats does with `at time zone 'Asia/Jerusalem'`. Israel
 * changes clocks at 02:00, never at midnight, so the offset at UTC midnight of that date is the day's own.
 */
export function israelDayStart(day: string): Date {
  const utc = new Date(`${day}T00:00:00Z`);
  const name = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jerusalem", timeZoneName: "longOffset" })
    .formatToParts(utc)
    .find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  const minutes = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  return new Date(utc.getTime() - minutes * 60_000);
}
