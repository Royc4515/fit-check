import { NO_ADJUSTMENT } from "@fit-check/engine";
import { ItemSchema, type Item } from "@fit-check/schema";
import { describe, expect, it } from "vitest";
import wardrobeJson from "../../../../../packages/engine/__fixtures__/wardrobe.json";
import type { DayContext, PlannedDay } from "../../data/dayContext";
import type { FeedbackHistory, TodayRecord } from "../../data/feedback";
import { dayTabKeys, plannedKeys } from "./dayInForce";
import { contextTypeOf, type DayInput } from "./outfit";
import { answerOf, canPlanAhead, meetingId, occasionIsFor, readAheadNotes, slotsOf, splitToday, type AheadNotes } from "./planAhead";
import { planDays, type DayPlan } from "./plans";

type DayNow = Parameters<typeof canPlanAhead>[0];
const known = { known: true, pending: false, startedAt: 0 } as DayContext["calendar"];
const weekday: DayNow = { dayType: "weekday", candles: null, end: null, chain: [], observes: true, calendar: known };
const planned = (date: string, kind: PlannedDay["kind"]): PlannedDay => ({
  date,
  kind,
  holiday: null,
  weekday: 0,
  dayType: kind === "weekday" ? "weekday" : "shabbat",
  yomKippur: false,
  festive: false,
  weather: null,
});

describe("canPlanAhead", () => {
  it("an ordinary day, at any hour", () => {
    expect(canPlanAhead(weekday, "08:00")).toBe(true);
    expect(canPlanAhead(weekday, "20:00")).toBe(true);
  });

  it("never before Shabbat comes in, nor during it; yes once it is out", () => {
    expect(canPlanAhead({ ...weekday, candles: { kind: "shabbat", time: "16:20" }, chain: [planned("2026-12-26", "shabbat")] }, "13:00")).toBe(false);
    const saturday: DayNow = { ...weekday, dayType: "shabbat", end: { kind: "shabbat", time: "17:20", day: "today" } };
    expect(canPlanAhead(saturday, "13:00")).toBe(false);
    expect(canPlanAhead(saturday, "17:19")).toBe(false);
    expect(canPlanAhead(saturday, "17:20")).toBe(true);
    // The first day of a two-day holiday does not end today.
    expect(canPlanAhead({ ...saturday, dayType: "holiday", end: null }, "22:00")).toBe(false);
  });

  it("not while the Hebrew calendar is unknown, for someone who keeps it", () => {
    const unknown = { ...known, known: false };
    expect(canPlanAhead({ ...weekday, calendar: unknown }, "20:00")).toBe(false);
    expect(canPlanAhead({ ...weekday, calendar: unknown, observes: false }, "20:00")).toBe(true);
  });
});

describe("the tabs", () => {
  const chain = [planned("2026-12-24", "weekday")];
  it("today, tonight and tomorrow, the same list as the plans", () => {
    const slots = slotsOf({ date: "2026-12-23", chain }, true);
    expect(slots.map((s) => s.key)).toEqual(["2026-12-23", "evening", "2026-12-24"]);
    expect(slots.map((s) => s.date)).toEqual(["2026-12-23", "2026-12-23", "2026-12-24"]);
    expect(dayTabKeys({ date: "2026-12-23", chain, eveningTab: true })).toEqual([
      { key: "2026-12-23", labelKey: "today.tabs.today" },
      { key: "evening", labelKey: "today.tabs.evening" },
      { key: "2026-12-24", labelKey: "today.tabs.tomorrow" },
    ]);
    expect(plannedKeys("weekday").wear).toBe("today.wearTomorrow");
  });
  it("only today when nothing is offered", () => {
    expect(slotsOf({ date: "2026-12-23", chain: [] }, false)).toHaveLength(1);
    expect(dayTabKeys({ date: "2026-12-23", chain: [] })).toEqual([]);
  });
});

