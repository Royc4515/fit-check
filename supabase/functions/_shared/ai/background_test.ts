import { removeBackground, type BackgroundDeps } from "./background.ts";
import { cloudflareAllows, cutoutCloudflare, monthStart, MONTHLY_CLOUDFLARE_CUTOUTS, type CutoutResult } from "./cloudflare.ts";
import type { AiLogEntry } from "./types.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const bytes = (s: string) => new TextEncoder().encode(s);
const text = (b: Uint8Array) => new TextDecoder().decode(b);
const entry = (ok: boolean, error?: string): AiLogEntry => ({
  provider: "cloudflare",
  model: "cloudflare",
  task: "cutout",
  latency_ms: 1,
  ok,
  ...(error ? { error } : {}),
});
const done: CutoutResult = { ok: true, cutout: bytes("cutout"), thumb: bytes("thumb"), log: entry(true) };
const failed = (error: string): CutoutResult => ({ ok: false, notConfigured: false, log: entry(false, error) });
const unset: CutoutResult = { ok: false, notConfigured: true, log: entry(false, "unset") };

/** A provider answering one fixed result, counting how often it was called. */
function deps(cf: CutoutResult, used: number | null = 0) {
  const calls = { cloudflare: 0 };
  const d: BackgroundDeps = {
    cloudflare: () => (calls.cloudflare++, Promise.resolve(cf)),
    cloudflareUsedThisMonth: () => Promise.resolve(used),
  };
  return { d, calls };
}
function logger() {
  const logged: string[] = [];
  return { logged, log: (e: AiLogEntry) => (logged.push(`${e.provider}:${e.ok}`), Promise.resolve()) };
}

Deno.test("a cutout comes back with its light picture, and the one call is logged", async () => {
  const { d, calls } = deps(done);
  const { logged, log } = logger();
  const out = await removeBackground(bytes("img"), "image/jpeg", log, d);
  assertEquals(out.ok && [text(out.cutout), text(out.thumb)], ["cutout", "thumb"]);
  assertEquals(calls.cloudflare, 1);
  assertEquals(logged, ["cloudflare:true"]);
});

Deno.test("a Cloudflare failure is ai_failed with its error, tried once and logged, so the app keeps the crop and offers a retry", async () => {
  const { d, calls } = deps(failed("HTTP 502"));
  const { logged, log } = logger();
  const out = await removeBackground(bytes("img"), "image/jpeg", log, d);
  assertEquals(out, { ok: false, reason: "ai_failed", error: "cloudflare: HTTP 502" });
  assertEquals(calls.cloudflare, 1);
  assertEquals(logged, ["cloudflare:false"]);
});

Deno.test("past the monthly cap (or an unreadable count) nothing is called or logged: cutout_monthly_limit", async () => {
  for (const used of [MONTHLY_CLOUDFLARE_CUTOUTS, null]) {
    const { d, calls } = deps(done, used);
    const { logged, log } = logger();
    const out = await removeBackground(bytes("img"), "image/jpeg", log, d);
    assertEquals(!out.ok && out.reason, "cutout_monthly_limit");
    assertEquals(calls.cloudflare, 0);
    assertEquals(logged, []);
  }
});

Deno.test("an unset Worker is not_configured and logs nothing", async () => {
  const { logged, log } = logger();
  const out = await removeBackground(bytes("img"), "image/jpeg", log, deps(unset).d);
  assertEquals(!out.ok && out.reason, "not_configured");
  assertEquals(logged, []);
});

Deno.test("cloudflareAllows: below the cap only, and never on an unknown count", () => {
  assertEquals(cloudflareAllows(0), true);
  assertEquals(cloudflareAllows(MONTHLY_CLOUDFLARE_CUTOUTS - 1), true);
  assertEquals(cloudflareAllows(MONTHLY_CLOUDFLARE_CUTOUTS), false);
  assertEquals(cloudflareAllows(null), false);
  assertEquals(monthStart(new Date("2026-11-25T23:59:00Z")).toISOString(), "2026-11-01T00:00:00.000Z");
});

/** A Worker in memory: answers each request from a queue of responses and records what was sent. */
function fakeWorker(responses: (Response | Error)[]) {
  const sent: { url: string; auth: string | null; type: string | null; body: string }[] = [];
  const impl: typeof fetch = async (input, init) => {
    const body = init?.body instanceof Blob ? await init.body.text() : "";
    const headers = new Headers(init?.headers);
    sent.push({ url: String(input), auth: headers.get("authorization"), type: headers.get("content-type"), body });
    const next = responses.shift();
    if (!next) throw new Error("no more responses");
    if (next instanceof Error) throw next;
    return next;
  };
  return { impl, sent };
}
const ENV: Record<string, string> = { CLOUDFLARE_CUTOUT_URL: "https://cut.example.workers.dev/", CLOUDFLARE_CUTOUT_TOKEN: "tok" };
const env = (n: string) => ENV[n];

Deno.test("cutoutCloudflare: crop in, cutout out, then the cutout in for its thumbnail", async () => {
  const w = fakeWorker([new Response("CUT"), new Response("THUMB")]);
  const out = await cutoutCloudflare(bytes("crop"), "image/jpeg", w.impl, env);
  assertEquals(out.ok && [text(out.cutout), text(out.thumb)], ["CUT", "THUMB"]);
  assertEquals(w.sent, [
    { url: "https://cut.example.workers.dev/", auth: "Bearer tok", type: "image/jpeg", body: "crop" },
    { url: "https://cut.example.workers.dev/?op=thumb", auth: "Bearer tok", type: "image/png", body: "CUT" },
  ]);
  assertEquals(out.log.provider === "cloudflare" && out.log.ok && out.log.cost_usd, 0);
});

Deno.test("cutoutCloudflare retries a fast failure once, never a timeout or a 429", async () => {
  const flaky = fakeWorker([new Response("Error code: 1104", { status: 502 }), new Response("CUT"), new Response("THUMB")]);
  assertEquals((await cutoutCloudflare(bytes("crop"), "image/png", flaky.impl, env)).ok, true);
  const down = fakeWorker([new Error("reset"), new Error("reset")]);
  const failedTwice = await cutoutCloudflare(bytes("crop"), "image/png", down.impl, env);
  assertEquals(!failedTwice.ok && !failedTwice.notConfigured && down.sent.length, 2);
  const slow = fakeWorker([new DOMException("slow", "TimeoutError")]);
  const timedOut = await cutoutCloudflare(bytes("crop"), "image/png", slow.impl, env);
  assertEquals([timedOut.ok, slow.sent.length, timedOut.log.error], [false, 1, "timeout after 25000 ms"]);
  const quota = fakeWorker([new Response("9422", { status: 429 })]);
  const refused = await cutoutCloudflare(bytes("crop"), "image/png", quota.impl, env);
  assertEquals([refused.ok, quota.sent.length, refused.log.error], [false, 1, "HTTP 429: 9422"]);
});

Deno.test("cutoutCloudflare: unset env is notConfigured without a request; a failed thumbnail fails the cutout", async () => {
  const w = fakeWorker([]);
  const out = await cutoutCloudflare(bytes("crop"), "image/png", w.impl, () => undefined);
  assertEquals([!out.ok && out.notConfigured, w.sent.length], [true, 0]);
  const t = fakeWorker([new Response("CUT"), new Response("no", { status: 502 })]);
  const noThumb = await cutoutCloudflare(bytes("crop"), "image/png", t.impl, env);
  assertEquals([noThumb.ok, noThumb.log.error], [false, "thumb HTTP 502: no"]);
});
