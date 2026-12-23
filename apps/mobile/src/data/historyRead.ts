import { rereadDelayMs } from "../components/item-art/pictureRetry";
import type { FeedbackHistory } from "./feedback";

/**
 * The wear history on screen and the dates it covers. `lost` is set while it was never read (no connection): the
 * screens then work with an empty history, which must not pass for "nothing was worn", so it is read again.
 */
export type LoadedHistory = {
  range: string;
  history: FeedbackHistory;
  /** How many reads failed in a row, and which was the last of them; null once one has landed. */
  lost: { count: number; attempt: number } | null;
};

const NOTHING: FeedbackHistory = { recent: [], today: [], ahead: [], samples: [] };

/**
 * How long a read may go unanswered before it counts as failed. A request can hang with neither an answer nor an error
 * (seen on Android after an opening offline, 2026-12-23), and Today waits for the history before it shows an outfit.
 * Longer than the seven seconds or so that the client's own retries take to give up.
 */
export const READ_LIMIT_MS = 10_000;

/** `read`, or a rejection once `ms` have passed without an answer. */
export function within<T>(read: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms);
    read.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/**
 * What is on screen after a failed read. A first read leaves an empty history marked `lost`; a later one keeps what
 * was read before, which is still true.
 */
export function afterFailedRead(cur: LoadedHistory | null, range: string, attempt: number): LoadedHistory {
  if (cur?.range !== range) return { range, history: NOTHING, lost: { count: 1, attempt } };
  return cur.lost ? { ...cur, lost: { count: cur.lost.count + 1, attempt } } : cur;
}

/**
 * How long to wait before reading again, or null when there is nothing to wait for: the history is here, or the read
 * numbered `attempt` is still under way (a slow one would be dropped and started over, and might never land).
 */
export function rereadWaitMs(cur: LoadedHistory | null, range: string, attempt: number): number | null {
  if (cur?.range !== range || cur.lost?.attempt !== attempt) return null;
  return rereadDelayMs(cur.lost.count);
}

/** What to do with a history that has just been read: show it, read again now, or read again once the writes end. */
export type ReadVerdict = "show" | "again" | "after";

/**
 * Tells whether a read of the history ran beside a write. Such a read may hold the row, not hold it, or hold it beside
 * the row it replaces, so putting it on screen could take a stored wear off it or show it twice. Writes can overlap
 * (a correction starts while the first wear is still moving garments to the laundry), so they are counted, and
 * `generation` tells of one that started and ended while the read was on its way.
 */
export function createReadGuard() {
  let inFlight = 0;
  let generation = 0;
  let owed = false;
  return {
    /** A read starts; its ticket goes to `landed`. */
    started: () => ({ generation, clean: inFlight === 0 }),
    landed(ticket: { generation: number; clean: boolean }): ReadVerdict {
      if (inFlight > 0) {
        owed = true;
        return "after";
      }
      return ticket.clean && ticket.generation === generation ? "show" : "again";
    },
    writeStarted(): void {
      inFlight += 1;
      generation += 1;
    },
    /** `idle`: no other write is under way. `read`: a read was put off until now. */
    writeEnded(): { idle: boolean; read: boolean } {
      inFlight -= 1;
      const read = inFlight === 0 && owed;
      if (read) owed = false;
      return { idle: inFlight === 0, read };
    },
  };
}
