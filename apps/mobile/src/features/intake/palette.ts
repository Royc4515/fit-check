import { PALETTE_HEX } from "@fit-check/schema";

/**
 * Hex used when the user picks a colour name by hand: the tagger's own hex no longer describes the garment then.
 * The shared palette (packages/schema/src/color.ts), the same table the sheet import uses, so hand-picked and
 * imported items match in the engine.
 */
export const COLOR_HEX = PALETTE_HEX;
