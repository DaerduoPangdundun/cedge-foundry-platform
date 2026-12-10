import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import {
  PLATFORM_IDENTITY_SESSION_COOKIE,
  PLATFORM_IDENTITY_SESSION_TOKEN_PREFIX
} from "../platform_identity.js";
import {
  envValue,
  PLATFORM_AUTH_COOKIE_SECURE_ENV_FLAG,
  PLATFORM_AUTH_NATIVE_ACCESS_TTL_MINUTES_ENV_FLAG,
  PLATFORM_AUTH_NATIVE_REFRESH_TTL_DAYS_ENV_FLAG,
  PLATFORM_AUTH_SESSION_TTL_HOURS_ENV_FLAG,
  PLATFORM_AUTH_TRUSTED_PROXY_CIDRS_ENV_FLAG,
  PLATFORM_IDENTITY_MODE_ENV_FLAG,
  PLATFORM_IDENTITY_SESSION_AUDIENCE_ENV_FLAG,
  PLATFORM_IDENTITY_SESSION_ISSUER_ENV_FLAG,
  PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG,
  PLATFORM_PUBLIC_ORIGIN_ENV_FLAG
} from "../../../core/runtime/runtime_env.js";
import {
  decodeBoundedBase64UrlJson,
  PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS
} from "../../../core/limits/platform_bounded_encoding.js";

const DEFAULT_SESSION_TTL_HOURS = 8;
const MAX_SESSION_TTL_HOURS = 24;
const DEFAULT_NATIVE_ACCESS_TTL_MINUTES = 15;
const MAX_NATIVE_ACCESS_TTL_MINUTES = 60;
const DEFAULT_NATIVE_REFRESH_TTL_DAYS = 30;
const MAX_NATIVE_REFRESH_TTL_DAYS = 90;
const PLATFORM_NATIVE_REFRESH_TOKEN_PREFIX = "pr1";
const AUTH_TOKEN_COOKIE_PATH = "/";
export const PLATFORM_AUTH_SESSION_LAST_SEEN_WRITE_INTERVAL_MS = 60_000;
export const PLATFORM_AUTH_CSRF_COOKIE = "platform_csrf";
export const PLATFORM_AUTH_CSRF_HEADER = "x-platform-csrf-token";

export interface PlatformSignedSessionPayload {
  sub: string;
  name?: string;
  roles?: string[];
  groups?: string[];
  permissions?: string[];
  org: string;
  space: string;
  sid: string;
  jti?: string;
  amr?: Array<"password" | "totp" | "passkey" | "oidc" | "saml">;
  acr?: "single_factor" | "multi_factor" | "phishing_resistant" | "federated";
  mfaEnrollmentRequired?: boolean;
  iat: number;
  exp: number;
  iss?: string;
  aud?: string;
}

export interface PlatformSessionCredential {
  token: string;
  source: "cookie" | "bearer";
}

export interface PlatformSignedNativeRefreshPayload {
  sid: string;
  sub: string;
  org: string;
  space: string;
  generation: number;
  jti: string;
  amr?: PlatformSignedSessionPayload["amr"];
  acr?: PlatformSignedSessionPayload["acr"];
  mfaEnrollmentRequired?: boolean;
  iat: number;
  exp: number;
}

export function sessionTtlHours(): number {
  const value = Number(envValue(PLATFORM_AUTH_SESSION_TTL_HOURS_ENV_FLAG));
  return Number.isFinite(value) && value > 0
    ? Math.min(value, MAX_SESSION_TTL_HOURS)
    : DEFAULT_SESSION_TTL_HOURS;
}

export function sessionTtlSeconds(): number {
  return Math.round(sessionTtlHours() * 60 * 60);
}

export function nativeAccessTtlSeconds(): number {
  const value = Number(envValue(PLATFORM_AUTH_NATIVE_ACCESS_TTL_MINUTES_ENV_FLAG));
  const minutes = Number.isFinite(value) && value > 0
    ? Math.min(value, MAX_NATIVE_ACCESS_TTL_MINUTES)
    : DEFAULT_NATIVE_ACCESS_TTL_MINUTES;
  return Math.round(minutes * 60);
}

