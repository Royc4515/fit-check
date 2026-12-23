import { describe, expect, it } from "vitest";
import { readPlan } from "./readPlan";

const WEDNESDAY = "2026-12-23";
const read = (text: string, today = WEDNESDAY, now = "16:00") => readPlan(text, today, now);

describe("readPlan", () => {
  it.each([
    ["יש לי דייט הערב", "evening", "date"],
    ["דייט בערב במסעדה", "evening", "date"],
    ["ולדייט ב-20:30", "evening", "date"],
    ["פגישה מחר בבוקר", "tomorrow", "meeting"],
    ["פגישת עבודה מחר", "tomorrow", "meeting"],
    ["ראיון עבודה מחר", "tomorrow", "interview"],
    ["חתונה של חבר הערב", "evening", "event"],
    ["בר-מצווה מחר בערב", "tomorrow", "event"],
    ["היום בערב יש לי אירוע", "evening", "event"],
    ["עכשיו לאוניברסיטה", "now", "regular"],
    ["date tonight", "evening", "date"],
    ["Job interview tomorrow!", "tomorrow", "interview"],
    ["meeting at 9:00 in the morning", "tomorrow", "meeting"],
  ])("%s", (text, when, what) => expect(read(text)).toEqual({ when, what }));

  it("takes a morning said in the morning as today", () => {
    expect(read("פגישה בבוקר", WEDNESDAY, "07:00").when).toBe("now");
  });

  it("reads a named day against today", () => {
    expect(read("דייט ביום רביעי").when).toBe("now");
    expect(read("דייט ביום רביעי בערב").when).toBe("evening");
    expect(read("דייט ביום חמישי בערב").when).toBe("tomorrow");
    expect(read("דייט ביום שני").when).toBe("later");
    expect(read("חתונה ביום ראשון", "2026-12-26").when).toBe("tomorrow");
    expect(read("אירוע בשבת").when).toBe("later");
  });

  // Found by the independent check of this change: each of these was read as another day, or as nothing.
  it.each([
    ["דייט בחמישי בערב", "tomorrow", "date"],
    ["דייט חמישי בערב", "tomorrow", "date"],
    ["ראיון ביום ה' ב-10:00", "tomorrow", "interview"],
    ["פגישה ביום ב'", "later", "meeting"],
    ["היום ב-10:00 פגישה", "now", "meeting"],
    ["דייט ביום ד' ב-20:00", "evening", "date"],
    ["ראיון ביום רביעי הבא", "later", "interview"],
    ["next Wednesday interview", "later", "interview"],
    ["next friday party", "later", "event"],
    ["tomorrow's interview", "tomorrow", "interview"],
    ["tonight’s date", "evening", "date"],
    ["חתונה בעוד שבוע", "later", "event"],
    ["פגישה בעוד יומיים", "later", "meeting"],
    ["פגישה עוד 3 ימים", "later", "meeting"],
    ["meeting in two days", "later", "meeting"],
    ["פגישה ב-28.12", "later", "meeting"],
    ["פגישה ב-24/12", "tomorrow", "meeting"],
    ["פגישה ב-23.12", "now", "meeting"],
    ["חתונה ב-28 בדצמבר", "later", "event"],
    ["interview on december 24", "tomorrow", "interview"],
    ["פגישה ב-10.30", null, "meeting"],
    ['דייט במוצ"ש', "later", "date"],
    ["date at 7pm", "evening", "date"],
    ["meeting at 3pm", null, "meeting"],
    ["meetings tomorrow", "tomorrow", "meeting"],
    ["interviews tomorrow", "tomorrow", "interview"],
    ["דייט שני", null, "date"],
    // The second check: cities, durations, ordinals and weekends.
    ["חתונה בראשון לציון הערב", "evening", "event"],
    ["פגישה בראשון לציון", null, "meeting"],
    ["פגישה של 1.5 שעות הערב", "evening", "meeting"],
    ["פגישה 9.10", null, "meeting"],
    ["פגישה ביום ה-28 לחודש", "later", "meeting"],
    ["פגישה ביום ה-24", "tomorrow", "meeting"],
    ["פגישה ביום ה' 10:00", "tomorrow", "meeting"],
    ["חתונה ב-5 לחודש", "later", "event"],
    ["יש לי עוד יום עבודה", null, "regular"],
    ["פגישה בעוד יום", "tomorrow", "meeting"],
    ["interview on december 28th", "later", "interview"],
    ["dec 24th interview", "tomorrow", "interview"],
    ["meeting on the 28th", "later", "meeting"],
    ["חתונה ב-28 לדצמבר", "later", "event"],
    ["חתונה 15.6", "later", "event"],
    ["party this weekend", "later", "event"],
    ["חתונה בסוף השבוע", "later", "event"],
    ["date wednesday night", "evening", "date"],
    ["יום הולדת לאמא", null, null],
  ])("%s", (text, when, what) => expect(read(text)).toEqual({ when, what }));

  it("reads the end of Shabbat on Shabbat as this evening", () => {
    expect(read('דייט במוצ"ש', "2026-12-26").when).toBe("evening");
  });

  it("does not take the day after tomorrow for tomorrow", () => {
    expect(read("ראיון מחרתיים")).toEqual({ when: "later", what: "interview" });
    expect(read("wedding the day after tomorrow").when).toBe("later");
  });

  it("does not find words inside other words, and says nothing when it does not know", () => {
    expect(read("update")).toEqual({ when: null, what: null });
    expect(read("ישיבה")).toEqual({ when: null, what: null });
    expect(read("")).toEqual({ when: null, what: null });
    expect(read("!!! ???")).toEqual({ when: null, what: null });
  });
});
