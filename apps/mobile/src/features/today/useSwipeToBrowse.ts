import { useCallback, useRef } from "react";
import type { LayoutChangeEvent } from "react-native";
import { usePanGesture, type PanGestureConfig } from "react-native-gesture-handler";
import { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { selectionHaptic, timing, useRtl } from "../../components/ui/interaction";
import { motion } from "../../theme/tokens";

/** The clothes follow the finger at this share of its travel: weight, not a free slide. */
const FOLLOW = 0.6;
/** Release past this share of the surface's width turns to the next or previous look (DESIGN.md section 5: 30%). */
const THRESHOLD = 0.3;
/** Or a fling faster than this, px/s, either way, however short. */
const FLING = 800;
/** Horizontal travel before the pan claims the touch; vertical travel past FAIL hands it to the scroll view. */
const ACTIVATE = 12;
const FAIL = 12;
const RISE = 8;
/** A tap that ends within this long after a drag is the drag's release, not a press on a garment. */
const PRESS_GUARD_MS = 250;

/**
 * Swipe on the flat-lay = browse today's looks, the next one or back to the previous (DESIGN.md "שלב 5.8", which
 * replaces swipe-to-skip: a swipe records nothing; "skip" is the explicit answer in the adjust sheet).
 *
 * Direction: toward the START edge means "next" (left in LTR, right in RTL), the page-turn of each script: the
 * outgoing outfit leaves the way the reader's eye has already passed, the next one comes from where reading goes.
 * Toward the END edge means "previous".
 *
 * Pan + shared values only, all on the UI thread. Past 30% of the width or a fast fling the clothes leave the way
 * they were pushed, then `onNext` / `onPrev` runs, and the look now current enters with fade + 8px rise. Short of
 * that, a critically damped spring back with the finger's velocity. Reduced motion: nothing follows the finger and
 * the change is instant.
 *
 * @returns the gesture for a GestureDetector, the animated style for the garments layer, an onLayout for the
 * surface (the width the threshold is measured against), and `pressAllowed()`: false right after a drag, so the
 * release of a swipe that started on a garment does not also open that garment's sheet.
 */
export function useSwipeToBrowse({ enabled, onNext, onPrev }: { enabled: boolean; onNext: () => void; onPrev: () => void }) {
  const rtl = useRtl();
  const reduce = useReducedMotion();
  // Sign of translationX that means "next": RTL start is the right edge.
  const forward = rtl ? 1 : -1;
  const x = useSharedValue(0);
  const opacity = useSharedValue(1);
  const rise = useSharedValue(0);
  const width = useSharedValue(0);
  const lastDrag = useRef(0);

  const markDrag = useCallback(() => {
    lastDrag.current = Date.now();
  }, []);
  const pressAllowed = useCallback(() => Date.now() - lastDrag.current > PRESS_GUARD_MS, []);

  const enter = useCallback(() => {
    x.set(0);
    if (reduce) {
      opacity.set(1);
      return;
    }
    opacity.set(0);
    rise.set(RISE);
    opacity.set(withTiming(1, timing(motion.stateMs)));
    rise.set(withTiming(0, timing(motion.stateMs)));
  }, [x, opacity, rise, reduce]);

  // The look changes in React state; the entrance waits a frame so it plays on the new garments, not the old.
  const commitNext = useCallback(() => {
    selectionHaptic();
    onNext();
    requestAnimationFrame(enter);
  }, [onNext, enter]);
  const commitPrev = useCallback(() => {
    selectionHaptic();
    onPrev();
    requestAnimationFrame(enter);
  }, [onPrev, enter]);

  // don't touch / web touch scrolling. RNGH 3.3 applies GestureDetector's `touchAction` once at attach, then every
  // config change runs setGestureConfig(), whose resetConfig() clears it back to touch-action: none, and the
  // detector only re-applies when its own prop value changes. So the page could not be scrolled by a finger that
  // landed on the flat-lay. The gesture config's own `touchAction` survives every reset (it is in RNGH's
  // allowedNativeProps whitelist) but is missing from PanGestureConfig's type; a variable typed with it (not a
  // literal argument, which would fail the excess-property check, and not a cast) passes it through.
  const config: PanGestureConfig & { touchAction: "pan-y" } = {
    touchAction: "pan-y",
    enabled,
    activeOffsetX: [-ACTIVATE, ACTIVATE],
    failOffsetY: [-FAIL, FAIL],
    onActivate: () => {
      "worklet";
      scheduleOnRN(markDrag);
    },
    onUpdate: (e) => {
      "worklet";
      if (reduce) return;
      x.set(e.translationX * FOLLOW);
    },
    onDeactivate: (e) => {
      "worklet";
      scheduleOnRN(markDrag);
      const travelled = e.translationX * forward;
      const speed = e.velocityX * forward;
      const far = Math.abs(travelled) > width.get() * THRESHOLD;
      // Sign of the travel decides the way; a fling counts only when it goes the same way as the drag.
      const next = (far && travelled > 0) || (speed > FLING && travelled > 0);
      const prev = (far && travelled < 0) || (speed < -FLING && travelled < 0);
      if (next || prev) {
        const commit = next ? commitNext : commitPrev;
        if (reduce) {
          scheduleOnRN(commit);
          return;
        }
        x.set(withTiming((next ? forward : -forward) * width.get(), timing(motion.stateMs)));
        opacity.set(
          withTiming(0, timing(motion.stateMs), (finished) => {
            "worklet";
            if (finished) scheduleOnRN(commit);
          })
        );
      } else {
        x.set(withSpring(0, { ...motion.spring, velocity: e.velocityX * FOLLOW }));
      }
    },
  };
  const gesture = usePanGesture(config);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateX: x.get() }, { translateY: rise.get() }],
  }));

  const onLayout = useCallback((e: LayoutChangeEvent) => width.set(e.nativeEvent.layout.width), [width]);

  return { gesture, style, onLayout, pressAllowed };
}
