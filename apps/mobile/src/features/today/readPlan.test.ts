import { describe, expect, it } from "vitest";
import { readPlan } from "./readPlan";

// A Wednesday afternoon.
const read = (text: string, weekday = 3, now = "16:00") => readPlan(text, weekday, now);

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
    expect(read("פגישה בבוקר", 3, "07:00").when).toBe("now");
  });

  it("reads a named day against today", () => {
    expect(read("דייט ביום רביעי").when).toBe("now");
    expect(read("דייט ביום רביעי בערב").when).toBe("evening");
    expect(read("דייט ביום חמישי בערב").when).toBe("tomorrow");
    expect(read("דייט ביום שני").when).toBe("later");
    expect(read("חתונה ביום ראשון", 6).when).toBe("tomorrow");
    expect(read("אירוע בשבת").when).toBe("later");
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
