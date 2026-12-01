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

/** Above this share of a monthly cap the dashboard warns, before the feature actually stops. */
export const BUDGET_WARN_SHARE = 0.8;

/**
 * Adds this month's AI budget meters (from _shared/ai/budget.ts) to the SQL function's payload.
 * Unknown spend shows as a "bad" alert, matching the money rule: unknown counts as spent.
 */
export function withBudgets(stats: StatsPayload, budgets: Budget[]): StatsPayload {
  const kpis = [...stats.kpis];
  const alerts = [...(stats.alerts ?? [])];
  for (const b of budgets) {
    if (b.spent === null) {
      alerts.push({ level: "bad", text: `לא ניתן לקרוא את הוצאת ${b.label} החודש: הפיצ'רים שלה עצורים עד שזה נפתר.` });
      continue;
    }
    const pct = Math.round((b.spent / b.cap) * 100);
    kpis.push({
      key: `budget_${b.label.toLowerCase()}`,
      label: `תקציב ${b.label} החודש`,
      value: pct,
      format: "pct",
      hint: `$${b.spent.toFixed(2)} מתוך $${b.cap}`,
    });
    if (b.spent >= b.cap) alerts.push({ level: "bad", text: `תקרת ${b.label} החודשית נוצלה ($${b.cap}). הפיצ'רים שלה עצורים.` });
    else if (b.spent >= b.cap * BUDGET_WARN_SHARE)
      alerts.push({ level: "warn", text: `${pct}% מתקרת ${b.label} החודשית ($${b.spent.toFixed(2)} מתוך $${b.cap}).` });
  }
  return { ...stats, kpis, alerts };
}
