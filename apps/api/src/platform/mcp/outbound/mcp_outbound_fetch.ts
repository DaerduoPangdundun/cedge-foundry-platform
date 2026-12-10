import {lookup} from "node:dns/promises";
import {request as httpRequest} from "node:http";
import {request as httpsRequest} from "node:https";
import {BlockList, isIP} from "node:net";
import {isPublicIpAddress} from "../../identity/login/platform_auth_external_http.js";
import {McpOutboundError, type McpOutboundHostPolicy} from "./mcp_outbound_contract.js";

export interface McpOutboundAddress {address: string; family: number}
export type McpOutboundResolve = (hostname: string) => Promise<readonly McpOutboundAddress[]>;
const reject = (code = "mcp_outbound_network_denied", status = 403): never => {throw new McpOutboundError(code, "Remote MCP network access is unavailable.", status);};
const hostname = (url: URL) => url.hostname.replace(/^\[|\]$/gu, "");
const loopback = (address: string) => address === "::1" || /^127\./u.test(address);
/** Names only; the official SDK remains responsible for primitive conversion and wire encoding. */
export function mcpOutboundParameterHeaderNames(schema: Record<string, unknown>): ReadonlySet<string> {
  const names = new Set<string>(), pending = [schema]; let nodes = 0;
  while (pending.length) {
    if (++nodes > 10_000) return reject("mcp_outbound_request_limit", 413);
    const node = pending.pop()!, name = node["x-mcp-header"];
    if (["string", "integer", "boolean"].includes(node.type as string) && typeof name === "string"
      && /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u.test(name)) names.add(`mcp-param-${name.toLowerCase()}`);
    const properties = node.properties;
    if (properties && typeof properties === "object" && !Array.isArray(properties)) for (const value of Object.values(properties)) {
      if (value && typeof value === "object" && !Array.isArray(value)) pending.push(value as Record<string, unknown>);
    }
  }
  return names;
}
export function mcpOutboundEndpoint(value: string, policy: McpOutboundHostPolicy): URL {
  if (typeof value !== "string" || value.length > 4096) return reject();
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || !["https:", "http:"].includes(url.protocol)
    || url.protocol === "http:" && !policy.allowLoopbackHttp
    || !policy.endpoints.some(endpoint => new URL(endpoint).href === url.href)) return reject();
  return url;
}
function permitted(address: string, policy: McpOutboundHostPolicy) {
  if (isPublicIpAddress(address) && (isIP(address) === 4 || /^[23][0-9a-f]{3}:/iu.test(address) && !/^2002:/iu.test(address))) return true;
  const family = isIP(address); if (!family) return false;
  const allowed = new BlockList();
  for (const cidr of policy.privateAddressCidrs ?? []) {
    const [network, prefix] = cidr.split("/"); const version = isIP(network ?? "");
    if (!version || !/^\d+$/u.test(prefix ?? "") || Number(prefix) > (version === 4 ? 32 : 128)) return reject("mcp_outbound_invalid_policy", 503);
    allowed.addSubnet(network!, Number(prefix), version === 4 ? "ipv4" : "ipv6");
  }
  return allowed.check(address, family === 4 ? "ipv4" : "ipv6");
}

/** Exact endpoint, fresh authorization, DNS-to-socket pinning and bounded streaming for the official SDK transport.
 * No redirects, OAuth discovery, proxies, ambient cookies, platform identity headers or arbitrary URLs. */
