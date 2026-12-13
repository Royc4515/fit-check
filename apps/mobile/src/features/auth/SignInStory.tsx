import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { useDerivedValue, useSharedValue, type SharedValue } from "react-native-reanimated";
import { LayeredCover } from "../../components/brand/LayeredCover";
import type { PoseName } from "../../components/brand/coverLayers";
import { headingProps, Meta } from "../../components/ui/Type";

/** The chapters, in reading order: what the app does, each told by the cover's garments moving into a pose. */
const CHAPTERS: readonly { key: "closet" | "morning" | "shabbat"; pose: PoseName }[] = [
  { key: "closet", pose: "spread" },
  { key: "morning", pose: "weather" },
  { key: "shabbat", pose: "shabbat" },
];

/** A chapter's picture is smaller than the hero's: it illustrates, the hero announces. */
const CHAPTER_SHARE = 0.3;

/**
 * "How it works", under the sign-in: three short chapters for a visitor (a recruiter, a friend Roy sent the link to)
 * who scrolls past the Google button. The garments of the cover come apart, lose the sweater for a warm day and put
 * the white shirt forward for Shabbat, each as its chapter scrolls up to the middle of the window (DESIGN.md
 * "התחברות"). Text first for a screen reader: the pictures are hidden from it.
 * @param scrollY - the page's scroll offset.
 * @param top - this section's top in page coordinates (its own onLayout, set by the page).
 */
export function SignInStory({ scrollY, top }: { scrollY: SharedValue<number>; top: SharedValue<number> }) {
  const { t } = useTranslation();
  return (
    <View className="border-t border-hairline pt-4">
      <Meta tone="text-ink-soft">{t("auth.story.label")}</Meta>
      {CHAPTERS.map((c, i) => (
        <Chapter key={c.key} index={i} pose={c.pose} title={t(`auth.story.${c.key}.title`)} body={t(`auth.story.${c.key}.body`)} scrollY={scrollY} sectionTop={top} />
      ))}
    </View>
  );
}

function Chapter({
  index,
  pose,
  title,
  body,
  scrollY,
  sectionTop,
}: {
  index: number;
  pose: PoseName;
  title: string;
  body: string;
  scrollY: SharedValue<number>;
  sectionTop: SharedValue<number>;
}) {
  // The picture is the chapter's first child, so the chapter's top is the picture's top.
  const own = useSharedValue(Number.NaN);
  const pageTop = useDerivedValue(() => sectionTop.get() + own.get());
  return (
    <View className="mt-12" onLayout={(e) => own.set(e.nativeEvent.layout.y)}>
      <View style={{ width: "64%", alignSelf: "center" }}>
        <LayeredCover scrollY={scrollY} mode={{ kind: "chapter", pose, top: pageTop }} heightShare={CHAPTER_SHARE} />
      </View>
      <View className="mt-6" style={{ alignItems: "flex-start" }}>
        {/* don't touch / mono for the digits only: Plex Mono has no Hebrew, and the numbering is DESIGN.md's 01-04. */}
        <Text className="font-mono text-num-sm text-ink-soft" aria-hidden importantForAccessibility="no" accessibilityElementsHidden>
          {String(index + 1).padStart(2, "0")}
        </Text>
        <Text {...headingProps(2)} className="mt-2 font-body-semibold text-title text-ink">
          {title}
        </Text>
      </View>
      <Text className="mt-2 font-body text-body text-ink-soft">{body}</Text>
    </View>
  );
}
