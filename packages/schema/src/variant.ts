import { z } from "zod";
import { COLOR_NAMES, type ColorName } from "./item-tags.ts";

/**
 * Colour variants (Roy, 2026-12-13: "I own this garment in another colour, add it without photographing it").
 * Shared by the MCP tool item_duplicate, the item-variant Edge Function and the app, so the default name, the AI
 * prompt and the wire shapes are one definition.
 */

/** Where the variant's picture comes from: a free recolour of the source cutout, a paid AI redraw, or none (swatch). */
export const VARIANT_IMAGE_MODES = ["recolor", "ai", "none"] as const;
export type VariantImageMode = (typeof VARIANT_IMAGE_MODES)[number];

/** "good" when the free recolour landed on the colour; "poor" suggests the AI redraw; null when none was made. */
export type RecolorQualityName = "good" | "poor";

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

/** The English words a colour name is written with in a garment's name ("light_blue" is "Light Blue"). */
export function colourWords(color: ColorName): string {
  return color
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * The default name of a variant: the source's colour word swapped for the new one ("Light Blue T-Shirt" in brown is
 * "Brown T-Shirt"), or the new colour in front when the name has no colour word ("Waffle Knit Crew Neck" in blue is
 * "Blue Waffle Knit Crew Neck"). Matching is case-insensitive and whole-word, so "Navy" never matches inside "Navyfield".
 */
export function variantName(sourceName: string, sourceColor: ColorName, color: ColorName): string {
  const name = sourceName.trim().replace(/\s+/g, " ");
  const target = colourWords(color);
  if (sourceColor === color) return name;
  const words = colourWords(sourceColor).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s-]+");
  const re = new RegExp(`(^|[^\\p{L}])${words}(?=$|[^\\p{L}])`, "iu");
  if (re.test(name)) return name.replace(re, (_m, before: string) => `${before}${target}`).slice(0, 80);
  return `${target} ${name}`.slice(0, 80);
}

/**
 * The prompt for the paid redraw of a variant: the source image is the reference, only the colour changes. The
 * background sentence is the one every redraw uses (redraw-spec.ts), because whiteToTransparent relies on it.
 */
export function variantPrompt(name: string, color: ColorName, colorHex: string): string {
  return [
    `This is a product photo of one garment: ${name}.`,
    `Render the identical garment in ${colourWords(color).toLowerCase()} (${colorHex.toUpperCase()}): same cut, fabric, knit or weave texture, stitching, collar, cuffs, hems, buttons and proportions. Only the colour changes.`,
    "Render it as a clean e-commerce product photo: alone, laid flat or as if on an invisible mannequin, front view, centred, filling most of the frame.",
    "Background: plain pure white (#FFFFFF), no shadow, no floor, no hanger, no person, no other clothing or objects.",
    "Do not restyle it, do not add or remove details, and do not add text.",
  ].join(" ");
}

/**
 * The app's call to item-variant. `preview` makes the picture only (nothing is saved); `save` creates the item,
 * reusing the previewed picture by its paths (checked server side to be this user's variant images).
 */
export const ItemVariantInputSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("preview"),
    source_id: z.string().uuid(),
    color_name: z.enum(COLOR_NAMES),
    color_hex: hex,
    image: z.enum(["recolor", "ai"]).default("recolor"),
  }),
  z.object({
    action: z.literal("save"),
    source_id: z.string().uuid(),
    color_name: z.enum(COLOR_NAMES),
    color_hex: hex,
    name: z.string().trim().min(2).max(80),
    image: z.enum(VARIANT_IMAGE_MODES),
    image_path: z.string().max(300).nullable(),
    thumb_path: z.string().max(300).nullable(),
  }),
]);
export type ItemVariantInput = z.infer<typeof ItemVariantInputSchema>;

export const VariantPreviewSchema = z.object({
  ok: z.literal(true),
  image: z.enum(["recolor", "ai"]),
  image_path: z.string(),
  thumb_path: z.string().nullable(),
  url: z.string(),
  recolor_quality: z.enum(["good", "poor"]).nullable(),
  reasons: z.array(z.string()),
});
export const VariantSavedSchema = z.object({ ok: z.literal(true), id: z.string().uuid(), name: z.string() });
/** `reason`: not_found, bad_tags, budget, quota, ai_failed, storage, insert, bad_input, unauthorized, method. */
export const VariantFailureSchema = z.object({ ok: z.literal(false), reason: z.string(), message: z.string() });
export const ItemVariantResultSchema = z.union([VariantPreviewSchema, VariantSavedSchema, VariantFailureSchema]);
export type ItemVariantResult = z.infer<typeof ItemVariantResultSchema>;
