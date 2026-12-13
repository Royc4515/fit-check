// local helpers, like _shared/quota_test.ts: no test library in the import map
function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
const assert = (v: boolean) => assertEquals(v, true);
const assertFalse = (v: boolean) => assertEquals(v, false);
import { budgetWindow, FEATURES, featureHealth, israelDayStart, RangeSchema, safeEqual, withBudgets } from "./core.ts";

Deno.test("RangeSchema accepts real ordered days only", () => {
  assert(RangeSchema.safeParse({ from: "2026-11-01", to: "2026-11-07" }).success);
  assert(RangeSchema.safeParse({ from: "2026-11-07", to: "2026-11-07" }).success);
  assertFalse(RangeSchema.safeParse({ from: "2026-02-30", to: "2026-03-01" }).success);
  assertFalse(RangeSchema.safeParse({ from: "2026-11-07", to: "2026-11-01" }).success);
  assertFalse(RangeSchema.safeParse({ from: "2024-01-01", to: "2026-01-01" }).success);
  assertFalse(RangeSchema.safeParse({ from: null, to: "2026-01-01" }).success);
});

Deno.test("safeEqual", () => {
  assert(safeEqual("abc", "abc"));
  assertFalse(safeEqual("abc", "abd"));
  assertFalse(safeEqual("", ""));
  assertFalse(safeEqual("abc", "abcd"));
});

Deno.test("withBudgets adds meters and alerts at the right thresholds", () => {
  const base = { version: 1 as const, kpis: [] };
  const ok = withBudgets(base, [{ label: "Anthropic", spent: 10, cap: 80 }]);
  assertEquals(ok.kpis[0].value, 13);
  assertEquals(ok.alerts, []);
  assertEquals(withBudgets(base, [{ label: "Google", spent: 7, cap: 8 }]).alerts?.[0].level, "warn");
  assertEquals(withBudgets(base, [{ label: "Google", spent: 8, cap: 8 }]).alerts?.[0].level, "bad");
  const unknown = withBudgets(base, [{ label: "Google", spent: null, cap: 8 }]);
  assertEquals(unknown.kpis.length, 0);
  assertEquals(unknown.alerts?.[0].level, "bad");
});

Deno.test("budgetWindow: a past month reads to the report's last day, the current month reads live", () => {
  const now = new Date("2026-12-01T05:00:00Z");
  const past = budgetWindow("2026-11-28", now);
  assertFalse(past.current);
  assertEquals(past.month.toISOString(), "2026-11-01T00:00:00.000Z");
  assertEquals(past.until?.toISOString(), "2026-11-29T00:00:00.000Z");
  assertEquals(past.monthName, "נובמבר");
  const live = budgetWindow("2026-12-01", now);
  assert(live.current);
  assertEquals(live.month.toISOString(), now.toISOString());
  assertEquals(live.until, undefined);
  // the last day of a month rolls `until` into the next month, not into day 32
  assertEquals(budgetWindow("2026-11-30", now).until?.toISOString(), "2026-12-01T00:00:00.000Z");
});

Deno.test("withBudgets: a past month gets its meter and name, but no 'features stopping' alerts", () => {
  const base = { version: 1 as const, kpis: [] };
  const past = withBudgets(base, [{ label: "Google", spent: 8, cap: 8 }, { label: "Anthropic", spent: null, cap: 80 }], {
    current: false,
    monthName: "נובמבר",
  });
  assertEquals(past.kpis.map((k) => k.label), ["תקציב Google בנובמבר"]);
  assertEquals(past.alerts, []);
});

Deno.test("israelDayStart: midnight in Israel, winter and summer", () => {
  assertEquals(israelDayStart("2026-12-13").toISOString(), "2026-12-12T22:00:00.000Z");
  assertEquals(israelDayStart("2026-07-01").toISOString(), "2026-06-30T21:00:00.000Z");
});

Deno.test("featureHealth: every feature, in order, with counts and the last failure", () => {
  const out = featureHealth([
    { task: "separate", ok: 0, failed: 4, last: { error: "HTTP 503 " + "x".repeat(300), at: "2026-11-27T10:00:00Z" } },
    { task: "tag", ok: 12, failed: 0, last: null },
  ]);
  assertEquals(out.map((f) => f.key), FEATURES.map((f) => f.task));
  assertEquals(out[0].ok, 0);
  assertEquals(out[0].failed, 4);
  assertEquals(out[0].lastFailedAt, "2026-11-27T10:00:00Z");
  assert((out[0].lastError ?? "").startsWith("HTTP 503"));
  assert((out[0].lastError ?? "").length <= 120);
  assertEquals(out.find((f) => f.key === "tag")?.ok, 12);
  // a feature with no row reads as idle (0 and 0), not as missing
  const tryon = out.find((f) => f.key === "tryon");
  assertEquals((tryon?.ok ?? -1) + (tryon?.failed ?? -1), 0);
  assertEquals(tryon?.lastError, undefined);
});
