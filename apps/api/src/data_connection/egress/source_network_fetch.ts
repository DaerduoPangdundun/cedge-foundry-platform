import { Agent as HttpAgent, request as httpRequest } from "node:http";
import { Agent as HttpsAgent, request as httpsRequest } from "node:https";
import { connect as connectTls } from "node:tls";
import { Readable, type Duplex } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { pipeline } from "node:stream/promises";
import { assertDataConnectionNetworkEgress } from "#shared/data-connection";
import {
  platformDataConnectionAgentProxyHub,
  type DataConnectionAgentProxyHub
} from "./agent_proxy_hub.js";
import type { DataConnectionSourceNetworkRoute } from "./source_network_route.js";

export interface DataConnectionSourceFetchOptions {
  connectorId: string;
  route: DataConnectionSourceNetworkRoute;
  hub?: DataConnectionAgentProxyHub;
  maxResponseBytes?: number;
  directFetch?: typeof fetch;
}

export type DataConnectionSourceNetworkPhase =
  | "direct_egress_request"
  | "agent_proxy_connect"
  | "agent_proxy_request";

export class DataConnectionSourceNetworkError extends Error {
  readonly diagnosticCode: string;
  readonly phase: DataConnectionSourceNetworkPhase;
  readonly retryable: boolean;
  readonly destination: string;

  constructor(options: {
    cause: unknown;
    phase: DataConnectionSourceNetworkPhase;
    route: DataConnectionSourceNetworkRoute;
  }) {
    const causeCode = sourceNetworkCauseCode(options.cause);
    const category = sourceNetworkFailureCategory(causeCode, options.cause);
    const destination = sourceNetworkDestination(options.route);
    super(
      `Source network ${category} failure during ${options.phase} to ${destination}`
        + `${causeCode ? ` (${causeCode})` : ""}: ${sourceNetworkCauseMessage(options.cause)}`,
      { cause: options.cause }
    );
    this.name = "DataConnectionSourceNetworkError";
    this.diagnosticCode = `data_connection.network.${category}`;
    this.phase = options.phase;
    this.retryable = sourceNetworkFailureIsRetryable(causeCode, category);
    this.destination = destination;
  }
}

export function createDataConnectionSourceFetch(
  options: DataConnectionSourceFetchOptions
): typeof fetch {
  return (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = requestUrl(input);
    assertRequestMatchesRoute(url, options.route);
    if (options.route.policy.mode === "direct_egress") {
      let response: Response;
      try {
        response = await (options.directFetch ?? fetch)(input, { ...init, redirect: "manual" });
      } catch (error) {
        throw sourceNetworkError(error, "direct_egress_request", options.route);
      }
      return boundedResponse(response, options.maxResponseBytes ?? 16 * 1024 * 1024);
    }
    // Preserve the caller's Request when the source is routed through an Agent.
    // A replacement body/headers in init take precedence over the original.
    const original = input instanceof Request ? input : undefined;
    const upload = init.body == null ? original?.body : undefined;
    if (upload && (original?.bodyUsed || upload.locked)) {
      throw new TypeError("Source request body has already been consumed or locked.");
    }
    const signal = init.signal === undefined ? original?.signal : init.signal;
    const method = init.method ?? original?.method;
    if ((upload || init.body != null) && /^(GET|HEAD)$/i.test(method ?? "")) {
      throw new TypeError("GET and HEAD requests cannot have a body.");
    }
    let tunnel: Duplex;
    try {
      signal?.throwIfAborted();
      tunnel = await (options.hub ?? platformDataConnectionAgentProxyHub).openTunnel({
        sourceId: options.route.sourceId,
        connectorId: options.connectorId,
        policy: options.route.policy,
        binding: options.route.binding,
        destination: options.route.destination,
        signal: signal ?? undefined
      });
    } catch (error) {
      throw sourceNetworkError(error, "agent_proxy_connect", options.route);
    }
    try {
      return await requestThroughTunnel(url, {
        signal, method, headers: init.headers ?? original?.headers, body: init.body
      }, tunnel, options.maxResponseBytes ?? 16 * 1024 * 1024, upload);
    } catch (error) {
      tunnel.destroy();
      throw sourceNetworkError(error, "agent_proxy_request", options.route);
    }
  }) as typeof fetch;
}

