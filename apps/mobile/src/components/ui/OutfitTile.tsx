import { Pressable, Text, View } from "react-native";
import Animated from "react-native-reanimated";
import { colors, shadow } from "../../theme/tokens";
import { Button } from "./Button";
import { FlatLay, flatLayTone, type FlatLayPiece } from "./FlatLay";
import { Icon } from "./Icon";
import { focusRingProps, hoverAreaProps, usePressFeedback } from "./interaction";
import { Skeleton } from "./Skeleton";
import { Meta } from "./Type";

/** Space under the flat-lay: 8 gap + body-sm line (22) + meta line (18), the same as a wardrobe tile's caption. */
export const OUTFIT_TILE_CAPTION_HEIGHT = 8 + 22 + 18;

/** The flat-lay's `md` radius: the lift layer under it has the picture's own shape. */
const PICTURE_RADIUS = 6;

type Props = {
  /** The garments, placed by slot; numbers are not drawn on a tile. A deleted garment is simply not in the list. */
  pieces: readonly FlatLayPiece[];
  /** The outfit's name, or its garment types joined with " · ". One line. */
  title: string;
  /** "נלבש 3 פעמים · 12.11" / "עוד לא נלבש", meta ink-faint, one line. */
  meta: string;
  /** Opens the outfit (or, in a chooser, shows it). */
  onPress: () => void;
  /** The tile button's spoken name: what the outfit is and what it holds. */
  accessibilityLabel: string;
  /**
   * The favourite heart. Absent in a chooser (Today's "all looks" sheet, DESIGN.md "שלב 5.8"), where a tap only
   * shows the look and nothing is saved.
   */
  favorite?: {
    on: boolean;
    onToggle: () => void;
    /** What pressing it will do ("הוסף למועדפים" / "הסר מהמועדפים"). */
    label: string;
  };
  /** The look shown now, in a chooser: ink ring + check, as a picker tile (`Tile` selected), and announced. */
  selected?: boolean;
};

/** Same ring and check as a selected `Tile`. */
const RING = 2;

/**
 * Outfit tile (DESIGN.md section 4, "שלב 5.2" item 3): a small 4:5 `FlatLay` on the tile tone, radius 6, no numbers;
 * under it the name (or the garment types) in body-sm and a meta line. The whole tile is one button that opens the
 * outfit; the favourite heart at its top-end corner is a separate 44 button beside it in the tree (never a button
 * inside a button), filled = favourite, outline = not, with its state announced, so the meaning never rests on
 * colour. Press = the library's scale 0.97 with the lift under the picture; a resting mouse pointer raises the lift
 * alone, like an item tile. No shadow at rest.
 */
export function OutfitTile({ pieces, title, meta, onPress, accessibilityLabel, favorite, selected = false }: Props) {
  const { onPressIn, onPressOut, onHoverIn, onHoverOut, pressStyle, liftStyle } = usePressFeedback();
  return (
    // Hover is the whole tile's, heart included: see hoverAreaProps.
    <View {...hoverAreaProps(onHoverIn, onHoverOut)}>
      <Pressable
        {...focusRingProps}
        onPress={onPress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ selected }}
      >
        <Animated.View style={pressStyle}>
          {/* A picture here: the button already says what it shows, and the garments are far under 44. */}
          <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden>
            {/* Shadow layer under the picture, the picture's own shape; invisible at rest (DESIGN.md section 1). */}
            <Animated.View
              style={[{ position: "absolute", top: 0, bottom: 0, start: 0, end: 0, borderRadius: PICTURE_RADIUS, backgroundColor: colors[flatLayTone(pieces)] }, shadow.lift, liftStyle]}
            />
            <FlatLay pieces={pieces} numbered={false} radius="md" pieceFocusable={false} accessibilityLabel={accessibilityLabel} />
            {selected ? (
              <>
                <View
                  pointerEvents="none"
                  style={{ position: "absolute", top: 0, bottom: 0, start: 0, end: 0, borderRadius: PICTURE_RADIUS, borderWidth: RING, borderColor: colors.ink }}
                />
                <View pointerEvents="none" className="absolute end-2 top-2 items-center justify-center rounded-sm bg-ink" style={{ width: 24, height: 24 }}>
                  <Icon name="check" color="ivory" />
                </View>
              </>
            ) : null}
          </View>
          {/* don't touch / start-aligned box, not text alignment: react-native-web gives text dir="auto", so a Latin
              name inside an RTL grid would hug the far edge (same as Tile's caption). */}
          <View className="mt-2" style={{ height: OUTFIT_TILE_CAPTION_HEIGHT - 8, alignItems: "flex-start" }}>
            <Text className="font-body text-body-sm text-ink" numberOfLines={1} style={{ maxWidth: "100%" }}>
              {title}
            </Text>
            <Meta numberOfLines={1} style={{ maxWidth: "100%" }}>
              {meta}
            </Meta>
          </View>
        </Animated.View>
      </Pressable>
      {/* After the tile in the tree: one Tab stop for the outfit, the next for its heart. */}
      {favorite ? (
        <View style={{ position: "absolute", top: 0, end: 0 }}>
          <Button
            variant="icon"
            icon={favorite.on ? "favorite_fill" : "favorite"}
            iconSize={20}
            selected={favorite.on}
            accessibilityLabel={favorite.label}
            onPress={favorite.onToggle}
          />
        </View>
      ) : null}
    </View>
  );
}

/** A tile's final size while the collection loads: the 4:5 ground and the two caption lines, pulsing quietly. */
export function OutfitTileSkeleton() {
  return (
    <View>
      <Skeleton aspect={1.25} />
      <View className="mt-2" style={{ height: OUTFIT_TILE_CAPTION_HEIGHT - 8, gap: 4 }}>
        <Skeleton height={14} width="70%" radius="sm" />
        <Skeleton height={12} width="45%" radius="sm" />
      </View>
    </View>
  );
}
