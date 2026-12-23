import type { OccasionType } from "@fit-check/schema";
import { addDays } from "../../data/calendarWindow";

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
  ["date", word("דייט|דייטים|דיט|פגישה ראשונה|שידוך|date|dates")],
  ["interview", word("ראיון|ריאיון|ראיונות|interview|interviews")],
  [
    "event",
    word(
      "חתונה|חתונות|חתונת|אירוע|ארוע|אירועים|בר מצווה|בר מצוה|בת מצווה|בת מצוה|ברית|בריתה|אירוסין|אירוסים|וורט|שבע ברכות|חינה|מסיבה|מסיבת|טקס|wedding|weddings|event|events|party|parties|ceremony|engagement|bar mitzvah|bat mitzvah|brit"
    ),
  ],
  // "ישיבה" is left out: it is a meeting and also a yeshiva.
  ["meeting", word("פגישה|פגישת|פגישות|מצגת|meeting|meetings|presentation|presentations")],
  ["regular", word("עבודה|לימודים|אוניברסיטה|קמפוס|הרצאה|הרצאות|סידורים|יום רגיל|כלום|work|class|classes|university|campus|errands|nothing")],
];

const LATER = word(
  "מחרתיים|(?:שבוע|חודש) הבא|עוד (?:יומיים|שבוע|שבועיים|חודש|חודשיים|כמה ימים|[^ ]+ (?:ימים|שבועות|חודשים))|day after tomorrow|next (?:week|month)|in (?:a week|a month|a few days|[^ ]+ (?:days|weeks|months))"
);
const TOMORROW = word("מחר|עוד יום|tomorrow");
const EVENING = word("ערב|לילה|מוצש|מוצאי שבת|tonight|evening|(?:[5-9]|1[01])(?::\\d\\d)? ?pm");
// "יום" alone is not here: "ביום ה'" and "ביום הולדת" say nothing about today.
const NOW = word("עכשיו|היום|now|today");
const MORNING = word("בוקר|morning");
const NEXT = word("הבא|הבאה|next");

/**
 * A weekday by its Hebrew name or letter. Without "יום" the name needs a ב in front: "דייט שני" is a second date, not a
 * Monday. Only Wednesday to Friday are also read bare, before a part of the day ("שישי בערב").
 * don't touch / ה is not among the prefixes: "היום ב-10:00" would read as "יום ב", Monday.
 */
const weekdayName = (name: string, letter: string, other: string, bare = false) =>
  new RegExp(` (?:[ושבלמכ]{0,3}יום (?:${name}|${letter})|[וש]?ב${name}|${other}${bare ? `|${name}(?= ב?(?:ערב|בוקר|צהריים))` : ""}) `);
const WEEKDAYS: readonly RegExp[] = [
  weekdayName("ראשון", "א", "sunday"),
  weekdayName("שני", "ב", "monday"),
  weekdayName("שלישי", "ג", "tuesday"),
  weekdayName("רביעי", "ד", "wednesday", true),
  weekdayName("חמישי", "ה", "thursday", true),
  weekdayName("שישי", "ו", "friday", true),
  word("שבת|מוצש|saturday|shabbat"),
];

const MONTHS: readonly RegExp[] = [
  "ינואר|january|jan",
  "פברואר|february|feb",
  "מרץ|מרס|march",
  "אפריל|april",
  "מאי|may",
  "יוני|june",
  "יולי|july",
  "אוגוסט|august",
  "ספטמבר|september|sept",
  "אוקטובר|october|oct",
  "נובמבר|november|nov",
  "דצמבר|december|dec",
].map((m) => new RegExp(` (?:(\\d{1,2}) ב?(?:${m})|(?:${m}) (\\d{1,2})) `));

/** The day and month of a written date ("28.12", "28/12/26", "28 בדצמבר", "december 28"), or null. */
function writtenDate(text: string, line: string): { day: number; month: number } | null {
  const digits = /(?:^|[^\d:.])(\d{1,2})[./](\d{1,2})(?:[./]\d{2,4})?(?![\d:])/.exec(text);
  if (digits) {
    const [day, month] = [Number(digits[1]), Number(digits[2])];
    // "10.30" is an hour: there is no 30th month.
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) return { day, month };
  }
  for (const [k, re] of MONTHS.entries()) {
    const m = re.exec(line);
    if (m) return { day: Number(m[1] ?? m[2]), month: k + 1 };
  }
  return null;
}

/**
 * Reads "a date tonight" or "פגישה מחר בבוקר" into when and what, on the device: no AI call, no cost, nothing sent or
 * stored (the text may name a person, and PRD 7.1 keeps names out). What it does not recognise is null, and the user
 * picks it by hand. Pure; never throws.
 *
 * @param text free text, Hebrew or English.
 * @param today the date `YYYY-MM-DD`: a weekday or a date in the text is today, tomorrow or later.
 * @param now the local time `HH:MM`: "in the morning" said after noon is tomorrow's morning.
 */
export function readPlan(text: string, today: string, now: string): ReadPlan {
  // Quote marks inside a word are dropped (בר-מצווה and ב"ה keep their letters); anything else between words is a space.
  // The English possessive goes first ("tomorrow's interview").
  const line = ` ${text.toLowerCase().replace(/['’]s(?![a-z])/g, "").replace(/['’"׳״”]/g, "").replace(/[^a-z0-9:א-ת]+/g, " ").trim()} `;
  return { when: whenOf(line, writtenDate(text, line), today, now), what: WHAT.find(([, re]) => re.test(line))?.[0] ?? null };
}

function whenOf(line: string, written: ReturnType<typeof writtenDate>, today: string, now: string): ReadPlan["when"] {
  const { weekday } = addDays(today, 0);
  if (LATER.test(line)) return "later";
  if (TOMORROW.test(line)) return "tomorrow";
  const isOn = (iso: string) => written !== null && Number(iso.slice(8)) === written.day && Number(iso.slice(5, 7)) === written.month;
  if (written && !isOn(today)) return isOn(addDays(today, 1).iso) ? "tomorrow" : "later";
  const named = WEEKDAYS.findIndex((re) => re.test(line));
  if (named >= 0 && NEXT.test(line)) return "later";
  if (named >= 0 && named !== weekday) return named === (weekday + 1) % 7 ? "tomorrow" : "later";
  const hour = / (?:[בל]\s?)?(\d{1,2}):\d{2} /.exec(line);
  if (EVENING.test(line) || (hour && Number(hour[1]) >= 17)) return "evening";
  if (MORNING.test(line)) return now >= "12:00" ? "tomorrow" : "now";
  if (written || named === weekday || NOW.test(line)) return "now";
  return null;
}
