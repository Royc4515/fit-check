import type { ItemTags } from "@fit-check/schema/item-tags.ts";
import type { AiLogEntry } from "./ai/types.ts";
import type { EnhanceResult } from "./ai/gemini.ts";
import type { GarmentStore } from "./objects.ts";
import type { ImageCodec, SourceRow, VariantDb, VariantDeps } from "./variant.ts";

/**
 * Test kit for the colour-variant core (not a test file: deno test runs only *_test.ts). An in-memory world of two
 * users, each with one light blue T-shirt, a garment store, and a codec whose "PNG" is raw 16x16 RGBA.
 */

export const ROY = "11111111-1111-4111-8111-111111111111";
export const OTHER = "22222222-2222-4222-8222-222222222222";
export const TEE = "8f613ffe-cf2c-4de6-b399-90aa00c5682d";
export const OTHERS_TEE = "33333333-3333-4333-8333-333333333333";

export const tags: ItemTags = {
  category: "top",
  subcategory: "tshirt",
  color_hex: "#A9C6E8",
  color_name: "light_blue",
  secondary_color_hex: null,
  pattern: "solid",
  material: "cotton",
  fit: "regular",
  sleeve: "short",
  formality: 2,
  seasons: ["summer", "transition"],
  temp_min_c: 18,
  temp_max_c: 35,
  modesty_flags: [],
  style_tags: [],
} as ItemTags;

/** A 16x16 cutout: transparent border, light blue garment with a lighter rib every other column. */
export function cutoutRgba(paint: (x: number, y: number) => [number, number, number] = (x) => (x % 2 ? [150, 180, 210] : [170, 198, 232])) {
  const px = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4;
      const inside = x >= 3 && x < 13 && y >= 3 && y < 13;
      const [r, g, b] = inside ? paint(x, y) : [0, 0, 0];
      px.set([r, g, b, inside ? 255 : 0], i);
    }
  }
  return px;
}

/** "PNG" bytes in the fake store are raw RGBA with a 16x16 frame; the fake codec reads them back as is. */
const fakeCodec: ImageCodec = {
  decode: (bytes) => Promise.resolve(bytes.length === 16 * 16 * 4 ? { width: 16, height: 16, rgba: bytes.slice() } : null),
  encodePng: (_w, _h, rgba) => Promise.resolve(rgba.slice()),
  thumb: (png) => Promise.resolve(png.slice()),
  clearWhite: (png) => Promise.resolve(png),
};

export type World = {
  items: Record<string, unknown>[];
  files: Map<string, Uint8Array>;
  aiLog: AiLogEntry[];
  enhanceCalls: number;
  deps: VariantDeps;
};

export function world(opts: { spend?: number | null; allowed?: boolean; source?: Partial<SourceRow> } = {}): World {
  const files = new Map<string, Uint8Array>([
    [`${ROY}/intake/1/1-cutout.png`, cutoutRgba()],
    [`${OTHER}/intake/9/1-cutout.png`, cutoutRgba()],
  ]);
  const rows: (SourceRow & { user_id: string })[] = [
    { id: TEE, user_id: ROY, name: "Light Blue T-Shirt", brand: "Uniqlo", tags, status: "active", source: "photo", cutout_path: `${ROY}/intake/1/1-cutout.png`, thumb_path: null, ...opts.source },
    { id: OTHERS_TEE, user_id: OTHER, name: "Light Blue T-Shirt", brand: null, tags, status: "active", source: "photo", cutout_path: `${OTHER}/intake/9/1-cutout.png`, thumb_path: null },
  ];
  const w: World = { items: [], files, aiLog: [], enhanceCalls: 0, deps: undefined as unknown as VariantDeps };
  const db: VariantDb = {
    // The real adapter filters on both id and user_id; so does this one, which is what the isolation test checks.
    loadSource: (userId, id) => Promise.resolve(rows.find((r) => r.id === id && r.user_id === userId) ?? null),
    insertItem: (row) => {
      w.items.push(row);
      return Promise.resolve({ id: "44444444-4444-4444-8444-444444444444" });
    },
    logAiCall: (_u, entry) => {
      w.aiLog.push(entry);
      return Promise.resolve();
    },
  };
  const store: GarmentStore = {
    read: (path) => Promise.resolve(files.get(path) ?? null),
    write: (path, bytes) => {
      files.set(path, bytes);
      return Promise.resolve(true);
    },
    publicUrl: (path) => `https://r2.test/${path}`,
  };
  const log: AiLogEntry = { provider: "google", model: "gemini-test", task: "separate", latency_ms: 1, ok: true, images: 1, cost_usd: 0.034 };
  w.deps = {
    userId: ROY,
    db,
    store,
    now: () => 1_700_000_000_000,
    googleSpend: () => Promise.resolve(opts.spend === undefined ? 1 : opts.spend),
    googleCapUsd: 8,
    aiAllowed: () => Promise.resolve(opts.allowed ?? true),
    enhance: (): Promise<EnhanceResult> => {
      w.enhanceCalls++;
      return Promise.resolve({ png: cutoutRgba(() => [107, 78, 55]), billingRequired: false, log });
    },
    codec: fakeCodec,
  };
  return w;
}

