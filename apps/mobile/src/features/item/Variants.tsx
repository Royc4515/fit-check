import type { Item } from "@fit-check/schema";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Meta, Swatch } from "../../components/ui";
import { fetchVariantIds } from "../../data/variants";

type Props = {
  item: Item;
  /** The wardrobe: a variant is shown only once it is loaded there, so the swatch opens a real item screen. */
  items: Item[];
  onOpen: (scope: string, itemId: string) => void;
};

/**
 * "אותו בגד בצבעים אחרים": the colour variants of this garment (item_duplicate, "יש לי גם בצבע אחר"), each a swatch
 * that opens it. Nothing when there are none, or when they cannot be read (the section is a convenience; the
 * wardrobe never depends on it).
 */
export function Variants({ item, items, onOpen }: Props) {
  const { t } = useTranslation();
  const [ids, setIds] = useState<string[] | null>(null);
  // Read again when the wardrobe changes: a variant just saved from this screen appears without leaving it.
  const count = items.length;
  useEffect(() => {
    let live = true;
    void fetchVariantIds(item.id).then((r) => live && setIds(r));
    return () => {
      live = false;
    };
  }, [item.id, count]);

  const variants = (ids ?? []).map((id) => items.find((i) => i.id === id && i.status === "active")).filter((i): i is Item => !!i);
  if (variants.length === 0) return null;
  return (
    <View className="mt-12" style={{ gap: 8 }}>
      <Meta tone="text-ink-soft">{t("item.variant.variants")}</Meta>
      <View className="flex-row flex-wrap" style={{ gap: 8 }}>
        {variants.map((v) => (
          <Swatch key={v.id} color={v.tags.color_hex} accessibilityLabel={v.name} onPress={() => onOpen(`variant-${v.id}`, v.id)} />
        ))}
      </View>
    </View>
  );
}
