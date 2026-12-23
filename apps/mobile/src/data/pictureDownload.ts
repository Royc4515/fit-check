/**
 * Bringing a list of pictures to the phone ahead of need, a few at a time. Pure (no React Native, no Expo) so it is
 * unit-tested; the phone's own part is `usePicturesOnPhone.native.ts`.
 */

/** What the phone does with one picture, by its stored path. */
export type PictureStore = {
  /** True when the picture is already on the phone. */
  has: (path: string) => Promise<boolean>;
  /**
   * Downloads it. Answers false when the server was reached and has no such picture; rejects when it was not reached,
   * or the picture could not be stored.
   */
  bring: (path: string) => Promise<boolean>;
};

export type DownloadResult = { had: number; brought: number; missing: number; failed: number };

/** How many failures in a row mean "no connection" rather than one bad moment. */
const GIVE_UP_AFTER = 4;

/**
 * Brings every picture that is not on the phone yet, in the order given, `atOnce` at a time.
 *
 * Never rejects. A picture that fails is counted and passed over: the screen that needs it asks for it again, and so
 * does the next run. After `GIVE_UP_AFTER` failures in a row the run ends, because the phone is offline and a hundred
 * more requests would only use its battery.
 *
 * @param paths repeated paths are brought once
 * @param stopped asked before each picture; true ends the run (another user signed in, the app left the screen)
 * @param onPhone called for each picture that is known to be on the phone, so the caller need not ask again
 */
export async function bringPictures(
  paths: readonly string[],
  store: PictureStore,
  { atOnce, stopped, onPhone }: { atOnce: number; stopped: () => boolean; onPhone?: (path: string) => void },
): Promise<DownloadResult> {
  const queue = [...new Set(paths)];
  const result: DownloadResult = { had: 0, brought: 0, missing: 0, failed: 0 };
  let failedInARow = 0;
  const worker = async () => {
    while (queue.length > 0 && failedInARow < GIVE_UP_AFTER && !stopped()) {
      const path = queue.shift();
      if (path === undefined) return;
      try {
        if (await store.has(path)) result.had++;
        else {
          const brought = await store.bring(path);
          // don't touch / a missing picture is an answer from the server, so there is a connection. Counted as a
          // failure, a few garments whose file is gone kept every newer garment from ever being downloaded: they are
          // early in the list, and the pictures already on the phone say nothing about the connection.
          failedInARow = 0;
          if (!brought) {
            result.missing++;
            continue;
          }
          result.brought++;
        }
        onPhone?.(path);
      } catch {
        result.failed++;
        failedInARow++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, atOnce) }, worker));
  return result;
}
