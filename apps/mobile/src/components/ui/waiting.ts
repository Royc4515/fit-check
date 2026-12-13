/**
 * Pure rules of the waiting vocabulary (WaitLine, the developing picture), so they are unit-tested.
 */

/** A wait shorter than this needs no clock: a clock that appears and vanishes at once reads as a glitch. */
export const CLOCK_AFTER_MS = 3000;

/** Elapsed time as m:ss ("0:07", "1:42"); null before CLOCK_AFTER_MS or for a start in the future. */
export function elapsedLabel(startedAt: number, now: number): string | null {
  const ms = now - startedAt;
  if (!Number.isFinite(ms) || ms < CLOCK_AFTER_MS) return null;
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * How full a step track is: the steps done plus half of the one running, so the bar moves when a step starts and
 * never reaches the end before the work has. 0 to 1; garbage reads as empty.
 */
export function stepFraction(index: number, total: number): number {
  if (!Number.isFinite(index) || !Number.isFinite(total) || total <= 0) return 0;
  const i = Math.min(Math.max(0, Math.floor(index)), total - 1);
  return (i + 0.5) / total;
}
