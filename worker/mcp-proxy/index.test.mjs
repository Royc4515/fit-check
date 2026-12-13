import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handleRequest, parseSupabaseOrigin } from "./index.js";

const ENV = { SUPABASE_URL: "https://example-ref.supabase.co/" };
const WORKER_ORIGIN = "https://fit-check-mcp.example.workers.dev";

describe("parseSupabaseOrigin", () => {
  it("strips trailing slashes and paths, returning https origin", () => {
    assert.equal(parseSupabaseOrigin("https://abc.supabase.co/"), "https://abc.supabase.co");
    assert.equal(parseSupabaseOrigin("https://abc.supabase.co/functions/v1/mcp"), "https://abc.supabase.co");
  });

  it("rejects missing, empty, or non-https URLs", () => {
    assert.equal(parseSupabaseOrigin(undefined), null);
    assert.equal(parseSupabaseOrigin(""), null);
    assert.equal(parseSupabaseOrigin("http://abc.supabase.co"), null);
    assert.equal(parseSupabaseOrigin("not-a-url"), null);
  });
});

describe("fit-check-mcp Worker", () => {
  it("answers OPTIONS CORS preflight without calling upstream", async () => {
    let called = false;
    const res = await handleRequest(
      new Request(`${WORKER_ORIGIN}/mcp`, { method: "OPTIONS" }),
      {},
      async () => {
        called = true;
        return new Response("unexpected");
      },
    );
    assert.equal(called, false);
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    assert.match(res.headers.get("access-control-expose-headers") ?? "", /www-authenticate/i);
  });

  it("returns 500 when SUPABASE_URL is missing or invalid", async () => {
    const res = await handleRequest(new Request(`${WORKER_ORIGIN}/mcp`, { method: "POST" }), {});
    assert.equal(res.status, 500);
  });

  for (const path of [
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-protected-resource/mcp",
    "/.well-known/oauth-protected-resource/mcp/",
  ]) {
    it(`serves RFC 9728 metadata on GET ${path}`, async () => {
      const res = await handleRequest(new Request(`${WORKER_ORIGIN}${path}`), ENV);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("access-control-allow-origin"), "*");
      const body = await res.json();
      assert.deepEqual(body, {
        resource: `${WORKER_ORIGIN}/mcp`,
        authorization_servers: ["https://example-ref.supabase.co/auth/v1"],
        bearer_methods_supported: ["header"],
        scopes_supported: ["openid", "email", "profile"],
        resource_name: "Fit Check",
      });
    });
  }

  it("rejects non-GET methods on metadata endpoints with 405", async () => {
    const res = await handleRequest(
      new Request(`${WORKER_ORIGIN}/.well-known/oauth-protected-resource/mcp`, { method: "POST" }),
      ENV,
    );
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("allow"), "GET");
  });

  it("proxies /.well-known/oauth-authorization-server with fallback to suffix path", async () => {
    const seen = [];
    const mockFetch = async (url) => {
      seen.push(String(url));
      if (String(url).includes("/.well-known/oauth-authorization-server/auth/v1")) {
        return new Response("not found", { status: 404 });
      }
      return new Response(
        JSON.stringify({
          issuer: "https://example-ref.supabase.co/auth/v1",
          registration_endpoint: "https://example-ref.supabase.co/auth/v1/oauth/register",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const res = await handleRequest(
      new Request(`${WORKER_ORIGIN}/.well-known/oauth-authorization-server`),
      ENV,
      mockFetch,
    );
    assert.equal(res.status, 200);
    assert.deepEqual(seen, [
      "https://example-ref.supabase.co/.well-known/oauth-authorization-server/auth/v1",
      "https://example-ref.supabase.co/auth/v1/.well-known/oauth-authorization-server",
    ]);
    const body = await res.json();
    assert.equal(body.issuer, "https://example-ref.supabase.co/auth/v1");
  });

  it("proxies /.well-known/openid-configuration from Supabase Auth", async () => {
    const seen = [];
    const mockFetch = async (url) => {
      seen.push(String(url));
      return new Response(JSON.stringify({ issuer: "https://example-ref.supabase.co/auth/v1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const res = await handleRequest(
      new Request(`${WORKER_ORIGIN}/.well-known/openid-configuration`),
      ENV,
      mockFetch,
    );
    assert.equal(res.status, 200);
    assert.deepEqual(seen, ["https://example-ref.supabase.co/auth/v1/.well-known/openid-configuration"]);
  });

  it("rewrites 401 WWW-Authenticate on unauthenticated POST /mcp to the Worker root PRM URL", async () => {
    let forwardedUrl = "";
    const mockFetch = async (url) => {
      forwardedUrl = String(url);
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: {
          "content-type": "application/json",
          "www-authenticate": 'Bearer resource_metadata="https://example-ref.supabase.co/functions/v1/mcp/.well-known/oauth-protected-resource"',
        },
      });
    };

    const res = await handleRequest(
      new Request(`${WORKER_ORIGIN}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
      }),
      ENV,
      mockFetch,
    );
    assert.equal(forwardedUrl, "https://example-ref.supabase.co/functions/v1/mcp");
    assert.equal(res.status, 401);
    assert.equal(
      res.headers.get("www-authenticate"),
      `Bearer resource_metadata="${WORKER_ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    );
  });

  it("adds error=invalid_token to 401 WWW-Authenticate when an Authorization header was provided", async () => {
    const mockFetch = async () =>
      new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });

    const res = await handleRequest(
      new Request(`${WORKER_ORIGIN}/mcp`, {
        method: "POST",
        headers: { authorization: "Bearer bad-token", "content-type": "application/json" },
        body: "{}",
      }),
      ENV,
      mockFetch,
    );
    assert.equal(res.status, 401);
    assert.equal(
      res.headers.get("www-authenticate"),
      `Bearer error="invalid_token", resource_metadata="${WORKER_ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    );
  });

  it("forwards authenticated POST /mcp requests and returns upstream JSON-RPC response", async () => {
    let capturedInit;
    const mockFetch = async (_url, init) => {
      capturedInit = init;
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { ok: true } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const res = await handleRequest(
      new Request(`${WORKER_ORIGIN}/mcp`, {
        method: "POST",
        headers: {
          authorization: "Bearer eyJ.valid.jwt",
          "content-type": "application/json",
          "mcp-protocol-version": "2025-11-25",
          "x-unrelated": "drop-me",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
      ENV,
      mockFetch,
    );

    assert.equal(res.status, 200);
    assert.equal(capturedInit.headers.get("authorization"), "Bearer eyJ.valid.jwt");
    assert.equal(capturedInit.headers.get("mcp-protocol-version"), "2025-11-25");
    assert.equal(capturedInit.headers.get("x-unrelated"), null);
    assert.deepEqual(await res.json(), { jsonrpc: "2.0", id: 1, result: { ok: true } });
  });

  it("forwards GET /mcp upstream 405 and Allow header", async () => {
    const mockFetch = async () =>
      new Response(JSON.stringify({ error: "method not allowed" }), {
        status: 405,
        headers: { "content-type": "application/json", allow: "POST" },
      });

    const res = await handleRequest(new Request(`${WORKER_ORIGIN}/mcp`, { method: "GET" }), ENV, mockFetch);
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("allow"), "POST");
  });

  it("returns 404 on unknown paths", async () => {
    const res = await handleRequest(new Request(`${WORKER_ORIGIN}/unknown`), ENV);
    assert.equal(res.status, 404);
  });
});
