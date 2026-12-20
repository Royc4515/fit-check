import { DUEL, duelCandidates, duelState, duelStats, duelStatus, nextDuel, slotOf, withDuelPairs, type DuelAnswer, type DuelLook, type DuelRecord, type NextDuel, type PairWeights } from "@fit-check/engine";
import type { Item } from "@fit-check/schema";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, EmptyState, Meta, OutfitTile, OutfitTileSkeleton, ScreenColumn, ScreenHeader, StatusLine, selectionHaptic, type FlatLayPiece } from "../../components/ui";
import { isPreview } from "../../data/preview";
import { loadDuelAnswers, saveDuelAnswer } from "../../data/tasteAnswers";
import { layout } from "../../theme/tokens";
import { TYPE_SEPARATOR } from "../outfits/collection";
import { ltr } from "../today/Masthead";
import { SLOT_ORDER } from "../today/pieces";
import { answerRecord, bestOpenInformation, DUEL_CONTEXT, duelRequest, newAnswerId, sendInOrder } from "./duelSession";

type Props = {
  userId: string;
  /** The wardrobe (active and archived; the engine's filters keep what the day admits). */
  items: readonly Item[];
  /** The learned weights (`pair_weights`); the duels' own are added here from the answers. */
  pairWeights: PairWeights;
  /** Today's date and forecast; null weather = none yet, the fallback is used and said. */
  date: string;
  weather: { temp_min_c: number; temp_max_c: number; rain_probability: number } | null;
  /** Every answer list read or grown here, so the shared wardrobe (and Today's scores) has the latest without a reload. */
  onAnswers: (records: DuelRecord[]) => void;
  onBack: () => void;
};

/** Content width the two looks share on a wide screen: two tiles of a readable size, not a stretched pair. */
const DUEL_MAX_WIDTH = 560;

/**
 * "Your style" (הסטייל שלך), the taste questionnaire (DESIGN.md "שלב 5.14", docs/PERSONAL_STYLE.md 2.4): two looks
 * from the owner's wardrobe for a weekday like today, "which would you wear?". A tap on a look answers; "both fine",
 * "neither" and "skip" sit under them. Each answer is stored at once and the next duel is chosen by what it would
 * teach (engine duel.ts). It pauses after a sitting's worth of answers and says when nothing left would teach much.
 *
 * Failure modes: a failed read of the answers shows the error with a retry and no duel (a duel asked without the
 * earlier answers could repeat one); a failed write keeps the answer on screen, says it was not saved and offers to
 * send it again; a wardrobe the day admits no outfit from says so. In the design preview the answers live on the page
 * only, and the screen says so.
 */
