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
// "בעוד יום" and not "עוד יום": "עוד יום עבודה" is one more day of work.
const TOMORROW = word("מחר|tomorrow|(?<= [ושה]?ב)עוד יום");
const WEEKEND = word("סוף ה?שבוע|סופש|weekend");
const EVENING = word("ערב|לילה|מוצש|מוצאי שבת|tonight|night|evening|(?:[5-9]|1[01])(?::\\d\\d)? ?pm");
// "יום" alone is not here: "ביום ה'" and "ביום הולדת" say nothing about today.
const NOW = word("עכשיו|היום|now|today");
const MORNING = word("בוקר|morning");
const NEXT = word("הבא|הבאה|next");

/**
 * A weekday by its Hebrew name or letter. Without "יום" the name needs a ב in front: "דייט שני" is a second date, not a
 * Monday. Only Wednesday to Friday are also read bare, before a part of the day ("שישי בערב").
 * don't touch / ה is not among the prefixes: "היום ב-10:00" would read as "יום ב", Monday. And a letter before a number
 * is not a weekday: "ביום ה-28 לחודש" is the 28th, not a Thursday.
 */
const weekdayName = (name: string, letter: string, other: string, bare = false) =>
  new RegExp(` (?:[ושבלמכ]{0,3}יום (?:${name}|${letter}(?! \\d{1,2} ))|[וש]?ב${name}|${other}${bare ? `|${name}(?= ב?(?:ערב|בוקר|צהריים))` : ""}) `);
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
].map((m) => new RegExp(` (?:[בלה]?(\\d{1,2})(?:st|nd|rd|th)? (?:of )?[בל]?(?:${m})|(?:${m}) (?:the )?(\\d{1,2})(?:st|nd|rd|th)?) `));
/** A day with no month: "ב-28 לחודש", "ביום ה-28", "on the 28th". */
const MONTH_DAY = / (?:[בלה]?(\d{1,2}) [בל]חודש|[בל]?יום ה ?(\d{1,2})|the (\d{1,2})(?:st|nd|rd|th)) /;
/** How near a "9.10" must be to be a date: further away it is more likely an hour. */
const NEAR_DAYS = 60;

/** The day and month of a written date ("28.12", "28/12/26", "28 בדצמבר", "december 28th", "28 לחודש"), or null. */
function writtenDate(text: string, line: string, today: string): { day: number; month: number } | null {
  const digits = /(?:^|[^\d:.])(\d{1,2})([./])(\d{1,2})([./]\d{2,4})?(?![\d:])(?!\s*(?:שע|hour|hr))/.exec(text);
  if (digits) {
    const [day, month] = [Number(digits[1]), Number(digits[3])];
    const near = Array.from({ length: NEAR_DAYS }, (_, i) => addDays(today, i).iso).some((iso) => Number(iso.slice(8)) === day && Number(iso.slice(5, 7)) === month);
    // "9.10" in December is ten past nine, not a day in October.
    const hourLike = digits[2] === "." && !digits[4] && day <= 23 && digits[3]?.length === 2 && !near;
    // "10.30" is an hour: there is no 30th month.
    if (!hourLike && day >= 1 && day <= 31 && month >= 1 && month <= 12) return { day, month };
  }
  for (const [k, re] of MONTHS.entries()) {
    const m = re.exec(line);
    if (m) return { day: Number(m[1] ?? m[2]), month: k + 1 };
  }
  const alone = MONTH_DAY.exec(line);
  if (alone) {
    const day = Number(alone[1] ?? alone[2] ?? alone[3]);
    const [thisMonth, thisDay] = [Number(today.slice(5, 7)), Number(today.slice(8))];
    // A day already past is next month's.
    return { day, month: day >= thisDay ? thisMonth : (thisMonth % 12) + 1 };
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
  const line = ` ${text.toLowerCase().replace(/['’]s(?![a-z])/g, "").replace(/['’"׳״”]/g, "").replace(/[^a-z0-9:א-ת]+/g, " ").trim()} `
    // The city, not the first day of the week.
    .replace(/ [א-ת]{0,3}ראשון לציון(?= )/g, "");
  return { when: whenOf(line, writtenDate(text, line, today), today, now), what: WHAT.find(([, re]) => re.test(line))?.[0] ?? null };
}

function whenOf(line: string, written: ReturnType<typeof writtenDate>, today: string, now: string): ReadPlan["when"] {
  const { weekday } = addDays(today, 0);
  if (LATER.test(line)) return "later";
  if (TOMORROW.test(line)) return "tomorrow";
  const isOn = (iso: string) => written !== null && Number(iso.slice(8)) === written.day && Number(iso.slice(5, 7)) === written.month;
  if (written && !isOn(today)) return isOn(addDays(today, 1).iso) ? "tomorrow" : "later";
  // On Friday and Saturday "the weekend" may be this one or the next: the user picks.
  if (WEEKEND.test(line)) return weekday === 4 ? "tomorrow" : weekday >= 5 ? null : "later";
  const named = WEEKDAYS.findIndex((re) => re.test(line));
  if (named >= 0 && NEXT.test(line)) return "later";
  if (named >= 0 && named !== weekday) return named === (weekday + 1) % 7 ? "tomorrow" : "later";
  const hour = / (?:[בל]\s?)?(\d{1,2}):\d{2} /.exec(line);
  if (EVENING.test(line) || (hour && Number(hour[1]) >= 17)) return "evening";
  if (MORNING.test(line)) return now >= "12:00" ? "tomorrow" : "now";
  if (written || named === weekday || NOW.test(line)) return "now";
  return null;
}
