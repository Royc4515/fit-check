import { makeThumb, thumbDeps, thumbPathOf, type ThumbDeps } from "./thumb.ts";
import type { AiLogEntry } from "./types.ts";

// local helpers, like ops-stats/core_test.ts: no test library in the import map
function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]);

function deps(over: Partial<ThumbDeps> = {}) {
  const calls = { thumb: 0, write: [] as string[], log: [] as AiLogEntry[] };
  const d: ThumbDeps = {
    used: () => Promise.resolve(10),
    thumb: () => {
      calls.thumb++;
      return Promise.resolve({ ok: true, bytes: new Uint8Array([7]), latencyMs: 4 });
    },
    write: (p) => {
      calls.write.push(p);
      return Promise.resolve(true);
    },
    log: (e) => {
      calls.log.push(e);
      return Promise.resolve();
    },
    ...over,
  };
  return { d, calls };
}

Deno.test("thumbPathOf: next to the image, -cutout dropped", () => {
  assertEquals(thumbPathOf("u/intake/1/1-enhanced-9.png"), "u/intake/1/1-enhanced-9-thumb.png");
  assertEquals(thumbPathOf("u/intake/1/1-enhanced-9-cutout.png"), "u/intake/1/1-enhanced-9-thumb.png");
});

Deno.test("makeThumb: writes it and logs the call under the cap's model", async () => {
  const { d, calls } = deps();
  assertEquals(await makeThumb(PNG, "a-thumb.png", d), "a-thumb.png");
  assertEquals(calls.write, ["a-thumb.png"]);
  assertEquals(calls.log.map((l) => [l.model, l.task, l.ok, l.cost_usd]), [["cf-images-segment-foreground", "thumb", true, 0]]);
});

Deno.test("makeThumb: the cap reached or unknown calls nothing", async () => {
  for (const used of [2_400, null]) {
    const { d, calls } = deps({ used: () => Promise.resolve(used) });
    assertEquals(await makeThumb(PNG, "a-thumb.png", d), null);
    assertEquals([calls.thumb, calls.log.length, calls.write.length], [0, 0, 0]);
  }
});

Deno.test("makeThumb: a failed Worker call is logged and nothing is written; a failed write or a throw is null", async () => {
  const failed = deps({ thumb: () => Promise.resolve({ ok: false, error: "HTTP 429", quota: true, latencyMs: 2 }) });
  assertEquals(await makeThumb(PNG, "a-thumb.png", failed.d), null);
  assertEquals([failed.calls.log.length, failed.calls.log[0]!.ok, failed.calls.write.length], [1, false, 0]);
  assertEquals(await makeThumb(PNG, "a-thumb.png", deps({ write: () => Promise.resolve(false) }).d), null);
  assertEquals(await makeThumb(PNG, "a-thumb.png", deps({ used: () => Promise.reject(new Error("db")) }).d), null);
});

Deno.test("thumbDeps: without the Worker settings the count reads unknown, so nothing starts", async () => {
  const d = thumbDeps("u", () => Promise.resolve(true), () => undefined);
  assertEquals(await d.used(), null);
});
