import { DEFAULT_CONTEXT_RULES, duelState, type Duel, type DuelRecord, type NextDuel } from "@fit-check/engine";
import { describe, expect, it } from "vitest";
import { FALLBACK_WEATHER } from "../today/outfit";
import { answerRecord, bestOpenInformation, DUEL_CONTEXT, duelRequest, newAnswerId } from "./duelSession";

const duel = (a: string[], b: string[], sa = 0.8, sb = 0.8): Duel => ({ key: [a, b].map((l) => [...l].sort().join("+")).sort().join("|"), a: { itemIds: a, score: sa }, b: { itemIds: b, score: sb } });

describe("duelRequest", () => {
  it("asks for a weekday like today, with today's forecast and nothing worn lately", () => {
    const weather = { temp_min_c: 9, temp_max_c: 15, rain_probability: 0.6 };
    const req = duelRequest("2026-12-19", weather);
    expect(DUEL_CONTEXT).toBe("weekday");
    expect(req.context).toEqual(DEFAULT_CONTEXT_RULES.weekday);
    expect(req.weather).toEqual(weather);
    expect(req.today).toBe("2026-12-19");
    expect(req.recent_wears).toEqual([]);
  });

  it("falls back to Today's mild day without a forecast", () => {
    expect(duelRequest("2026-12-19", null).weather).toEqual(FALLBACK_WEATHER);
  });
});

describe("bestOpenInformation", () => {
  const d1 = duel(["t1", "b", "s"], ["t2", "b", "s"]);
  const d2 = duel(["t1", "b", "s"], ["t3", "b", "s"], 0.9, 0.7);
  it("is the most an unanswered duel would teach, and 0 when all are answered", () => {
    const none = duelState([], "2026-12-19");
    expect(bestOpenInformation([d1, d2], [], none)).toBeGreaterThan(0);
    const answered: DuelRecord[] = [d1, d2].map((d, k) => ({ id: `r${k}`, a: d.a, b: d.b, answer: "skip", repeatOf: null, answeredOn: "2026-12-19" }));
    expect(bestOpenInformation([d1, d2], answered, none)).toBe(0);
    expect(bestOpenInformation([d1, d2], answered.slice(0, 1), none)).toBeGreaterThan(0);
  });
});

describe("answerRecord", () => {
  it("records the duel as shown, scores rounded to the column's four places, and keeps the repeat link", () => {
    const next: NextDuel = { duel: duel(["t1", "b", "s"], ["t2", "b", "s"], 0.812345, 0.79999), repeatOf: "r0" };
    expect(answerRecord(next, "a", "id1", "2026-12-19")).toEqual({
      id: "id1",
      a: { itemIds: ["t1", "b", "s"], score: 0.8123 },
      b: { itemIds: ["t2", "b", "s"], score: 0.8 },
      answer: "a",
      repeatOf: "r0",
      answeredOn: "2026-12-19",
    });
  });
});

describe("newAnswerId", () => {
  it("is a version 4 uuid the table accepts", () => {
    expect(newAnswerId(new Uint8Array(16).fill(255))).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
    expect(newAnswerId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newAnswerId()).not.toBe(newAnswerId());
  });
});
