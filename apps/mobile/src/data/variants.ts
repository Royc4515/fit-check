import { VariantPreviewSchema, VariantSavedSchema, VariantFailureSchema, type ColorName, type VariantImageMode } from "@fit-check/schema";
import { z } from "zod";
import { supabase } from "../lib/supabase";
import { invoke } from "./intake";
import { isPreview } from "./preview";

/**
 * Colour variants from the app (Roy, 2026-12-13: "I own this in another colour"), through the item-variant Edge
 * Function: a preview first (the picture only, nothing saved), then the save, which reuses that picture.
 */

export type VariantPreview = z.infer<typeof VariantPreviewSchema>;
export type VariantFailure = { ok: false; reason: string };

// The server's reasons that already have a line in intake.reason.*, under that line's name.
const REASON: Record<string, string> = { budget: "monthly_limit", quota: "user_monthly_limit" };
const failure = (r: { ok: false; reason: string }): VariantFailure => ({ ok: false, reason: REASON[r.reason] ?? r.reason });

/**
 * The source garment in `colorHex`: a free recolour, or the paid AI redraw (`image: "ai"`, refused at the cap). A
 * source whose picture still has its background answers reason `has_background` (the AI can draw it), one with no picture `no_picture`. Never throws.
 */
export async function previewVariant(sourceId: string, colorName: ColorName, colorHex: string, image: "recolor" | "ai"): Promise<VariantPreview | VariantFailure> {
  const r = await invoke({ action: "preview", source_id: sourceId, color_name: colorName, color_hex: colorHex, image }, z.union([VariantPreviewSchema, VariantFailureSchema]), "item-variant");
  return r.ok ? (r as VariantPreview) : failure(r);
}

/** Creates the variant with the previewed picture (or none, a swatch). Never throws. */
export async function saveVariant(input: {
  sourceId: string;
  colorName: ColorName;
  colorHex: string;
  name: string;
  image: VariantImageMode;
  imagePath: string | null;
  thumbPath: string | null;
}): Promise<{ ok: true; id: string; name: string } | VariantFailure> {
  const r = await invoke(
    {
      action: "save",
      source_id: input.sourceId,
      color_name: input.colorName,
      color_hex: input.colorHex,
      name: input.name,
      image: input.image,
      image_path: input.imagePath,
      thumb_path: input.thumbPath,
    },
    z.union([VariantSavedSchema, VariantFailureSchema]),
    "item-variant",
  );
  return r.ok ? (r as { ok: true; id: string; name: string }) : failure(r);
}

/**
 * The ids of this item's colour variants still in the wardrobe, oldest first. Null when they could not be read,
 * including before migration 0013 is applied (no variant_of column): the item screen then shows no list, and the
 * wardrobe itself never depends on this column. RLS scopes the query to the signed-in user.
 */
export async function fetchVariantIds(itemId: string): Promise<string[] | null> {
  if (isPreview()) return null;
  const { data, error } = await supabase.from("items").select("id").eq("variant_of", itemId).eq("status", "active").order("created_at", { ascending: true });
  if (error) return null;
  return (data ?? []).map((r: { id: string }) => r.id);
}

/**
 * The garment a colour variant can be drawn from: its id when the item is a variant and its source still has a
 * picture; null when it is not a variant, the source is gone, or the source has no picture (saved as a colour
 * swatch), since the AI would then refuse after the user tapped a paid row. Undefined when the read failed, so the
 * caller asks again next time instead of hiding the row for good. Asked when the item's sheet opens, so the wardrobe
 * read never depends on the variant_of column. RLS scopes both reads to the signed-in user.
 */
export async function fetchVariantSource(itemId: string): Promise<string | null | undefined> {
  if (isPreview()) return null;
  const own = await supabase.from("items").select("variant_of").eq("id", itemId).maybeSingle();
  if (own.error) return undefined;
  const source = (own.data as { variant_of: string | null } | null)?.variant_of;
  if (typeof source !== "string") return null;
  const src = await supabase.from("items").select("cutout_path").eq("id", source).maybeSingle();
  if (src.error) return undefined;
  const picture = (src.data as { cutout_path: string | null } | null)?.cutout_path;
  return typeof picture === "string" && picture.length > 0 ? source : null;
}

/**
 * The paid AI picture of a colour variant (Roy, 2026-12-13: a variant has no photo of its own, so the usual redraw had
 * nothing to start from). The same item-variant call as the sheet's "improve with AI": the source garment's picture,
 * redrawn in the variant's colour, refused before anything is spent at the Google cap or the user's allowance. It
 * returns the new picture's paths; the caller sets them on the variant. Never throws.
 */
export function redrawVariant(sourceId: string, colorName: ColorName, colorHex: string): Promise<VariantPreview | VariantFailure> {
  return previewVariant(sourceId, colorName, colorHex, "ai");
}
