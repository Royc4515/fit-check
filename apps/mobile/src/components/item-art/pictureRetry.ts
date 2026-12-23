/**
 * When pictures that could not be read are asked for again. Pure (no React Native) so it is unit-tested.
 *
 * A picture that failed is not asked for again by itself: the view keeps its drawing. That was right for a file that is
 * gone and wrong for a phone that had no connection: the drawings stayed until the app was started again (Roy,
 * 2026-12-23). The two look alike from a view, so the question is asked again when something suggests a connection (the
 * wardrobe has just arrived from the server, the app came back to the screen) and, because a connection that returns
 * with the app open suggests nothing, a few times by the clock. Only a few: a file that is gone stays gone.
 */
const ATTEMPTS_BY_CLOCK = 5;

let round = 0;
let lostSince = false;
let byClock = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

/** The current round; a failure is remembered with the round it happened in, and counts only within it. */
export const pictureRound = (): number => round;

/** For `useSyncExternalStore`: hears each new round. Returns the unsubscribe. */
export function onPictureRound(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A view could read its picture at no address. The next attempt by the clock is set, unless they have run out. */
export function pictureWasLost(): void {
  lostSince = true;
  if (timer !== null || byClock >= ATTEMPTS_BY_CLOCK) return;
  byClock += 1;
  timer = setTimeout(() => {
    timer = null;
    nextRound();
  }, rereadDelayMs(byClock));
}

/**
 * There may be a connection again: starts a new round, in which every lost picture is asked for once more, and gives
 * the clock its attempts back. No round starts when none was lost.
 */
export function retryLostPictures(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  byClock = 0;
  nextRound();
}

function nextRound(): void {
  if (!lostSince) return;
  lostSince = false;
  round += 1;
  for (const l of [...listeners]) l();
}

/** How long to wait after `failures` failures in a row, of the wardrobe or of pictures: 5, 10, 20, 40, then 60 s. */
export function rereadDelayMs(failures: number): number {
  return Math.min(60_000, 5000 * 2 ** (Math.max(1, failures) - 1));
}
