import { z } from "zod";
import {
  COLOR_NAMES,
  FITS,
  ItemTagsSchema,
  MATERIALS,
  MODESTY_FLAGS,
  PATTERNS,
  SEASONS,
  SLEEVES,
  STYLE_TAGS,
  SUBCATEGORIES,
  SUBCATEGORY_TO_CATEGORY,
  type ColorName,
  type ItemTags,
} from "@fit-check/schema/item-tags.ts";
import { VARIANT_IMAGE_MODES, variantName, variantPrompt, type RecolorQualityName, type VariantImageMode } from "@fit-check/schema/variant.ts";
import type { AiLogEntry } from "./ai/types.ts";
import type { EnhanceResult } from "./ai/gemini.ts";
import type { GarmentStore } from "./objects.ts";
import { recolorPixels, recolorQuality } from "./recolor.ts";

/**
 * Colour variants: "I own this garment in another colour". One core for the MCP tool item_duplicate and the app's
 * item-variant Edge Function, so both copy the same fields, validate the same way and spend money under the same
 * checks.
 *
 * Every database read and write here filters on `user_id`: the client is the service role, which bypasses RLS.
 * Every storage path read is checked to start with the user's folder.
 */

/** A tag patch, the same shape item_update takes: anything that differs besides colour. */
export const TagPatch = z
  .object({
    subcategory: z.enum(SUBCATEGORIES),
    color_hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    color_name: z.enum(COLOR_NAMES),
    secondary_color_hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable(),
    pattern: z.enum(PATTERNS),
    material: z.enum(MATERIALS),
    fit: z.enum(FITS),
    sleeve: z.enum(SLEEVES),
    formality: z.number().int().min(1).max(10),
    seasons: z.array(z.enum(SEASONS)).min(1),
    temp_min_c: z.number().int().min(-10).max(45),
    temp_max_c: z.number().int().min(-10).max(45),
    modesty_flags: z.array(z.enum(MODESTY_FLAGS)),
    style_tags: z.array(z.enum(STYLE_TAGS)),
  })
  .partial()
  .strict();

export const DuplicateInput = z.object({
  source_id: z.string().uuid(),
  color_name: z.enum(COLOR_NAMES),
  color_hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  name: z.string().trim().min(2).max(80).optional(),
  // Colour comes from the two fields above; a patch cannot contradict them.
  tags: TagPatch.omit({ color_name: true, color_hex: true }).optional(),
  image: z.enum(VARIANT_IMAGE_MODES).default("recolor"),
});
export type DuplicateRequest = z.infer<typeof DuplicateInput>;

/** The source columns a variant copies. */
export type SourceRow = {
  id: string;
  name: string;
  brand: string | null;
  tags: ItemTags;
  status: string;
  source: string;
  cutout_path: string | null;
  thumb_path: string | null;
};

/** The minimal database surface used here, so tests stub it without supabase-js. */
export interface VariantDb {
  loadSource(userId: string, id: string): Promise<SourceRow | null>;
  insertItem(row: Record<string, unknown>): Promise<{ id: string } | { error: string }>;
  logAiCall(userId: string, entry: AiLogEntry): Promise<void>;
}

export type VariantDeps = {
  userId: string;
  db: VariantDb;
  store: GarmentStore;
  now: () => number;
  /** This month's Google spend, null when unknown (the money rule counts unknown as spent). */
  googleSpend: () => Promise<number | null>;
  googleCapUsd: number;
  /** The user's monthly AI allowance (_shared/quota.ts). */
  aiAllowed: () => Promise<boolean>;
  enhance: (image: Uint8Array, mimeType: string, prompt: string) => Promise<EnhanceResult>;
  /** Image codec work (imagescript), injectable so tests feed raw RGBA without PNG encoding. */
  codec: ImageCodec;
};

export interface ImageCodec {
  decode(bytes: Uint8Array): Promise<{ width: number; height: number; rgba: Uint8Array } | null>;
  encodePng(width: number, height: number, rgba: Uint8Array): Promise<Uint8Array>;
  /** A 400 px wide PNG thumbnail of a PNG. */
  thumb(png: Uint8Array): Promise<Uint8Array | null>;
  /** The white background of a redraw cleared to transparent, or null when that looked wrong. */
  clearWhite(png: Uint8Array): Promise<Uint8Array | null>;
}

