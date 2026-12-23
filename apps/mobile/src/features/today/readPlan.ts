import type { OccasionType } from "@fit-check/schema";

/** When the look is for. `later` is a day the screen cannot plan yet (further than tomorrow). */
export type PlanWhen = "now" | "evening" | "tomorrow";
/** What it is for. `meeting` is an ordinary day by MEETING_RULES; `regular` is nothing special. */
export type PlanWhat = "regular" | "meeting" | OccasionType;

export type ReadPlan = { when: PlanWhen | "later" | null; what: PlanWhat | null };

// don't touch / matched as whole words between spaces, never with \b: JavaScript's \b knows only Latin letters, so it
// finds no edge around a Hebrew word. Up to three of the prefix letters may stand before a Hebrew word ("ולדייט").
const word = (words: string) => new RegExp(` (?:[ושהבלמכ]{0,3}(?:${words})) `);

/** First match wins: "ראיון עבודה" is an interview, not work; "פגישת עבודה" is a meeting. */
const WHAT: readonly (readonly [PlanWhat, RegExp])[] = [
  ["date", word("דייט|דייטים|דיט|פגישה ראשונה|שידוך|date")],
  ["interview", word("ראיון|ריאיון|interview")],
  [
    "event",
    word(
      "חתונה|חתונות|חתונת|אירוע|ארוע|אירועים|בר מצווה|בר מצוה|בת מצווה|בת מצוה|ברית|בריתה|אירוסין|אירוסים|וורט|שבע ברכות|חינה|מסיבה|מסיבת|טקס|wedding|event|party|ceremony|engagement|bar mitzvah|bat mitzvah|brit"
    ),
  ],
  // "ישיבה" is left out: it is a meeting and also a yeshiva.
  ["meeting", word("פגישה|פגישת|פגישות|מצגת|meeting|presentation")],
  ["regular", word("עבודה|לימודים|אוניברסיטה|קמפוס|הרצאה|הרצאות|סידורים|יום רגיל|כלום|work|class|classes|university|campus|errands|nothing")],
];

const LATER = word("מחרתיים|שבוע הבא|day after tomorrow|next week");
const TOMORROW = word("מחר|tomorrow");
const EVENING = word("ערב|לילה|tonight|evening");
const NOW = word("עכשיו|יום|now|today");
const MORNING = word("בוקר|morning");
const WEEKDAYS: readonly RegExp[] = [
  word("יום ראשון|sunday"),
  word("יום שני|monday"),
  word("יום שלישי|tuesday"),
  word("יום רביעי|wednesday"),
  word("יום חמישי|thursday"),
  word("יום שישי|friday"),
  word("שבת|saturday|shabbat"),
];

/**
 * Reads "a date tonight" or "פגישה מחר בבוקר" into when and what, on the device: no AI call, no cost, nothing sent or
 * stored (the text may name a person, and PRD 7.1 keeps names out). What it does not recognise is null, and the user
 * picks it by hand. Pure; never throws.
 *
 * @param text free text, Hebrew or English.
 * @param weekday today, 0 = Sunday ... 6 = Saturday: a day named by its name is today, tomorrow or later.
 * @param now the local time `HH:MM`: "in the morning" said after noon is tomorrow's morning.
 */
export function readPlan(text: string, weekday: number, now: string): ReadPlan {
  // Quote marks inside a word are dropped (בר-מצווה and ב"ה keep their letters); anything else between words is a space.
  const line = ` ${text.toLowerCase().replace(/['"׳״]/g, "").replace(/[^a-z0-9:א-ת]+/g, " ").trim()} `;
  return { when: whenOf(line, weekday, now), what: WHAT.find(([, re]) => re.test(line))?.[0] ?? null };
}

function whenOf(line: string, weekday: number, now: string): ReadPlan["when"] {
  if (LATER.test(line)) return "later";
  if (TOMORROW.test(line)) return "tomorrow";
  const named = WEEKDAYS.findIndex((re) => re.test(line));
  if (named >= 0 && named !== weekday) return named === (weekday + 1) % 7 ? "tomorrow" : "later";
  const hour = / (?:[בל]\s?)?(\d{1,2}):\d{2} /.exec(line);
  if (EVENING.test(line) || (hour && Number(hour[1]) >= 17)) return "evening";
  if (MORNING.test(line)) return now >= "12:00" ? "tomorrow" : "now";
  if (named === weekday || NOW.test(line)) return "now";
  return null;
}
