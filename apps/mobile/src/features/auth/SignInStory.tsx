import { useTranslation } from "react-i18next";
import { Text, View, useWindowDimensions } from "react-native";
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LayeredCover, type CoverLabel } from "../../components/brand/LayeredCover";
import { revealProgress, type LayerId, type PoseName } from "../../components/brand/coverLayers";
import { headingProps, Meta } from "../../components/ui/Type";
import { colors, layout } from "../../theme/tokens";

type ChapterKey = "closet" | "morning" | "shabbat";

/** A chapter's picture is smaller than the hero's: it illustrates, the hero announces. */
const CHAPTER_SHARE = 0.3;

/**
 * The garments' colours for the "spread" captions, the median of each layer's opaque pixels (measured on the files in
 * assets/cover/layers). Garment data, like an item's `color_hex`: the one kind of hex a component may hold.
 */
const GARMENT_HEX: Readonly<Record<LayerId, string>> = {
  sweater: "#391818",
  shirt: "#E3E2DB",
  chinos: "#191D27",
  loafers: "#3A251A",
};

/** Room above and below a captioned picture, so the captions never touch the number under it. */
const CAPTION_ROOM = 24;
/** The night ground's padding above its picture: the evening starts a little before the chapter does. */
const NIGHT_PAD = 64;

/**
 * "How it works", under the sign-in: three short chapters for a visitor (a recruiter, a friend Roy sent the link to)
 * who scrolls past the Google button. The cover's garments step apart with their captions, lose the sweater for a
 * warm day, and for Shabbat the page turns to evening ink while the white shirt comes forward, each as its chapter
 * scrolls up to the middle of the window (DESIGN.md "התחברות"). Text first for a screen reader; the pictures are hidden.
 * Full width: the night ground runs edge to edge and to the end of the page, so each chapter keeps its own column.
 * @param scrollY - the page's scroll offset.
 * @param top - this section's top in page coordinates (its own onLayout, set by the page).
 */
export function SignInStory({ scrollY, top }: { scrollY: SharedValue<number>; top: SharedValue<number> }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const labels: Partial<Record<LayerId, CoverLabel>> = {
    sweater: { text: t("auth.story.closet.tags.sweater"), color: GARMENT_HEX.sweater },
    shirt: { text: t("auth.story.closet.tags.shirt"), color: GARMENT_HEX.shirt },
    chinos: { text: t("auth.story.closet.tags.chinos"), color: GARMENT_HEX.chinos },
    loafers: { text: t("auth.story.closet.tags.loafers"), color: GARMENT_HEX.loafers },
  };
  // The night section's own top, inside this section; the page's is `top` plus it.
  const nightTop = useSharedValue(Number.NaN);
  const nightPageTop = useDerivedValue(() => top.get() + nightTop.get());
  return (
    <View>
      <Column>
        <View className="border-t border-hairline pt-4">
          <Meta tone="text-ink-soft">{t("auth.story.label")}</Meta>
        </View>
        <Chapter index={0} chapter="closet" pose="spread" labels={labels} scrollY={scrollY} sectionTop={top} />
        <Chapter index={1} chapter="morning" pose="weather" scrollY={scrollY} sectionTop={top} />
      </Column>
      <Night scrollY={scrollY} top={nightPageTop} onTop={(y) => nightTop.set(y)} bottomPad={insets.bottom + 96} />
    </View>
  );
}

/** The page's text column: the same width and gutter as the hero above it. */
function Column({ children }: { children: React.ReactNode }) {
  return (
    <View style={{ width: "100%", maxWidth: layout.maxContentWidth, alignSelf: "center", paddingHorizontal: layout.gutter }}>
      {children}
    </View>
  );
}

/**
 * The Shabbat chapter on a ground that turns from ivory to ink as its picture rises to the window's middle: Friday
 * evening. Only opacity moves (DESIGN.md section 5): an ink ground fades in over the ivory, and a night copy of the
 * text (accent-ink and ivory-deep, 15.6 and 13.6 on ink) fades in over the day copy. At least a window tall, so its
 * picture can reach the middle before the page ends. Reduced motion: it is simply night.
 */
