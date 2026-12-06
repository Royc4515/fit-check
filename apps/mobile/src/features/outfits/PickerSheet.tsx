import type { Item, Slot } from "@fit-check/schema";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { Button, PickerGrid, SearchField, Sheet, StatusLine, type PickerTile } from "../../components/ui";
import type { WardrobeState } from "../../data/WardrobeProvider";
import { PICKER_PAGE, pickerItems, type Draft } from "./builder";

type Props = {
  /** The slot being chosen for; null = closed. */
  slot: Slot | null;
  /** The garment the slot holds now (gets "הסר" and the selected ring), or null. */
  current: Item | null;
  draft: Draft;
  wardrobe: WardrobeState;
  /** A garment tapped (null = "הסר"). The caller closes the sheet. */
  onChoose: (item: Item | null) => void;
  onClose: () => void;
};

/** Loading: one row of placeholder tiles at their final size. */
const LOADING_TILES = 6;

/**
 * The build screen's picker (DESIGN.md "שלב 5.2" item 5): a tall sheet with the search pinned at the top and a grid
 * of mini tiles of every garment of the slot (archived ones excluded), in the order of `pickerItems` (the wardrobe's,
 * then the engine's compatibility with what is already chosen). A tap chooses and closes. A garment that is not at
 * home is dimmed with where it is in its caption, and can be chosen. "הסר" at the top when the slot holds one.
 *
 * Rendering is capped: PICKER_PAGE tiles, then a "הצג עוד (N)" button adds the next page. The search narrows first,
 * so the cap is reached only by scrolling a long slot. Escape, the scrim, the handle or `close` close it, and focus
 * goes back to the row that opened it (the sheet's own focus return).
 */
export function PickerSheet({ slot, current, draft, wardrobe, onChoose, onClose }: Props) {
  const { t } = useTranslation();
  // The slot stays drawn while the sheet slides away after a choice.
  const [shownSlot, setShownSlot] = useState<Slot | null>(slot);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PICKER_PAGE);
  if (slot !== null && slot !== shownSlot) setShownSlot(slot);
  // A new opening starts clean: no leftover search, the first page. Derived in render, not in an effect.
  const [openedFor, setOpenedFor] = useState<Slot | null>(slot);
  if (slot !== openedFor) {
    setOpenedFor(slot);
    if (slot !== null) {
      setQuery("");
      setLimit(PICKER_PAGE);
    }
  }

  const ready = wardrobe.status === "ready" ? wardrobe : null;
  const items = useMemo(
    () => (ready && shownSlot ? pickerItems(ready.items, shownSlot, query, draft, ready.pairWeights) : []),
    [ready, shownSlot, query, draft]
  );

  const typeOf = (sub: string) => t(`item.subcategory.${sub}`);

  const describe = (item: Item): PickerTile => {
    const where = item.availability === "home" ? null : t(`wardrobe.availability.${item.availability}`);
    const type = typeOf(item.tags.subcategory);
    const color = t(`wardrobe.color.${item.tags.color_name}`);
    const label = where ? t("builder.picker.tileLabelWhere", { name: item.name, type, where }) : t("builder.picker.tileLabel", { name: item.name, type, color });
    const selected = current?.id === item.id;
    return {
      caption: { title: item.name, meta: `${type} · ${where ?? color}` },
      label: selected ? t("builder.picker.chosen", { label }) : label,
      selected,
      dimmed: where !== null,
    };
  };
  const more = { label: (n: number) => t("builder.picker.more", { n }), onPress: () => setLimit((n) => n + PICKER_PAGE) };

  let body;
  if (wardrobe.status === "error") {
    body = <StatusLine variant="error" message={t("builder.loadFailed")} action={{ label: t("common.retry"), onPress: wardrobe.reload }} />;
  } else if (!ready) {
    body = <PickerGrid items={[]} limit={0} describe={describe} onPress={onChoose} more={more} loading={LOADING_TILES} />;
  } else if (items.length === 0) {
    body = (
      <Text className="font-body text-body text-ink-soft" accessibilityLiveRegion="polite">
        {query.trim() ? t("builder.picker.noResults", { query: query.trim() }) : t("builder.picker.empty")}
      </Text>
    );
  } else {
    body = <PickerGrid items={items} limit={limit} describe={describe} onPress={onChoose} more={more} />;
  }

  const subheader = (
    <View style={{ gap: 4 }}>
      {current ? (
        <View style={{ alignItems: "flex-start" }}>
          <Button variant="text" label={t("builder.picker.remove")} accessibilityLabel={t("builder.picker.removeLabel", { name: current.name })} onPress={() => onChoose(null)} />
        </View>
      ) : null}
      <SearchField value={query} onChangeText={(q) => {
        setQuery(q);
        setLimit(PICKER_PAGE);
      }} placeholder={t("builder.picker.search")} />
    </View>
  );

  return (
    <Sheet open={slot !== null} onClose={onClose} title={shownSlot ? t(`outfit.slotTitle.${shownSlot}`) : undefined} accessibilityLabel={t("builder.choose")} tall subheader={subheader}>
      <View style={{ paddingTop: 8 }}>{body}</View>
    </Sheet>
  );
}
