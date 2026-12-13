import { describe, expect, it } from "vitest";
import { colourWords, ItemVariantInputSchema, variantName, variantPrompt } from "./index.ts";

describe("variantName", () => {
  it("swaps the source's colour word", () => {
    expect(variantName("Light Blue T-Shirt", "light_blue", "brown")).toBe("Brown T-Shirt");
    expect(variantName("navy chinos", "navy", "beige")).toBe("Beige chinos");
    expect(variantName("Light-Blue Oxford", "light_blue", "white")).toBe("White Oxford");
  });
  it("puts the colour in front when the name has none", () => {
    expect(variantName("Waffle Knit Crew Neck", "grey", "blue")).toBe("Blue Waffle Knit Crew Neck");
  });
  it("matches whole words only", () => {
    expect(variantName("Navyfield Polo", "navy", "white")).toBe("White Navyfield Polo");
  });
  it("same colour: the name unchanged", () => {
    expect(variantName("Black Tee", "black", "black")).toBe("Black Tee");
  });
  it("stays within the 80-character name limit", () => {
    expect(variantName("x".repeat(80), "grey", "light_blue").length).toBeLessThanOrEqual(80);
  });
});

describe("variantPrompt", () => {
  it("names the colour and keeps the redraw's white background sentence", () => {
    const p = variantPrompt("Waffle Knit Crew Neck", "light_blue", "#6e8299");
    expect(p).toContain("light blue (#6E8299)");
    expect(p).toContain("Background: plain pure white (#FFFFFF)");
    expect(colourWords("light_blue")).toBe("Light Blue");
  });
});

describe("ItemVariantInputSchema", () => {
  const id = "8f613ffe-cf2c-4de6-b399-90aa00c5682d";
  it("preview defaults to the free recolour", () => {
    expect(ItemVariantInputSchema.parse({ action: "preview", source_id: id, color_name: "brown", color_hex: "#6B4E37" })).toMatchObject({ image: "recolor" });
  });
  it("rejects a bad hex and an unknown colour", () => {
    expect(ItemVariantInputSchema.safeParse({ action: "preview", source_id: id, color_name: "brown", color_hex: "brown" }).success).toBe(false);
    expect(
      ItemVariantInputSchema.safeParse({ action: "save", source_id: id, color_name: "teal", color_hex: "#000000", name: "Tee", image: "none", image_path: null, thumb_path: null }).success,
    ).toBe(false);
  });
});