/** The picture a variant gets, before or without the item row. */
export type VariantImage = {
  mode: VariantImageMode;
  image_path: string | null;
  thumb_path: string | null;
  recolor_quality: RecolorQualityName | null;
  reasons: string[];
  /** Why the requested mode was not used, for the caller to say. */
  note: string | null;
  /**
   * Why there is no picture, when there is none: `no_source` (the source has none, so the AI cannot draw from it
   * either), `has_background` (the AI redraw can still draw it), `unreadable` or `empty`.
   */
  missing?: "no_source" | "has_background" | "unreadable" | "empty";
};

export type Failure = { ok: false; reason: "not_found" | "bad_tags" | "budget" | "quota" | "ai_failed" | "storage" | "insert"; message: string };

const fail = (reason: Failure["reason"], message: string): Failure => ({ ok: false, reason, message });

/** The source's tags with the new colour and the patch, validated like item_update (category follows the type). */
export function variantTags(source: ItemTags, colorName: ColorName, colorHex: string, patch: z.infer<typeof TagPatch> = {}) {
  const merged = { ...source, ...patch, color_name: colorName, color_hex: colorHex.toUpperCase() };
  // A two-colour source keeps its accent; a solid recolour has no reason to inherit it, but it stays unless patched,
  // since only Roy knows whether the stripe or the logo changed colour too.
  return ItemTagsSchema.safeParse({ ...merged, category: SUBCATEGORY_TO_CATEGORY[merged.subcategory] });
}

const isOwnPath = (userId: string, path: string | null): path is string => !!path && path.startsWith(`${userId}/`) && !path.includes("..");

/**
 * `<uid>/variants/v<ts>`: every variant picture under its own new name, so the immutable cache stays correct.
 */
// don't touch / the "v": a name that starts with digits matches the intake's "<ts>-cutout.png" pattern, and the item
// screen and the MCP tools would then look for an original photo `<ts>.jpg` that does not exist and offer a recut
// and a paid redraw that can only fail (2026-12-13 review).
const variantStem = (deps: VariantDeps) => `${deps.userId}/variants/v${deps.now()}`;

/** True when this path is a variant picture this user made (the app's save sends back the preview's paths). */
export const isOwnVariantPath = (userId: string, path: string | null) => isOwnPath(userId, path) && path!.startsWith(`${userId}/variants/`);

async function storePair(deps: VariantDeps, stem: string, png: Uint8Array): Promise<{ image: string; thumb: string | null } | null> {
  const image = `${stem}-cutout.png`;
  if (!(await deps.store.write(image, png, "image/png"))) return null;
  const small = await deps.codec.thumb(png).catch(() => null);
  const thumb = small && (await deps.store.write(`${stem}-thumb.png`, small, "image/png")) ? `${stem}-thumb.png` : null;
  return { image, thumb };
}

const none = (note: string | null, missing?: VariantImage["missing"]): VariantImage => ({
  mode: "none",
  image_path: null,
  thumb_path: null,
  recolor_quality: null,
  reasons: [],
  note,
  ...(missing ? { missing } : {}),
});

/**
 * Makes the variant's picture. "recolor" never fails the request: a missing or unreadable source cutout, or one that
 * still has its background, falls back to "none" with a note. "ai" fails cleanly (and spends nothing) at the Google
 * cap or the user's allowance; the caller decides whether that stops the whole request.
 */
