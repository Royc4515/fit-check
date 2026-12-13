// don't touch / the only file that imports expo-image-picker (photoImports.test.ts fails otherwise): permissions,
// the denied result and the asset shape are decided here once, for every screen.
import * as ImagePicker from "expo-image-picker";
import { Linking, Platform } from "react-native";
import { cameraAvailable, clampLimit, resultOf, type PhotoSource, type PickResult } from "./photoRules";
import { holdUpdates } from "../update/updateController";

/**
 * Whether this device should offer the camera (see `cameraAvailable`). Safe in the static web export's server
 * render, where there is no `window`: it answers no camera there.
 */
export function canUseCamera(): boolean {
  const coarse = Platform.OS === "web" && typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  return cameraAvailable(Platform.OS, coarse);
}

/**
 * Gets photos from the camera (always one) or the library (up to `limit`, at most MAX_PHOTOS).
 * Native asks for the camera permission first; a refusal is `denied`, never a silent nothing. On the web the
 * browser owns the permission: the file input with `capture` opens the camera, and a blocked camera reads as
 * cancelled. Photos come at full quality: `preparePhoto` (data/intake.ts) downsizes every photo, from either
 * source, the same way before upload, so a large camera photo is handled like a library one. A thrown error is
 * `failed`; this never throws. It holds nothing itself: `usePhotoPicker` holds automatic updates around the pick
 * AND the use of its photos (`holdForPick`).
 */
export function pickPhotos(request: { source: PhotoSource; limit: number }): Promise<PickResult> {
  return launch(request);
}

/** How long after the page comes back a pick that never answered stops holding updates. */
const RETURN_GRACE_MS = 60_000;

/**
 * Holds automatic web updates (#102) for one pick and the work on its photos; returns the release (idempotent).
 * The picker hides the page (Android Chrome, the iOS camera), and a reload on coming back would lose the photos.
 * don't touch / the fallback: on the web the picker's promise settles only on the input's `change` or `cancel`, and
 * browsers without `cancel` (Safari before 16.4, old WebViews) never settle it when the user backs out. Without
 * this, updates would stay held for the life of the page. So once the page is visible again, a pick that has not
 * finished within RETURN_GRACE_MS releases anyway.
 */
export function holdForPick(): () => void {
  const release = holdUpdates();
  if (Platform.OS !== "web" || typeof document === "undefined" || typeof window === "undefined") return release;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onBack = () => {
    if (document.visibilityState !== "visible") return;
    clearTimeout(timer);
    timer = setTimeout(done, RETURN_GRACE_MS);
  };
  function done() {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onBack);
    window.removeEventListener("focus", onBack);
    release();
  }
  document.addEventListener("visibilitychange", onBack);
  window.addEventListener("focus", onBack);
  return done;
}

async function launch({ source, limit }: { source: PhotoSource; limit: number }): Promise<PickResult> {
  try {
    if (source === "camera") {
      if (Platform.OS !== "web") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) return { kind: "denied" };
      }
      // don't touch / the rear camera: `capture="environment"` on the web. Without cameraType the web picker writes
      // capture="camera", which is not a standard value, and some phones then open the front camera.
      const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 1, cameraType: ImagePicker.CameraType.back });
      return resultOf(shot.canceled, shot.assets, 1);
    }
    const max = clampLimit(limit);
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: max > 1, selectionLimit: max, quality: 1 });
    return resultOf(picked.canceled, picked.assets, max);
  } catch (error) {
    console.error("Photo pick failed", error);
    return { kind: "failed" };
  }
}

/** The app's page in the system settings, where a refused camera permission is turned back on. */
export function openPhotoSettings(): void {
  void Linking.openSettings().catch((error: unknown) => console.error("Opening settings failed", error));
}
