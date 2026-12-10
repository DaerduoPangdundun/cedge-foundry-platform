import type { IncomingMessage, ServerResponse } from "node:http";
import { envValue, PLATFORM_PUBLIC_ORIGIN_ENV_FLAG } from "../core/runtime/runtime_env.js";
import { allowedCorsOriginValue } from "./cors.js";
import { sendJson } from "./http.js";

export const PLATFORM_MCP_HTTP_PATH = "/api/mcp";
export const isPlatformMcpCredentialPath = (path: string) => [PLATFORM_MCP_HTTP_PATH, `${PLATFORM_MCP_HTTP_PATH}/tool-surface`, `${PLATFORM_MCP_HTTP_PATH}/cad/result`].includes(path);
export const PLATFORM_MCP_HTTP_BODY_LIMIT = 1024 * 1024;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Host and Origin are an inbound boundary, independent of credentialed CORS. */
export function platformMcpHttpBoundaryError(request: IncomingMessage): { status: number; error: string } | undefined {
  try {
    const publicOriginValue = envValue(PLATFORM_PUBLIC_ORIGIN_ENV_FLAG);
    const publicOrigin = publicOriginValue ? originUrl(publicOriginValue).origin : undefined;
    const configuredHosts = (envValue("PLATFORM_MCP_ALLOWED_HOSTS") ?? "").split(",").map((value) => value.trim()).filter(Boolean);
    const authorities = new Set(configuredHosts.map((value) => hostUrl(value).host));
    if (publicOrigin) authorities.add(new URL(publicOrigin).host);
    const host = singleHeader(request.headers.host);
    let parsedHost: URL | undefined;
    try { parsedHost = host ? hostUrl(host) : undefined; }
    catch { return { status: 403, error: "MCP request Host is not allowed" }; }
    if (!parsedHost || (!LOOPBACK_HOSTS.has(parsedHost.hostname) && !authorities.has(parsedHost.host))) {
      return { status: 403, error: "MCP request Host is not allowed" };
    }
    const origin = singleHeader(request.headers.origin);
    if (request.headers.origin !== undefined) {
      let parsedOrigin: URL;
      try { parsedOrigin = originUrl(origin ?? ""); }
      catch { return { status: 403, error: "MCP request Origin is not allowed" }; }
      const localOrigin = `${(request.socket as { encrypted?: boolean }).encrypted ? "https" : "http"}://${parsedHost.host}`;
      if (parsedOrigin.origin !== publicOrigin && allowedCorsOriginValue(origin) !== origin
        && !(LOOPBACK_HOSTS.has(parsedHost.hostname) && parsedOrigin.origin === localOrigin)) {
        return { status: 403, error: "MCP request Origin is not allowed" };
      }
    }
    return undefined;
  } catch {
    return { status: 503, error: "MCP HTTP origin configuration is invalid" };
  }
}

export function rejectInvalidPlatformMcpHttpBoundary(request: IncomingMessage, response: ServerResponse): boolean {
  const error = platformMcpHttpBoundaryError(request);
  if (!error) return false;
  sendJson(response, { error: error.error }, error.status);
  return true;
}

/** Manual platform credentials only. OAuth discovery is not advertised without an authorization server. */
export function setPlatformMcpAuthenticationChallenge(response: ServerResponse, oauth?: { issuer: string }): void {
  response.setHeader("WWW-Authenticate", `Bearer realm="foundry-platform-mcp"${oauth ? `, resource_metadata="${oauth.issuer}/.well-known/oauth-protected-resource/api/mcp", scope="mcp:read mcp:write mcp:compute"` : ""}`);
  response.setHeader("Cache-Control", "no-store");
}

function singleHeader(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function hostUrl(value: string): URL {
  if (!value || /[\s/@?#%\\,*]/u.test(value)) throw new Error("invalid host");
  const parsed = new URL(`http://${value}`);
  if (!parsed.hostname || parsed.username || parsed.password || parsed.pathname !== "/") throw new Error("invalid host");
  return parsed;
}

function originUrl(value: string): URL {
  const parsed = new URL(value);
  if (!/^https?:$/u.test(parsed.protocol) || parsed.username || parsed.password || parsed.origin !== value) throw new Error("invalid origin");
  return parsed;
}