export async function variantImage(deps: VariantDeps, source: SourceRow, mode: VariantImageMode, colorName: ColorName, colorHex: string): Promise<VariantImage | Failure> {
  if (mode === "none") return none(null);
  const sourcePath = source.cutout_path;
  // don't touch / the user check on the path: a row's cutout_path is data, and the store would read any key.
  if (!isOwnPath(deps.userId, sourcePath)) return none("The source has no picture to start from, so the variant shows a colour swatch.", "no_source");

  if (mode === "ai") {
    const spent = await deps.googleSpend();
    if (spent === null || spent >= deps.googleCapUsd) return fail("budget", `The monthly Google budget ($${deps.googleCapUsd}) is used up; AI redraws resume next month. The free recolour still works.`);
    if (!(await deps.aiAllowed())) return fail("quota", "This user's monthly allowance is used up; Roy can raise it. The free recolour still works.");
    const bytes = await deps.store.read(sourcePath);
    if (!bytes) return fail("storage", "The source picture could not be read.");
    const drawn = await deps.enhance(bytes, sourcePath.endsWith(".png") ? "image/png" : "image/jpeg", variantPrompt(source.name, colorName, colorHex));
    await deps.db.logAiCall(deps.userId, drawn.log);
    if (!drawn.png) return fail("ai_failed", `The AI redraw failed: ${drawn.log.error ?? "unknown"}`);
    const clear = (await deps.codec.clearWhite(drawn.png).catch(() => null)) ?? drawn.png;
    const stored = await storePair(deps, variantStem(deps), clear);
    if (!stored) return fail("storage", "The redraw could not be stored.");
    return { mode: "ai", image_path: stored.image, thumb_path: stored.thumb, recolor_quality: null, reasons: [], note: null };
  }

  const bytes = await deps.store.read(sourcePath);
  const decoded = bytes ? await deps.codec.decode(bytes).catch(() => null) : null;
  if (!decoded) return none("The source picture could not be read, so the variant shows a colour swatch.", "unreadable");
  // A crop whose background was never removed is opaque everywhere: recolouring it would tint the floor and the
  // closet behind the garment too.
  let transparent = 0;
  for (let i = 3; i < decoded.rgba.length; i += 4) if (decoded.rgba[i]! < 128) transparent++;
  if (transparent < decoded.rgba.length / 4 / 50) return none("The source picture still has its background, so it cannot be recoloured; the variant shows a colour swatch (an AI redraw can draw it).", "has_background");
  const out = recolorPixels(decoded.rgba, colorHex);
  if (!out) return none("The source picture has no garment pixels to recolour.", "empty");
  const png = await deps.codec.encodePng(decoded.width, decoded.height, out.pixels);
  const stored = await storePair(deps, variantStem(deps), png);
  if (!stored) return fail("storage", "The recoloured picture could not be stored.");
  const q = recolorQuality(out.stats, source.tags.pattern);
  return { mode: "recolor", image_path: stored.image, thumb_path: stored.thumb, recolor_quality: q.quality, reasons: q.reasons, note: null };
}

export type CreatedVariant = {
  ok: true;
  id: string;
  name: string;
  tags: ItemTags;
  image: VariantImage;
  source_archived: boolean;
};

/**
 * Loads the source (this user's only), builds the tags, makes or reuses the picture, and inserts the variant.
 * `image` given: an earlier preview's picture, reused (paths must be this user's variant pictures), so the app's
 * "save" never recolours or pays twice. A failed insert leaves only an unreferenced picture behind.
 */
export async function createVariant(deps: VariantDeps, input: DuplicateRequest, image?: VariantImage): Promise<CreatedVariant | Failure> {
  const source = await deps.db.loadSource(deps.userId, input.source_id);
  if (!source) return fail("not_found", "No garment with that id in this wardrobe.");
  const tags = variantTags(source.tags, input.color_name, input.color_hex, input.tags);
  if (!tags.success) return fail("bad_tags", `Invalid tags: ${tags.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);

  let picture: VariantImage | Failure;
  if (image) {
    const ok = (image.image_path === null || isOwnVariantPath(deps.userId, image.image_path)) && (image.thumb_path === null || isOwnVariantPath(deps.userId, image.thumb_path));
    picture = ok ? image : fail("storage", "That picture is not one of this user's variant pictures.");
  } else {
    picture = await variantImage(deps, source, input.image, input.color_name, input.color_hex);
  }
  if ("reason" in picture) return picture;
  const pic = picture;

  const t = tags.data;
  const name = input.name?.trim() || variantName(source.name, source.tags.color_name, input.color_name);
  const inserted = await deps.db.insertItem({
    // don't touch / the variant belongs to the caller, never to whoever the source row names.
    user_id: deps.userId,
    variant_of: source.id,
    name,
    brand: source.brand,
    notes: null,
    tags: t,
    category: t.category,
    subcategory: t.subcategory,
    color_hex: t.color_hex,
    color_name: t.color_name,
    pattern: t.pattern,
    material: t.material,
    formality: t.formality,
    seasons: t.seasons,
    temp_min_c: t.temp_min_c,
    temp_max_c: t.temp_max_c,
    modesty_flags: t.modesty_flags,
    status: "active",
    availability: "home",
    // don't touch / the source's own value, not a new "variant": item_source is a closed enum in the app's ItemSchema,
    // and an app build from before this change would fail to parse the whole wardrobe on one unknown value.
    // variant_of is what marks a variant.
    source: source.source,
    cutout_path: pic.image_path,
    thumb_path: pic.thumb_path,
  });
  if ("error" in inserted) return fail("insert", `The variant was not saved: ${inserted.error}`);
  return { ok: true, id: inserted.id, name, tags: t, image: pic, source_archived: source.status === "archived" };
}
