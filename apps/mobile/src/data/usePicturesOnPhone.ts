import type { Item } from "@fit-check/schema";

/**
 * The wardrobe's pictures kept on the phone: the phone app only (usePicturesOnPhone.native.ts). A website's visitor did
 * not install anything, and the browser already keeps every picture it has shown for a year.
 */
export function usePicturesOnPhone(_items: readonly Item[] | null): void {}