function Night({ scrollY, top, onTop, bottomPad }: { scrollY: SharedValue<number>; top: SharedValue<number>; onTop: (y: number) => void; bottomPad: number }) {
  const { height: viewport } = useWindowDimensions();
  const reduce = useReducedMotion();
  // The section's padding sits above the picture, so the picture's top is the section's plus it.
  const pictureTop = useDerivedValue(() => top.get() + NIGHT_PAD);
  const night = useDerivedValue(() => (reduce ? 1 : revealProgress(scrollY.get(), viewport, pictureTop.get(), viewport * CHAPTER_SHARE)));
  const ground = useAnimatedStyle(() => ({ opacity: night.get() }));
  return (
    <View onLayout={(e) => onTop(e.nativeEvent.layout.y)} style={{ marginTop: 48, minHeight: viewport, paddingTop: NIGHT_PAD, paddingBottom: bottomPad }}>
      {/* don't touch / colour in style, not className: NativeWind does not reach Reanimated's Animated.View. */}
      <Animated.View pointerEvents="none" style={[{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: colors.ink }, ground]} />
      <Column>
        <Chapter index={2} chapter="shabbat" pose="shabbat" scrollY={scrollY} pictureTop={pictureTop} night={night} />
      </Column>
    </View>
  );
}

type ChapterProps = {
  index: number;
  chapter: ChapterKey;
  pose: PoseName;
  scrollY: SharedValue<number>;
  labels?: Partial<Record<LayerId, CoverLabel>>;
  /** For a chapter in the day column: the column's page top; the chapter adds its own offset. */
  sectionTop?: SharedValue<number>;
  /** For a chapter that knows its picture's page top already (the night one). */
  pictureTop?: SharedValue<number>;
  /** 0 day .. 1 night; absent = always day. */
  night?: SharedValue<number>;
};

function Chapter({ index, chapter, pose, scrollY, labels, sectionTop, pictureTop, night }: ChapterProps) {
  const { t } = useTranslation();
  const own = useSharedValue(Number.NaN);
  // The picture is the chapter's first child: its top is the chapter's, below the captions' room.
  const room = labels ? CAPTION_ROOM : 0;
  const measured = useDerivedValue(() => (sectionTop ? sectionTop.get() + own.get() + room : Number.NaN));
  const top = pictureTop ?? measured;
  return (
    <View className={pictureTop ? "" : "mt-12"} onLayout={(e) => own.set(e.nativeEvent.layout.y)}>
      <View style={{ width: "64%", alignSelf: "center", paddingVertical: room }}>
        <LayeredCover scrollY={scrollY} mode={{ kind: "chapter", pose, top, labels }} heightShare={CHAPTER_SHARE} />
      </View>
      <DayNight night={night}>
        {(tone) => (
          <>
            <View className="mt-6" style={{ alignItems: "flex-start" }}>
              {/* don't touch / mono for the digits only: Plex Mono has no Hebrew, and the numbering is DESIGN.md's 01-04. */}
              <Text className={`font-mono text-num-sm ${tone.soft}`} aria-hidden importantForAccessibility="no" accessibilityElementsHidden>
                {String(index + 1).padStart(2, "0")}
              </Text>
              <Text {...(tone.copy ? null : headingProps(2))} className={`mt-2 font-body-semibold text-title ${tone.strong}`}>
                {t(`auth.story.${chapter}.title`)}
              </Text>
            </View>
            <Text className={`mt-2 font-body text-body ${tone.soft}`}>{t(`auth.story.${chapter}.body`)}</Text>
          </>
        )}
      </DayNight>
    </View>
  );
}

type Tone = { strong: string; soft: string; copy: boolean };
const DAY_TONE: Tone = { strong: "text-ink", soft: "text-ink-soft", copy: false };
const NIGHT_TONE: Tone = { strong: "text-accent-ink", soft: "text-ivory-deep", copy: true };

/**
 * Text that turns from day to night by opacity alone: the day copy is the real one (read by screen readers, laid out),
 * the night copy lies exactly over it and fades in with `night`. Without `night`, just the day copy.
 */
function DayNight({ night, children }: { night?: SharedValue<number>; children: (tone: Tone) => React.ReactNode }) {
  const overlay = useAnimatedStyle(() => ({ opacity: night ? night.get() : 0 }));
  if (!night) return <View>{children(DAY_TONE)}</View>;
  return (
    <View>
      {children(DAY_TONE)}
      <Animated.View
        pointerEvents="none"
        aria-hidden
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }, overlay]}
      >
        {children(NIGHT_TONE)}
      </Animated.View>
    </View>
  );
}
