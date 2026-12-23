import type { PickedAsset } from "./photoRules";

/** What one share brought: the readable photos, how many could not be read, and how many were over the limit. */
export type SharedPhotos = { photos: PickedAsset[]; failed: number; dropped: number };

/** Photos shared from another app: the phone app only (useSharedPhotos.native.ts). A website is not in the share sheet. */
export function useSharedPhotos(_onPhotos: (shared: SharedPhotos) => void): void {}
