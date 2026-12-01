// local helpers, like _shared/quota_test.ts: no test library in the import map
function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
const assert = (v: boolean) => assertEquals(v, true);
const assertFalse = (v: boolean) => assertEquals(v, false);
import { RangeSchema, safeEqual, withBudgets } from "./core.ts";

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
