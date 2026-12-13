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
 * `failed`; this never throws. Automatic web updates are held while it is open (see below).
 */
export async function pickPhotos(request: { source: PhotoSource; limit: number }): Promise<PickResult> {
  // don't touch / the picker hides the page (Android Chrome, the iOS camera): coming back must not reload before the
  // photos land (#102). Held here once, so no screen has to remember it.
  const release = holdUpdates();
  try {
    return await launch(request);
  } finally {
    release();
  }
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
