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
