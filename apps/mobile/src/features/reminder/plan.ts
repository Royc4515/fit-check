import { shabbatTimes, type HebcalItem } from "../../data/shabbatTimes";

/**
 * When the daily reminder rings (PRD 4.3, REDESIGN_PLAN 4.4): every day at the chosen hour; on the eve of Shabbat or a
 * holiday three hours before candle lighting instead; never on Shabbat or a holiday. Pure: the clock, the setting and
 * the calendar come in as data.
 */

/** How long before candle lighting the eve's reminder comes (PRD 4.3). */
export const EVE_HOURS_BEFORE = 3;

/**
 * How many days ahead are handed to the phone. Renewed on every open, so it only bounds how long the reminder goes on
 * for somebody who stopped opening the app. iOS keeps at most 64 pending notifications per app.
 */
export const REMINDER_DAYS = 30;

/** The hours offered in the profile, `HH:MM`. */
export const REMINDER_TIMES = ["06:00", "06:30", "07:00", "07:30", "08:00", "08:30", "09:00", "10:00"] as const;
export type ReminderTime = (typeof REMINDER_TIMES)[number];
/** The hour chosen for a user who only turned the reminder on. */
export const DEFAULT_TIME: ReminderTime = "07:00";

export type Reminder = {
  at: Date;
  kind: "morning" | "shabbat" | "holiday";
  /** Candle lighting that day, `HH:MM` as the calendar gives it; null on an ordinary morning. */
  candles: string | null;
};

/** The stored setting to a time, or null for off. Anything unreadable is off: a reminder nobody asked for is worse than none. */
export function parseReminder(raw: string | null): ReminderTime | null {
  return REMINDER_TIMES.find((time) => time === raw) ?? null;
}

/** What the plan now on the phone was made with, for a user who keeps Shabbat: the hour and the place's time zone. */
export type PlanBasis = { time: ReminderTime; tz: string };

/** The stored basis, or null when there is none or it cannot be read. */
export function parseBasis(raw: string | null): PlanBasis | null {
  const [stored, tz] = (raw ?? "").split("|");
  const time = parseReminder(stored ?? null);
  return time && tz ? { time, tz } : null;
}

/** The basis as `parseBasis` reads it. */
export const storedBasis = (basis: PlanBasis): string => `${basis.time}|${basis.tz}`;

/**
 * Whether the plan already on the phone stands when the calendar cannot be read now: it does if it was made for the same
 * hour and zone. Another zone may keep other holidays (a second day of Yom Tov abroad), so that plan must go.
 */
export function planStands(made: PlanBasis | null, wanted: PlanBasis): boolean {
  return made !== null && made.time === wanted.time && made.tz === wanted.tz;
}

const two = (n: number) => String(n).padStart(2, "0");

/**
 * The reminders from `now` on, in order.
 *
 * @param args.now The current moment; days and the chosen hour are read in the phone's own time zone.
 * @param args.time The chosen hour.
 * @param args.observes The "keeps Shabbat and holidays" switch. Off: every day at the chosen hour, no calendar needed.
 * @param args.calendar Hebcal's events and the last date they cover, or null when they are not known.
 * @returns [] when the user keeps Shabbat and the calendar is not known.
 */
export function planReminders(args: {
  now: Date;
  time: ReminderTime;
  observes: boolean;
  calendar: { items: readonly HebcalItem[]; end: string } | null;
}): Reminder[] {
  const { now, time, observes, calendar } = args;
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const out: Reminder[] = [];
  for (let i = 0; i < REMINDER_DAYS; i++) {
    // The Date constructor carries days over month ends and keeps the wall-clock hour across a clock change.
    const morning = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hour, minute);
    if (!observes) {
      out.push({ at: morning, kind: "morning", candles: null });
      continue;
    }
    const iso = `${morning.getFullYear()}-${two(morning.getMonth() + 1)}-${two(morning.getDate())}`;
    // don't touch / a day the calendar does not cover may be a holiday, and a phone that rings on Yom Tov is the one
    // mistake this feature must not make: stop at the last known day instead of guessing.
    if (!calendar || iso > calendar.end) break;
    const day = shabbatTimes(calendar.items, iso);
    // Checked before the candles: the first day of Rosh Hashana has candle lighting of its own, for the second.
    if (morning.getDay() === 6 || day.yomtov) continue;
    const lighting = calendar.items.find((item) => item.category === "candles" && item.date.startsWith(iso));
    // The event carries its UTC offset, so this is the true moment also when the phone is set to another zone.
    const lit = lighting ? Date.parse(lighting.date) : Number.NaN;
    if (day.candles && !Number.isNaN(lit)) {
      out.push({ at: new Date(lit - EVE_HOURS_BEFORE * 60 * 60 * 1000), kind: day.candles.kind === "shabbat" ? "shabbat" : "holiday", candles: day.candles.time });
    } else {
      out.push({ at: morning, kind: "morning", candles: null });
    }
  }
  return out.filter((r) => r.at.getTime() > now.getTime());
}
