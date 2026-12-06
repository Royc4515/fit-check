import { View, useWindowDimensions } from "react-native";
import { layout } from "../../theme/tokens";
import { Button } from "./Button";
import { Tile, type TileItem } from "./Tile";

/** Below this content width the grid has three columns, from it four (the desktop dialog, a wide phone). */
const FOUR_COLUMNS_FROM = 420;
/** Between a tile's caption and the next row (DESIGN.md: 16 between a caption and the tile below). */
const ROW_GAP = 16;

/** What one tile of the grid says about its garment. */
export type PickerTile = {
  caption: { title: string; meta: string };
  /** The tile's accessible name (what a tap does or which garment it is). */
  label: string;
  /** The slot holds this garment now: ink ring + check. */
  selected?: boolean;
  /** Not at home: the image drops back; the caption says where the garment is. */
  dimmed?: boolean;
};

type Props<T extends TileItem> = {
  /** The garments, in the order the caller decided. Ignored while `loading` is set. */
  items: readonly T[];
  /** How many tiles are drawn now. The caller owns it, so a new opening or a new search starts from the first page. */
  limit: number;
  describe: (item: T) => PickerTile;
  onPress: (item: T) => void;
  /** The "show more" button under the grid, drawn only while garments remain past `limit`. */
  more: { label: (remaining: number) => string; onPress: () => void };
  /** Draw this many placeholder tiles at their final size instead of the garments (the list is still loading). */
  loading?: number;
};

/**
 * The width of one tile of a grid inside a sheet: the window's width (or the desktop dialog's) minus the sheet's
 * gutters, in three columns, four from FOUR_COLUMNS_FROM. A hook because it follows the window.
 */
export function usePickerTileWidth(): number {
  const { width } = useWindowDimensions();
  const desktop = width >= layout.desktopMin;
  const contentW = (desktop ? Math.min(layout.dialogWidth, width - 2 * layout.gutter) : width) - 2 * layout.gutter;
  const columns = contentW >= FOUR_COLUMNS_FROM ? 4 : 3;
  return Math.floor((contentW - layout.gridGap * (columns - 1)) / columns);
}

/**
 * A grid of mini tiles to choose one garment from, inside a sheet (DESIGN.md "שלב 5.2" item 5: the build screen's
 * picker; "שלב 5.6": every available garment in Today's piece sheet). A tap chooses; the caller closes the sheet.
 *
 * Rendering is capped at `limit` tiles and a text button adds the next page: a slot can hold fifty garments, and a
 * sheet that mounts them all at once opens late on a phone.
 */
export function PickerGrid<T extends TileItem>({ items, limit, describe, onPress, more, loading }: Props<T>) {
  const tileW = usePickerTileWidth();
  if (loading !== undefined) {
    return (
      <View className="flex-row flex-wrap" style={{ columnGap: layout.gridGap }}>
        {Array.from({ length: loading }, (_, n) => (
          <View key={n} style={{ width: tileW, marginBottom: ROW_GAP }}>
            <Tile size="mini" width={tileW} loading caption={{ title: "", meta: "" }} />
          </View>
        ))}
      </View>
    );
  }
  const shown = items.slice(0, limit);
  const remaining = items.length - shown.length;
  return (
    <View>
      {/* 8 between columns; ROW_GAP as a margin under each tile (`rowGap` beside `columnGap` is dropped on the web). */}
      <View className="flex-row flex-wrap" style={{ columnGap: layout.gridGap }}>
        {shown.map((item) => {
          const tile = describe(item);
          return (
            <View key={item.id} style={{ width: tileW, marginBottom: ROW_GAP }}>
              <Tile
                item={item}
                size="mini"
                width={tileW}
                caption={tile.caption}
                dimmed={tile.dimmed}
                selected={tile.selected}
                onPress={() => onPress(item)}
                accessibilityLabel={tile.label}
              />
            </View>
          );
        })}
      </View>
      {remaining > 0 ? (
        <View style={{ alignItems: "flex-start" }}>
          <Button variant="text" label={more.label(remaining)} onPress={more.onPress} />
        </View>
      ) : null}
    </View>
  );
}
