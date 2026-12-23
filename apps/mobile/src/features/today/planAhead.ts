import { OCCASION_TYPES, type OccasionType } from "@fit-check/schema";
import type { DayContext, PlannedDay } from "../../data/dayContext";
import type { FeedbackHistory } from "../../data/feedback";
import type { PlanWhat, PlanWhen } from "./readPlan";

/*
 * Planning ahead on an ordinary day (DESIGN.md "למה אתה מתכונן"): tonight and tomorrow beside today. Pure: the day, the
 * clock and the records come in as arguments.
 */

/** From this local time Today offers "tonight" and "tomorrow" by itself; before it, only when the user asks. */
export const PLAN_AHEAD_FROM = "12:00";

/** The key of the "tonight" tab. It shares today's date, so it cannot be keyed by date like the others. */
export const EVENING_TAB = "evening";

/**
 * Whether the rest of today and tomorrow can be planned here: an ordinary day, or Shabbat or a holiday that has already
 * ended. A day with candle lighting is not (its evening is Shabbat's or the holiday's, which has its own tab, "שלב
 * 4.1"), nor is a day whose Hebrew calendar is not known for someone who keeps it: tonight could be a holiday's eve.
 */
export function canPlanAhead(day: Pick<DayContext, "dayType" | "candles" | "end" | "chain" | "observes" | "calendar">, clock: string): boolean {
  if (day.candles || day.chain.length > 0 || (day.observes && !day.calendar.known)) return false;
  // Zero-padded `HH:MM` strings compare in time order.
  return day.dayType === "weekday" || (day.end?.day === "today" && clock >= day.end.time);
}

/** The day with tomorrow as a planned day after it, so the existing day tabs plan and record it. */
export function withTomorrow(day: DayContext): DayContext {
  return day.chain.length === 0 && day.tomorrow ? { ...day, chain: [day.tomorrow] } : day;
}

/** One tab of Today. `key` is the date, except tonight's (EVENING_TAB); `planned` is null for today and tonight. */
export type Slot = { key: string; date: string; evening: boolean; planned: PlannedDay | null };

/** The tabs in the order they are planned: today, tonight when it is offered, then each planned day. */
export function slotsOf(day: Pick<DayContext, "date" | "chain">, evening: boolean): Slot[] {
  return [
    { key: day.date, date: day.date, evening: false, planned: null },
    ...(evening ? [{ key: EVENING_TAB, date: day.date, evening: true, planned: null }] : []),
    ...day.chain.map((d) => ({ key: d.date, date: d.date, evening: false, planned: d })),
  ];
}

/**
 * What the device remembers of the plans made on `date`. The database keeps one occasion and one list of wears per
 * date and has no meetings, so which of them are the evening's, and where a meeting is, is kept here. On another device
 * the evening's outfit reads as today's.
 */
export type AheadNotes = {
  date: string;
  /** Wear ids (worn, skipped, disliked) answered on the "tonight" tab. */
  records: string[];
  /** Which part of the day the stored occasion is for; null = the whole day (set in the morning, or by the calendar). */
  occasionFor: "day" | "evening" | null;
  /** The tabs with a meeting (meetingId), today's and later ones. */
  meetings: string[];
};

/** A tab's id in `meetings`: unlike Slot `key` it names the evening's date too, as notes outlive the day. */
export const meetingId = (slot: Pick<Slot, "date" | "evening">) => (slot.evening ? `${slot.date} ${EVENING_TAB}` : slot.date);

/**
 * The stored notes as they stand on `date`: the evening's belong to their own date, a meeting planned yesterday for
 * today stays. Empty for nothing stored or a value that is not notes. Never throws.
 */
export function readAheadNotes(raw: string | null, date: string): AheadNotes {
  const empty: AheadNotes = { date, records: [], occasionFor: null, meetings: [] };
  if (!raw) return empty;
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== "object" || v === null) return empty;
    const meetings = "meetings" in v && Array.isArray(v.meetings) ? v.meetings.filter((id): id is string => typeof id === "string" && id >= date) : [];
    if (!("date" in v) || v.date !== date) return { ...empty, meetings };
    const records = "records" in v && Array.isArray(v.records) ? v.records.filter((id): id is string => typeof id === "string") : [];
    const occasionFor = "occasionFor" in v && (v.occasionFor === "day" || v.occasionFor === "evening") ? v.occasionFor : null;
    return { date, records, occasionFor, meetings };
  } catch {
    return empty;
  }
}

/** Today's records split between the "today" and "tonight" tabs: an outfit logged in the morning is not tonight's. */
export function splitToday(history: FeedbackHistory, eveningRecords: readonly string[]): { day: FeedbackHistory["today"]; evening: FeedbackHistory["today"] } {
  const evening = new Set(eveningRecords);
  return { day: history.today.filter((r) => !evening.has(r.wearId)), evening: history.today.filter((r) => evening.has(r.wearId)) };
}

/** Whether today's stored occasion is for this tab. */
export const occasionIsFor = (notes: AheadNotes, part: "day" | "evening") => notes.occasionFor === null || notes.occasionFor === part;

/** What an answer to "what are you getting ready for?" changes. */
export type PlanAnswer = {
  /** The occasion to store for the date; null clears it; undefined leaves the row as it is. */
  occasion: OccasionType | null | undefined;
  /** Whose occasion the row is from now on (today's date only). */
  occasionFor: AheadNotes["occasionFor"];
};

const isOccasion = (what: PlanWhat): what is OccasionType => OCCASION_TYPES.some((o) => o === what);

/**
 * What to change for an answer. The database holds one occasion per date, so an answer about one part of today never
 * deletes the other part's when it says "nothing special": an ordinary evening after a morning interview keeps the
 * interview on the day's own tab. Naming another occasion does replace it (one row per date).
 *
 * @param stored the occasion stored for today's date now, or null.
 * @param eveningTab false in the morning, with no "tonight" tab: "now" is then the whole day, so an occasion chosen in
 *   the morning is there in the evening too, and clearing it removes the row.
 */
export function answerOf(when: PlanWhen, what: PlanWhat, notes: AheadNotes, stored: OccasionType | null, eveningTab = true): PlanAnswer {
  if (when === "tomorrow") return { occasion: isOccasion(what) ? what : null, occasionFor: notes.occasionFor };
  if (when === "now" && !eveningTab) return { occasion: isOccasion(what) ? what : null, occasionFor: null };
  const part = when === "evening" ? "evening" : "day";
  const other = part === "evening" ? "day" : "evening";
  // The same occasion already stored for the other part is now the whole day's.
  if (isOccasion(what)) return { occasion: what, occasionFor: stored === what && notes.occasionFor !== part ? null : part };
  // Nothing stored: no part is noted, or an occasion the calendar adds later would be hidden from this one.
  if (!stored) return { occasion: undefined, occasionFor: null };
  return notes.occasionFor === part
    ? { occasion: null, occasionFor: null }
    : { occasion: undefined, occasionFor: other };
}
