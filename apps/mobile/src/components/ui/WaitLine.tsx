import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { colors, layout, motion } from "../../theme/tokens";
import { CrossFade } from "./CrossFade";
import { Icon } from "./Icon";
import { timing, useRtl } from "./interaction";
import { elapsedLabel, stepFraction } from "./waiting";

/** Isolated LTR run, so "0:12" never reorders next to Hebrew. */
const ltr = (s: string) => `⁦${s}⁩`;
const TRACK = 2;
const ICON = 20;
const GAP = 8;

type Props = {
  /** What is happening now, in words ("מפריד את הבגדים"). Cross-fades when it changes. */
  message: string;
  /** Real steps, when the work has them (upload, separate, crop): a 2px track fills by step. */
  step?: { index: number; total: number };
  /**
   * An m:ss clock at the line's end from 3 s on, counted from when this line appeared (it is mounted only while the
   * wait lasts). For waits that can take seconds: AI work, uploads.
   */
  clock?: boolean;
  /**
   * Restarts the clock when it changes, with the line kept mounted (the step's name, say), so the words cross-fade and
   * the track fills instead of the whole line being rebuilt.
   */
  clockKey?: string;
};

/**
 * A wait in progress (DESIGN.md section 5 "המתנה"): the StatusLine's info row, whose words cross-fade as the steps
 * change, an m:ss clock once the wait is long enough to need one, and, for work with real steps, a hairline track that
 * fills by step (ink on hairline, 280ms). No spinner, no indeterminate bar: everything that moves says something
 * true. The clock is plain text updated once a second, outside the animation path. Reduced motion: the words swap and
 * the track jumps, nothing slides.
 */
export function WaitLine({ message, step, clock: withClock = false, clockKey }: Props) {
  const reduce = useReducedMotion();
  const rtl = useRtl();
  // Ticks since the line appeared or the key last changed: a new key restarts the count at 0:00. Counted ticks, not
  // timestamps, so nothing reads the clock during render.
  const [ticks, setTicks] = useState({ key: clockKey, n: 0 });
  const elapsed = ticks.key === clockKey ? ticks.n : 0;
  useEffect(() => {
    if (!withClock) return;
    const id = setInterval(() => setTicks((t) => (t.key === clockKey ? { key: t.key, n: t.n + 1 } : { key: clockKey, n: 1 })), 1000);
    return () => clearInterval(id);
  }, [withClock, clockKey]);
  const clock = withClock ? elapsedLabel(0, elapsed * 1000) : null;

  const fill = useSharedValue(step ? stepFraction(step.index, step.total) : 0);
  const target = step ? stepFraction(step.index, step.total) : 0;
  useEffect(() => {
    fill.set(reduce ? target : withTiming(target, timing(motion.layoutMs)));
  }, [target, reduce, fill]);
  const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: fill.get() }] }));

  return (
    <View
      accessibilityLiveRegion="polite"
      // A progress bar only with real steps, and then with its value; a bare one reads as "indeterminate".
      accessibilityRole={step ? "progressbar" : undefined}
      accessibilityValue={step ? { min: 0, max: step.total, now: step.index } : undefined}
      accessibilityState={{ busy: true }}
      accessibilityLabel={message}
    >
      <View className="flex-row items-center" style={{ gap: GAP, minHeight: layout.hit }}>
        <Icon name="info" color="ink-soft" />
        <View className="flex-1">
          <CrossFade swapKey={message}>
            <Text className="font-body text-body-sm text-ink-soft">{message}</Text>
          </CrossFade>
        </View>
        {clock ? (
          // Hidden from screen readers: a number announced every second would drown the message. aria-hidden for the
          // web, where react-native-web drops the two native props (as in FlatLay).
          <Text className="font-mono text-num-sm text-ink-soft" importantForAccessibility="no" accessibilityElementsHidden aria-hidden>
            {ltr(clock)}
          </Text>
        ) : null}
      </View>
      {step ? (
        <View style={{ height: TRACK, marginStart: ICON + GAP, overflow: "hidden", backgroundColor: colors.hairline }}>
          {/* scaleX from the start edge (the drawn one: right in Hebrew), transform only, on the UI thread. */}
          <Animated.View style={[{ height: TRACK, width: "100%", backgroundColor: colors.ink, transformOrigin: rtl ? "right" : "left" }, fillStyle]} />
        </View>
      ) : null}
    </View>
  );
}
