import type { PairWeights } from "@fit-check/engine";
import type { Availability, Item } from "@fit-check/schema";
import { Image, type ImageLoadEventData } from "expo-image";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BackHandler, Platform, View, useWindowDimensions } from "react-native";
import Animated, { useAnimatedRef } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ItemArt, useGarmentPicture } from "../../components/item-art/ItemArt";
import { openPhotoSettings } from "../photos/pickPhotos";
import { useHoldUpdates } from "../update/updateController";
import { Button, Display, PhotoIssueLine, StatusLine, usePulse, WaitLine } from "../../components/ui";
import { useRtl } from "../../components/ui/interaction";
import { tileTone } from "../../theme/tileTone";
import { colors, layout, motion } from "../../theme/tokens";
import type { ItemEdits } from "./edit";
import { heroGeometry } from "./geometry";
import { ItemActions, type ImageStatus } from "./ItemActions";
import { ItemDetails } from "./ItemDetails";
import type { Writing } from "./useTextWriting";
import { flyFrom } from "./transition";
import { useItemFlight } from "./useItemFlight";
import { spoken } from "./a11y";

/** ItemArt draws into a square viewBox, centred. */
const DRAWING_ASPECT = 1;
/** Hero buttons sit this far in from the hero's corner (below the safe area on a phone). Spacing-scale value. */
const CORNER = 12;
/** Space above the details on a phone, under the hero. */
const DETAILS_TOP = 32;
/** Room under the last section so it can scroll clear of the home indicator. */
const BOTTOM_AIR = 64;
/** Paint layers: the flying picture passes over the details, the two buttons sit over the picture. */
const HERO_LAYER = 1;
const BUTTONS_LAYER = 2;

type Props = {
  id: string | undefined;
  items: Item[];
  pairWeights: PairWeights;
  onAvailability?: (itemId: string, next: Availability) => Promise<void>;
  edits?: ItemEdits;
};

const fill = { position: "absolute", top: 0, bottom: 0, start: 0, end: 0 } as const;

/**
 * The item screen (DESIGN.md section 3 "פריט"): the picture on its own tile tone, 56% of a phone screen and edge to
 * edge, arriving by the shared element; back and more as two ivory squares over it; the details below (or, from
 * 900px, in the end column beside a held picture). The route is a transparent modal above the tabs, so whatever
 * opened it stays visible underneath until the ivory page has faded in.
 */
