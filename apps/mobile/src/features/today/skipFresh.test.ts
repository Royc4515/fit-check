import { slotOf } from "@fit-check/engine";
import { ItemSchema, type Item } from "@fit-check/schema";
import { describe, expect, it } from "vitest";
import wardrobeJson from "../../../../../packages/engine/__fixtures__/wardrobe.json";
import type { FeedbackHistory, TodayRecord } from "../../data/feedback";
import { planToday, type DayInput } from "./outfit";

// Not imported from data/feedback: that module talks to Supabase, and this runner never loads React Native.
const EMPTY_HISTORY: FeedbackHistory = { recent: [], today: [], ahead: [], samples: [] };
const wardrobe: Item[] = (wardrobeJson as unknown[]).map((row) => ItemSchema.parse(row));
const DAY: DayInput = { date: "2026-11-20", weather: { temp_min_c: 16, temp_max_c: 24, rain_probability: 0.1 }, dayType: "weekday" };

const skipOf = (itemIds: string[], n: number): TodayRecord => ({ wearId: `s${n}`, outfitId: `o${n}`, feedback: "skipped", itemIds, date: DAY.date });
const withSkips = (records: TodayRecord[]): FeedbackHistory => ({ ...EMPTY_HISTORY, today: records });
const pieceIn = (items: readonly Item[], slot: string) => items.find((i) => slotOf(i) === slot);

function suggestion(history: FeedbackHistory, swaps = {}) {
  const plan = planToday({ items: wardrobe, pairWeights: new Map(), day: DAY, history, swaps });
  if (plan.kind !== "suggestion") throw new Error(`expected a suggestion, got ${plan.kind}`);
  return plan;
}

describe("more looks the same day, and a skipped look does not come back", () => {
  it("a look whose top was swapped and then skipped does not bring back the look before the swap", () => {
    const base = suggestion(EMPTY_HISTORY);
    const top = pieceIn(base.items, "top")!;
    const otherTop = base.candidates.flatMap((c) => c.items).find((i) => i.slot === "top" && i.id !== top.id)!;
    const swapped = suggestion(EMPTY_HISTORY, { top: otherTop.id });
    expect(swapped.source).toBe("swap");
    // The skip records what was on screen: the swapped look.
    const after = suggestion(withSkips([skipOf(swapped.items.map((i) => i.id), 1)]));
    expect(after.outfit.outfit_id).not.toBe(base.outfit.outfit_id);
    expect(after.candidates.map((c) => c.outfit_id)).not.toContain(base.outfit.outfit_id);
  });

  it("after a skip, no candidate wears the skipped top and trousers together", () => {
    const first = suggestion(EMPTY_HISTORY);
    const after = suggestion(withSkips([skipOf(first.items.map((i) => i.id), 1)]));
    const top = pieceIn(first.items, "top")!.id;
    const bottom = pieceIn(first.items, "bottom")!.id;
    for (const c of after.candidates) {
      const ids = c.items.map((i) => i.id);
      expect(ids.includes(top) && ids.includes(bottom)).toBe(false);
    }
  });

  it("ten skips in a row: each shows a new look and the stylist still gets a full list", () => {
    const records: TodayRecord[] = [];
    const seen = new Set<string>();
    for (let n = 0; n < 10; n++) {
      const plan = suggestion(withSkips(records));
      expect(plan.candidates).toHaveLength(8);
      expect(seen.has(plan.outfit.outfit_id)).toBe(false);
      seen.add(plan.outfit.outfit_id);
      records.push(skipOf(plan.items.map((i) => i.id), n));
    }
  });
});