describe("the evening's notes", () => {
  it("keep a meeting planned yesterday for today, and drop yesterday's", () => {
    const stored = JSON.stringify({ date: "2026-12-23", records: [], occasionFor: null, meetings: ["2026-12-23", "2026-12-23 evening", "2026-12-24"] });
    expect(readAheadNotes(stored, "2026-12-23").meetings).toHaveLength(3);
    expect(readAheadNotes(stored, "2026-12-24").meetings).toEqual(["2026-12-24"]);
    expect(meetingId({ date: "2026-12-23", evening: true })).toBe("2026-12-23 evening");
  });

  it("are kept for their own date only, and a broken value is no notes", () => {
    const stored = JSON.stringify({ date: "2026-12-23", records: ["w1", 3], occasionFor: "evening" });
    expect(readAheadNotes(stored, "2026-12-23")).toEqual({ date: "2026-12-23", records: ["w1"], occasionFor: "evening", meetings: [] });
    const none = { date: "2026-12-24", records: [], occasionFor: null, meetings: [] };
    expect(readAheadNotes(stored, "2026-12-24")).toEqual(none);
    for (const raw of [null, "", "{", "null", "[]", "7"]) expect(readAheadNotes(raw, "2026-12-24")).toEqual(none);
  });
});

describe("answerOf", () => {
  const notes = (occasionFor: AheadNotes["occasionFor"]): AheadNotes => ({ date: "2026-12-23", records: [], occasionFor, meetings: [] });
  it("a date tonight is stored, for the evening only", () => {
    const a = answerOf("evening", "date", notes(null), null);
    expect(a).toEqual({ occasion: "date", occasionFor: "evening" });
    const after = notes(a.occasionFor);
    expect(occasionIsFor(after, "evening")).toBe(true);
    expect(occasionIsFor(after, "day")).toBe(false);
  });
  it("a meeting is no occasion: it is noted on the device, and takes an earlier occasion's place", () => {
    expect(answerOf("tomorrow", "meeting", notes(null), null)).toEqual({ occasion: null, occasionFor: null });
  });
  it("an ordinary evening keeps the morning's interview on its own tab", () => {
    expect(answerOf("evening", "regular", notes(null), "interview")).toEqual({ occasion: undefined, occasionFor: "day" });
    expect(answerOf("now", "regular", notes("evening"), "date")).toEqual({ occasion: undefined, occasionFor: "evening" });
  });
  it("an ordinary evening clears the evening's own occasion", () => {
    expect(answerOf("evening", "regular", notes("evening"), "date").occasion).toBeNull();
  });
  it("with nothing stored notes nothing, so an occasion the calendar adds later still shows", () => {
    expect(answerOf("evening", "regular", notes(null), null)).toEqual({ occasion: undefined, occasionFor: null });
  });
  it("the same occasion for the other part becomes the whole day's", () => {
    expect(answerOf("evening", "event", notes("day"), "event").occasionFor).toBeNull();
  });
  it("cancelling a whole-day occasion on one tab leaves it on the other", () => {
    expect(answerOf("evening", "regular", notes(null), "interview")).toEqual({ occasion: undefined, occasionFor: "day" });
    expect(answerOf("now", "regular", notes(null), "interview")).toEqual({ occasion: undefined, occasionFor: "evening" });
  });
  it("in the morning, with no tonight tab, an answer is the whole day's", () => {
    expect(answerOf("now", "event", notes(null), null, false)).toEqual({ occasion: "event", occasionFor: null });
    expect(answerOf("now", "regular", notes(null), "event", false)).toEqual({ occasion: null, occasionFor: null });
    expect(answerOf("evening", "date", notes(null), null, false)).toEqual({ occasion: "date", occasionFor: "evening" });
  });
  it("tomorrow's answer leaves today's notes alone", () => {
    expect(answerOf("tomorrow", "interview", notes("evening"), "date")).toEqual({ occasion: "interview", occasionFor: "evening" });
  });
});

