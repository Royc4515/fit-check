/**
 * Pure rules of getting photos into the app (no React Native, no Expo), so they are unit-tested. The calls to the
 * camera and the library are in `pickPhotos.ts`; the screens use `usePhotoPicker` and the `PhotoSourceButtons` UI.
 */
import type { PhotoSource } from "../../components/ui/PhotoSourceButtons";

export type { PhotoSource };

/** A photo from the library or the camera, as every consumer takes it. Sizing happens later, in `preparePhoto`. */
export type PickedAsset = { uri: string; width: number; height: number };

/** Why a pick gave nothing, when it was not the user cancelling: the camera was refused, or it could not open. */
export type PhotoIssue = "denied" | "failed";

/** What one pick came back with. */
export type PickResult = { kind: "photos"; assets: PickedAsset[] } | { kind: "cancelled" } | { kind: "denied" } | { kind: "failed" };

/** The most photos one pick (or one tray of shots) takes: one at a time through the pipeline, predictable cost. */
export const MAX_PHOTOS = 10;

/** A requested limit as the picker can take it: a whole number from 1 to MAX_PHOTOS. Garbage reads as 1. */
export function clampLimit(limit: number): number {
  if (!Number.isFinite(limit)) return 1;
  return Math.min(MAX_PHOTOS, Math.max(1, Math.floor(limit)));
}

/**
 * Turns the picker's answer into a `PickResult`: cancelled, or at most `limit` photos in the order chosen, in the
 * `PickedAsset` shape (the picker's extra fields stay behind). An answer with no photo reads as cancelled.
 */
export function resultOf(canceled: boolean, assets: readonly PickedAsset[] | null | undefined, limit: number): PickResult {
  if (canceled || !assets || assets.length === 0) return { kind: "cancelled" };
  const photos = assets.slice(0, clampLimit(limit)).map(({ uri, width, height }) => ({ uri, width, height }));
  return { kind: "photos", assets: photos };
}

/**
 * Whether a camera control makes sense here. Native: always (the OS camera). Web: only on a touch-first device
 * (`pointer: coarse`), where the file input with `capture` opens the phone's camera. On a desktop browser the same
 * input is only a second file chooser next to the library, so the camera control is hidden there.
 */
export function cameraAvailable(os: string, coarsePointer: boolean): boolean {
  return os !== "web" || coarsePointer;
}

/** How many more photos fit in a batch of `max`; never negative. */
export function shotsLeft(taken: number, max: number = MAX_PHOTOS): number {
  return Math.max(0, max - taken);
}

/** Adds photos to a batch up to `max`; what does not fit is dropped, and a full batch comes back unchanged. */
export function addShots(batch: readonly PickedAsset[], added: readonly PickedAsset[], max: number = MAX_PHOTOS): PickedAsset[] {
  const room = shotsLeft(batch.length, max);
  return room === 0 ? [...batch] : [...batch, ...added.slice(0, room)];
}

/** What another app shared, as `expo-sharing` resolves it; only the fields read here. */
export type SharedPayload = { contentType?: string | null; contentUri?: string | null };

/**
 * The images among what another app shared, at most `max` of them, how many were left out by that limit, and how many
 * files are not photos (`other`: Android lets a mixed selection through). A text or a link that came along with a photo
 * (WhatsApp, a shop's page) is ignored.
 * don't touch / the slashes: Android builds the address with `File.toURI()`, which writes `file:/data/...`, and the
 * image tools read only `file:///data/...`.
 */
export function sharedImages(payloads: readonly SharedPayload[], max: number = MAX_PHOTOS): { uris: string[]; dropped: number; other: number } {
  const all = payloads.flatMap((p) => (p.contentType === "image" && p.contentUri ? [p.contentUri.replace(/^file:\/(?!\/)/, "file:///")] : []));
  const other = payloads.filter((p) => p.contentType === "video" || p.contentType === "audio" || p.contentType === "file").length;
  return { uris: all.slice(0, max), dropped: Math.max(0, all.length - max), other };
}
