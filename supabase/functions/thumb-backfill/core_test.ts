import type { AiLogEntry } from "../_shared/ai/types.ts";
import { backfill, BackfillInputSchema, type Deps, MAX_BATCH, type Row, thumbCloudflare, thumbPathFor, tokenMatches } from "./core.ts";

// local helpers, like ops-stats/core_test.ts: no test library in the import map
function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function assert(cond: unknown, msg = "assertion failed"): asserts cond {
  if (!cond) throw new Error(msg);
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 9]);
const row = (id: string, cutout_path = `u/intake/${id}/1-enhanced-17.png`): Row => ({ id, user_id: "u", cutout_path, thumb_path: null });

/** Deps that succeed, recording what was asked of them. */
function deps(over: Partial<Deps> = {}) {
  const calls = { thumb: [] as string[], write: [] as string[], save: [] as string[], log: [] as AiLogEntry[] };
  const d: Deps = {
    read: () => Promise.resolve(PNG),
    thumb: (_b, type) => {
      calls.thumb.push(type);
      return Promise.resolve({ ok: true, bytes: new Uint8Array([7]), latencyMs: 5 });
    },
    write: (path) => {
      calls.write.push(path);
      return Promise.resolve(true);
    },
    save: (r) => {
      calls.save.push(r.id);
      return Promise.resolve(true);
    },
    log: (_u, entry) => {
      calls.log.push(entry);
      return Promise.resolve();
    },
    ...over,
  };
  return { d, calls };
}

Deno.test("thumbPathFor: next to the cutout, a new key per run, -cutout dropped", () => {
  assertEquals(thumbPathFor("u/intake/1-mcp/1-enhanced-9-cutout.png", 42), "u/intake/1-mcp/1-enhanced-9-thumb-42.webp");
  assertEquals(thumbPathFor("u/intake/1-0/1-enhanced-9.png", 42), "u/intake/1-0/1-enhanced-9-thumb-42.webp");
  assertEquals(thumbPathFor("u/intake/1-0/1.jpg", 42), "u/intake/1-0/1-thumb-42.webp");
  assertEquals(thumbPathFor("u/intake/1-0/1.gif", 42), null);
  assertEquals(thumbPathFor(".png", 42), null);
  assertEquals(thumbPathFor("u/a.png", 0), null);
});

Deno.test("tokenMatches: only the token whose hash is given", async () => {
  const hex = "2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae"; // sha256("foo")
  assert(await tokenMatches("foo", hex));
  assert(!(await tokenMatches("fop", hex)));
  assert(!(await tokenMatches("", hex)));
  assert(!(await tokenMatches("foo", "")));
});

Deno.test("input: limit within 1..MAX_BATCH, token required", () => {
  assertEquals(BackfillInputSchema.parse({ token: "t" }), { token: "t", limit: 8, dry_run: false });
  assert(!BackfillInputSchema.safeParse({ token: "t", limit: MAX_BATCH + 1 }).success);
  assert(!BackfillInputSchema.safeParse({ token: "t", limit: 0 }).success);
  assert(!BackfillInputSchema.safeParse({ limit: 3 }).success);
});

Deno.test("backfill: thumbnails each row, declares what the bytes are, logs every call under the cap's model", async () => {
  const { d, calls } = deps({ read: (p) => Promise.resolve(p.includes("b") ? JPEG : PNG) });
  const out = await backfill([row("a"), row("b")], d, 42, 10, false);
  assertEquals(out.map((o) => o.result), ["done", "done"]);
  assertEquals(out[0]!.path, "u/intake/a/1-enhanced-17-thumb-42.webp");
  assertEquals(calls.thumb, ["image/png", "image/jpeg"]);
  assertEquals(calls.save, ["a", "b"]);
  assertEquals(calls.log.map((l) => [l.model, l.task, l.ok, l.cost_usd]), [
    ["cf-images-segment-foreground", "thumb", true, 0],
    ["cf-images-segment-foreground", "thumb", true, 0],
  ]);
});

Deno.test("backfill: dry run calls nothing", async () => {
  const { d, calls } = deps();
  const out = await backfill([row("a")], d, 42, 10, true);
  assertEquals(out, [{ id: "a", result: "would_do", path: "u/intake/a/1-enhanced-17-thumb-42.webp" }]);
  assertEquals([calls.thumb.length, calls.write.length, calls.save.length, calls.log.length], [0, 0, 0, 0]);
});

Deno.test("backfill: the cap's allowance stops Worker calls; a quota refusal stops the rest", async () => {
  const capped = deps();
  const out = await backfill([row("a"), row("b"), row("c")], capped.d, 42, 2, false);
  assertEquals(out.map((o) => o.result), ["done", "done", "quota"]);
  assertEquals(capped.calls.thumb.length, 2);

  const refused = deps({ thumb: () => Promise.resolve({ ok: false, error: "HTTP 429: 9422", quota: true, latencyMs: 3 }) });
  const out2 = await backfill([row("a"), row("b")], refused.d, 42, 10, false);
  assertEquals(out2.map((o) => o.result), ["quota", "quota"]);
  assertEquals(refused.calls.log.length, 1);
  assertEquals(refused.calls.log[0]!.ok, false);
});

Deno.test("backfill: a missing cutout, a failed Worker call, write or save each end that row only", async () => {
  const { d, calls } = deps({
    read: (p) => Promise.resolve(p.includes("/m/") ? null : PNG),
    thumb: (b) => Promise.resolve(b === PNG ? { ok: true, bytes: new Uint8Array([7]), latencyMs: 1 } : { ok: false, error: "x", quota: false, latencyMs: 1 }),
    write: (p) => Promise.resolve(!p.includes("/w/")),
    save: (r) => Promise.resolve(r.id !== "s"),
  });
  const out = await backfill([row("m"), row("w"), row("s"), row("ok"), row("bad", "u/x.gif")], d, 42, 10, false);
  assertEquals(out.map((o) => o.result), ["missing", "write_failed", "save_failed", "done", "bad_path"]);
  assertEquals(calls.log.length, 3);
});

Deno.test("thumbCloudflare: posts to ?op=thumb with the token and the declared type; a 429 is quota", async () => {
  let seen: { url: string; auth: string | null; type: string | null } | null = null;
  const ok = (async (input: string | URL | Request, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    seen = { url: String(input), auth: h.get("authorization"), type: h.get("content-type") };
    return new Response(new Uint8Array([1, 2]));
  }) as typeof fetch;
  const r = await thumbCloudflare(PNG, "image/png", "https://w.example/", "tok", ok, () => 0);
  assert(r.ok);
  assertEquals(seen, { url: "https://w.example/?op=thumb", auth: "Bearer tok", type: "image/png" });

  const quota = (() => Promise.resolve(new Response("9422", { status: 429 }))) as typeof fetch;
  const q = await thumbCloudflare(PNG, "image/png", "https://w.example", "tok", quota);
  assert(!q.ok && q.quota);

  const down = (() => Promise.reject(new TypeError("dns"))) as typeof fetch;
  const n = await thumbCloudflare(PNG, "image/png", "https://w.example", "tok", down);
  assert(!n.ok && !n.quota);

  const empty = (() => Promise.resolve(new Response(new Uint8Array(0)))) as typeof fetch;
  const e = await thumbCloudflare(PNG, "image/png", "https://w.example", "tok", empty);
  assert(!e.ok && e.error === "empty thumb");
});