function sourceNetworkError(
  error: unknown,
  phase: DataConnectionSourceNetworkPhase,
  route: DataConnectionSourceNetworkRoute
): DataConnectionSourceNetworkError {
  return error instanceof DataConnectionSourceNetworkError
    ? error
    : new DataConnectionSourceNetworkError({ cause: error, phase, route });
}

function sourceNetworkDestination(route: DataConnectionSourceNetworkRoute): string {
  const { protocol, hostname, port } = route.destination;
  return `${protocol}://${hostname}:${port}`;
}

function sourceNetworkCauseCode(error: unknown): string | undefined {
  const seen = new Set<unknown>();
  let current = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^[A-Z0-9_]+$/u.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

function sourceNetworkCauseMessage(error: unknown): string {
  const seen = new Set<unknown>();
  const messages: string[] = [];
  let current = error;
  while (current && typeof current === "object" && !seen.has(current) && messages.length < 3) {
    seen.add(current);
    const message = (current as { message?: unknown }).message;
    if (typeof message === "string") {
      const normalized = message.replace(/[\r\n\t]+/gu, " ").replace(/\s+/gu, " ").trim();
      if (normalized && !messages.includes(normalized)) messages.push(normalized.slice(0, 300));
    }
    current = (current as { cause?: unknown }).cause;
  }
  if (!messages.length) return String(error).replace(/[\r\n\t]+/gu, " ").slice(0, 300);
  return messages.join("; caused by: ");
}

function sourceNetworkFailureCategory(code: string | undefined, error: unknown): string {
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "dns";
  if (code === "ETIMEDOUT" || code === "UND_ERR_CONNECT_TIMEOUT") return "timeout";
  if (code === "ECONNREFUSED" || code === "ECONNRESET" || code === "EPIPE") return "connection";
  if (code?.startsWith("ERR_TLS") || code?.startsWith("CERT_")) return "tls";
  const message = sourceNetworkCauseMessage(error).toLowerCase();
  if (message.includes("certificate") || message.includes("tls") || message.includes("ssl")) return "tls";
  if (message.includes("abort")) return "aborted";
  return "request";
}

function sourceNetworkFailureIsRetryable(code: string | undefined, category: string): boolean {
  if (category === "dns") return code === "EAI_AGAIN";
  return category === "timeout" || category === "connection" || category === "request";
}

async function boundedResponse(response: Response, maxResponseBytes: number): Promise<Response> {
  if (!response.body) return response;
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxResponseBytes) {
    await response.body?.cancel();
    throw new Error(`Source response exceeded ${maxResponseBytes} bytes.`);
  }
  const reader = response.body.getReader();
  let bytes = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await reader.read();
        if (next.done) {
          reader.releaseLock();
          controller.close();
          return;
        }
        bytes += next.value.byteLength;
        if (bytes > maxResponseBytes) {
          await reader.cancel();
          reader.releaseLock();
          controller.error(new Error(`Source response exceeded ${maxResponseBytes} bytes.`));
          return;
        }
        controller.enqueue(next.value);
      } catch (error) {
        try { reader.releaseLock(); } catch { /* already released */ }
        controller.error(error);
      }
    },
    async cancel(reason) {
      await reader.cancel(reason).catch(() => undefined);
      try { reader.releaseLock(); } catch { /* already released */ }
    }
  });
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers
  });
}

