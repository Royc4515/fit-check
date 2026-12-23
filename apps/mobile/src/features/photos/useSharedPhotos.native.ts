import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { clearSharedPayloads, getResolvedSharedPayloadsAsync, getSharedPayloads } from "expo-sharing";
import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { sharedImages, type PickedAsset } from "./photoRules";
import type { SharedPhotos } from "./useSharedPhotos";

export type { SharedPhotos };

/**
 * A copy of our own, with its real size. The shared file is deleted by `clearSharedPayloads`, and its size is not in the
 * payload; the rendered image also has the camera's rotation applied, so width and height are not swapped.
 */
async function ownCopy(uri: string): Promise<PickedAsset> {
  const image = await ImageManipulator.manipulate(uri).renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 1 });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}

// don't touch / one read at a time, for the whole app: opening the app through a share both mounts the screen and makes
// the app active, and two reads would put every photo in the tray twice.
let taking = false;

async function takeShared(): Promise<SharedPhotos | null> {
  if (taking) return null;
  taking = true;
  try {
    const waiting = getSharedPayloads().length;
    if (waiting === 0) return null;
    try {
      const { uris, dropped } = sharedImages(await getResolvedSharedPayloadsAsync());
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
      return { photos, failed, dropped };
    } catch (error) {
      console.error("Shared photos could not be read", error);
      return { photos: [], failed: waiting, dropped: 0 };
    } finally {
      // Also after a failure: the same unreadable share would otherwise come back on every return to the app.
      clearSharedPayloads();
    }
  } finally {
    taking = false;
  }
}

/**
 * Photos sent to Fit Check from another app's share sheet (the gallery, WhatsApp). Checks when the screen mounts and
 * whenever the app comes to the front, and hands each share over once. Android only: on an iPhone receiving a share
 * needs a second signed program inside the app, which a free Apple ID install does not reliably keep (docs/INSTALL.md).
 */
export function useSharedPhotos(onPhotos: (shared: SharedPhotos) => void): void {
  const latest = useRef(onPhotos);
  useEffect(() => {
    latest.current = onPhotos;
  }, [onPhotos]);
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const check = () => void takeShared().then((shared) => (shared ? latest.current(shared) : undefined));
    check();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => subscription.remove();
  }, []);
}
