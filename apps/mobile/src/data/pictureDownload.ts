/**
 * Bringing a list of pictures to the phone ahead of need, a few at a time. Pure (no React Native, no Expo) so it is
 * unit-tested; the phone's own part is `usePicturesOnPhone.native.ts`.
 */

/** What the phone does with one picture. */
export type PictureStore = {
  /** True when the picture is already on the phone. */
  has: (url: string) => Promise<boolean>;
  /** Downloads it. Rejects when it cannot be read or stored. */
  bring: (url: string) => Promise<void>;
};

export type DownloadResult = { had: number; brought: number; failed: number };

/** How many failures in a row mean "no connection" rather than "this picture is missing". */
const GIVE_UP_AFTER = 4;

/**
 * Brings every picture that is not on the phone yet, in the order given, `atOnce` at a time.
 *
 * Never rejects. A picture that fails is counted and passed over: the screen that needs it asks for it again, and so
 * does the next run. After `GIVE_UP_AFTER` failures in a row the run ends, because the phone is offline and a hundred
 * more requests would only use its battery.
 *
 * @param urls repeated addresses are brought once
 * @param stopped asked before each picture; true ends the run (another user signed in, the app left the screen)
 * @param onPhone called for each picture that is known to be on the phone, so the caller need not ask again
 */
export async function bringPictures(
  urls: readonly string[],
  store: PictureStore,
  { atOnce, stopped, onPhone }: { atOnce: number; stopped: () => boolean; onPhone?: (url: string) => void },
): Promise<DownloadResult> {
  const queue = [...new Set(urls)];
  const result: DownloadResult = { had: 0, brought: 0, failed: 0 };
  let failedInARow = 0;
  const worker = async () => {
    while (queue.length > 0 && failedInARow < GIVE_UP_AFTER && !stopped()) {
      const url = queue.shift();
      if (url === undefined) return;
      try {
        if (await store.has(url)) result.had++;
        else {
          await store.bring(url);
          result.brought++;
          failedInARow = 0;
        }
        onPhone?.(url);
      } catch {
        result.failed++;
        failedInARow++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, atOnce) }, worker));
  return result;
}