export function ItemView({ id, items, pairWeights, onAvailability, edits }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const rtl = useRtl();
  const { width: windowW, height: windowH } = useWindowDimensions();
  const item = useMemo(() => items.find((i) => i.id === id), [items, id]);
  // The thumbnail the screen opened with, usually in the cache already from the tile it came from: the picture is there
  // at once and sharpens in place. A picture made while the screen is open (a redraw, a new photo) is not previewed:
  // its slow reveal is of the finished image, and a second image arriving would cut the fade short.
  const [openedWith] = useState(item?.thumb_path ?? null);
  const heroSource = useGarmentPicture(item?.cutout_path, item?.thumb_path === openedWith ? openedWith : null, true);
  const geo = heroGeometry(windowW, windowH, rtl);
  const heroTone = tileTone(item?.tags.color_hex);
  // A deep link has nothing beneath it: back alone faded the page out and left a blank screen (seen 2026-11-18),
  // so it lands on Today, the app's opening screen.
  const goBack = useCallback(() => (router.canGoBack() ? router.back() : router.replace("/")), [router]);
  const flight = useItemFlight(id, geo, heroTone, goBack);
  const { close: fly, onAspect, onCopyShown } = flight;
  // Every way out this screen starts asks the text writing first (DESIGN.md section 4, "כתיבה במקום"): an open change
  // is saved, and the flight back starts only once it is saved; a failed save keeps the screen. ItemDetails fills it.
  const leaveWriting = useRef<Writing["requestLeave"] | null>(null);
  const leave = useCallback((proceed: () => void) => (leaveWriting.current ? leaveWriting.current(proceed) : proceed()), []);
  // Removing the item archives it, which closes the screen: it asks the same question first, with its own decision.
  const beforeRemove = useCallback(
    (archive: () => void, refused: () => void) => (leaveWriting.current ? leaveWriting.current(archive, refused, true) : archive()),
    []
  );
  const close = useCallback(() => leave(() => void fly()), [leave, fly]);
  const scroll = useAnimatedRef<Animated.ScrollView>();
  const [actionsOpen, setActionsOpen] = useState(false);
  const [imageStatus, setImageStatus] = useState<ImageStatus | null>(null);
  // The picture is being redone in place: it pulses until the new one is there, which then fades in slowly. Only
  // then: a fade on the first display would fight the shared-element flight (the origin hides on display).
  const redoing = imageStatus?.kind === "replacing" || imageStatus?.kind === "recutting";
  const heroPulse = usePulse(redoing);
  const [revealNext, setRevealNext] = useState(false);
  const reportImage = useCallback((next: ImageStatus | null) => {
    if (next?.kind === "replacing" || next?.kind === "recutting") setRevealNext(true);
    // No new picture is coming: the next change of address is an ordinary one and takes no slow fade.
    if (next?.kind === "failed") setRevealNext(false);
    setImageStatus(next);
  }, []);
  // A reload mid-upload would lose the new picture; the automatic updater offers instead (#102).
  useHoldUpdates(imageStatus?.kind === "replacing" || imageStatus?.kind === "recutting");

  useEffect(() => {
    // Hardware back is an Android thing; react-native-web's BackHandler is a stub that logs an error.
    if (Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      void close();
      return true;
    });
    return () => sub.remove();
  }, [close]);

  // No photo, or one that neither store has: the drawing stands in, and the flight must hear of it as it would of a
  // photo, or the hero stays hidden behind it.
  const drawing = item !== undefined && (!heroSource.uri || heroSource.gone);
  useEffect(() => {
    if (!drawing) return;
    onAspect(DRAWING_ASPECT);
    // A drawing is painted with the first frame, nothing to wait for.
    onCopyShown();
  }, [drawing, id, onAspect, onCopyShown]);

  /** Another item from "goes with": measure the pressed garment first so the next screen flies from it. */
  const openOther = (scope: string, otherId: string) =>
    // This screen stays mounted under the next one, so no navigator event would hold it: ask first.
    leave(() => {
      void flyFrom(scope, otherId).then(() => router.push({ pathname: "/item/[id]", params: { id: otherId } }));
    });

  const { ground, pad } = geo;
  const originTone = flight.origin?.tone;
  const hero = item ? (
    <View
      pointerEvents="none"
      accessible
      accessibilityRole="image"
      accessibilityLabel={spoken(item.name)}
      style={{ position: "absolute", start: geo.start, top: ground.y, width: ground.width, height: ground.height, zIndex: HERO_LAYER }}
    >
      <Animated.View style={[fill, { backgroundColor: colors[heroTone] }, flight.groundStyle]}>
        {originTone && originTone !== heroTone ? <Animated.View style={[fill, { backgroundColor: colors[originTone] }, flight.originToneStyle]} /> : null}
      </Animated.View>
      <Animated.View style={[{ position: "absolute", top: pad, bottom: pad, start: pad, end: pad }, flight.imageStyle]}>
        <Animated.View style={[{ flex: 1 }, heroPulse]}>
          {/* Asked for again after it could not be had (pictureRetry.ts): the drawing stays beneath until it is here. */}
          {heroSource.uri && heroSource.gone ? (
            <View style={fill}>
              <ItemArt tags={item.tags} />
            </View>
          ) : null}
          {heroSource.uri ? (
            <Image
              // don't touch / it ends on the full cutout, never the thumbnail: the hero is the largest the picture is ever
              // shown. The thumbnail only stands in until the cutout is here.
              source={{ uri: heroSource.uri }}
              onError={heroSource.onError}
              contentFit="contain"
              cachePolicy="memory-disk"
              onLoad={(e: ImageLoadEventData) => {
                const { width, height } = e.source;
                if (heroSource.first && width > 0 && height > 0) onAspect(height / width);
                heroSource.onLoad();
              }}
              // don't touch / `first`: a fade given to the full cutout still on its way made the web drop the thumbnail
              // and left the hero empty when a recut was asked for early (independent check, 2026-12-23).
              transition={revealNext && heroSource.first ? { duration: motion.screenMs, effect: "cross-dissolve" } : undefined}
              // The copy is on screen: the origin's picture can go now (useItemFlight).
              onDisplay={() => {
                onCopyShown();
                if (!redoing) setRevealNext(false);
              }}
              style={{ width: "100%", height: "100%" }}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <ItemArt tags={item.tags} />
          )}
        </Animated.View>
      </Animated.View>
    </View>
  ) : null;

  const status = imageStatus ? (
    imageStatus.kind === "replacing" ? (
      <WaitLine message={t("item.edit.replacing")} clock />
    ) : imageStatus.kind === "recutting" ? (
      <WaitLine message={t("item.recut.busy")} clock />
    ) : imageStatus.kind === "kept-uncut" ? (
      <StatusLine message={t("item.image.keptUncut")} action={{ label: t("ui.close"), onPress: () => setImageStatus(null) }} />
    ) : imageStatus.kind === "photo" ? (
      <PhotoIssueLine issue={imageStatus.issue} source={imageStatus.source} onRetry={imageStatus.retry} onOpenSettings={openPhotoSettings} onDismiss={() => setImageStatus(null)} />
    ) : imageStatus.retry ? (
      <StatusLine
        variant="error"
        message={imageStatus.message}
        action={{ label: t("item.recut.retry"), onPress: imageStatus.retry }}
        secondaryAction={{ label: t("ui.close"), onPress: () => setImageStatus(null) }}
      />
    ) : (
      <StatusLine variant="error" message={imageStatus.message} action={{ label: t("ui.close"), onPress: () => setImageStatus(null) }} />
    )
  ) : null;

  const details = item ? (
    <ItemDetails
      item={item}
      items={items}
      pairWeights={pairWeights}
      onAvailability={onAvailability}
      edits={edits}
      imageStatus={status}
      onOpenOther={openOther}
      onScrollTop={() => scroll.current?.scrollTo({ y: 0, animated: true })}
      bleed={!geo.desktop}
      leaveRef={leaveWriting}
    />
  ) : (
    <Display level={1}>{t("item.notFound")}</Display>
  );

  // Desktop: the details column starts beside the picture; the page is capped at 1200 and centred.
  const column = geo.column
    ? { width: "100%" as const, maxWidth: layout.maxContentWidthWide, alignSelf: "center" as const, paddingStart: geo.column.offsetStart, paddingEnd: 32, paddingTop: ground.y + 64 }
    : { width: "100%" as const, maxWidth: layout.maxContentWidth, alignSelf: "center" as const, paddingTop: (item ? ground.height : insets.top + 64) + DETAILS_TOP };

  // The buttons sit on the hero's corners: below the safe area on a phone, inside the held picture on desktop. On a
  // phone they scroll away with the picture: held over the text they cut into the name (looked at, 2026-11-18).
  const buttonsTop = geo.desktop ? ground.y + CORNER : insets.top + CORNER;
  const buttons = (
    <Animated.View
      pointerEvents="box-none"
      style={[
        {
          position: "absolute",
          top: buttonsTop,
          start: geo.start + CORNER,
          width: geo.desktop ? ground.width - 2 * CORNER : windowW - 2 * CORNER,
          zIndex: BUTTONS_LAYER,
        },
        flight.fadeStyle,
      ]}
    >
      <View pointerEvents="box-none" className="flex-row justify-between">
        <Button variant="icon" surface icon="arrow_back" accessibilityLabel={t("item.close")} onPress={() => void close()} />
        {item && edits ? <Button variant="icon" surface icon="more_horiz" accessibilityLabel={t("item.more")} onPress={() => setActionsOpen(true)} /> : null}
      </View>
    </Animated.View>
  );

  return (
    <View style={{ flex: 1 }}>
      {/* The ivory page fades in over the screen underneath: "the rest fades" while the picture travels. */}
      <Animated.View pointerEvents="none" style={[fill, { backgroundColor: colors.ivory }, flight.fadeStyle]} />
      {/* don't touch / the buttons come first in the tree on both layouts: tree order is the keyboard and reading
          order, so Back and More are the first two stops, then the details (verification N2). The layers (zIndex)
          keep the paint order: the flying picture over the text, the buttons over the picture. */}
      {geo.desktop ? buttons : null}
      <Animated.ScrollView
        ref={scroll}
        onScroll={flight.onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: insets.bottom + BOTTOM_AIR }}
        // Native writing (DESIGN.md section 4): iOS insets the scroll by the keyboard and keeps the focused field in
        // view; a tap on "שמירה" with the keyboard up must press it, not only dismiss the keyboard.
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
      >
        {geo.desktop ? null : buttons}
        <View style={column}>
          <Animated.View style={[{ paddingHorizontal: geo.desktop ? 0 : layout.gutter }, flight.contentStyle]}>{details}</Animated.View>
        </View>
        {geo.desktop ? null : hero}
      </Animated.ScrollView>
      {/* Desktop: held in its column while the details scroll. */}
      {geo.desktop ? hero : null}
      {item && edits ? (
        <ItemActions item={item} edits={edits} open={actionsOpen} onClose={() => setActionsOpen(false)} onRemoved={() => void close()} beforeRemove={beforeRemove} onImageStatus={reportImage} />
      ) : null}
    </View>
  );
}
