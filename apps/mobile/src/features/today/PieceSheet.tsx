import type { Item } from "@fit-check/schema";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { Button, Meta, PickerGrid, Sheet, Tile, type PickerTile } from "../../components/ui";

/** Height / width of each alternative tile (the masonry's common shirt shape). */
const ALT_ASPECT = 1.25;
/** "Everything available" draws this many tiles first, and this many more for each "show more". */
export const PIECE_PAGE = 30;

type Props = {
  /** The garment the sheet is about; null = closed. Kept by the caller through the closing animation. */
  piece: Item | null;
  open: boolean;
  /** Up to three engine alternatives for the slot (engine swapOptions). Absent = there is no outfit to change. */
  alternatives: Item[] | null;
  /**
   * Every other available garment of the slot, best match first (engine swapChoices without the alternatives above):
   * the whole wardrobe at home, whatever today's rules say (DESIGN.md "שלב 5.6"). Absent with `alternatives`.
   */
  others?: Item[];
  onSwap: (item: Item) => void;
  onOpenItem: (id: string) => void;
  onClose: () => void;
  /** The line above the alternatives; "Wore something else?" when the outfit is already recorded (DESIGN.md 5.1). */
  heading?: string;
};

/** What the sheet draws: everything in Props that comes from the outfit. */
type Shown = Pick<Props, "piece" | "alternatives" | "heading"> & { others: Item[] };
const NO_OTHERS: Item[] = [];
const shownOf = (p: Props): Shown => ({ piece: p.piece, alternatives: p.alternatives, others: p.others ?? NO_OTHERS, heading: p.heading });
const sameShown = (a: Shown, p: Props) => a.piece === p.piece && a.alternatives === p.alternatives && a.others === (p.others ?? NO_OTHERS) && a.heading === p.heading;

/**
 * One piece of today's outfit (DESIGN.md section 3 "היום" item 3 and "שלב 5.6"): titled with its name, up to three
 * recommended alternatives as grid tiles, under them every other available garment of the slot as a grid of mini
 * tiles (tap = swap and close, 2 taps from the screen), the "nothing else available" line when both are empty, and a
 * link to the item. While it closes it keeps showing what it showed open.
 */
export function PieceSheet(props: Props) {
  const { open, onSwap, onOpenItem, onClose } = props;
  // don't touch / what the sheet shows is held from its last open render while it slides out. A pick changes the
  // outfit, and the lists, which are computed against the outfit, changed with it in the sheet's first closing frame:
  // the picked garment dropped out and the replaced one came in (independent check, 2026-12-06).
  const [held, setHeld] = useState<Shown>(() => shownOf(props));
  if (open && !sameShown(held, props)) setHeld(shownOf(props));
  const { piece, alternatives, others, heading } = open ? shownOf(props) : held;
  const { t } = useTranslation();
  const meta = (i: Item) => `${t(`item.subcategory.${i.tags.subcategory}`)} · ${t(`wardrobe.color.${i.tags.color_name}`)}`;
  // A new garment's sheet starts on the first page. Derived in render, not in an effect (the picker's pattern).
  const [limit, setLimit] = useState(PIECE_PAGE);
  const [shownFor, setShownFor] = useState<string | null>(piece?.id ?? null);
  if (open && piece && piece.id !== shownFor) {
    setShownFor(piece.id);
    setLimit(PIECE_PAGE);
  }
  const describe = (i: Item): PickerTile => ({ caption: { title: i.name, meta: meta(i) }, label: t("today.swapTo", { name: i.name }) });
  return (
    <Sheet open={open && piece !== null} onClose={onClose} title={piece?.name} accessibilityLabel={piece?.name ?? t("today.title")}>
      {piece ? (
        <View style={{ gap: 16 }}>
          {/* ink-soft, a step firmer than the default meta: the only line that says what the titled garment is. */}
          <Meta tone="text-ink-soft">{meta(piece)}</Meta>
          {alternatives ? (
            alternatives.length > 0 || others.length > 0 ? (
              <>
                {alternatives.length > 0 ? (
                  <View style={{ gap: 8 }}>
                    <Meta tone="text-ink-soft">{heading ?? t("today.alternatives")}</Meta>
                    <View className="flex-row" style={{ gap: 8 }}>
                      {alternatives.map((o) => (
                        <View key={o.id} style={{ flex: 1 }}>
                          {/* One aspect for the row: alternatives can be different kinds (tee, button-down), and
                              type-based heights would stagger three captions that should read as one line. */}
                          <Tile item={o} aspect={ALT_ASPECT} caption={{ title: o.name, meta: meta(o) }} onPress={() => onSwap(o)} accessibilityLabel={t("today.swapTo", { name: o.name })} />
                        </View>
                      ))}
                      {/* Keep tiles at a third of the row when there are fewer than three, so a lone tile is not huge. */}
                      {Array.from({ length: 3 - alternatives.length }, (_, i) => (
                        <View key={`gap-${i}`} style={{ flex: 1 }} />
                      ))}
                    </View>
                  </View>
                ) : null}
                {others.length > 0 ? (
                  <View style={{ gap: 8 }}>
                    {/* With no recommended row above it, this heading carries "wore something else?" too. */}
                    <Meta tone="text-ink-soft">{alternatives.length === 0 && heading ? heading : t("today.allAvailable", { n: others.length })}</Meta>
                    <PickerGrid
                      items={others}
                      limit={limit}
                      describe={describe}
                      onPress={onSwap}
                      more={{ label: (n) => t("today.showMore", { n }), onPress: () => setLimit((n) => n + PIECE_PAGE) }}
                    />
                  </View>
                ) : null}
              </>
            ) : (
              <Text className="font-body text-body-sm text-ink-soft">{t("today.noAlternatives")}</Text>
            )
          ) : null}
          <Button variant="text" label={t("today.toItem")} onPress={() => onOpenItem(piece.id)} />
        </View>
      ) : null}
    </Sheet>
  );
}
