import type { Item } from "@fit-check/schema";
import { File, Paths } from "expo-file-system";
import { Image } from "expo-image";
import { useEffect, useMemo } from "react";
import { AppState } from "react-native";
import { cutoutUrl } from "../components/item-art/ItemArt";
import { bringPictures, type PictureStore } from "./pictureDownload";

/** The first screen's own pictures go first; this starts when they have had their turn. */
const START_AFTER_MS = 3000;
/** Few enough that a picture the user is looking at never waits behind the rest of the wardrobe. */
const AT_ONCE = 3;

/** Pictures known to be on the phone since the app started, so a small change to the wardrobe does not look at all again. */
const onPhone = new Set<string>();
let fileNumber = 0;

const store: PictureStore = {
  has: async (url) => (await Image.getCachePathAsync(url)) !== null,
  bring: async (url) => {
    // don't touch / not Image.prefetch: on Android it opens each picture at full size and never lets it go
    // (expo-image 58, `submit()` without a clear), about 2 MB of memory each, 250 MB for a wardrobe.
    const file = new File(Paths.cache, `picture-${Date.now()}-${fileNumber++}`);
    try {
      await File.downloadFileAsync(url, file, { idempotent: true });
      // The key is the address itself, which is the key a view looks under when it is given none.
      await Image.writeToCacheAsync(file.uri, url);
    } finally {
      // A download that broke off can leave half a file.
      if (file.exists) file.delete();
    }
  },
};

/**
 * Keeps the light picture of every garment in the wardrobe on the phone, so a screen opens with its pictures there,
 * also without a connection. Runs a moment after the wardrobe has loaded, again when a garment's picture changes, and
 * again when the app comes back to the screen; what is already on the phone is not downloaded twice.
 *
 * They go to the image library's own store on the phone, which every `<Image>` reads first. The phone may empty it when
 * it runs out of space (and iOS drops what is a week old); the next run brings back what is missing.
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
    let left = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = async () => {
      if (running) return;
      running = true;
      const urls = paths.split("\n").map(cutoutUrl).filter((url) => !onPhone.has(url));
      await bringPictures(urls, store, {
        atOnce: AT_ONCE,
        stopped: () => left || AppState.currentState === "background",
        onPhone: (url) => onPhone.add(url),
      });
      running = false;
    };
    const soon = () => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => void run(), START_AFTER_MS);
    };
    soon();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") soon();
    });
    return () => {
      left = true;
      if (timer !== null) clearTimeout(timer);
      sub.remove();
    };
  }, [paths]);
}
