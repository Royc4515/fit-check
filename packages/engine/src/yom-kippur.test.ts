import { describe, expect, it } from "vitest";
import { ItemSchema, StylingRequestSchema, type ContextRules, type Item } from "@fit-check/schema";
import wardrobeJson from "../__fixtures__/wardrobe.json";
import { DEFAULT_CONTEXT_RULES, YOM_KIPPUR_RULES } from "./config";
import { generateCandidates } from "./candidates";

const wardrobe: Item[] = (wardrobeJson as unknown[]).map((row) => ItemSchema.parse(row));
const MILD = { temp_min_c: 14, temp_max_c: 22, rain_probability: 0 };
const WARM = { temp_min_c: 22, temp_max_c: 31, rain_probability: 0 };
const run = (items: Item[], context: ContextRules, weather = MILD) =>
  generateCandidates(items, StylingRequestSchema.parse({ today: "2027-10-11", context, weather, recent_wears: [], anchor_item_id: null, max_candidates: 8 }), new Map());
// The fixture's only dress shoe (701) is tagged cotton after anonymising; the real one is leather. Retag it, and the
// boots, so the test has leather to refuse; and mark two sneakers as known synthetic, the only shoes Yom Kippur may
// offer (every other shoe in the fixture is tagged "unknown" or suede).
const MATERIAL: Record<string, Item["tags"]["material"]> = { "701": "leather", "702": "leather", "704": "synthetic", "711": "synthetic" };
const leathered = wardrobe.map((i) => (MATERIAL[i.id] ? { ...i, tags: { ...i.tags, material: MATERIAL[i.id]! } } : i));

describe("Yom Kippur rules", () => {
  it("keep the holiday's type, so a wear is still stored as a holiday", () => {
    expect(YOM_KIPPUR_RULES.type).toBe("holiday");
    expect(YOM_KIPPUR_RULES.top).toEqual(DEFAULT_CONTEXT_RULES.holiday.top);
    expect(YOM_KIPPUR_RULES.bottom).toEqual(DEFAULT_CONTEXT_RULES.holiday.bottom);
  });

  it("never offer a leather or suede shoe", () => {
    const out = run(leathered, YOM_KIPPUR_RULES);
    expect(out.length).toBeGreaterThan(0);
    const leatheredById = new Map(leathered.map((i) => [i.id, i]));
    for (const c of out) {
      const shoes = c.items.filter((i) => i.slot === "shoes").map((i) => leatheredById.get(i.id)!);
      expect(shoes).toHaveLength(1);
      for (const s of shoes) expect(["leather", "suede", "unknown"]).not.toContain(s.tags.material);
    }
    // The ordinary holiday, by contrast, offers the leather dress shoe.
    expect(run(leathered, DEFAULT_CONTEXT_RULES.holiday)[0]!.items.some((i) => i.id === "701")).toBe(true);
  });

  it("a shoe of unknown material is not offered: only one known not to be leather", () => {
    const unknownOnly = leathered.map((i) => (i.id === "704" || i.id === "711" ? { ...i, tags: { ...i.tags, material: "unknown" as const } } : i));
    const out = run(unknownOnly, YOM_KIPPUR_RULES);
    expect(out.length).toBeGreaterThan(0);
    for (const c of out) expect(c.items.some((i) => i.slot === "shoes")).toBe(false);
  });

  it("without any non-leather shoe: outfits without shoes, every other slot still there", () => {
    const allLeather = leathered.map((i) => (i.tags.category === "shoes" ? { ...i, tags: { ...i.tags, material: "leather" as const } } : i));
    const out = run(allLeather, YOM_KIPPUR_RULES);
    expect(out.length).toBeGreaterThan(0);
    for (const c of out) {
      expect(c.items.some((i) => i.slot === "shoes")).toBe(false);
      expect(c.items.some((i) => i.slot === "top")).toBe(true);
      expect(c.items.some((i) => i.slot === "bottom")).toBe(true);
      expect(c.items.some((i) => i.slot === "layer")).toBe(true); // 14 degrees: the layer is due
    }
    // A slot that is not optional still means no outfit at all.
    expect(run(allLeather, { ...YOM_KIPPUR_RULES, shoes: { ...YOM_KIPPUR_RULES.shoes, optional: false } })).toEqual([]);
  });

  it("the top keeps the Shabbat preference: white", () => {
    const top = run(leathered, YOM_KIPPUR_RULES)[0]!.items.find((i) => i.slot === "top")!;
    expect(top.color_name).toBe("white");
  });
});

// Outfit ids for a fixed fixture: Shabbat, holidays and the other rule sets must come out exactly as recorded, so a
// change made for Yom Kippur (deny_materials, optional slots, a slot's own formality floor) cannot leak into them.
// First recorded before the Yom Kippur change; re-recorded on 2026-12-06 with the style-vector scoring (PRD 5.2),
// which ranks every context differently on purpose.
const BEFORE: Record<string, string[]> = {
  "shabbat 14": ["106+404+701+904", "119+415+701+912", "117+402+701+902", "105+401+701+910", "111+409+701+909", "104+403+701+904", "118+422+701+912", "117+417+701+902"],
  "shabbat 22": ["117+403+701", "106+402+701", "119+422+701", "104+409+701", "105+404+701", "111+401+701", "118+415+701", "117+417+701"],
  "holiday 14": ["106+404+701+904", "119+415+701+912", "117+402+701+902", "105+401+701+910", "111+409+701+909", "104+403+701+904", "118+422+701+912", "117+417+701+902"],
  "holiday 22": ["117+403+701", "106+402+701", "119+422+701", "104+409+701", "105+404+701", "111+401+701", "118+415+701", "117+417+701"],
  "date 14": ["105+413+711+902", "111+424+704+904", "118+404+711+912", "106+405+704+910", "108+416+711+903", "109+407+704+909", "114+414+711+905", "104+406+704+907"],
  "date 22": ["105+413+711", "106+423+704", "108+405+711", "111+424+704", "118+302+711", "109+414+704", "104+404+711", "114+406+704"],
  "interview 14": ["105+413+711+902", "106+404+701+904", "111+424+704+912", "108+405+711+910", "119+415+704+903", "117+402+701+909", "109+414+711+905", "104+406+704+907"],
  "interview 22": ["117+403+701", "105+413+711", "106+423+704", "108+405+711", "119+402+701", "111+424+704", "104+409+701", "109+414+711"],
  "weekday 14": ["1004+110+204+713", "105+413+711+902", "111+201+704+903", "1005+116+215+705", "118+416+711+905", "114+216+706+916", "109+218+704+911", "107+420+705+906"],
  "weekday 22": ["105+413+711", "102+302+712", "110+201+704", "114+215+705", "115+408+708", "107+223+713", "103+204+710", "116+222+706"],
};

describe("every other rule set is unchanged", () => {
  for (const [key, ids] of Object.entries(BEFORE)) {
    const [type, temp] = key.split(" ") as [keyof typeof DEFAULT_CONTEXT_RULES, string];
    it(key, () => expect(run(wardrobe, DEFAULT_CONTEXT_RULES[type], temp === "14" ? MILD : WARM).map((c) => c.outfit_id)).toEqual(ids));
  }
});
