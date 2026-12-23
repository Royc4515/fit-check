import type { PickedAsset } from "./photoRules";

/** What was shared: the readable photos, how many could not be read, were over the limit, or are not photos. */
export type SharedPhotos = { photos: PickedAsset[]; failed: number; dropped: number; other: number };

/** Photos shared from another app: the phone app only (useSharedPhotos.native.ts). A website is not in the share sheet. */
export function useSharedPhotos(_onPhotos: (shared: SharedPhotos) => void): { reading: boolean } {
  return { reading: false };
}
