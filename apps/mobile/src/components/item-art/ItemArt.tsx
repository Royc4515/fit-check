import type { ItemTags } from "@fit-check/schema";
import { Image } from "expo-image";
import { useId, useState, useSyncExternalStore } from "react";
import { supabase } from "../../lib/supabase";
import {
  afterFailure,
  cutoutUrls,
  pictureStates,
  pictureToShow,
  shownUri,
  type CutoutUrls,
  type PictureRecord,
  type SourceFailure,
} from "./cutoutSource";
import { onPictureRound, pictureRound, pictureWasLost } from "./pictureRetry";
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Pattern, Rect } from "react-native-svg";
import { SHAPES } from "./shapes";

/** Mixes a hex colour toward black by `amount` (0..1). Used for outlines so white shirts stay visible on ivory. */
export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 255) * (1 - amount));
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("")}`;
}

/** Perceived lightness 0..1, to decide how strong the outline must be against the ivory ground. */
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

type Props = {
  tags: ItemTags;
  /** Path in the public `cutouts` bucket. When set, the real photo is shown instead of the drawing. */
  cutoutPath?: string | null;
};

const R2_PUBLIC_URL = process.env.EXPO_PUBLIC_R2_PUBLIC_URL?.trim().replace(/\/+$/, "") || null;

const supabaseCutoutUrl = (path: string) => supabase.storage.from("cutouts").getPublicUrl(path).data.publicUrl;

/** Both addresses of a stored garment image under this build's configuration (see `cutoutUrls`). */
export function cutoutSources(path: string): CutoutUrls {
  return cutoutUrls(path, R2_PUBLIC_URL, supabaseCutoutUrl);
}

/**
 * First address of a stored garment image (R2 when EXPO_PUBLIC_R2_PUBLIC_URL is set, else the Supabase bucket).
 * For an `<Image>` of a garment, use `useCutoutSource` instead so a key missing from R2 still shows.
 */
export function cutoutUrl(path: string): string {
  return cutoutSources(path).primary;
}

const noop = () => {};

/** The round of attempts (`pictureRetry.ts`), re-rendering when a new one starts. */
const usePictureRound = () => useSyncExternalStore(onPictureRound, pictureRound, pictureRound);

/**
 * The address to give an `<Image>` for a stored garment, and the `onError` that moves it to the Supabase copy when the
 * R2 copy cannot be read. Call it unconditionally (it is a hook); a null path gives a null uri.
 *
 * Failure modes: with no address left the uri is null until the next round (`pictureRetry.ts`), and the caller shows
 * its own placeholder.
 */
export function useCutoutSource(path: string | null | undefined): { uri: string | null; onError: () => void } {
  const [failure, setFailure] = useState<SourceFailure | null>(null);
  const round = usePictureRound();
  if (!path) return { uri: null, onError: noop };
  const urls = cutoutSources(path);
  return {
    // don't touch / null, so that the `<Image>` is unmounted: on the web, one with a transition keeps the elements that
    // failed, brings the old one back for a new attempt and never reports again: a tile stayed blank for good
    // (independent check, 2026-12-23).
    uri: failure?.primary === urls.primary && failure.lostIn === round ? null : shownUri(urls, failure, round),
    onError: () => {
      const next = afterFailure(urls, failure, round);
      if (next.lostIn !== null) pictureWasLost();
      if (failure?.primary !== next.primary || failure.lostIn !== next.lostIn) setFailure(next);
    },
  };
}

/**
 * Full cutouts that have loaded since the app started; expo-image has them in its cache, so a second screen showing
 * the same garment starts sharp instead of going back through the thumbnail (the item screen opens over the very
 * picture it was opened from). Module state on purpose: it mirrors that cache, which is the app's too.
 */
const fullInCache = new Set<string>();

/**
 * A garment's picture that is there quickly and then sharp: the address to give one `<Image>`, moving from the
 * thumbnail to the full cutout once the thumbnail is on screen (`pictureToShow`). expo-image keeps the picture it has
 * until the next one has loaded, so give both the same `recyclingKey` and nothing blinks.
 *
 * `first` is false only for the full cutout that replaces a thumbnail already shown: the garment has arrived, and its
 * shape is known. `gone` means neither image could be read from either store and the drawing stands in; with a `uri`
 * beside it, a new attempt is under way (`pictureRetry.ts`): render the `<Image>` over the drawing.
 *
 * @param wantFull false where the thumbnail fills the box (`needsFullCutout`)
 */
export function useGarmentPicture(
  cutoutPath: string | null | undefined,
  thumbPath: string | null | undefined,
  wantFull: boolean,
): { uri: string | null; gone: boolean; first: boolean; onLoad: () => void; onError: () => void } {
  // By path, not one flag per kind: a garment whose picture changes starts from the new one's own state.
  const [known, setKnown] = useState<Readonly<Record<string, PictureRecord>>>({});
  const round = usePictureRound();
  // Decided once per garment, when it first asks: a full cutout that another view loads meanwhile must not switch this
  // one in the middle of its own thumbnail.
  const [startsFull, setStartsFull] = useState({ path: cutoutPath, full: Boolean(cutoutPath && fullInCache.has(cutoutPath)) });
  if (startsFull.path !== cutoutPath) setStartsFull({ path: cutoutPath, full: Boolean(cutoutPath && fullInCache.has(cutoutPath)) });
  const thumb = useCutoutSource(thumbPath);
  const full = useCutoutSource(cutoutPath);
  const states = pictureStates(
    {
      hasThumb: Boolean(thumbPath),
      thumb: thumbPath ? known[thumbPath] : undefined,
      // No cutout at all is as good as lost, in every round.
      full: cutoutPath ? known[cutoutPath] : { lostIn: round },
    },
    round,
  );
  const skipThumb = startsFull.path === cutoutPath && startsFull.full && wantFull && states.full !== "lost";
  const show = pictureToShow({ hasThumb: Boolean(thumbPath) && !skipThumb, thumb: states.thumb, full: states.full, wantFull });
  const path = show === "thumb" ? thumbPath : cutoutPath;
  const source = show === "thumb" ? thumb : full;
  const mark = (record: PictureRecord) => {
    if (path && known[path] !== record) setKnown((cur) => ({ ...cur, [path]: record }));
  };
  return {
    uri: show === "none" ? null : source.uri,
    gone: states.drawn && Boolean(cutoutPath),
    first: show !== "full" || states.thumb !== "loaded",
    onLoad: () => {
      if (show === "full" && path) fullInCache.add(path);
      mark("loaded");
    },
    onError: () => {
      if (!path) return;
      const urls = cutoutSources(path);
      // The last address there was: this image is in neither store. Otherwise the second store is tried.
      if (source.uri === (urls.fallback ?? urls.primary)) mark({ lostIn: round });
      source.onError();
    },
  };
}

/**
 * The item drawn as a technical flat in its real colour and pattern. Fills its parent; the parent owns the frame
 * (ivory-deep ground, aspect ratio), exactly where a photo cutout will go later.
 */
export function ItemArt({ tags, cutoutPath }: Props) {
  const source = useCutoutSource(cutoutPath);
  if (cutoutPath && source.uri) {
    // don't touch / Roy, 2026-11-09: items added from photos showed the drawing instead of the photo he saved.
    // The drawing is only for items that have no image (the sheet import).
    return (
      <Image
        source={{ uri: source.uri }}
        onError={source.onError}
        contentFit="contain"
        cachePolicy="memory-disk"
        recyclingKey={cutoutPath}
        style={{ width: "100%", height: "100%" }}
        accessibilityIgnoresInvertColors
      />
    );
  }
  return <ItemDrawing tags={tags} />;
}

function ItemDrawing({ tags }: { tags: ItemTags }) {
  // don't touch / SVG ids are global on web: two shirts on one screen with the same pattern id would share (and
  // overwrite) each other's fill. useId gives a per-instance id; its colons are invalid inside url(#...).
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const shape = SHAPES[tags.subcategory];
  const fill = tags.color_hex;
  const light = luminance(fill) > 0.78;
  // Light garments need a firmer edge or they dissolve into the ivory ground; dark ones only a hint.
  const stroke = shade(fill, light ? 0.32 : 0.28);
  const accent = tags.secondary_color_hex ?? shade(fill, light ? 0.35 : 0.45);
  const patternId = `p${uid}`;
  const clipId = `c${uid}`;
  const hasPattern = tags.pattern !== "solid";

  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">
      <Defs>
        {/* The clip is referenced from inside the transformed group, so it is already in that group's space:
            giving it shape.fit too would apply the transform twice. */}
        <ClipPath id={clipId}>
          <Path d={shape.body} />
        </ClipPath>
        {hasPattern ? <FabricPattern id={patternId} pattern={tags.pattern} color={accent} /> : null}
      </Defs>
      <G transform={shape.fit}>
      <Path d={shape.body} fill={fill} />
      {hasPattern ? (
        <G clipPath={`url(#${clipId})`}>
          <Rect x="0" y="0" width="100" height="100" fill={`url(#${patternId})`} />
        </G>
      ) : null}
      {shape.overlays?.map((d) => <Path key={d} d={d} fill={fill} stroke={stroke} strokeWidth={1.1} />)}
      <Path d={shape.body} fill="none" stroke={stroke} strokeWidth={1.1} strokeLinejoin="round" />
      {shape.details?.map((d) => (
        <Path key={d} d={d} fill="none" stroke={stroke} strokeWidth={0.8} strokeLinecap="round" strokeLinejoin="round" opacity={0.85} />
      ))}
      {shape.dots?.map(([cx, cy]) => <Circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={1.1} fill={stroke} />)}
      </G>
    </Svg>
  );
}