async function requestThroughTunnel(
  url: URL,
  init: RequestInit,
  tunnel: Duplex,
  maxResponseBytes: number,
  upload?: ReadableStream<Uint8Array> | null
): Promise<Response> {
  const secure = url.protocol === "https:";
  const socket = secure
    ? await tlsSocket(tunnel, url.hostname, init.signal ?? undefined)
    : tunnel;
  const headers = new Headers(init.headers);
  headers.set("host", url.host);
  headers.set("connection", "close");
  // Let node:http frame streamed uploads. Never forward stale framing after a body override.
  headers.delete("transfer-encoding");
  headers.delete("content-length");
  const body = requestBody(init.body);
  if (body) headers.set("content-length", String(body.length));
  const method = init.method ?? (body ? "POST" : "GET");
  return await new Promise<Response>((resolve, reject) => {
    const agent = secure ? new HttpsAgent({ keepAlive: false }) : new HttpAgent({ keepAlive: false });
    let settled = false;
    const fail = (error: Error) => {
      agent.destroy();
      if (settled) return;
      settled = true;
      reject(error);
    };
    agent.createConnection = () => socket as never;
    const request = (secure ? httpsRequest : httpRequest)({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || (secure ? 443 : 80),
      method,
      path: `${url.pathname}${url.search}`,
      headers: Object.fromEntries(headers.entries()),
      agent
    }, (response) => {
      response.once("end", () => agent.destroy());
      response.once("aborted", () => fail(new Error("Source response was aborted before completion.")));
      response.once("error", fail);
      response.once("close", () => {
        if (!response.complete) fail(new Error("Source response closed before completion."));
      });
      const status = response.statusCode ?? 502;
      const responseHeaders = new Headers();
      for (const [name, value] of Object.entries(response.headers)) {
        if (Array.isArray(value)) value.forEach((item) => responseHeaders.append(name, item));
        else if (value !== undefined) responseHeaders.set(name, String(value));
      }
      const metadata = { status, statusText: response.statusMessage, headers: responseHeaders };
      if (method.toUpperCase() === "HEAD" || status === 204 || status === 205 || status === 304) {
        // Content-Length on HEAD/304 can describe the selected representation.
        response.resume();
        resolve(new Response(null, metadata));
        settled = true;
        return;
      }
      const contentLength = Number(response.headers["content-length"]);
      if (Number.isFinite(contentLength) && contentLength > maxResponseBytes) {
        request.destroy(new Error(`Source response exceeded ${maxResponseBytes} bytes.`));
        return;
      }
      let bytes = 0;
      const sourceBody = Readable.toWeb(response) as ReadableStream<Uint8Array>;
      const boundedBody = sourceBody.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          bytes += chunk.byteLength;
          if (bytes > maxResponseBytes) {
            request.destroy(new Error(`Source response exceeded ${maxResponseBytes} bytes.`));
            controller.error(new Error(`Source response exceeded ${maxResponseBytes} bytes.`));
            return;
          }
          controller.enqueue(chunk);
        }
      }));
      resolve(new Response(boundedBody, metadata));
      settled = true;
    });
    request.once("error", fail);
    const abort = () => request.destroy(new Error("Source request was aborted."));
    if (init.signal?.aborted) abort();
    else init.signal?.addEventListener("abort", abort, { once: true });
    request.once("close", () => init.signal?.removeEventListener("abort", abort));
    if (upload) {
      const source = Readable.fromWeb(upload as NodeReadableStream<Uint8Array>);
      void pipeline(source, request).catch(fail);
    } else {
      request.end(body);
    }
  });
}

function tlsSocket(tunnel: Duplex, servername: string, signal?: AbortSignal): Promise<Duplex> {
  return new Promise((resolve, reject) => {
    const socket = connectTls({ socket: tunnel, servername });
    const abort = () => socket.destroy(new Error("TLS source connection was aborted."));
    const cleanup = () => signal?.removeEventListener("abort", abort);
    socket.once("secureConnect", () => {
      cleanup();
      resolve(socket);
    });
    socket.once("error", (error) => {
      cleanup();
      reject(error);
    });
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
  });
}

function assertRequestMatchesRoute(url: URL, route: DataConnectionSourceNetworkRoute): void {
  const protocol = url.protocol.replace(/:$/, "") as "http" | "https";
  const destination = {
    protocol,
    hostname: url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, ""),
    port: url.port ? Number.parseInt(url.port, 10) : protocol === "https" ? 443 : 80
  };
  assertDataConnectionNetworkEgress({
    policy: route.policy,
    binding: route.binding,
    destination
  });
}

function requestUrl(input: string | URL | Request): URL {
  if (input instanceof Request) return new URL(input.url);
  return new URL(input);
}

function requestBody(value: BodyInit | null | undefined): Buffer | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string") return Buffer.from(value);
  if (value instanceof URLSearchParams) return Buffer.from(value.toString());
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  throw new Error("Agent proxy source fetch supports string and byte-array request bodies only.");
}
