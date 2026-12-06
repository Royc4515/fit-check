import { ItemSchema, type Item } from "@fit-check/schema";
import { describe, expect, it } from "vitest";
import wardrobeJson from "../../../../../packages/engine/__fixtures__/wardrobe.json";
import type { FeedbackHistory } from "../../data/feedback";
import { lookIdOf, planToday, type DayInput } from "./outfit";

// Not imported from data/feedback: that module talks to Supabase, and this runner never loads React Native.
const EMPTY_HISTORY: FeedbackHistory = { recent: [], today: [], ahead: [], samples: [] };
const wardrobe: Item[] = (wardrobeJson as unknown[]).map((row) => ItemSchema.parse(row));
const DAY: DayInput = { date: "2026-11-20", weather: { temp_min_c: 16, temp_max_c: 24, rain_probability: 0.1 }, dayType: "weekday" };

function suggestion(args: { viewId?: string | null; preferredId?: string | null; history?: FeedbackHistory } = {}) {
  const plan = planToday({ items: wardrobe, pairWeights: new Map(), day: DAY, history: args.history ?? EMPTY_HISTORY, ...args });
  if (plan.kind !== "suggestion") throw new Error(`expected a suggestion, got ${plan.kind}`);
  return plan;
}

describe("browsing today's looks (DESIGN.md \"שלב 5.8\")", () => {
  it("starts at the first look and walks the open looks in order, both ways, wrapping around", () => {
    const first = suggestion();
    expect(first.browse).toMatchObject({ index: 0, count: first.candidates.length });
    expect(first.browse.nextId).toBe(first.candidates[1]!.outfit_id);
    expect(first.browse.prevId).toBe(first.candidates[first.candidates.length - 1]!.outfit_id);

    const second = suggestion({ viewId: first.browse.nextId });
    expect(second.outfit.outfit_id).toBe(first.candidates[1]!.outfit_id);
    expect(second.browse.index).toBe(1);
    expect(second.browse.prevId).toBe(first.outfit.outfit_id);
    // Browsing records nothing and changes nothing else: the same open looks, the same last skip (none).
    expect(second.candidates).toEqual(first.candidates);
    expect(second.lastSkip).toBeNull();
  });

  it("the stylist's pick comes first; any other look shown is not 'styled'", () => {
    const engine = suggestion();
    const pick = engine.candidates[3]!.outfit_id;
    const styled = suggestion({ preferredId: pick });
    expect(styled.outfit.outfit_id).toBe(pick);
    expect(styled.styled).toBe(true);
    expect(styled.browse.index).toBe(0);
    const away = suggestion({ preferredId: pick, viewId: styled.browse.nextId });
    expect(away.outfit.outfit_id).toBe(engine.candidates[0]!.outfit_id);
    expect(away.styled).toBe(false);
  });

  it("a browsed-to look that is no longer open falls back to the first look", () => {
    const first = suggestion();
    const viewed = suggestion({ viewId: first.browse.nextId });
    const skipped: FeedbackHistory = {
      ...EMPTY_HISTORY,
      today: [{ wearId: "s1", outfitId: "o1", feedback: "skipped", itemIds: viewed.items.map((i) => i.id), date: DAY.date }],
    };
    const after = suggestion({ viewId: viewed.outfit.outfit_id, history: skipped });
    expect(after.outfit.outfit_id).not.toBe(viewed.outfit.outfit_id);
    expect(after.browse.index).toBe(0);
  });

  it("an unknown id is ignored rather than failing", () => {
    expect(suggestion({ viewId: "not-a-look" }).browse.index).toBe(0);
  });

  it("lists every open look once, in browsing order, the stylist's pick first (the 'all looks' sheet)", () => {
    const engine = suggestion();
    const pick = engine.candidates[2]!.outfit_id;
    const styled = suggestion({ preferredId: pick });
    expect(styled.browse.looks.map((c) => c.outfit_id)).toEqual([pick, ...engine.candidates.map((c) => c.outfit_id).filter((id) => id !== pick)]);
    expect(styled.browse.looks).toHaveLength(styled.browse.count);
  });

  it("a skipped look whose skip is undone can be shown again by its garments' id", () => {
    const viewed = suggestion({ viewId: suggestion().browse.nextId });
    for (const c of viewed.candidates) expect(lookIdOf(c.items.map((i) => i.id))).toBe(c.outfit_id);
    // Undo removes the skip record; the restored look is open again and shown, not the first one.
    const restored = suggestion({ viewId: lookIdOf(viewed.items.map((i) => i.id)) });
    expect(restored.outfit.outfit_id).toBe(viewed.outfit.outfit_id);
  });
});
