import type { Item } from "@fit-check/schema";
import { File, Paths } from "expo-file-system";
import { Image } from "expo-image";
import { useEffect, useMemo } from "react";
import { AppState } from "react-native";
import { cutoutSources, cutoutUrl } from "../components/item-art/ItemArt";
import { bringPictures, type PictureStore } from "./pictureDownload";

/** The first screen's own pictures go first; this starts when they have had their turn. */
const START_AFTER_MS = 3000;
/** Few enough that a picture the user is looking at never waits behind the rest of the wardrobe. */
const AT_ONCE = 3;

/** Pictures known to be on the phone since the app last came to the screen, so an edit to one garment looks for one. */
const onPhone = new Set<string>();
let fileNumber = 0;

/** expo-file-system says in words that the server answered without the file ("response has status: 404"). */
const isAnswer = (error: unknown) => error instanceof Error && /has status:? \d/.test(error.message);

function storeUntil(signal: AbortSignal): PictureStore {
  return {
    has: async (path) => (await Image.getCachePathAsync(cutoutUrl(path))) !== null,
    bring: async (path) => {
      const { primary, fallback } = cutoutSources(path);
      for (const url of fallback === null ? [primary] : [primary, fallback]) {
        // don't touch / not Image.prefetch: on Android it opens each picture at full size and never lets it go
        // (expo-image 58, `submit()` without a clear), about 2 MB of memory each, 250 MB for a wardrobe.
        const file = new File(Paths.cache, `picture-${Date.now()}-${fileNumber++}`);
        try {
          // don't touch / the signal is not only for stopping: without one, Android copies the download on the thread
          // that all of Expo's calls share, the app's own requests among them, and a slow line would hold them up
          // (expo-file-system 58, `downloadFileWithStore`).
          await File.downloadFileAsync(url, file, { idempotent: true, signal });
          // Under the first address whichever one had it: that is where a view looks first.
          await Image.writeToCacheAsync(file.uri, primary);
          return true;
        } catch (error) {
          if (!isAnswer(error)) throw error;
        } finally {
          // A download that broke off can leave half a file.
          if (file.exists) file.delete();
        }
      }
      return false;
    },
  };
}

/**
 * Keeps the light picture of every garment in the wardrobe on the phone, so a screen opens with its pictures there,
 * also without a connection. Runs a moment after the wardrobe has loaded, again when a garment's picture changes, and
 * again when the app comes back to the screen; what is already on the phone is not downloaded twice.
 *
 * They go to the image library's own store on the phone, which every `<Image>` reads first. The phone may empty it when
 * it runs out of space (and iOS drops what was not used for a week); the next run brings back what is missing.
 *
 * Failure modes: all silent. Offline, a missing file or a full disk leave the picture to be loaded when it is shown,
 * as before.
 *
 * @param items the wardrobe as the server has it now; null while it is loading, failed, or only the stored copy is known
 */
export function usePicturesOnPhone(items: readonly Item[] | null): void {
  // One string, so an edit that changes no picture does not start a run.
  const paths = useMemo(
    () => (items ?? []).flatMap((i) => (i.status === "active" && i.thumb_path ? [i.thumb_path] : [])).join("\n"),
    [items],
  );
  useEffect(() => {
    if (paths === "") return;
    let control = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = () => {
      if (timer !== null) clearTimeout(timer);
      control.abort();
    };
    const soon = () => {
      stop();
      const { signal } = (control = new AbortController());
      timer = setTimeout(() => {
        const wanted = paths.split("\n").filter((path) => !onPhone.has(path));
        void bringPictures(wanted, storeUntil(signal), {
          atOnce: AT_ONCE,
          stopped: () => signal.aborted,
          onPhone: (path) => onPhone.add(path),
        });
      }, START_AFTER_MS);
    };
    soon();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") stop();
      if (state !== "active") return;
      // The phone clears its store while the app is away, so what was there has to be looked for again.
      onPhone.clear();
      soon();
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [paths]);
}
