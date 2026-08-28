import { readFile } from "node:fs/promises";

const MAX_RESPONSE_BYTES = 1024 * 1024;

export interface PlatformAuthoritativeHttpScope {
  projectId: string;
  organizationId: string;
  spaceId: string;
  actor: string;
}

export interface PlatformAuthoritativeHttpClient {
  request(
    path: string,
    input: {
      method: "GET" | "POST";
      scope: PlatformAuthoritativeHttpScope;
      query?: Record<string, string>;
      body?: unknown;
      signal?: AbortSignal;
    }
  ): Promise<unknown | null>;
}

export function createPlatformAuthoritativeHttpClient(
  config: {
    serviceName: string;
    endpoint: string;
    bearerTokenFile: string;
    timeoutMs?: number;
  },
  dependencies: {
    fetch?: typeof globalThis.fetch;
    readTokenFile?: (path: string) => Promise<string>;
  } = {}
): PlatformAuthoritativeHttpClient {
  const serviceName = requiredText(config.serviceName, "authoritative service name");
  const baseUrl = validatedPlatformAuthoritativeEndpoint(config.endpoint, serviceName);
  const tokenFile = requiredText(config.bearerTokenFile, `${serviceName} bearer token file`);
  const timeoutMs = boundedPlatformAuthoritativeTimeout(config.timeoutMs);
  const fetchImpl = dependencies.fetch ?? globalThis.fetch;
  const readTokenFile = dependencies.readTokenFile ?? ((path: string) => readFile(path, "utf8"));

  return {
    async request(path, input) {
      const scope = requiredPlatformAuthoritativeScope(input.scope);
      const bearerToken = requiredText(
        await readTokenFile(tokenFile),
        `${serviceName} bearer token`
      );
      const url = new URL(path.replace(/^\/+/, ""), baseUrl);
      for (const [key, value] of Object.entries(input.query ?? {})) {
        url.searchParams.set(key, value);
      }
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const signal = input.signal
        ? AbortSignal.any([input.signal, timeoutSignal])
        : timeoutSignal;
      const response = await fetchImpl(url, {
        method: input.method,
        redirect: "error",
        signal,
        headers: {
          accept: "application/json",
          ...(input.body === undefined ? {} : { "content-type": "application/json" }),
          authorization: `Bearer ${bearerToken}`,
          "x-platform-actor-id": scope.actor,
          "x-platform-organization-id": scope.organizationId,
          "x-platform-project-id": scope.projectId,
          "x-platform-space-id": scope.spaceId
        },
        ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) })
      });
      if (response.status === 404) return null;
      if (!response.ok) {
        throw new Error(`${serviceName} request failed with HTTP ${response.status}`);
      }
      return boundedPlatformAuthoritativeJson(response, serviceName);
    }
  };
}

export function boundedPlatformAuthoritativeTimeout(value: string | number | undefined): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 5_000);
  return Math.max(500, Math.min(Number.isFinite(parsed) ? Math.floor(parsed) : 5_000, 30_000));
}

export function requiredPlatformAuthoritativeScope(
  scope: PlatformAuthoritativeHttpScope
): PlatformAuthoritativeHttpScope {
  return {
    projectId: requiredText(scope.projectId, "projectId"),
    organizationId: requiredText(scope.organizationId, "organizationId"),
    spaceId: requiredText(scope.spaceId, "spaceId"),
    actor: requiredText(scope.actor, "actor")
  };
}

export function requiredPlatformAuthoritativeText(value: unknown, field: string): string {
  return requiredText(value, field);
}

export function exactPlatformAuthoritativeText<T extends string>(
  value: unknown,
  expected: T,
  field: string
): T {
  if (value !== expected) throw new Error(`${field} does not match the authorized request scope`);
  return expected;
}

export function uniquePlatformAuthoritativeStrings(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${field} must be an array`);
  const strings = value.map((item) => requiredText(item, `${field}[]`));
  return [...new Set(strings)].sort();
}

export function isPlatformAuthoritativeRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validatedPlatformAuthoritativeEndpoint(value: string, serviceName: string): URL {
  const url = new URL(requiredText(value, `${serviceName} endpoint`));
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(`${serviceName} endpoint cannot contain credentials, query parameters, or fragments`);
  }
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "::1";
  if (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) {
    throw new Error(`${serviceName} endpoint must use HTTPS except on loopback`);
  }
  url.pathname = `${url.pathname.replace(/\/?$/, "/")}`;
  return url;
}

async function boundedPlatformAuthoritativeJson(
  response: Response,
  serviceName: string
): Promise<unknown> {
  const contentLength = Number(response.headers.get("content-length") ?? "0");
  if (contentLength > MAX_RESPONSE_BYTES) {
    throw new Error(`${serviceName} response exceeds the maximum size`);
  }
  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) {
    throw new Error(`${serviceName} response exceeds the maximum size`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${serviceName} request returned invalid JSON`);
  }
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} is required`);
  }
  return value.trim();
}