export function nativeRefreshTtlSeconds(): number {
  const value = Number(envValue(PLATFORM_AUTH_NATIVE_REFRESH_TTL_DAYS_ENV_FLAG));
  const days = Number.isFinite(value) && value > 0
    ? Math.min(value, MAX_NATIVE_REFRESH_TTL_DAYS)
    : DEFAULT_NATIVE_REFRESH_TTL_DAYS;
  return Math.round(days * 24 * 60 * 60);
}

export function shouldPersistPlatformAuthSessionLastSeen(
  persistedAt: string,
  observedAt: string,
  intervalMs = PLATFORM_AUTH_SESSION_LAST_SEEN_WRITE_INTERVAL_MS
): boolean {
  const persistedMs = Date.parse(persistedAt);
  const observedMs = Date.parse(observedAt);
  if (!Number.isFinite(observedMs)) return false;
  if (!Number.isFinite(persistedMs)) return true;
  return observedMs - persistedMs >= Math.max(0, intervalMs);
}

export function latestPlatformAuthSessionLastSeen(
  persistedAt: string,
  observedAt: string
): string {
  const persistedMs = Date.parse(persistedAt);
  const observedMs = Date.parse(observedAt);
  if (!Number.isFinite(observedMs)) return persistedAt;
  if (!Number.isFinite(persistedMs) || observedMs >= persistedMs) return observedAt;
  return persistedAt;
}

export function cookieSecure(): boolean {
  const configured = envValue(PLATFORM_AUTH_COOKIE_SECURE_ENV_FLAG)?.trim().toLowerCase();
  if (configured === undefined) return process.env.NODE_ENV === "production";
  if (configured !== "true" && configured !== "false") {
    throw new Error(`${PLATFORM_AUTH_COOKIE_SECURE_ENV_FLAG} must be true or false`);
  }
  return configured === "true";
}

export function validatePlatformAuthCookieConfiguration(): void {
  if (cookieSecure() || process.env.NODE_ENV !== "production") return;
  const addresses = [envValue(PLATFORM_PUBLIC_ORIGIN_ENV_FLAG), envValue("PLATFORM_PUBLIC_BASE_URL")]
    .filter((value) => value !== undefined);
  if (!addresses.length || addresses.some((address) => {
    const url = URL.parse(address);
    return url?.protocol !== "http:" || Boolean(url.username || url.password);
  })) {
    throw new Error(`${PLATFORM_AUTH_COOKIE_SECURE_ENV_FLAG}=false requires a configured HTTP public origin or base URL in production`);
  }
}

export function configurePlatformAuthSessionSecret(): string {
  const existing = envValue(PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG);
  if (existing) {
    if (Buffer.byteLength(existing, "utf8") < 32) {
      throw new Error("PLATFORM_IDENTITY_SESSION_SECRET must contain at least 32 bytes");
    }
    return existing;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(`${PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG} is required in production`);
  }
  const generated = randomBytes(32).toString("base64url");
  process.env[PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG] = generated;
  if (!process.env[PLATFORM_IDENTITY_MODE_ENV_FLAG]) {
    process.env[PLATFORM_IDENTITY_MODE_ENV_FLAG] = "verified_session";
  }
  return generated;
}

