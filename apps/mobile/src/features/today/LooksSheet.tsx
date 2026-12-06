import type { CandidateOutfit, Item } from "@fit-check/schema";
import { useTranslation } from "react-i18next";
import { View, useWindowDimensions } from "react-native";
import { OutfitTile, Sheet, type FlatLayPiece } from "../../components/ui";
import { layout } from "../../theme/tokens";
import { outfitTileWidth, TYPE_SEPARATOR } from "../outfits/collection";
import { outfitIndex, SLOT_ORDER } from "./pieces";

/** From this content width the sheet holds three looks a row (the desktop dialog, a wide phone); below, two. */
const THREE_COLUMNS_FROM = 420;
/** Between a tile's caption and the next row, as in the outfits grid. */
const ROW_GAP = 16;

type Props = {
  open: boolean;
  onClose: () => void;
  /** Today's open looks in browsing order (`browse.looks`): the stylist's pick first. */
  looks: readonly CandidateOutfit[];
  /** The look on screen now (`outfit_id`), ringed. */
  currentId: string;
  /** The garments by id: a candidate carries ids and names, the flat-lay needs the images. */
  itemById: ReadonlyMap<string, Item>;
  /** Shows the look on Today. Records nothing (DESIGN.md "שלב 5.8"); the caller closes the sheet. */
  onChoose: (outfitId: string) => void;
};

/**
 * Every look still open today, side by side, to compare and pick one (DESIGN.md "שלב 5.8"). A tap shows that look on
 * Today and nothing is written: it is not a skip, and the looks not chosen stay offered. Tiles are the outfits
 * collection's, without the heart, the current look ringed with a check.
 */
export function LooksSheet({ open, onClose, looks, currentId, itemById, onChoose }: Props) {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const desktop = width >= layout.desktopMin;
  const contentW = (desktop ? Math.min(layout.dialogWidth, width - 2 * layout.gutter) : width) - 2 * layout.gutter;
  const tileW = outfitTileWidth(contentW, contentW >= THREE_COLUMNS_FROM ? 3 : 2, layout.gridGap);
  const typeOf = (sub: string) => t(`item.subcategory.${sub}`);

  return (
    <Sheet open={open} onClose={onClose} title={t("today.looks.title")} tall>
      {/* 8 between columns; ROW_GAP as a margin under each tile (`rowGap` beside `columnGap` is dropped on the web). */}
      <View className="flex-row flex-wrap" style={{ columnGap: layout.gridGap }}>
        {looks.map((look, n) => {
          const ordered = SLOT_ORDER.flatMap((slot) => look.items.filter((i) => i.slot === slot));
          const pieces: FlatLayPiece[] = ordered.flatMap((p) => {
            const item = itemById.get(p.id);
            return item ? [{ slot: p.slot, item, index: outfitIndex(look.items, p.id), accessibilityLabel: p.name }] : [];
          });
          const title = ordered.map((p) => typeOf(p.subcategory)).join(TYPE_SEPARATOR);
          const current = look.outfit_id === currentId;
          const meta = current ? t("today.looks.current") : t("today.looks.position", { n: n + 1, total: looks.length });
          return (
            <View key={look.outfit_id} style={{ width: tileW, marginBottom: ROW_GAP }}>
              <OutfitTile
                pieces={pieces}
                title={title}
                meta={meta}
                selected={current}
                onPress={() => onChoose(look.outfit_id)}
                accessibilityLabel={t("today.looks.tileLabel", { meta, pieces: ordered.map((p) => `${typeOf(p.subcategory)} ${p.name}`).join(", ") })}
              />
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}
