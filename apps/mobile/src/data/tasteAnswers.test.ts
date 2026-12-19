import type { DuelRecord } from "@fit-check/engine";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeResponse } from "./__fixtures__/fakeSupabase";

// The taste answers' read and write against a recording stand-in for supabase-js (the node runner has no
// react-native, so the client and the preview guard are replaced).
const state = vi.hoisted(() => ({ respond: (_: unknown): unknown => ({}), preview: false }));
let fake = fakeSupabase((c) => state.respond(c) as FakeResponse);
vi.mock("../lib/supabase", () => ({ supabase: { from: (t: string) => fake.client.from(t) } }));
vi.mock("./preview", () => ({ isPreview: () => state.preview }));

const { duelRecordsFromRows, loadDuelAnswers, saveDuelAnswer } = await import("./tasteAnswers");

const row = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  mode: "duel",
  look_a: ["t1", "b", "s"],
  look_b: ["t2", "b", "s"],
  score_a: "0.8123",
  score_b: 0.79,
  answer: "a",
  repeat_of: null,
  answered_on: "2026-12-19",
  created_at: "2026-12-19T10:00:00Z",
  ...over,
});

const record: DuelRecord = {
  id: "11111111-1111-4111-8111-111111111111",
  a: { itemIds: ["t1", "b", "s"], score: 0.81234 },
  b: { itemIds: ["t2", "b", "s"], score: 0.79 },
  answer: "b",
  repeatOf: null,
  answeredOn: "2026-12-19",
};

beforeEach(() => {
  state.preview = false;
  state.respond = () => ({});
  fake = fakeSupabase((c) => state.respond(c) as FakeResponse);
});

describe("duelRecordsFromRows", () => {
  it("turns rows into the engine's records, in the order given, numeric strings read as numbers", () => {
    const out = duelRecordsFromRows([row(), row({ id: "r2", answer: "both", repeat_of: "r1" })]);
    expect(out).toEqual([
      { id: "r1", a: { itemIds: ["t1", "b", "s"], score: 0.8123 }, b: { itemIds: ["t2", "b", "s"], score: 0.79 }, answer: "a", repeatOf: null, answeredOn: "2026-12-19" },
      { id: "r2", a: { itemIds: ["t1", "b", "s"], score: 0.8123 }, b: { itemIds: ["t2", "b", "s"], score: 0.79 }, answer: "both", repeatOf: "r1", answeredOn: "2026-12-19" },
    ]);
  });

  it("leaves out swipe rows and malformed rows, keeping the rest", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const out = duelRecordsFromRows([row({ mode: "swipe", look_b: null, score_b: null, answer: "yes" }), row({ answer: "maybe" }), row({ id: "ok" })]);
    expect(out.map((r) => r.id)).toEqual(["ok"]);
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });
});

describe("loadDuelAnswers", () => {
  it("reads the user's duel answers oldest first", async () => {
    state.respond = () => ({ data: [row()] });
    const out = await loadDuelAnswers("u1");
    expect(out).toHaveLength(1);
    const call = fake.calls[0]!;
    expect(call.table).toBe("taste_answers");
    expect(call.filters).toEqual([
      ["eq", "user_id", "u1"],
      ["eq", "mode", "duel"],
      ["order", "created_at", { ascending: true }],
      ["order", "id", { ascending: true }],
    ]);
  });

  it("throws on a failed read", async () => {
    state.respond = () => ({ error: new Error("offline") });
    await expect(loadDuelAnswers("u1")).rejects.toThrow("offline");
  });
});

describe("saveDuelAnswer", () => {
  it("upserts one row by id, scores rounded as the column stores them, so a retry never stores it twice", async () => {
    await saveDuelAnswer("u1", record, "weekday");
    const call = fake.calls[0]!;
    expect(call.op).toBe("upsert");
    expect(call.payload).toEqual({
      id: record.id,
      user_id: "u1",
      mode: "duel",
      look_a: ["t1", "b", "s"],
      look_b: ["t2", "b", "s"],
      score_a: 0.8123,
      score_b: 0.79,
      answer: "b",
      repeat_of: null,
      context_type: "weekday",
      answered_on: "2026-12-19",
    });
  });

  it("throws on a failed write", async () => {
    state.respond = () => ({ error: new Error("denied") });
    await expect(saveDuelAnswer("u1", record, "weekday")).rejects.toThrow("denied");
  });

  it("in the design preview sends nothing and keeps the answer for the page", async () => {
    state.preview = true;
    await saveDuelAnswer("u1", record, "weekday");
    await saveDuelAnswer("u1", record, "weekday");
    expect(fake.calls).toHaveLength(0);
    expect(await loadDuelAnswers("u1")).toEqual([record]);
  });
});
