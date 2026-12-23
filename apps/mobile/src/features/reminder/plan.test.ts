import { describe, expect, it } from "vitest";
import tishrei from "../../data/__fixtures__/window-tishrei-5787.json";
import type { HebcalItem } from "../../data/shabbatTimes";
import { DEFAULT_TIME, parseBasis, parseReminder, planReminders, planStands, REMINDER_DAYS, storedBasis } from "./plan";

const calendar = { items: tishrei.items as HebcalItem[], end: "2026-10-31" };
const pad = (n: number) => String(n).padStart(2, "0");
/** The reminder's day in the zone the test runs in, as the planner names it. */
const dayOf = (at: Date) => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
const plan = (over: Partial<Parameters<typeof planReminders>[0]> = {}) =>
  planReminders({ now: new Date(2026, 8, 6, 12, 0), time: "07:00", observes: true, calendar, ...over });

describe("planReminders for a user who keeps Shabbat", () => {
  const days = new Map(plan().map((r) => [dayOf(r.at), r]));

  it("never rings on Shabbat or a holiday", () => {
    for (const quiet of ["2026-09-12", "2026-09-13", "2026-09-19", "2026-09-21", "2026-09-26", "2026-10-03"]) expect(days.has(quiet)).toBe(false);
  });
  it("rings three hours before candle lighting on a Friday, at the true moment", () => {
    const friday = days.get("2026-09-18");
    expect(friday).toMatchObject({ kind: "shabbat", candles: "18:23" });
    expect(friday?.at.toISOString()).toBe("2026-09-18T12:23:00.000Z");
  });
  it("does the same on a holiday eve in the middle of the week", () => {
    expect(days.get("2026-09-20")).toMatchObject({ kind: "holiday", candles: "18:20" });
  });
  it("rings at the chosen hour on ordinary days and in the middle days of Sukkot", () => {
    for (const day of ["2026-09-07", "2026-09-28"]) {
      expect(days.get(day)).toMatchObject({ kind: "morning", candles: null });
      expect(days.get(day)?.at.getHours()).toBe(7);
    }
  });
  it("starts with the next one that has not passed", () => {
    expect(dayOf(plan()[0]!.at)).toBe("2026-09-07");
    expect(dayOf(plan({ now: new Date(2026, 8, 6, 6, 59) })[0]!.at)).toBe("2026-09-06");
  });
  it("stops where the calendar ends", () => {
    const last = plan({ calendar: { ...calendar, end: "2026-09-10" } }).at(-1)!;
    expect(dayOf(last.at)).toBe("2026-09-10");
  });
  it("plans nothing without a calendar", () => {
    expect(plan({ calendar: null })).toEqual([]);
  });
});

describe("planReminders for a user who does not", () => {
  it("rings every day at the chosen hour, with no calendar", () => {
    const all = plan({ observes: false, calendar: null, time: "08:30" });
    // Today's hour has passed.
    expect(all).toHaveLength(REMINDER_DAYS - 1);
    expect(all.every((r) => r.kind === "morning" && r.at.getHours() === 8 && r.at.getMinutes() === 30)).toBe(true);
  });
  it("stays under the 64 pending notifications iOS keeps", () => expect(REMINDER_DAYS).toBeLessThanOrEqual(64));
});

describe("planStands, when the calendar cannot be read", () => {
  const made = { time: "07:00", tz: "Asia/Jerusalem" } as const;
  it("keeps a plan made for the same hour and zone", () => expect(planStands(parseBasis(storedBasis(made)), made)).toBe(true));
  it("drops it for another hour", () => expect(planStands(made, { ...made, time: "08:00" })).toBe(false));
  it("drops it abroad, where Yom Tov has a second day", () => expect(planStands(made, { ...made, tz: "America/New_York" })).toBe(false));
  it.each([null, "", "07:00", "07:15|Asia/Jerusalem"])("%j is no plan", (raw) => expect(planStands(parseBasis(raw), made)).toBe(false));
});

describe("parseReminder", () => {
  it.each([null, "", "off", "07:15", "7:00"])("%j is off", (raw) => expect(parseReminder(raw)).toBeNull());
  it("reads a stored hour", () => expect(parseReminder(DEFAULT_TIME)).toBe(DEFAULT_TIME));
});
