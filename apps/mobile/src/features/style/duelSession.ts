import {
  DEFAULT_CONTEXT_RULES,
  duelInformation,
  duelKey,
  type Duel,
  type DuelAnswer,
  type DuelRecord,
  type DuelState,
  type NextDuel,
} from "@fit-check/engine";
import { StylingRequestSchema, type ContextType, type StylingRequest, type Weather } from "@fit-check/schema";
import { FALLBACK_WEATHER } from "../today/outfit";

/**
 * The occasion every duel of the first slice is asked for. One occasion keeps the answers comparable; which occasions
 * really change his taste is an open question of docs/PERSONAL_STYLE.md section 6, asked later.
 */
export const DUEL_CONTEXT: ContextType = "weekday";

/**
 * The request the day's duels are built from: today's date and forecast under the weekday rules, so every look the
 * owner is asked about is one Today could offer on a weekday like this one. No forecast: the same mild fallback Today
 * uses, and the card then says so.
 */
export function duelRequest(date: string, weather: Weather | null): StylingRequest {
  return StylingRequestSchema.parse({
    today: date,
    context: DEFAULT_CONTEXT_RULES[DUEL_CONTEXT],
    weather: weather ?? FALLBACK_WEATHER,
    recent_wears: [],
    anchor_item_id: null,
    max_candidates: 8,
  });
}

/**
 * The most an open duel (not yet answered) is expected to teach, for `duelStatus`; 0 when none is open.
 */
export function bestOpenInformation(duels: readonly Duel[], records: readonly DuelRecord[], state: DuelState): number {
  const answered = new Set(records.map((r) => duelKey(r.a.itemIds, r.b.itemIds)));
  let best = 0;
  for (const d of duels) if (!answered.has(d.key)) best = Math.max(best, duelInformation(d, state));
  return best;
}

/** numeric(5,4) in the table: the record kept on screen holds what a reload will read back. */
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** The record of one answer to the duel on screen, its scores rounded as the table stores them. */
export function answerRecord(next: NextDuel, answer: DuelAnswer, id: string, answeredOn: string): DuelRecord {
  const { a, b } = next.duel;
  return {
    id,
    a: { itemIds: [...a.itemIds], score: round4(a.score) },
    b: { itemIds: [...b.itemIds], score: round4(b.score) },
    answer,
    repeatOf: next.repeatOf,
    answeredOn,
  };
}

/**
 * A random (version 4) uuid for a new answer, so a repeat can name its original before the write returns.
 * @param bytes - 16 random bytes; the default is the platform's crypto where it exists, else Math.random (the id only
 * has to be unique among one user's answers, and the table's primary key would refuse a clash).
 */
export function newAnswerId(bytes: Uint8Array = randomBytes(16)): string {
  const b = Uint8Array.from(bytes.slice(0, 16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) return c.getRandomValues(out);
  for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
  return out;
}

/**
 * Sends answers that were not saved, one at a time and oldest first: a repeat names its original (a foreign key), so
 * the original must be stored before it. A failure is logged and the next one is still tried.
 * @returns The ids that went through; the caller drops only those, so an answer that failed meanwhile stays listed.
 */
export async function sendInOrder(pending: readonly DuelRecord[], save: (record: DuelRecord) => Promise<void>): Promise<Set<string>> {
  const sent = new Set<string>();
  for (const r of pending) {
    try {
      await save(r);
      sent.add(r.id);
    } catch (error) {
      console.error("Taste answer not saved again", error);
    }
  }
  return sent;
}
