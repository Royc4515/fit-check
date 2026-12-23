/**
 * Where a stored garment image is read from. Pure (no Supabase client, no env) so it is unit-tested; the hook that
 * binds it to the app's configuration lives in `ItemArt.tsx`.
 */

/** The address to try first and the one to fall back to when it cannot be read. */
export type CutoutUrls = { primary: string; fallback: string | null };

/**
 * Builds the addresses of one stored image.
 *
 * With an R2 base, R2 is tried first and the Supabase bucket is the fallback: the images that existed on 2026-11-22
 * were copied to R2, but uploads still land in Supabase until the write path moves too, so a new garment is only in
 * Supabase. Without an R2 base, Supabase is the only address.
 *
 * @param path object key inside the `cutouts` bucket, as stored in `items.cutout_path` / `thumb_path`
 * @param r2Base public R2 origin without a trailing slash, or null when R2 is not configured
 * @param supabaseUrl maps a key to its public Supabase Storage address
 */
export function cutoutUrls(path: string, r2Base: string | null, supabaseUrl: (path: string) => string): CutoutUrls {
  if (!r2Base) return { primary: supabaseUrl(path), fallback: null };
  return { primary: `${r2Base}/${path.replace(/^\/+/, "")}`, fallback: supabaseUrl(path) };
}

/**
 * The address to show, given which primary address (if any) has already failed to load.
 *
 * Keyed by the failed address rather than a boolean so a recycled view that moves to another image starts from that
 * image's primary again without an effect to reset it.
 */
export function shownUri(urls: CutoutUrls, failedPrimary: string | null): string {
  return failedPrimary === urls.primary && urls.fallback !== null ? urls.fallback : urls.primary;
}

/** Long edge, in pixels, of a stored light picture (`worker/cloudflare/index.js`, THUMB_EDGE). */
const LIGHT_EDGE = 800;
/** The same for a colour variant's, which the server makes itself (`_shared/variantLive.ts`): a PNG 400 px wide. */
const VARIANT_EDGE = 400;
/**
 * How large the light picture at this path is. A garment cut by the fallback service while Cloudflare was down has a
 * 400 px one that nothing marks, so it shows a little soft on Today: rare, and better than the full 850 KB for all.
 */
const lightEdge = (thumbPath: string | null) => (thumbPath !== null && /\/variants\/.*\.png$/.test(thumbPath) ? VARIANT_EDGE : LIGHT_EDGE);
/**
 * A garment smaller than this on screen (its box's longer side, in layout points) stays on the thumbnail whatever the
 * screen's density and the thumbnail's size: with 400 px ones, pixels alone sent the trousers of every outfit tile to
 * the full cutout (158 points on a 2.75x phone is 434 pixels; independent check, 2026-12-23).
 */
const SMALL_BOX = 200;

/**
 * Whether a box needs the full cutout, or the thumbnail already fills it.
 *
 * @param longEdge the box's longer side in layout points; null while it is not measured yet (then no: the thumbnail
 *   comes first in any case, and a full image asked for by a guess could not be taken back)
 * @param pixelRatio device pixels per layout point
 * @param thumbPath the garment's `thumb_path`, which tells how large its light picture is
 */
export function needsFullCutout(longEdge: number | null, pixelRatio: number, thumbPath: string | null): boolean {
  return longEdge !== null && longEdge >= SMALL_BOX && longEdge * pixelRatio > lightEdge(thumbPath);
}

/** What is known of one stored image: not back yet, on screen, or in neither store. */
export type PictureState = "waiting" | "loaded" | "lost";

/**
 * Which of a garment's two stored images to ask for now: the thumbnail first (about 35 KB), then, where the box is
 * large enough to tell, the full cutout (about 850 KB, up to 2 MB) in its place. `none`: neither can be read.
 *
 * A thumbnail that cannot be read gives way to the cutout whatever the size, and a cutout that cannot be read leaves
 * the thumbnail standing: a garment with one readable image is never shown as a drawing.
 */
export function pictureToShow(args: { hasThumb: boolean; thumb: PictureState; full: PictureState; wantFull: boolean }): "thumb" | "full" | "none" {
  const { hasThumb, thumb, full, wantFull } = args;
  if (!hasThumb || thumb === "lost") return full === "lost" ? "none" : "full";
  return thumb === "loaded" && wantFull && full !== "lost" ? "full" : "thumb";
}
