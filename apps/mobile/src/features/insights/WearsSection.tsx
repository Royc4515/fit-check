import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, Platform, Pressable, Text, View } from "react-native";
import { Button, Display, EmptyState, FlatLay, Meta, Sheet, Skeleton, StatusLine, type FlatLayPiece } from "../../components/ui";
import { focusRingProps, hoverProps } from "../../components/ui/interaction";
import type { WearSummary } from "../../data/insights";
import { isRtl } from "../../i18n";
import { colors, layout } from "../../theme/tokens";
import { tokens } from "../../theme/tokens.base.js";
import { spoken } from "../item/a11y";
import type { BookmarkApi } from "../today/useBookmark";
import { longDate, ltr, shortDate, weekday } from "./format";
import { OutfitItemRow } from "./OutfitItemRow";
import { bookmarkOfKey, bookmarksDisabled, wearBookmark, wearFailureLine, wearShownSaved, type WearBookmark, type WearFailureLine } from "./wearBookmark";

/** Outfits listed before "show more" (brief: up to 10). */
const FIRST_PAGE = 10;
/** Gap between the strip's day squares (spacing scale). */
const DAY_GAP = 4;
/** Air between the two desktop columns: the same 64 that parts Today's flat-lay from its words. */
const COLUMN_GAP = 64;
/** Line height of the big mono numbers: the `num-lg` token's, so the skeleton and the figures have the same height. */
const NUMBER_H = Number.parseInt(tokens.fontSize["num-lg"]?.[1].lineHeight ?? "34", 10);

export type WearsState =
  | { kind: "loading" }
  | { kind: "error"; message: string; retry: () => void }
  | { kind: "ready"; summary: WearSummary };

type Props = {
  state: WearsState;
  /** A garment was chosen in an outfit's sheet: open its item. */
  onOpenItem: (itemId: string) => void;
  /** The empty state's one action (to Today, where wears are logged). */
  onEmptyAction: () => void;
  /** Saving a worn outfit to the collection: the same hook Today's bookmark uses (DESIGN.md "שלב 5.2" item 7). */
  bookmark: BookmarkApi;
  /**
   * Desktop (>= 900) only: what sits under the numbers and the strip in the start column (the AI cost), with the
   * recent outfits as the end column. Absent, the section is one column, as on the phone.
   */
  aside?: ReactNode;
};

/**
 * "Wears, last 30 days" (DESIGN.md "שלב 2", "תובנות"): three numbers, a 30-day strip, the recent outfits. No colour
 * beyond ink and hairline; a worn day is a filled square, an unworn one an outline, so the state is a shape too.
 */
export function WearsSection({ state, onOpenItem, onEmptyAction, bookmark, aside }: Props) {
  const { t } = useTranslation();
  const withAside = (body: ReactNode) => (aside === undefined ? body : <Columns start={<>{body}<View className="mt-12">{aside}</View></>} end={null} />);
  return (
    <View>
      <Display>{t("insights.wears.title")}</Display>
      <View className="mt-6">
        {state.kind === "loading" ? (
          aside === undefined ? (
            <WearsSkeleton />
          ) : (
            <Columns start={<><SummarySkeleton /><View className="mt-12">{aside}</View></>} end={<RowsSkeleton />} />
          )
        ) : state.kind === "error" ? (
          // A failed or empty wears list keeps the cost where it would be beside a full one: the start column.
          withAside(<StatusLine variant="error" message={state.message} action={{ label: t("common.retry"), onPress: state.retry }} />)
        ) : state.summary.outfits.length === 0 ? (
          withAside(<EmptyState title={t("insights.wears.empty.title")} body={t("insights.wears.empty.body")} level={3} action={{ label: t("insights.wears.empty.action"), onPress: onEmptyAction }} />)
        ) : (
          <WearsContent summary={state.summary} onOpenItem={onOpenItem} bookmark={bookmark} aside={aside} />
        )}
      </View>
    </View>
  );
}

