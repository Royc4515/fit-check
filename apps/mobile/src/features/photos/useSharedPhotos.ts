import type { PickedAsset } from "./photoRules";

/** What was shared: the readable photos, how many could not be read, were over the limit, or are not photos. */
export type SharedPhotos = { photos: PickedAsset[]; failed: number; dropped: number; other: number };

/** Gets each share once. `first` is false for one that arrived while an earlier one was being read. */
export type OnShare = (shared: SharedPhotos, first: boolean) => void;

/** Photos shared from another app: the phone app only (useSharedPhotos.native.ts). A website is not in the share sheet. */
export function useSharedPhotos(_onPhotos: OnShare): { reading: boolean } {
  return { reading: false };
}