export function platformAuthCookie(token: string, maxAgeSeconds = sessionTtlSeconds()): string {
  const parts = [
    `${PLATFORM_IDENTITY_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    `Max-Age=${maxAgeSeconds}`,
    `Path=${AUTH_TOKEN_COOKIE_PATH}`,
    "HttpOnly",
    "SameSite=Lax"
  ];
  if (cookieSecure()) parts.push("Secure");
  return parts.join("; ");
}

export function platformAuthClearCookie(): string {
  return platformAuthCookie("", 0);
}

export function createPlatformAuthCsrfToken(): string {
  return randomBytes(32).toString("base64url");
}

export function platformAuthCsrfCookie(token: string, maxAgeSeconds = sessionTtlSeconds()): string {
  const parts = [
    `${PLATFORM_AUTH_CSRF_COOKIE}=${encodeURIComponent(token)}`,
    `Max-Age=${maxAgeSeconds}`,
    `Path=${AUTH_TOKEN_COOKIE_PATH}`,
    "SameSite=Lax"
  ];
  if (cookieSecure()) parts.push("Secure");
  return parts.join("; ");
}

export function platformAuthClearCsrfCookie(): string {
  return platformAuthCsrfCookie("", 0);
}

export function sessionIssuer(): string | undefined {
  return envValue(PLATFORM_IDENTITY_SESSION_ISSUER_ENV_FLAG);
}

export function sessionAudience(): string | undefined {
  return envValue(PLATFORM_IDENTITY_SESSION_AUDIENCE_ENV_FLAG);
}

export function signSessionToken(payload: PlatformSignedSessionPayload, secret: string): string {
  const payloadPart = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", secret)
    .update(`${PLATFORM_IDENTITY_SESSION_TOKEN_PREFIX}.${payloadPart}`)
    .digest("base64url");
  return `${PLATFORM_IDENTITY_SESSION_TOKEN_PREFIX}.${payloadPart}.${signature}`;
}

export function verifySessionToken(token: string, secret: string): { ok: true; payload: PlatformSignedSessionPayload } | { ok: false; warning: string } {
  if (token.length > PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS) {
    return { ok: false, warning: "invalid session token" };
  }
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== PLATFORM_IDENTITY_SESSION_TOKEN_PREFIX) {
    return { ok: false, warning: "invalid session token" };
  }
  const [, payloadPart, signaturePart] = parts;
  const expected = createHmac("sha256", secret)
    .update(`${PLATFORM_IDENTITY_SESSION_TOKEN_PREFIX}.${payloadPart}`)
    .digest("base64url");
  if (!constantTimeStringEqual(signaturePart, expected)) {
    return { ok: false, warning: "invalid session signature" };
  }
  let payload: PlatformSignedSessionPayload;
  try {
    payload = decodeBoundedBase64UrlJson(
      payloadPart,
      PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS,
      "session token payload"
    ) as PlatformSignedSessionPayload;
  } catch {
    return { ok: false, warning: "invalid session payload" };
  }
  if (typeof payload.org !== "string" || !payload.org.trim()
    || typeof payload.space !== "string" || !payload.space.trim()) {
    return { ok: false, warning: "session tenant context is missing" };
  }
  const now = Math.floor(Date.now() / 1000);
  if (payload.exp <= now) return { ok: false, warning: "session expired" };
  const issuer = sessionIssuer();
  if (issuer && payload.iss !== issuer) return { ok: false, warning: "session issuer mismatch" };
  const audience = sessionAudience();
  if (audience && payload.aud !== audience) return { ok: false, warning: "session audience mismatch" };
  return { ok: true, payload };
}

export function signNativeRefreshToken(payload: PlatformSignedNativeRefreshPayload, secret: string): string {
  const payloadPart = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", secret)
    .update(`${PLATFORM_NATIVE_REFRESH_TOKEN_PREFIX}.${payloadPart}`)
    .digest("base64url");
  return `${PLATFORM_NATIVE_REFRESH_TOKEN_PREFIX}.${payloadPart}.${signature}`;
}

export function verifyNativeRefreshToken(
  token: string,
  secret: string
): { ok: true; payload: PlatformSignedNativeRefreshPayload } | { ok: false; warning: string } {
  if (token.length > PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS) {
    return { ok: false, warning: "invalid native refresh token" };
  }
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== PLATFORM_NATIVE_REFRESH_TOKEN_PREFIX) {
    return { ok: false, warning: "invalid native refresh token" };
  }
  const [, payloadPart, signaturePart] = parts;
  const expected = createHmac("sha256", secret)
    .update(`${PLATFORM_NATIVE_REFRESH_TOKEN_PREFIX}.${payloadPart}`)
    .digest("base64url");
  if (!constantTimeStringEqual(signaturePart, expected)) {
    return { ok: false, warning: "invalid native refresh signature" };
  }
  let payload: PlatformSignedNativeRefreshPayload;
  try {
    payload = decodeBoundedBase64UrlJson(
      payloadPart,
      PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS,
      "native refresh token payload"
    ) as PlatformSignedNativeRefreshPayload;
  } catch {
    return { ok: false, warning: "invalid native refresh payload" };
  }
  if (
    typeof payload.sid !== "string" || !payload.sid
    || typeof payload.sub !== "string" || !payload.sub
    || typeof payload.org !== "string" || !payload.org
    || typeof payload.space !== "string" || !payload.space
    || typeof payload.jti !== "string" || !payload.jti
    || !Number.isSafeInteger(payload.generation) || payload.generation < 1
    || !Number.isSafeInteger(payload.iat)
    || !Number.isSafeInteger(payload.exp)
  ) {
    return { ok: false, warning: "invalid native refresh payload" };
  }
  if (payload.exp <= Math.floor(Date.now() / 1000)) {
    return { ok: false, warning: "native refresh token expired" };
  }
  return { ok: true, payload };
}

export function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function constantTimeStringEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function sessionCredentialFromRequest(request: IncomingMessage): PlatformSessionCredential | null {
  const cookieToken = cookieValue(request, PLATFORM_IDENTITY_SESSION_COOKIE);
  if (cookieToken) return { token: cookieToken, source: "cookie" };
  const authorization = headerText(request, "authorization")?.trim();
  const bearer = authorization?.match(/^Bearer\s+(ph1\.[^\s]+)$/iu)?.[1];
  if (bearer) return { token: bearer, source: "bearer" };
  return null;
}

export function headerText(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0];
  return value;
}

export function requestIp(request: IncomingMessage): string | undefined {
  const remoteAddress = normalizedIpAddress(request.socket.remoteAddress);
  if (!remoteAddress) return undefined;
  const trustedProxies = configuredTrustedProxyCidrs();
  if (!ipMatchesAnyCidr(remoteAddress, trustedProxies)) return remoteAddress;

  const forwardedHeader = headerText(request, "x-forwarded-for") ?? "";
  if (!forwardedHeader || forwardedHeader.length > 8192) return remoteAddress;
  const forwardedParts = forwardedHeader.split(",");
  if (forwardedParts.length > 64) return remoteAddress;
  const forwarded: string[] = [];
  for (const value of forwardedParts) {
    const address = normalizedIpAddress(value);
    if (!address) return remoteAddress;
    forwarded.push(address);
  }
  let candidate = remoteAddress;
  for (let index = forwarded.length - 1; index >= 0; index -= 1) {
    if (!ipMatchesAnyCidr(candidate, trustedProxies)) return candidate;
    candidate = forwarded[index]!;
  }
  return candidate;
}

function configuredTrustedProxyCidrs(): string[] {
  return (envValue(PLATFORM_AUTH_TRUSTED_PROXY_CIDRS_ENV_FLAG) ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0 && value.length <= 128)
    .slice(0, 64);
}

function normalizedIpAddress(value: string | undefined): string | undefined {
  const normalized = value?.trim().replace(/^\[|\]$/gu, "").replace(/%.+$/u, "").toLowerCase();
  if (!normalized) return undefined;
  const mappedIpv4 = normalized.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/u)?.[1];
  const candidate = mappedIpv4 ?? normalized;
  return isIP(candidate) ? candidate : undefined;
}

function ipMatchesAnyCidr(address: string, entries: readonly string[]): boolean {
  return entries.some((entry) => ipMatchesCidr(address, entry));
}

function ipMatchesCidr(address: string, entry: string): boolean {
  const [networkText, prefixText, ...extra] = entry.split("/");
  if (extra.length) return false;
  const network = normalizedIpAddress(networkText);
  if (!network) return false;
  if (prefixText === undefined) return address === network;
  if (isIP(address) !== 4 || isIP(network) !== 4 || !/^\d{1,2}$/u.test(prefixText)) return false;
  const prefix = Number(prefixText);
  if (prefix < 0 || prefix > 32) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipv4Number(address) & mask) === (ipv4Number(network) & mask);
}

function ipv4Number(address: string): number {
  return address.split(".").reduce((value, octet) => ((value << 8) | Number(octet)) >>> 0, 0);
}

export function cookieValue(request: IncomingMessage, name: string): string | undefined {
  const header = headerText(request, "cookie");
  if (!header) return undefined;
  for (const cookie of header.split(";")) {
    const [rawName, ...rawValue] = cookie.split("=");
    if (rawName.trim() === name) {
      return decodeURIComponent(rawValue.join("=").trim());
    }
  }
  return undefined;
}