export function createMcpOutboundFetch(options: {
  endpoint: string; policy: McpOutboundHostPolicy; authorize(): Promise<{bearerToken: string}>;
  signal?: AbortSignal; resolve?: McpOutboundResolve; maxResponseBytes?: number; timeoutMs?: number;
  /** Lower-case full names derived by the broker from its approved tool, never from caller headers or JSON. */
  parameterHeaders?: ReadonlySet<string>;
}): typeof fetch {
  const expected = mcpOutboundEndpoint(options.endpoint, options.policy);
  const parameterHeaders = new Set(options.parameterHeaders ?? []);
  const resolve = options.resolve ?? (host => lookup(host, {all: true, verbatim: true}));
  const maximum = Math.min(options.maxResponseBytes ?? 1024 * 1024, 1024 * 1024);
  return (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.href !== expected.href) return reject();
    const method = init.method ?? (input instanceof Request ? input.method : "GET");
    if (!["GET", "POST", "DELETE"].includes(method)) return reject();
    const timeout = AbortSignal.timeout(Math.min(options.timeoutMs ?? 10_000, 30_000));
    const signals = [timeout, options.signal, init.signal].filter((signal): signal is AbortSignal => Boolean(signal));
    const signal = AbortSignal.any(signals); signal.throwIfAborted();
    const auth = await options.authorize(); signal.throwIfAborted();
    const host = hostname(url), family = isIP(host);
    let abortLookup: (() => void) | undefined;
    let addresses: readonly McpOutboundAddress[];
    try {
      addresses = family ? [{address: host, family}] : await Promise.race([resolve(host), new Promise<never>((_done, fail) => {
        abortLookup = () => fail(new McpOutboundError("mcp_outbound_aborted", undefined, 499));
        signal.addEventListener("abort", abortLookup, {once: true});
        if (signal.aborted) abortLookup();
      })]);
    } finally {if (abortLookup) signal.removeEventListener("abort", abortLookup);}
    if (!addresses.length || addresses.some(item => !permitted(item.address, options.policy))
      || url.protocol === "http:" && addresses.some(item => !loopback(item.address))) return reject();
    const pinned = addresses[0]!;
    const body = init.body;
    if (body !== undefined && body !== null && typeof body !== "string" && !(body instanceof Uint8Array)) return reject();
    if (body && Buffer.byteLength(body as string | Uint8Array) > 512 * 1024) return reject("mcp_outbound_request_limit", 413);
    const supplied = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
    const headers: Record<string, string> = {host: url.host, authorization: `Bearer ${auth.bearerToken}`};
    for (const key of ["accept", "content-type", "mcp-session-id", "mcp-protocol-version", "mcp-method", "mcp-name", "last-event-id"]) {
      const value = supplied.get(key); if (value !== null) headers[key] = value;
    }
    for (const [key, value] of supplied) if (key.startsWith("mcp-param-") && parameterHeaders.has(key)) headers[key] = value;
    // Recheck after DNS/credential I/O, immediately before establishing the pinned connection.
    const current = await options.authorize(); signal.throwIfAborted();
    if (current.bearerToken !== auth.bearerToken) return reject();
    return new Promise<Response>((complete, fail) => {
      const request = (url.protocol === "https:" ? httpsRequest : httpRequest)({protocol: url.protocol, hostname: pinned.address,
        port: url.port || (url.protocol === "https:" ? 443 : 80), family: pinned.family, method, path: url.pathname,
        ...(url.protocol === "https:" ? {servername: host, rejectUnauthorized: true} : {}), agent: false, headers, signal}, response => {
        try {
          const status = response.statusCode ?? 502;
          if (!Number.isInteger(status) || status < 200 || status > 599 || status >= 300 && status < 400
            || Number(response.headers["content-length"] ?? 0) > maximum) {
            response.destroy(); fail(new McpOutboundError("mcp_outbound_response_denied", undefined, 502)); return;
          }
          let bytes = 0;
          const iterator = response[Symbol.asyncIterator]();
          const stream = status === 204 || status === 205 ? null : new ReadableStream<Uint8Array>({
            async pull(controller) {
              try {
                signal.throwIfAborted(); await options.authorize();
                const chunk = await iterator.next(); signal.throwIfAborted();
                if (chunk.done) {controller.close(); return;}
                bytes += chunk.value.byteLength;
                if (bytes > maximum) throw new McpOutboundError("mcp_outbound_response_limit", undefined, 413);
                await options.authorize(); controller.enqueue(chunk.value);
              } catch {
                response.destroy(); controller.error(new McpOutboundError("mcp_outbound_response_unavailable", undefined, 502));
              }
            },
            cancel() {response.destroy(); request.destroy();}
          });
          const resultHeaders = new Headers();
          for (const key of ["content-type", "mcp-session-id", "mcp-protocol-version"]) {
            const value = response.headers[key]; if (typeof value === "string") resultHeaders.set(key, value);
          }
          // Bodyless statuses must not start a stream or pass one to the Web Response constructor.
          if (stream === null) response.resume();
          complete(new Response(stream, {status, headers: resultHeaders}));
        } catch {
          // Remote metadata must reject this exchange, never escape the asynchronous Node callback.
          response.destroy(); fail(new McpOutboundError("mcp_outbound_response_denied", undefined, 502));
        }
      });
      request.once("error", () => fail(new McpOutboundError("mcp_outbound_network_unavailable", undefined, 502)));
      if (body) request.write(body); request.end();
    });
  }) as typeof fetch;
}
