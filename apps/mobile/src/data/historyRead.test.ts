import { describe, expect, it } from "vitest";
import { afterFailedRead, rereadWaitMs, type LoadedHistory } from "./historyRead";

const RANGE = "2026-12-23..2026-12-26";
const read: LoadedHistory = {
  range: RANGE,
  history: { recent: [{ date: "2026-12-22", item_ids: ["a"], context_key: null, context_type: "weekday" }], today: [], ahead: [], samples: [] },
  lost: null,
};

describe("a wear history that could not be read", () => {
  it("is empty and marked lost after a failed first read", () => {
    const lost = afterFailedRead(null, RANGE, 0);
    expect(lost.lost).toEqual({ count: 1, attempt: 0 });
    expect(lost.history.recent).toEqual([]);
  });

  it("is read again after growing waits, and not while a read is under way", () => {
    const first = afterFailedRead(null, RANGE, 0);
    expect(rereadWaitMs(first, RANGE, 0)).toBe(5000);
    expect(rereadWaitMs(first, RANGE, 1)).toBeNull();
    expect(rereadWaitMs(afterFailedRead(first, RANGE, 1), RANGE, 1)).toBe(10_000);
  });

  it("keeps what was read before when a later read fails, and does not wait to read it again", () => {
    expect(afterFailedRead(read, RANGE, 3)).toBe(read);
    expect(rereadWaitMs(read, RANGE, 3)).toBeNull();
  });

  it("does not show one day's history for another", () => {
    const next = afterFailedRead(read, "2026-12-24..2026-12-27", 0);
    expect(next.history.recent).toEqual([]);
    expect(next.lost).not.toBeNull();
    expect(rereadWaitMs(next, RANGE, 0)).toBeNull();
  });
});
