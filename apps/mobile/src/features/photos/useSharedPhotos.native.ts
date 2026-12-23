import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { clearSharedPayloads, getResolvedSharedPayloadsAsync, getSharedPayloads } from "expo-sharing";
import { useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { MAX_EDGE } from "../../data/intake";
import { sharedImages, type PickedAsset } from "./photoRules";
import type { OnShare, SharedPhotos } from "./useSharedPhotos";

export type { SharedPhotos };

/**
 * A copy of our own, with its real size. The shared file is deleted by `clearSharedPayloads`, and its size is not in the
 * payload; the rendered image also has the camera's rotation applied, so width and height are not swapped.
 */
async function ownCopy(uri: string): Promise<PickedAsset> {
  // Decoded no larger than the intake uses: ten photos of 50 megapixels at full size are 2 GB of memory.
  const context = ImageManipulator.manipulate(uri, { maxWidth: MAX_EDGE, maxHeight: MAX_EDGE });
  const image = await context.renderAsync();
  try {
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 1 });
    return { uri: saved.uri, width: saved.width, height: saved.height };
  } finally {
    image.release();
    context.release();
  }
}

/** Reads the share that waits now. A photo that cannot be read is counted; the rest go on. */
async function readShare(): Promise<SharedPhotos> {
  const waiting = getSharedPayloads().length;
  try {
    const { uris, dropped, other } = sharedImages(await getResolvedSharedPayloadsAsync());
    const photos: PickedAsset[] = [];
    let failed = 0;
    for (const uri of uris) {
      try {
        photos.push(await ownCopy(uri));
      } catch (error) {
        console.error("Shared photo could not be read", error);
        failed++;
      }
    }
    return { photos, failed, dropped, other };
  } catch (error) {
    console.error("Shared photos could not be read", error);
    return { photos: [], failed: waiting, dropped: 0, other: 0 };
  }
}

const waitingShare = () => {
  const payloads = getSharedPayloads();
  return payloads.length === 0 ? null : JSON.stringify(payloads);
};

// don't touch / one read at a time, for the whole app: opening the app through a share both mounts the screen and makes
// the app active, and two reads would put every photo in the tray twice.
let taking = false;

/** Reads every share that waits, also one that arrives while an earlier one is being read, and hands over each. */
async function takeShared(onShare: OnShare, onReading: (reading: boolean) => void): Promise<void> {
  if (taking) return;
  taking = true;
  let first = true;
  try {
    for (let share = waitingShare(); share !== null; ) {
      onReading(true);
      onShare(await readShare(), first);
      first = false;
      const next = waitingShare();
      // don't touch / cleared only when nothing newer waits: clearing deletes whatever is there, and a second share sent
      // during the first one's seconds of reading was lost. Also after a failure, or it would come back on every return.
      if (next === share) clearSharedPayloads();
      share = next === share ? null : next;
    }
  } finally {
    taking = false;
    onReading(false);
  }
}

/**
 * Photos sent to Fit Check from another app's share sheet (the gallery, WhatsApp). Checks when the screen mounts and
 * whenever the app comes to the front, and hands each share over once; `reading` while that takes time. Android only: on
 * an iPhone receiving a share needs a second signed program inside the app, which a free Apple ID install does not
 * reliably keep (docs/INSTALL.md).
 */
export function useSharedPhotos(onPhotos: OnShare): { reading: boolean } {
  const latest = useRef(onPhotos);
  const [reading, setReading] = useState(false);
  useEffect(() => {
    latest.current = onPhotos;
  }, [onPhotos]);
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const check = () => void takeShared((shared, isFirst) => latest.current(shared, isFirst), setReading);
    check();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => subscription.remove();
  }, []);
  return { reading };
}