export function StyleView({ userId, items, pairWeights, date, weather, onAnswers, onBack }: Props) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const desktop = width >= layout.desktopMin;

  const [records, setRecords] = useState<DuelRecord[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [unsaved, setUnsaved] = useState<DuelRecord[]>([]);
  const [sending, setSending] = useState(false);
  // Answers since the screen opened, and where this sitting began: "a few more" after the pause starts a new sitting.
  const [session, setSession] = useState(0);
  const [sittingStart, setSittingStart] = useState(0);
  // The duel last answered: a second tap before the next duel is drawn must not answer the same one twice.
  const answered = useRef<NextDuel | null>(null);

  useEffect(() => {
    let active = true;
    loadDuelAnswers(userId)
      .then((r) => {
        if (!active) return;
        setRecords(r);
        onAnswers(r);
      })
      .catch((error: unknown) => {
        console.error("Taste answers load failed", error);
        if (active) setLoadFailed(true);
      });
    return () => {
      active = false;
    };
    // onAnswers is left out on purpose: a parent that passes a new function each render must not re-read the answers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, attempt]);

  // don't touch / keyed on the forecast's numbers, not the object: the day context sends a new weather object on every
  // update (stored forecast, fresh forecast, calendar), and each new one rebuilt the duels.
  const tMin = weather?.temp_min_c ?? null;
  const tMax = weather?.temp_max_c ?? null;
  const rain = weather?.rain_probability ?? null;
  const req = useMemo(
    () => duelRequest(date, tMin === null || tMax === null || rain === null ? null : { temp_min_c: tMin, temp_max_c: tMax, rain_probability: rain }),
    [date, tMin, tMax, rain]
  );
  const pool = useMemo(() => [...items], [items]);
  const available = useMemo(() => new Set(items.filter((i) => i.status === "active" && i.availability === "home").map((i) => i.id)), [items]);
  const learned = useMemo(() => (records ? duelState(records, date) : null), [records, date]);
  // don't touch / the duels are scored with what earlier answers taught, so each answer is weighed against the engine
  // as it stands now (its surprise), not against the engine before any answer.
  const duels = useMemo(() => (learned ? duelCandidates(pool, req, withDuelPairs(pairWeights, learned)) : null), [pool, req, pairWeights, learned]);

  // don't touch / the duel on screen is drawn once per answer and kept until it is answered: a new forecast, a wardrobe
  // refresh or a language change rebuilds the duels, and drawing again then swapped the looks under his thumb.
  // Stored as state set during render (React's "adjust state on a prop change"), so it never flashes the old duel.
  const [shown, setShown] = useState<{ count: number; duel: NextDuel | null } | null>(null);
  const count = records?.length ?? -1;
  if (records && learned && duels && shown?.count !== count) {
    setShown({ count, duel: nextDuel(duels, records, learned, Math.random, available) });
  }
  const next = shown?.count === count ? shown.duel : null;

  const status = records && learned && duels ? duelStatus(bestOpenInformation(duels, records, learned), learned, session - sittingStart) : null;
  const stats = records ? duelStats(records) : null;

  const answer = useCallback(
    (value: DuelAnswer) => {
      if (!next || !records || answered.current === next) return;
      answered.current = next;
      if (value === "a" || value === "b") selectionHaptic();
      const record = answerRecord(next, value, newAnswerId(), date);
      const all = [...records, record];
      setRecords(all);
      // An answer not yet saved counts on Today too, as it does here; the next wardrobe load brings back what was stored.
      onAnswers(all);
      setSession((n) => n + 1);
      saveDuelAnswer(userId, record, DUEL_CONTEXT).catch((error: unknown) => {
        console.error("Taste answer not saved", error);
        setUnsaved((list) => [...list, record]);
      });
    },
    [next, records, date, userId, onAnswers]
  );

  // Only what went through leaves the list: an answer that failed while this ran must stay in it.
  const resend = () => {
    setSending(true);
    void sendInOrder(unsaved, (r) => saveDuelAnswer(userId, r, DUEL_CONTEXT)).then((sent) => {
      setUnsaved((list) => list.filter((r) => !sent.has(r.id)));
      setSending(false);
    });
  };

  const retryLoad = () => {
    setLoadFailed(false);
    setAttempt((n) => n + 1);
  };

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const typeOf = (sub: string) => t(`item.subcategory.${sub}`);
  const describe = (look: DuelLook) => {
    const garments = SLOT_ORDER.flatMap((slot) => look.itemIds.flatMap((id) => {
      const item = byId.get(id);
      return item && slotOf(item) === slot ? [item] : [];
    }));
    const pieces: FlatLayPiece[] = garments.map((item, k) => ({
      slot: slotOf(item)!,
      item,
      index: String(k + 1).padStart(2, "0"),
      accessibilityLabel: item.name,
    }));
    return { pieces, title: garments.map((g) => typeOf(g.tags.subcategory)).join(TYPE_SEPARATOR), names: garments.map((g) => g.name).join(", ") };
  };
  // What tells the two looks apart, in words: the names of the garments only this look has. Two looks often share
  // every garment type ("tee, chinos, sneakers"), so the types alone read the same under both. Two whole looks with
  // nothing in common would list every name and be cut off: there the picture says it, and the line is "this one".
  const ownNames = (look: DuelLook, other: DuelLook) => {
    const own = look.itemIds.filter((id) => !other.itemIds.includes(id));
    if (own.length === look.itemIds.length) return "";
    return own.flatMap((id) => byId.get(id)?.name ?? []).join(TYPE_SEPARATOR);
  };

  const columnW = Math.min(desktop ? DUEL_MAX_WIDTH : width - 2 * layout.gutter, DUEL_MAX_WIDTH);
  const tileW = Math.floor((columnW - layout.gridGap) / 2);
  const occasion = weather ? t("style.occasion", { range: ltr(`${weather.temp_min_c}–${weather.temp_max_c}°`) }) : t("style.noForecast");

  const done = () => onBack();
  const consistency =
    stats && stats.consistency !== null ? t("style.consistency", { agreed: stats.agreed, total: stats.repeats }) : null;

  let body: ReactNode;
  if (loadFailed) {
    body = <StatusLine variant="error" message={t("style.loadFailed")} action={{ label: t("common.retry"), onPress: retryLoad }} />;
  } else if (!records || !duels || !status) {
    body = (
      <View className="flex-row" style={{ gap: layout.gridGap, width: columnW }}>
        <View style={{ width: tileW }}>
          <OutfitTileSkeleton />
        </View>
        <View style={{ width: tileW }}>
          <OutfitTileSkeleton />
        </View>
      </View>
    );
  } else if (duels.length === 0) {
    body = <EmptyState title={t("style.empty.title")} body={t("style.empty.body")} action={{ label: t("style.done"), onPress: done }} />;
  } else if (status === "pause") {
    body = (
      <View>
        <EmptyState title={t("style.pause.title")} body={t("style.pause.body", { total: DUEL.session_pause })} action={{ label: t("style.done"), onPress: done }} />
        {consistency ? <Meta style={{ textTransform: "none" }}>{consistency}</Meta> : null}
        <View className="mt-4 items-start">
          <Button variant="text" label={t("style.pause.more")} onPress={() => setSittingStart(session)} />
        </View>
      </View>
    );
  } else if (status === "exhausted") {
    body = (
      <View>
        <EmptyState title={t("style.exhausted.title")} body={t("style.exhausted.body")} action={{ label: t("style.done"), onPress: done }} />
        {consistency ? <Meta style={{ textTransform: "none" }}>{consistency}</Meta> : null}
      </View>
    );
  } else if (status === "settled" || !next) {
    body = (
      <View>
        <EmptyState title={t("style.settled.title")} body={t("style.settled.body")} action={{ label: t("style.done"), onPress: done }} />
        {consistency ? <Meta style={{ textTransform: "none" }}>{consistency}</Meta> : null}
      </View>
    );
  } else {
    const a = describe(next.duel.a);
    const b = describe(next.duel.b);
    body = (
      <View style={{ width: columnW }}>
        <Text className="font-body text-body text-ink">{t("style.question")}</Text>
        <Text className="mt-1 font-body text-body-sm text-ink-soft">{occasion}</Text>
        <View className="mt-6 flex-row" style={{ gap: layout.gridGap }}>
          {[
            { side: "a" as const, look: a, own: ownNames(next.duel.a, next.duel.b) },
            { side: "b" as const, look: b, own: ownNames(next.duel.b, next.duel.a) },
          ].map(({ side, look, own }) => (
            <View key={side} style={{ width: tileW }}>
              <OutfitTile
                pieces={look.pieces}
                title={look.title}
                meta={own || t("style.pick")}
                onPress={() => answer(side)}
                accessibilityLabel={t("style.pickLabel", { pieces: look.names })}
              />
            </View>
          ))}
        </View>
        <View className="mt-6 flex-row flex-wrap items-center" style={{ gap: 12 }}>
          <Button variant="outline" label={t("style.both")} onPress={() => answer("both")} />
          <Button variant="outline" label={t("style.neither")} onPress={() => answer("neither")} />
          <Button variant="text" label={t("style.skip")} onPress={() => answer("skip")} />
        </View>
        <Meta className="mt-6" style={{ textTransform: "none" }}>
          {t("style.progress", { n: ltr(String(session - sittingStart + 1)), total: ltr(String(DUEL.session_pause)) })}
        </Meta>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-ivory">
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingBottom: 48 }}>
        <ScreenColumn>
          <View style={{ paddingTop: insets.top + 8 }}>
            {/* The glyph sits 10px inside its 44 box; pulling the box out by 8 lines the arrow up with the title's edge. */}
            <View style={{ alignSelf: "flex-start", marginStart: -8 }}>
              <Button variant="icon" icon="arrow_back" accessibilityLabel={t("common.back")} onPress={onBack} />
            </View>
            <ScreenHeader title={t("style.title")} safeArea={false} />
          </View>
          <Text className="mt-3 font-body text-body text-ink-soft">{t("style.intro")}</Text>
          {isPreview() ? (
            <Meta className="mt-2" style={{ textTransform: "none" }}>
              {t("style.preview")}
            </Meta>
          ) : null}
          <View className="mt-8">{body}</View>
          {unsaved.length > 0 ? (
            <View className="mt-4">
              <StatusLine variant="error" message={t("style.unsaved", { count: unsaved.length })} disabled={sending} action={{ label: t("common.retry"), onPress: resend }} />
            </View>
          ) : null}
        </ScreenColumn>
      </ScrollView>
    </View>
  );
}
