import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { PlatformAuthError } from "../model/platform_auth_model.js";

export const PLATFORM_AUTH_EXTERNAL_HTTP_TIMEOUT_MS = 10_000;
export const PLATFORM_AUTH_EXTERNAL_JSON_MAX_BYTES = 1024 * 1024;
export const PLATFORM_AUTH_PWNED_RANGE_MAX_BYTES = 4 * 1024 * 1024;

export interface PlatformAuthExternalAddress {
  address: string;
  family: number;
}

export interface PlatformAuthExternalFetchOptions {
  fetch?: typeof fetch;
  resolve?: (hostname: string) => Promise<readonly PlatformAuthExternalAddress[]>;
  allowedHosts?: readonly string[];
}

export function platformAuthHttpUrl(value: string | undefined, message: string): URL {
  try {
    const url = new URL(value ?? "");
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) {
      throw new Error("unsupported external identity URL");
    }
    return url;
  } catch {
    throw new PlatformAuthError(message, 409);
  }
}

export function platformAuthExternalRequest(init: RequestInit = {}): RequestInit {
  return {
    ...init,
    redirect: init.redirect ?? "error",
    signal: init.signal ?? AbortSignal.timeout(PLATFORM_AUTH_EXTERNAL_HTTP_TIMEOUT_MS)
  };
}

export function createPlatformAuthExternalFetch(
  options: PlatformAuthExternalFetchOptions = {}
): typeof fetch {
  const httpFetch = options.fetch ?? fetch;
  const resolve = options.resolve ?? resolvePlatformAuthExternalHost;
  const allowedHosts = options.allowedHosts ?? configuredPlatformAuthExternalAllowedHosts();
  return (async (input: string | URL | Request, init?: RequestInit) => {
    await assertPlatformAuthExternalFetchUrl(requestUrl(input), { resolve, allowedHosts });
    return httpFetch(input, { ...init, redirect: "error" });
  }) as typeof fetch;
}

export async function assertPlatformAuthExternalFetchUrl(
  value: string,
  options: Pick<PlatformAuthExternalFetchOptions, "resolve" | "allowedHosts"> = {}
): Promise<URL> {
  const url = platformAuthHttpUrl(value, "external identity URL is invalid");
  const hostname = normalizedHostname(url.hostname);
  const allowedHosts = options.allowedHosts ?? configuredPlatformAuthExternalAllowedHosts();
  if (hostMatchesAllowList(hostname, allowedHosts)) return url;
  if (url.protocol !== "https:") {
    throw new PlatformAuthError("external identity HTTP requests require HTTPS", 409);
  }
  if (isLocalHostname(hostname) || (isIP(hostname) !== 0 && !isPublicIpAddress(hostname))) {
    throw new PlatformAuthError("external identity URL resolves to a non-public address", 409);
  }
  if (isIP(hostname) === 0) {
    let addresses: readonly PlatformAuthExternalAddress[];
    try {
      addresses = await (options.resolve ?? resolvePlatformAuthExternalHost)(hostname);
    } catch {
      throw new PlatformAuthError("external identity URL could not be resolved", 502);
    }
    if (!addresses.length || addresses.some(({ address }) => !isPublicIpAddress(address))) {
      throw new PlatformAuthError("external identity URL resolves to a non-public address", 409);
    }
  }
  return url;
}

export function isPublicIpAddress(value: string): boolean {
  const normalized = normalizedHostname(value);
  const family = isIP(normalized);
  if (family === 4) {
    const [a, b, c] = normalized.split(".").map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113) ||
      a >= 224
    );
  }
  if (family === 6) {
    const lower = normalized.toLowerCase();
    const mappedIpv4 = ipv4FromMappedIpv6(lower);
    if (mappedIpv4) return isPublicIpAddress(mappedIpv4);
    return !(
      lower === "::" ||
      lower === "::1" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      /^fe[89ab]/u.test(lower) ||
      lower.startsWith("ff") ||
      lower.startsWith("2001:db8:")
    );
  }
  return false;
}

function ipv4FromMappedIpv6(value: string): string | undefined {
  const words = ipv6Words(value);
  if (
    words?.length !== 8 ||
    words.slice(0, 5).some((word) => word !== 0) ||
    (words[5] !== 0 && words[5] !== 0xffff)
  ) return undefined;
  return [
    (words[6]! >> 8) & 0xff,
    words[6]! & 0xff,
    (words[7]! >> 8) & 0xff,
    words[7]! & 0xff
  ].join(".");
}

function ipv6Words(value: string): number[] | undefined {
  if (isIP(value) !== 6) return undefined;
  const halves = value.split("::");
  if (halves.length > 2) return undefined;
  const left = ipv6HalfWords(halves[0] ?? "");
  const right = ipv6HalfWords(halves[1] ?? "");
  if (!left || !right) return undefined;
  if (halves.length === 1) return left.length === 8 ? left : undefined;
  const missing = 8 - left.length - right.length;
  return missing > 0 ? [...left, ...Array<number>(missing).fill(0), ...right] : undefined;
}

function ipv6HalfWords(value: string): number[] | undefined {
  if (!value) return [];
  const words: number[] = [];
  for (const token of value.split(":")) {
    if (token.includes(".")) {
      if (isIP(token) !== 4) return undefined;
      const octets = token.split(".").map(Number);
      words.push((octets[0]! << 8) | octets[1]!, (octets[2]! << 8) | octets[3]!);
      continue;
    }
    if (!/^[0-9a-f]{1,4}$/u.test(token)) return undefined;
    words.push(Number.parseInt(token, 16));
  }
  return words;
}

function configuredPlatformAuthExternalAllowedHosts(): string[] {
  return (process.env.PLATFORM_AUTH_EXTERNAL_HTTP_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((value) => normalizedHostname(value))
    .filter(Boolean);
}

function hostMatchesAllowList(hostname: string, allowedHosts: readonly string[]): boolean {
  return allowedHosts.some((entry) => {
    const allowed = normalizedHostname(entry);
    if (!allowed) return false;
    if (allowed.startsWith("*.")) {
      const suffix = allowed.slice(1);
      return hostname.endsWith(suffix) && hostname.length > suffix.length;
    }
    return hostname === allowed;
  });
}

function isLocalHostname(hostname: string): boolean {
  return hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname === "metadata.google.internal";
}

function normalizedHostname(value: string): string {
  return value.trim().toLowerCase().replace(/^\[|\]$/gu, "").replace(/\.$/u, "");
}

async function resolvePlatformAuthExternalHost(hostname: string): Promise<PlatformAuthExternalAddress[]> {
  return lookup(hostname, { all: true, verbatim: true });
}

function requestUrl(input: string | URL | Request): string {
  if (input instanceof Request) return input.url;
  return input.toString();
}

export async function readPlatformAuthJsonObject(
  response: Response,
  label: string
): Promise<Record<string, unknown>> {
  const text = await readPlatformAuthExternalText(response, PLATFORM_AUTH_EXTERNAL_JSON_MAX_BYTES, label);
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

export async function readPlatformAuthExternalText(
  response: Response,
  maxBytes: number,
  label: string
): Promise<string> {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new PlatformAuthError(`${label} response exceeded ${maxBytes} bytes`, 502);
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new PlatformAuthError(`${label} response exceeded ${maxBytes} bytes`, 502);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