describe("planning tonight and tomorrow", () => {
  const wardrobe: Item[] = (wardrobeJson as unknown[]).map((row) => ItemSchema.parse(row));
  const weather = { temp_min_c: 14, temp_max_c: 22, rain_probability: 0 };
  const today: DayInput = { date: "2026-12-23", weather, dayType: "weekday" };
  const tonight: DayInput = { ...today, evening: true, occasion: "date" };
  const tomorrow: DayInput = { ...today, date: "2026-12-24" };
  const EMPTY: FeedbackHistory = { recent: [], today: [], ahead: [], samples: [] };
  const plan = (history: FeedbackHistory, eveningRecords: string[] = []) =>
    planDays({ items: wardrobe, pairWeights: new Map(), days: [today, tonight, tomorrow], history, eveningRecords, adjustments: [NO_ADJUSTMENT, NO_ADJUSTMENT, NO_ADJUSTMENT] });
  const ids = (p: DayPlan) => (p.plan.kind === "empty" ? [] : p.plan.outfit.items.map((i) => i.id));
  const worn = (wearId: string, itemIds: string[], date = today.date): TodayRecord => ({ wearId, outfitId: `o-${wearId}`, feedback: "worn", itemIds, date });

  it("three different looks, tonight by the date's rules", () => {
    const plans = plan(EMPTY);
    expect(plans.map((p) => p.plan.kind)).toEqual(["suggestion", "suggestion", "suggestion"]);
    expect(new Set(plans.map((p) => ids(p).slice().sort().join())).size).toBe(3);
    const type = (p: DayPlan) => (p.plan.kind === "suggestion" ? p.plan.req.context.type : null);
    expect(plans.map(type)).toEqual(["weekday", "date", "weekday"]);
  });

  it("an outfit worn this morning still leaves tonight open, and the other way round", () => {
    const look = ids(plan(EMPTY)[0]!);
    const history: FeedbackHistory = { ...EMPTY, recent: [{ date: today.date, item_ids: look, context_key: null }], today: [worn("m", look)] };
    expect(plan(history).map((p) => p.plan.kind)).toEqual(["worn", "suggestion", "suggestion"]);
    expect(plan(history, ["m"]).map((p) => p.plan.kind)).toEqual(["suggestion", "worn", "suggestion"]);
    // The recorded look counts once for tomorrow.
    expect(plan(history)[2]!.history.recent.filter((r) => r.item_ids.join() === look.join())).toHaveLength(1);
    expect(splitToday(history, ["m"]).evening).toHaveLength(1);
  });

  it("a meeting asks for a shirt or a polo, no shorts, and is recorded as a weekday", () => {
    const day: DayInput = { ...tomorrow, meeting: true };
    const [p] = planDays({ items: wardrobe, pairWeights: new Map(), days: [day], history: EMPTY, adjustments: [NO_ADJUSTMENT] });
    const byId = new Map(wardrobe.map((i) => [i.id, i.tags]));
    const looks = p!.base.kind === "suggestion" ? p!.base.candidates : [];
    expect(looks.length).toBeGreaterThan(0);
    for (const l of looks) for (const i of l.items) if (i.slot === "top") expect(["button_down", "polo"]).toContain(byId.get(i.id)!.subcategory);
    expect(contextTypeOf(day)).toBe("weekday");
    expect(contextTypeOf({ ...day, occasion: "date" })).toBe("date");
  });

  it("logging tonight's outfit leaves today's suggestion as it was", () => {
    const [day, evening] = plan(EMPTY);
    const look = ids(evening!);
    const history: FeedbackHistory = { ...EMPTY, recent: [{ date: today.date, item_ids: look, context_key: null }], today: [worn("e", look)] };
    expect(ids(plan(history, ["e"])[0]!)).toEqual(ids(day!));
  });

  it("an outfit logged for an ordinary tomorrow keeps nothing back from today", () => {
    const look = ids(plan(EMPTY)[2]!);
    const plans = plan({ ...EMPTY, ahead: [worn("t", look, tomorrow.date)] });
    expect(plans[2]!.plan.kind).toBe("worn");
    expect(plans[0]!.pool).toBe(wardrobe);
  });
});
