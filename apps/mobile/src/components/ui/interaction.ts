import * as Haptics from "expo-haptics";
import { Platform } from "react-native";
import { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { useTranslation } from "react-i18next";
import { layoutRtl } from "../../i18n";
import { motion } from "../../theme/tokens";

/** The one easing DESIGN.md allows, built once. */
export const easeOut = Easing.bezier(...motion.easeOut);

/**
 * Timing config for a duration from `motion`.
 *
 * don't touch / a worklet, because animations call it on the UI thread. The website runs everything on one thread and
 * does not care; on a phone, calling a function without this line from there closes the app (it did, on the sign-in
 * screen and on a swipe between looks, 2026-12-23). `scripts/worklets.test.ts` checks every such call.
 */
export const timing = (duration: number) => {
  "worklet";
  return { duration, easing: easeOut };
};

/**
 * Spread onto a Pressable: on web it adds `data-focusring`, which global.css turns into the keyboard focus ring
 * (ink 2px, offset 2). A typed object spread, because RN's types have no `dataSet` but react-native-web reads it;
 * the excess-property check does not apply to JSX spreads. Nothing on native, where focus is the OS's.
 */
export const focusRingProps: object = Platform.OS === "web" ? { dataSet: { focusring: "" } } : {};

/**
 * What a control does under a resting mouse pointer (DESIGN.md section 4): `wash` = an `ivory-deep` background
 * (outlined and bare controls, rows), `dim` = opacity 0.88 (filled and text buttons), `ink` = its text turns `ink`
 * (navigation words, tabs, segments, links). `host` is for a pressable larger than the box that shows the answer (a
 * chip: 44 to press, 36 to see): a pointer anywhere on it washes the `wash` box inside it.
 */
export type HoverKind = "wash" | "dim" | "ink" | "host";

const NO_HOVER: object = {};
// Built once per kind, so a control's props keep their identity between renders.
const hoverSet = (extra: object): Record<HoverKind, object> => ({
  wash: { dataSet: { ...extra, hover: "wash" } },
  dim: { dataSet: { ...extra, hover: "dim" } },
  ink: { dataSet: { ...extra, hover: "ink" } },
  host: { dataSet: { ...extra, hover: "host" } },
});
const HOVER = hoverSet({});
const HOVER_WITH_RING = hoverSet({ focusring: "" });

/**
 * Spread onto the element that should answer a resting mouse pointer: on web it adds `data-hover="<kind>"`, which
 * global.css styles inside `@media (hover: hover) and (pointer: fine)`, so a touch screen never hovers and no
 * React state or handler is involved. The stylesheet also keeps a disabled control (or anything inside one) still.
 *
 * Put it on an element whose changed property is not set inline (a `style` prop or a Reanimated style wins over a
 * stylesheet rule): `wash` on the box that owns the frame, `dim` and `ink` on the pressable itself.
 * @param kind which answer; `null` for none (a selected chip, the current tab), so call sites stay one spread.
 * @param withFocusRing pass true INSTEAD of also spreading {@link focusRingProps}: both write `dataSet`, and of
 * two spreads the later one would replace the earlier, silently dropping the focus ring or the hover.
 * @returns props for a View or Pressable; an empty object on native, where nothing hovers.
 */
export function hoverProps(kind: HoverKind | null, withFocusRing = false): object {
  if (Platform.OS !== "web") return NO_HOVER;
  if (kind === null) return withFocusRing ? focusRingProps : NO_HOVER;
  return (withFocusRing ? HOVER_WITH_RING : HOVER)[kind];
}

/**
 * Mouse hover for an area that holds more than one pressable (an outfit tile and the heart on its corner): spread
 * onto the wrapping View. A Pressable's own hover ends when the pointer moves onto a second pressable above it, so
 * the tile's lift dropped exactly when the pointer reached the heart (independent check, 2026-12-06).
 * Web only, and only for a device whose main pointer hovers: a touch screen fires an emulated mouseenter after a tap
 * and would leave the tile raised.
 * @returns props for a View; an empty object on native.
 */
export function hoverAreaProps(onIn: () => void, onOut: () => void): object {
  if (Platform.OS !== "web") return NO_HOVER;
  return {
    onMouseEnter: () => {
      if (typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches) onIn();
    },
    onMouseLeave: onOut,
  };
}

/** The state of a pressable that screen readers must hear: one of the pairs the helper below knows how to say. */
export type A11yState = {
  /** Tabs, list choices. Role tab / option. */
  selected?: boolean;
  /** Checkboxes and radios. Role checkbox / radio. */
  checked?: boolean;
  /** Toggle buttons (a chip that is on or off). Role button. */
  pressed?: boolean;
  /** Buttons that open or close something (a sheet, a list). Role button. */
  expanded?: boolean;
  disabled?: boolean;
};

/** The DOM attributes {@link webStateProps} can return. Typed here because RN's own types do not list them all. */
export type WebStateProps = {
  "aria-selected"?: boolean;
  "aria-checked"?: boolean;
  "aria-pressed"?: boolean;
  "aria-expanded"?: boolean;
  "aria-disabled"?: boolean;
};

const NO_WEB_STATE: WebStateProps = {};

/**
 * Spread onto a Pressable next to `accessibilityState`. react-native-web does not turn `accessibilityState` into
 * `aria-*` attributes, so on the web a chosen tab, a checked tile or an open menu button was invisible to screen
 * readers and to tests. This is the one place that maps the state to the right attribute (`selected` →
 * `aria-selected`, `checked` → `aria-checked`, `pressed` → `aria-pressed`, `expanded` → `aria-expanded`,
 * `disabled` → `aria-disabled`). Only the keys the caller passes are emitted, so a role never gets an attribute it
 * does not allow. Returns an empty object on native, where `accessibilityState` already does the job.
 */
export function webStateProps(state: A11yState): WebStateProps {
  if (Platform.OS !== "web") return NO_WEB_STATE;
  const out: WebStateProps = {};
  if (state.selected !== undefined) out["aria-selected"] = state.selected;
  if (state.checked !== undefined) out["aria-checked"] = state.checked;
  if (state.pressed !== undefined) out["aria-pressed"] = state.pressed;
  if (state.expanded !== undefined) out["aria-expanded"] = state.expanded;
  if (state.disabled) out["aria-disabled"] = true;
  return out;
}

/** Native selection tick (chip, tab, tile). Web has no haptics; expo-haptics would only warn there. */
export function selectionHaptic(): void {
  if (Platform.OS !== "web") void Haptics.selectionAsync();
}

/**
 * The direction the layout is drawn in, re-rendering when the language changes (Profile switches it live on web;
 * on native the drawn direction only changes after a restart, see i18n layoutRtl).
 */
export function useRtl(): boolean {
  // Subscribes this component to language changes; the value itself comes from layoutRtl.
  useTranslation();
  return layoutRtl();
}

// Reduced motion has no scale, so the press still needs a visible answer. Opacity is the only motion allowed then.
const REDUCED_PRESS_OPACITY = 0.8;
const PRESSED_SCALE = 0.97;

/**
 * Press feedback shared by every pressable in ui/: scale 1 → 0.97 over 120ms on press-in (feedback starts on
 * touch, not on release), and a 0..1 `lift` progress for components that fade in `shadow.lift` beneath themselves.
 * Shared values only: a fast tap never re-renders. Reduced motion: no scale, a short opacity dip instead.
 *
 * A mouse pointer resting on the element (web) raises the same lift without the scale, so a desktop grid answers
 * before the click (DESIGN.md section 5). Touch never hovers: react-native-web drops the hover a touch emulates.
 * @returns handlers for Pressable and two animated styles (`pressStyle` for the moving element, `liftStyle` for the
 * shadow layer). The hover handlers only matter to components that draw the lift.
 */
export function usePressFeedback() {
  const reduce = useReducedMotion();
  const p = useSharedValue(0);
  const h = useSharedValue(0);
  const onPressIn = () => p.set(withTiming(1, timing(motion.pressMs)));
  const onPressOut = () => p.set(withTiming(0, timing(motion.pressMs)));
  const onHoverIn = () => h.set(withTiming(1, timing(motion.pressMs)));
  const onHoverOut = () => h.set(withTiming(0, timing(motion.pressMs)));
  const pressStyle = useAnimatedStyle(() =>
    reduce ? { opacity: 1 - (1 - REDUCED_PRESS_OPACITY) * p.get() } : { transform: [{ scale: 1 - (1 - PRESSED_SCALE) * p.get() }] }
  );
  const liftStyle = useAnimatedStyle(() => ({ opacity: Math.max(p.get(), h.get()) }));
  return { onPressIn, onPressOut, onHoverIn, onHoverOut, pressStyle, liftStyle };
}
