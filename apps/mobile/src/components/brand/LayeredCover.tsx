import { Image } from "expo-image";
import { useEffect, useRef } from "react";
import { Platform, useWindowDimensions, View } from "react-native";
import { Swatch } from "../ui/Swatch";
import { Meta } from "../ui/Type";
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import chinos from "../../../assets/cover/layers/chinos.webp";
import loafers from "../../../assets/cover/layers/loafers.webp";
import shirt from "../../../assets/cover/layers/shirt.webp";
import sweater from "../../../assets/cover/layers/sweater.webp";
import { motion } from "../../theme/tokens";
import { timing } from "../ui/interaction";
import {
  COVER_FRAME,
  COVER_LAYERS,
  POSES,
  heroProgress,
  LABEL_SIDE,
  labelOpacity,
  layerAt,
  offsetOf,
  revealProgress,
  type CoverLayer,
  type LayerId,
  type PoseName,
} from "./coverLayers";

const SOURCES: Record<LayerId, number> = { sweater, shirt, chinos, loafers };
const ASPECT = COVER_FRAME.width / COVER_FRAME.height;
// The arrival's rise, in screen px: DESIGN.md "state", 8 → 0.
const RISE = 8;
// The scroll scrub eases like everything else (DESIGN.md: ease-out is the only easing).
const scrub = Easing.bezierFn(...motion.easeOut);

/**
 * Where the cover sits and what moves it.
 * `hero`: the sign-in cover. Its garments rise at different speeds as it scrolls away, and on a desktop they lean
 * toward the mouse; that difference in speed is the depth. `heroHeight` is the hero's measured height.
 * `chapter`: a picture in the story under the sign-in. It moves into `pose` as it scrolls up to the window's middle.
 * `top` is its measured top in page coordinates.
 */
/** A garment's caption in the "spread" chapter: its kind and its colour, as a wardrobe tile shows them. */
export type CoverLabel = { text: string; color: string };

export type CoverMode =
  | { kind: "hero"; heroHeight: SharedValue<number> }
  | { kind: "chapter"; pose: PoseName; top: SharedValue<number>; labels?: Partial<Record<LayerId, CoverLabel>> };

/**
 * The sign-in's men's outfit laid flat (generated in Google Flow, design/cover/2026-11-25-sign-in-cover.md), as four
 * garments stacked on one another, so each can move on its own: the layered depth of a scroll site, built from the
 * cut-out the app already had (split by scripts/split-cover.py, no image model, no cost). At rest it is the old cover,
 * pixel for pixel.
 *
 * Nothing shows until all four layers have loaded, then they arrive together (DESIGN.md "a look arrives as one
 * picture"): the hero back to front, 40ms apart, rising 8px; a chapter in one fade. Bundled with the app: no network,
 * no account, nothing to fail. Decoration only: hidden from screen readers, the text beside it carries the meaning.
 * Reduced motion: the arrival is a fade, nothing follows the scroll or the mouse, and a chapter simply shows its pose.
 * @param scrollY - the page's scroll offset (a shared value from the page's scroll handler).
 * @param mode - hero or chapter, see {@link CoverMode}.
 * @param heightShare - the tallest the picture may be, as a share of the window's height; it never crops.
 */
export function LayeredCover({ scrollY, mode, heightShare }: { scrollY: SharedValue<number>; mode: CoverMode; heightShare: number }) {
  const { height: viewport } = useWindowDimensions();
  const reduce = useReducedMotion();
  const maxHeight = Math.round(viewport * heightShare);
  // Frame px → screen px; set from the frame's own layout, so the layers never wait on React state.
  const unit = useSharedValue(0);
  const arrived = useSharedValue(0);
  const pointerX = useSharedValue(0);
  const pointerY = useSharedValue(0);
  const hero = mode.kind === "hero";

  // All four in, or the cap after the first one: one slow file must not leave the cover empty.
  const loaded = useRef(0);
  const cap = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onArrive = () => {
    loaded.current += 1;
    if (loaded.current >= COVER_LAYERS.length) arrived.set(1);
    else if (loaded.current === 1) cap.current = setTimeout(() => arrived.set(1), motion.arrivalCapMs);
  };
  useEffect(
    () => () => {
      if (cap.current) clearTimeout(cap.current);
    },
    [],
  );

  // A mouse on a desktop: the garments lean toward it, each by its depth. Touch screens never get this (they have
  // no resting pointer), and neither does reduced motion.
  useEffect(() => {
    if (!hero || reduce || Platform.OS !== "web" || typeof window === "undefined") return;
    if (!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) return;
    const follow = timing(motion.layoutMs);
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      pointerX.set(withTiming((e.clientX / window.innerWidth) * 2 - 1, follow));
      pointerY.set(withTiming((e.clientY / window.innerHeight) * 2 - 1, follow));
    };
    const onLeave = () => {
      pointerX.set(withTiming(0, follow));
      pointerY.set(withTiming(0, follow));
    };
    window.addEventListener("pointermove", onMove);
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, [hero, reduce, pointerX, pointerY]);

  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ alignItems: "center" }}>
      <View
        style={{ width: "100%", maxWidth: maxHeight * ASPECT, aspectRatio: ASPECT }}
        onLayout={(e) => unit.set(e.nativeEvent.layout.width / COVER_FRAME.width)}
      >
        {COVER_LAYERS.map((layer, index) => (
          <LayerView
            key={layer.id}
            layer={layer}
            order={index}
            mode={mode}
            scrollY={scrollY}
            viewport={viewport}
            unit={unit}
            arrived={arrived}
            pointerX={pointerX}
            pointerY={pointerY}
            reduce={reduce}
            onArrive={onArrive}
          />
        ))}
      </View>
    </View>
  );
}