/**
 * The desktop pair: two equal columns, start then end in reading order (flex-row follows the UI direction, so the
 * start column is on the right in Hebrew). `end` null keeps its half empty, so the start column has the same width
 * whatever state the section is in.
 */
function Columns({ start, end }: { start: ReactNode; end: ReactNode }) {
  return (
    <View className="flex-row items-start" style={{ gap: COLUMN_GAP }}>
      <View className="flex-1">{start}</View>
      <View className="flex-1">{end}</View>
    </View>
  );
}

type Outfit = WearSummary["outfits"][number];

function WearsContent({ summary, onOpenItem, bookmark, aside }: { summary: WearSummary; onOpenItem: Props["onOpenItem"]; bookmark: BookmarkApi; aside: ReactNode }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "en" ? "en" : "he";
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<Outfit | null>(null);
  const shown = all ? summary.outfits : summary.outfits.slice(0, FIRST_PAGE);

  // A press on a row whose garments the read already shows cannot make a saved outfit says so in the line, with no
  // write. Keyed by garment set, like a failed write, so the line follows the set and not one row.
  const [blocked, setBlocked] = useState<string | null>(null);
  // The row last pressed: the failure line sits under it, because with ten rows or more the top of the list can be
  // scrolled out of sight when a write fails.
  const [anchor, setAnchor] = useState<string | null>(null);
  const press = (row: Outfit, b: WearBookmark) => {
    // Every bookmark is disabled while a write is on its way; this guard is for two presses inside one frame, which
    // render has not yet seen. A press that is not accepted changes nothing, the anchor and the blocked line included.
    if (bookmark.isBusy()) return;
    setAnchor(row.wearId);
    if (b.kind === "unsaveable") {
      bookmark.dismissFailure();
      setBlocked(b.key);
      return;
    }
    setBlocked(null);
    void bookmark.press(b, row.date);
  };
  // The failure line is recomputed from the rows and the saved list on every render, so "try again" presses what is
  // true now (never a replay of the press that failed), and the line goes once the wish is met by any row or screen.
  let line: WearFailureLine = { kind: "none" };
  let lineDate = "";
  if (blocked !== null) {
    line = bookmarkOfKey(summary.outfits, bookmark.saved, blocked)?.kind === "unsaveable" ? { kind: "cannotSave" } : { kind: "none" };
  } else if (bookmark.failure) {
    line = wearFailureLine(bookmark.failure, bookmarkOfKey(summary.outfits, bookmark.saved, bookmark.failure.key, bookmark.failure.outfitId));
    lineDate = bookmark.failure.date;
  }

  const disabled = bookmarksDisabled(bookmark.ready, bookmark.pending);
  const lineUnderRow = anchor !== null && shown.some((o) => o.wearId === anchor);
  const lineView =
    line.kind === "none" ? null : (
      <StatusLine
        variant="error"
        message={
          line.kind === "cannotSave"
            ? t("insights.wears.bookmark.cannotSave")
            : t(line.wantSaved ? "insights.wears.bookmark.saveFailed" : "insights.wears.bookmark.removeFailed")
        }
        action={line.kind === "retry" ? { label: t("common.retry"), onPress: () => void bookmark.press(line.intent, lineDate) } : undefined}
        disabled={disabled}
      />
    );

  // The polite announcement of a finished save or removal: the icon changing shape is for the eyes. Web reads this live
  // region; native speaks it through the accessibility service (as Today's does).
  const announcement = bookmark.announcement;
  const [announceCleared, setAnnounceCleared] = useState(0);
  const announceKey = announcement?.kind === "saved" ? "insights.wears.bookmark.saved" : "insights.wears.bookmark.removed";
  // The date is part of the sentence: two saves a few seconds apart must not read as the same text, or the second may
  // not be announced.
  const anchorDate = summary.outfits.find((o) => o.wearId === anchor)?.date;
  const announceWords = t(announceKey, { date: anchorDate ? longDate(anchorDate, locale) : "" });
  const announceText = announcement && announcement.n !== announceCleared ? announceWords : "";
  useEffect(() => {
    if (!announcement) return;
    if (Platform.OS !== "web") void AccessibilityInfo.announceForAccessibility(announceWords);
    // Emptied after a while so a reader's browse mode does not find a stale sentence.
    const timer = setTimeout(() => setAnnounceCleared(announcement.n), 4000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the sentence is fixed at the moment of the announcement
  }, [announcement]);
  // Closing first: the item route is pushed over a screen with no modal left on it.
  const openItem = (id: string) => {
    setOpen(null);
    onOpenItem(id);
  };
  const numbers = (
    <>
      {/* Columns stretch to one height and each stacks from the bottom (justify-end), so the three labels share a baseline whatever the name above one wraps to. */}
      <View className="flex-row items-stretch" style={{ gap: 16 }}>
        <Stat value={ltr(summary.daysWorn)} label={t("insights.wears.daysWorn")} />
        <Stat value={ltr(summary.distinctItems)} label={t("insights.wears.distinctItems")} />
        {/* The third stat is a name and a longer label ("הנלבש ביותר · 3 פעמים"), so it gets the wider column. */}
        <View className="items-start justify-end" style={{ flex: 2 }}>
          {summary.mostWorn ? (
            // A name, not a figure: body type, two lines at most. Text direction LTR so a Latin name truncates at its end
            // ("Detroit Jacket…", not "…Detroit Jacket"), and an explicit alignment to the start edge of the UI direction, so
            // the block sits where the other two stats do.
            <Text className="font-body text-body text-ink" numberOfLines={2} style={{ writingDirection: "ltr", textAlign: isRtl() ? "right" : "left" }}>
              {summary.mostWorn.item.name}
            </Text>
          ) : (
            <Text className="font-body text-body text-ink">{t("insights.wears.mostWornNone")}</Text>
          )}
          {/* One line, never wrapped mid-phrase: the column is wide enough for it. */}
          <Meta numberOfLines={1}>{summary.mostWorn ? t("insights.wears.mostWornCount", { count: summary.mostWorn.count }) : t("insights.wears.mostWorn")}</Meta>
        </View>
      </View>

      <DayStrip days={summary.days} daysWorn={summary.daysWorn} locale={locale} />
    </>
  );
  const recent = (
    <>
        <Meta>{t("insights.wears.recent")}</Meta>
        <Text
          accessibilityLiveRegion={Platform.OS === "web" ? "polite" : "none"}
          style={{ position: "absolute", width: 1, height: 1, overflow: "hidden" }}
          pointerEvents="none"
        >
          {announceText}
        </Text>
        {line.kind !== "none" && !lineUnderRow ? <View className="mt-2">{lineView}</View> : null}
        <View className="mt-2 border-t border-hairline">
          {shown.map((o) => {
            const b = wearBookmark(o, bookmark.saved);
            return (
              <View key={o.wearId}>
                <OutfitRow
                  outfit={o}
                  locale={locale}
                  onPress={() => setOpen(o)}
                  bookmark={{
                    filled: wearShownSaved(b, bookmark.pending),
                    // Drawn as it is, and inert, until the saved outfits have been read (a press could not tell a saved
                    // outfit from one that is not) and while any bookmark's write is on its way (one write at a time).
                    disabled,
                    unavailable: bookmark.unavailable,
                    onPress: () => press(o, b),
                  }}
                />
                {line.kind !== "none" && lineUnderRow && o.wearId === anchor ? <View className="border-b border-hairline">{lineView}</View> : null}
              </View>
            );
          })}
        </View>
        {!all && summary.outfits.length > FIRST_PAGE ? (
          <View className="mt-2 items-start">
            <Button variant="text" label={t("insights.wears.showMore")} onPress={() => setAll(true)} />
          </View>
        ) : null}
    </>
  );
  return (
    <View>
      {aside === undefined ? (
        <>
          {numbers}
          <View className="mt-12">{recent}</View>
        </>
      ) : (
        // Desktop: the list starts level with the numbers, beside them, instead of a screen's height below.
        <Columns start={<>{numbers}<View className="mt-12">{aside}</View></>} end={recent} />
      )}

      <Sheet open={open !== null} onClose={() => setOpen(null)} title={open ? longDate(open.date, locale) : undefined} accessibilityLabel={open ? longDate(open.date, locale) : undefined}>
        {/* Kept after close for the sheet's exit animation: `open` is null, so the last outfit is simply not drawn. */}
        {open?.items.map((item) => (
          <OutfitItemRow key={item.id} type={t(`item.subcategory.${item.tags.subcategory}`)} name={item.name} onPress={() => openItem(item.id)} />
        ))}
      </Sheet>
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  // items-start: on web a line that opens with digits or Latin takes LTR as its own direction and hugs the left edge
  // of a stretched box even in Hebrew. Shrunk to its content, the box itself sits at the start edge instead.
  return (
    <View className="flex-1 items-start justify-end">
      <Text className="font-mono text-num-lg text-ink">{value}</Text>
      <Meta>{label}</Meta>
    </View>
  );
}

// Web: one tab stop for the strip (not 30), a group named by the summary; each square is an image named by its
// date and state, reachable with a screen reader's reading cursor. Native: one element read as the summary.
const stripGroupProps = (summary: string) =>
  Platform.OS === "web"
    ? { role: "group" as const, "aria-label": summary, focusable: true, ...focusRingProps }
    : { accessible: true, accessibilityLabel: summary };

function DayStrip({ days, daysWorn, locale }: { days: WearSummary["days"]; daysWorn: number; locale: string }) {
  const { t } = useTranslation();
  const summary = spoken(t("insights.wears.stripSummary", { n: daysWorn, total: days.length }));
  const first = days[0];
  return (
    <View className="mt-8">
      <View {...stripGroupProps(summary)} className="flex-row" style={{ gap: DAY_GAP }} testID="wear-strip">
        {days.map((d) => (
          <View
            key={d.date}
            role="img"
            aria-label={t(d.worn ? "insights.wears.dayWorn" : "insights.wears.dayNotWorn", { date: longDate(d.date, locale) })}
            testID={`wear-day-${d.date}`}
            // Filled ink = worn; an ink-faint outline (4.8:1 on ivory) = not worn: the fill is the difference, and the
            // empty square stays visible against the page (the hairline was 1.3:1).
            style={{ flex: 1, aspectRatio: 1, borderRadius: 2, borderWidth: 1 }}
            className={d.worn ? "border-ink bg-ink" : "border-ink-faint"}
          />
        ))}
      </View>
      <View className="mt-2 flex-row justify-between" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Text className="font-mono text-num-sm text-ink-soft">{first ? shortDate(first.date, locale) : ""}</Text>
        <Meta>{t("insights.wears.stripToday")}</Meta>
      </View>
    </View>
  );
}

/**
 * One worn outfit. The whole row is the button (DESIGN.md "תובנות": the small garments are under 44, so they are not
 * targets): its name is the date and the garments' names, and it opens a sheet of the garments. The flat-lay is only
 * a picture here, hidden from assistive tech, since the row already says what it shows.
 */
function OutfitRow({
  outfit,
  locale,
  onPress,
  bookmark,
}: {
  outfit: Outfit;
  locale: string;
  onPress: () => void;
  bookmark: { filled: boolean; disabled: boolean; unavailable: boolean; onPress: () => void };
}) {
  const { t } = useTranslation();
  const pieces: FlatLayPiece[] = outfit.pieces.map((p, n) => ({
    slot: p.slot,
    item: p.item,
    index: String(n + 1).padStart(2, "0"),
    accessibilityLabel: p.item.name,
  }));
  const label = spoken(t("insights.wears.outfitLabel", { date: longDate(outfit.date, locale), pieces: outfit.items.map((i) => i.name).join(", ") }));
  // The bookmark is the row's sibling, not its child: a button inside the row's button would let a press, or Enter on
  // web, reach the row and open its sheet as well. The hairline belongs to the pair, so it runs under both.
  return (
    <View className="flex-row items-center border-b border-hairline" style={{ gap: 8 }}>
      <Pressable
        {...hoverProps("wash", true)}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={t("insights.wears.rowHint")}
        className="flex-1"
        style={({ pressed }) => ({ minHeight: layout.hit, backgroundColor: pressed ? colors["ivory-deep"] : undefined })}
        testID={`outfit-row-${outfit.wearId}`}
      >
        {/* The picture leads and the words sit beside it, like a look-book index. The picture used to trail at the
            far end, a column of air away from its own date. */}
        <View className="flex-row items-center py-4" style={{ gap: 16 }}>
          <View className="w-24" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden>
            <FlatLay pieces={pieces} numbered={false} radius="md" pieceFocusable={false} accessibilityLabel={label} />
          </View>
          <View className="flex-1 items-start">
            <Text className="font-mono text-num text-ink">{shortDate(outfit.date, locale)}</Text>
            <Text className="font-body text-body-sm text-ink-soft">{weekday(outfit.date, locale)}</Text>
            {/* What was worn, as the outfits' tiles name an unnamed outfit: the garment types, in the same order. Two
                lines: beside the picture one line holds two English types at 390 and cut every row with an ellipsis. */}
            <Meta numberOfLines={2} style={{ marginTop: 8, maxWidth: "100%", textTransform: "none" }}>
              {outfit.items.map((i) => t(`item.subcategory.${i.tags.subcategory}`)).join(" · ")}
            </Meta>
          </View>
        </View>
      </Pressable>
      <Button
        variant="icon"
        icon={bookmark.filled ? "bookmark_fill" : "bookmark"}
        selected={bookmark.filled}
        // When the saved list could not be read the label also says why the button is disabled (as on Today).
        // The name carries the row's date: a list of identical "save" buttons tells a screen-reader user nothing.
        accessibilityLabel={[spoken(t(bookmark.filled ? "insights.wears.bookmark.remove" : "insights.wears.bookmark.save", { date: longDate(outfit.date, locale) })), bookmark.unavailable ? t("insights.wears.bookmark.unavailable") : null]
          .filter(Boolean)
          .join(". ")}
        onPress={bookmark.onPress}
        disabled={bookmark.disabled}
      />
    </View>
  );
}

/** Loading: every block at its final height, so nothing jumps when the numbers land. */
function WearsSkeleton() {
  return (
    <View>
      <SummarySkeleton />
      <View className="mt-12">
        <RowsSkeleton />
      </View>
    </View>
  );
}

/** The three numbers and the strip, loading. */
function SummarySkeleton() {
  return (
    <View>
      <View className="flex-row" style={{ gap: 16 }}>
        {[0, 1, 2].map((n) => (
          <View key={n} className="flex-1" style={{ gap: 4 }}>
            <Skeleton height={NUMBER_H} radius="sm" />
            <Skeleton height={14} width="70%" radius="sm" />
          </View>
        ))}
      </View>
      <View className="mt-8">
        <Skeleton height={12} radius="sm" />
      </View>
    </View>
  );
}

/** The first recent outfits, loading. */
function RowsSkeleton() {
  return (
    <View style={{ gap: 16 }}>
        {[0, 1, 2].map((n) => (
          <View key={n} className="flex-row items-center" style={{ gap: 16 }}>
            <View className="w-24">
              <Skeleton aspect={1.25} />
            </View>
            <View className="flex-1" style={{ gap: 4 }}>
              <Skeleton height={22} width={64} radius="sm" />
              <Skeleton height={18} width={96} radius="sm" />
            </View>
          </View>
        ))}
    </View>
  );
}
