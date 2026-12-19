import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeCall, type FakeResponse } from "./__fixtures__/fakeSupabase";

// The wardrobe load against a recording stand-in for supabase-js: the taste answers come with it, and their read may
// fail without failing the wardrobe (before migration 0014 the table does not exist).
const state = vi.hoisted(() => ({ respond: (_: unknown): unknown => ({}) }));
let fake = fakeSupabase((c) => state.respond(c) as FakeResponse);
vi.mock("../lib/supabase", () => ({ supabase: { from: (t: string) => fake.client.from(t) } }));
vi.mock("./preview", () => ({ isPreview: () => false, getSnapshot: () => Promise.reject(new Error("not in preview")) }));

const { fetchWardrobe } = await import("./wardrobe");

const answer = {
  id: "r1",
  mode: "duel",
  look_a: ["t1", "b", "s"],
  look_b: ["t2", "b", "s"],
  score_a: 0.81,
  score_b: 0.79,
  answer: "a",
  repeat_of: null,
  answered_on: "2026-12-19",
};

const byTable = (tables: Record<string, FakeResponse>) => (c: FakeCall) => tables[c.table] ?? {};

beforeEach(() => {
  state.respond = () => ({});
  fake = fakeSupabase((c) => state.respond(c) as FakeResponse);
});

describe("fetchWardrobe", () => {
  it("brings the duel answers with the wardrobe, oldest first", async () => {
    state.respond = byTable({ items: { data: [] }, pair_weights: { data: [{ item_a: "a", item_b: "b", weight: "0.4" }] }, taste_answers: { data: [answer] } });
    const out = await fetchWardrobe();
    expect(out.duelAnswers.map((r) => r.id)).toEqual(["r1"]);
    expect(out.pairWeights.size).toBe(1);
    const read = fake.calls.find((c) => c.table === "taste_answers")!;
    expect(read.filters).toEqual([
      ["eq", "mode", "duel"],
      ["order", "created_at", { ascending: true }],
      ["order", "id", { ascending: true }],
    ]);
  });

  it("loads the wardrobe with no answers when the answers cannot be read", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    state.respond = byTable({ items: { data: [] }, pair_weights: { data: [] }, taste_answers: { error: new Error("relation does not exist") } });
    const out = await fetchWardrobe();
    expect(out.duelAnswers).toEqual([]);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it("still throws when the items cannot be read", async () => {
    state.respond = byTable({ items: { error: new Error("offline") }, pair_weights: { data: [] }, taste_answers: { data: [] } });
    await expect(fetchWardrobe()).rejects.toThrow("offline");
  });
});
