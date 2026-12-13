// @ts-check
/**
 * fit-check-mcp: thin RFC 9728 / RFC 8414 OAuth-discovery front door in front of the `mcp` Supabase Edge Function.
 *
 * Why: Supabase Edge Functions live under `/functions/v1/mcp` and cannot serve `/.well-known/oauth-protected-resource`
 * at the `*.supabase.co` origin root. Claude follows the non-root `resource_metadata` URL in `WWW-Authenticate`, but
 * strict RFC 9728 clients such as Google Gemini's Custom Connectors probe the origin root, get 404 from Supabase, and
 * refuse the connection ("requires standard OAuth").
 *
 * Routes:
 *   OPTIONS *                                    -> 204 CORS preflight
 *   GET /.well-known/oauth-protected-resource    -> 200 RFC 9728 metadata for `${origin}/mcp`
 *   GET /.well-known/oauth-protected-resource/mcp -> same
 *   GET /.well-known/oauth-authorization-server  -> proxies Supabase Auth's RFC 8414 metadata (fallback for legacy clients)
 *   GET /.well-known/openid-configuration        -> proxies Supabase Auth's OIDC metadata
 *   POST|GET|DELETE /mcp                         -> proxies to `${SUPABASE_URL}/functions/v1/mcp`, rewriting 401
 *                                                   `WWW-Authenticate` to `${origin}/.well-known/oauth-protected-resource/mcp`
 *
 * Failure modes: 500 if `SUPABASE_URL` is missing or not an `https://` origin, 502 if upstream metadata fetch fails,
 * 404 for unknown paths, 405 for unsupported methods on metadata routes.
 *
 * Leaving `supabase/functions/mcp` untouched guarantees existing Claude connectors keep working unchanged.
 */

/** @typedef {{ SUPABASE_URL?: string }} Env */

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, accept, mcp-protocol-version, mcp-session-id",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-expose-headers": "www-authenticate, mcp-session-id",
};

const FORWARDED_REQ_HEADERS = [
  "authorization",
  "content-type",
  "accept",
  "mcp-protocol-version",
  "mcp-session-id",
];

/**
 * Normalizes and validates `SUPABASE_URL` from Worker env.
 * @param {string | undefined} raw
 * @returns {string | null}
 */
export function parseSupabaseOrigin(raw) {
  const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * @param {number} status
 * @param {unknown} body
 * @param {Record<string, string>} [extra]
 */
function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...CORS_HEADERS, ...extra },
  });
}

/**
 * Builds the RFC 9728 protected-resource metadata document for this Worker's `/mcp` endpoint.
 * @param {string} origin
 * @param {string} supabaseOrigin
 */
export function protectedResourceMetadata(origin, supabaseOrigin) {
  return {
    resource: `${origin}/mcp`,
    authorization_servers: [`${supabaseOrigin}/auth/v1`],
    bearer_methods_supported: ["header"],
    // don't touch / omit offline_access from resource metadata per MCP auth spec; Supabase still issues refresh tokens.
    scopes_supported: ["openid", "email", "profile"],
    resource_name: "Fit Check",
  };
}

/**
 * Proxies authorization-server discovery JSON from Supabase Auth for clients that probe the MCP host root.
 * @param {string[]} urls
 * @param {typeof fetch} fetchFn
 */
async function proxyMetadata(urls, fetchFn) {
  let lastStatus = 502;
  for (const target of urls) {
    try {
      const res = await fetchFn(target, { headers: { accept: "application/json" } });
      if (res.ok) {
        const text = await res.text();
        return new Response(text, {
          status: 200,
          headers: {
            "content-type": res.headers.get("content-type") ?? "application/json",
            "cache-control": "public, max-age=300",
            ...CORS_HEADERS,
          },
        });
      }
      lastStatus = res.status;
    } catch {
      lastStatus = 502;
    }
  }
  return json(502, { error: "upstream_metadata_unavailable", upstream_status: lastStatus });
}

/**
 * Strips trailing slashes while keeping `/` intact.
 * @param {string} pathname
 */
function normalizePath(pathname) {
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
}

/**
 * Core Worker request handler (exported with injectable `fetchFn` for unit tests).
 * @param {Request} request
 * @param {Env} env
 * @param {typeof fetch} [fetchFn]
 * @returns {Promise<Response>}
 */
export async function handleRequest(request, env, fetchFn = fetch) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const supabaseOrigin = parseSupabaseOrigin(env.SUPABASE_URL);
  if (!supabaseOrigin) {
    return json(500, { error: "SUPABASE_URL env missing or invalid" });
  }

  const url = new URL(request.url);
  const path = normalizePath(url.pathname);

  if (path === "/.well-known/oauth-protected-resource" || path === "/.well-known/oauth-protected-resource/mcp") {
    if (request.method !== "GET") return json(405, { error: "method_not_allowed" }, { allow: "GET" });
    return json(200, protectedResourceMetadata(url.origin, supabaseOrigin), { "cache-control": "public, max-age=300" });
  }

  if (path === "/.well-known/oauth-authorization-server") {
    if (request.method !== "GET") return json(405, { error: "method_not_allowed" }, { allow: "GET" });
    return proxyMetadata(
      [
        `${supabaseOrigin}/.well-known/oauth-authorization-server/auth/v1`,
        `${supabaseOrigin}/auth/v1/.well-known/oauth-authorization-server`,
      ],
      fetchFn,
    );
  }

  if (path === "/.well-known/openid-configuration") {
    if (request.method !== "GET") return json(405, { error: "method_not_allowed" }, { allow: "GET" });
    return proxyMetadata([`${supabaseOrigin}/auth/v1/.well-known/openid-configuration`], fetchFn);
  }

  if (path === "/mcp") {
    const upstreamHeaders = new Headers();
    for (const name of FORWARDED_REQ_HEADERS) {
      const value = request.headers.get(name);
      if (value !== null) upstreamHeaders.set(name, value);
    }

    const upstreamUrl = `${supabaseOrigin}/functions/v1/mcp`;
    const init = {
      method: request.method,
      headers: upstreamHeaders,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
    };

    let upstreamRes;
    try {
      upstreamRes = await fetchFn(upstreamUrl, init);
    } catch {
      return json(502, { error: "upstream_mcp_unreachable" });
    }

    const resHeaders = new Headers(CORS_HEADERS);
    for (const name of ["content-type", "allow", "mcp-session-id"]) {
      const value = upstreamRes.headers.get(name);
      if (value !== null) resHeaders.set(name, value);
    }

    if (upstreamRes.status === 401) {
      const metadataUrl = `${url.origin}/.well-known/oauth-protected-resource/mcp`;
      const hasAuth = request.headers.has("authorization");
      // don't touch / RFC 6750: omit error="invalid_token" when no credentials were sent at all.
      const challenge = hasAuth
        ? `Bearer error="invalid_token", resource_metadata="${metadataUrl}"`
        : `Bearer resource_metadata="${metadataUrl}"`;
      resHeaders.set("www-authenticate", challenge);
    }

    return new Response(upstreamRes.body, { status: upstreamRes.status, headers: resHeaders });
  }

  return json(404, { error: "not_found" });
}

export default {
  /**
   * @param {Request} request
   * @param {Env} env
   */
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
