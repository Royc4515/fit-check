import type { DuelRecord } from "@fit-check/engine";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The wardrobe cache against an in-memory AsyncStorage: the taste answers survive a round trip, and a cache written
// before them reads as a wardrobe with no answers, not as no cache.
const store = vi.hoisted(() => new Map<string, string>());
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: (k: string) => Promise.resolve(store.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void store.set(k, v)),
  },
}));
vi.mock("./preview", () => ({ isPreview: () => false }));
vi.mock("../lib/supabase", () => ({ supabase: {} }));

const { readWardrobeCache, writeWardrobeCache } = await import("./cache");

const record: DuelRecord = {
  id: "11111111-1111-4111-8111-111111111111",
  a: { itemIds: ["t1", "b", "s"], score: 0.8123 },
  b: { itemIds: ["t2", "b", "s"], score: 0.79 },
  answer: "neither",
  repeatOf: null,
  answeredOn: "2026-12-19",
};

beforeEach(() => store.clear());

describe("wardrobe cache", () => {
  it("keeps the duel answers", async () => {
    await writeWardrobeCache("u1", { items: [], pairWeights: new Map([["a|b", 0.4]]), duelAnswers: [record] });
    const out = await readWardrobeCache("u1");
    expect(out?.duelAnswers).toEqual([record]);
    expect(out?.pairWeights.get("a|b")).toBe(0.4);
  });

  it("reads a cache from before the answers as no answers", async () => {
    store.set("fitcheck:wardrobe:v1:u1", JSON.stringify({ items: [], pairs: [] }));
    const out = await readWardrobeCache("u1");
    expect(out).toEqual({ items: [], pairWeights: new Map(), duelAnswers: [] });
  });
});