function FabricPattern({ id, pattern, color }: { id: string; pattern: ItemTags["pattern"]; color: string }) {
  switch (pattern) {
    case "stripes":
      return (
        <Pattern id={id} patternUnits="userSpaceOnUse" width="5" height="5">
          <Rect x="0" y="0" width="1.6" height="5" fill={color} opacity={0.55} />
        </Pattern>
      );
    case "check":
      return (
        <Pattern id={id} patternUnits="userSpaceOnUse" width="8" height="8">
          <Rect x="0" y="0" width="8" height="2.4" fill={color} opacity={0.4} />
          <Rect x="0" y="0" width="2.4" height="8" fill={color} opacity={0.4} />
        </Pattern>
      );
    case "print":
      return (
        <Pattern id={id} patternUnits="userSpaceOnUse" width="7" height="7">
          <Circle cx="2" cy="2" r="1" fill={color} opacity={0.6} />
          <Circle cx="5.5" cy="5.5" r="0.8" fill={color} opacity={0.45} />
        </Pattern>
      );
    case "denim":
      return (
        <Pattern id={id} patternUnits="userSpaceOnUse" width="3" height="3">
          <Line x1="0" y1="3" x2="3" y2="0" stroke={color} strokeWidth={0.35} opacity={0.35} />
        </Pattern>
      );
    case "melange":
      return (
        <Pattern id={id} patternUnits="userSpaceOnUse" width="4" height="4">
          <Circle cx="1" cy="1" r="0.45" fill={color} opacity={0.3} />
          <Circle cx="3" cy="2.6" r="0.35" fill="#FFFFFF" opacity={0.25} />
        </Pattern>
      );
    default:
      return null;
  }
}