type LayerProps = {
  layer: CoverLayer;
  order: number;
  mode: CoverMode;
  scrollY: SharedValue<number>;
  viewport: number;
  unit: SharedValue<number>;
  arrived: SharedValue<number>;
  pointerX: SharedValue<number>;
  pointerY: SharedValue<number>;
  reduce: boolean;
  onArrive: () => void;
};

function LayerView({ layer, order, mode, scrollY, viewport, unit, arrived, pointerX, pointerY, reduce, onArrive }: LayerProps) {
  const entry = useSharedValue(0);
  const hero = mode.kind === "hero";
  const heroHeight = hero ? mode.heroHeight : null;
  const top = hero ? null : mode.top;
  const pose = hero ? null : POSES[mode.pose];
  const label = hero ? undefined : mode.labels?.[layer.id];

  useAnimatedReaction(
    () => arrived.get(),
    (now, before) => {
      if (now !== 1 || before === 1) return;
      if (reduce || !hero) {
        entry.set(withTiming(1, timing(motion.stateMs)));
        return;
      }
      // Back to front, 40ms apart: 280 + 3 x 40 = 400ms in all, inside DESIGN.md's 500ms ceiling.
      entry.set(withDelay(order * motion.staggerMs, withTiming(1, timing(motion.layoutMs))));
    },
  );

  // How far into its pose the chapter is; the hero has none.
  const t = useDerivedValue(() =>
    reduce ? 1 : top ? scrub(revealProgress(scrollY.get(), viewport, top.get(), unit.get() * COVER_FRAME.height)) : 0,
  );

  const style = useAnimatedStyle(() => {
    const k = unit.get();
    const shift = layerAt(pose, layer.id, t.get());
    const off = reduce
      ? { dx: shift.dx, dy: shift.dy }
      : offsetOf(layer, shift, heroHeight ? heroProgress(scrollY.get(), heroHeight.get()) : 0, pointerX.get(), pointerY.get());
    const e = entry.get();
    const rise = hero && !reduce ? (1 - e) * RISE : 0;
    return {
      opacity: e * shift.opacity,
      transform: [{ translateX: off.dx * k }, { translateY: off.dy * k + rise }, { scale: shift.scale }],
    };
  });

  const labelStyle = useAnimatedStyle(() => ({ opacity: labelOpacity(t.get()) }));

  const { x, y, w, h } = layer.box;
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: `${(x / COVER_FRAME.width) * 100}%`,
          top: `${(y / COVER_FRAME.height) * 100}%`,
          width: `${(w / COVER_FRAME.width) * 100}%`,
          height: `${(h / COVER_FRAME.height) * 100}%`,
        },
        style,
      ]}
    >
      <Image source={SOURCES[layer.id]} contentFit="fill" style={{ width: "100%", height: "100%" }} onLoad={onArrive} onError={onArrive} />
      {label ? (
        // Twice the garment's width and centred on it, so a word longer than a narrow garment (the loafers) stays on
        // one line instead of wrapping into a column.
        <Animated.View
          style={[
            { position: "absolute", left: "-50%", right: "-50%", alignItems: "center" },
            LABEL_SIDE[layer.id] === "above" ? { bottom: "100%", paddingBottom: 8 } : { top: "100%", paddingTop: 8 },
            labelStyle,
          ]}
        >
          <View className="flex-row items-center" style={{ gap: 4 }}>
            <Swatch color={label.color} size={12} accessibilityLabel={label.text} />
            <Meta tone="text-ink-soft" numberOfLines={1}>
              {label.text}
            </Meta>
          </View>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
