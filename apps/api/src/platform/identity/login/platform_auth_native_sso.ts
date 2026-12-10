import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes
} from "node:crypto";
import type {
  PlatformAuthNativeDevice,
  PlatformAuthNativeSsoStartRequest
} from "#shared/identity";
import {
  decodeBoundedBase64Url,
  PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS
} from "../../../core/limits/platform_bounded_encoding.js";
import {
  envValue,
  PLATFORM_AUTH_NATIVE_REDIRECT_URIS_ENV_FLAG
} from "../../../core/runtime/runtime_env.js";
import { PlatformAuthError } from "../model/platform_auth_model.js";

const NATIVE_SSO_REQUEST_PREFIX = "pns1";
const NATIVE_AUTHORIZATION_CODE_PREFIX = "pac1";
const NATIVE_SSO_AEAD = "aes-256-gcm";
const NATIVE_SSO_IV_BYTES = 12;
const NATIVE_SSO_TAG_BYTES = 16;
const NATIVE_AUTHORIZATION_CODE_TTL_MS = 5 * 60 * 1000;
const PKCE_VALUE_PATTERN = /^[A-Za-z0-9._~-]+$/u;

export interface PlatformNativeSsoRequestState {
  redirectUri: string;
  codeChallenge: string;
  device: PlatformAuthNativeDevice;
}

interface PlatformNativeAuthorizationCodePayload {
  version: 1;
  refreshToken: string;
  deviceId: string;
  codeChallenge: string;
  issuedAt: string;
  expiresAt: string;
}

export function sealNativeSsoRequest(
  request: PlatformAuthNativeSsoStartRequest,
  secret: string
): string {
  return sealNativePayload(NATIVE_SSO_REQUEST_PREFIX, {
    redirectUri: allowedNativeRedirectUri(request.redirectUri),
    codeChallenge: requiredPkceChallenge(request.codeChallenge),
    device: request.device
  }, secret);
}

export function openNativeSsoRequest(value: string, secret: string): PlatformNativeSsoRequestState {
  const payload = openNativePayload(NATIVE_SSO_REQUEST_PREFIX, value, secret);
  const device = payload.device && typeof payload.device === "object" && !Array.isArray(payload.device)
    ? payload.device as Record<string, unknown>
    : {};
  const deviceId = text(device.deviceId);
  const platform = text(device.platform);
  if (!deviceId || !["android", "ios", "windows", "macos", "linux", "unknown"].includes(platform)) {
    throw new PlatformAuthError("native SSO request is invalid", 401);
  }
  return {
    redirectUri: allowedNativeRedirectUri(text(payload.redirectUri)),
    codeChallenge: requiredPkceChallenge(text(payload.codeChallenge)),
    device: {
      deviceId,
      platform: platform as PlatformAuthNativeDevice["platform"],
      ...(text(device.deviceName) ? { deviceName: text(device.deviceName) } : {}),
      ...(text(device.appId) ? { appId: text(device.appId) } : {}),
      ...(text(device.appVersion) ? { appVersion: text(device.appVersion) } : {})
    }
  };
}

export function sealNativeAuthorizationCode(
  refreshToken: string,
  request: PlatformNativeSsoRequestState,
  secret: string
): string {
  const issuedAt = new Date();
  return sealNativePayload(NATIVE_AUTHORIZATION_CODE_PREFIX, {
    version: 1,
    refreshToken,
    deviceId: request.device.deviceId,
    codeChallenge: request.codeChallenge,
    issuedAt: issuedAt.toISOString(),
    expiresAt: new Date(issuedAt.getTime() + NATIVE_AUTHORIZATION_CODE_TTL_MS).toISOString()
  } satisfies PlatformNativeAuthorizationCodePayload, secret);
}

export function exchangeNativeAuthorizationCode(
  authorizationCode: string,
  codeVerifier: string,
  secret: string
): { refreshToken: string; deviceId: string } {
  const payload = openNativePayload(NATIVE_AUTHORIZATION_CODE_PREFIX, authorizationCode, secret);
  const refreshToken = text(payload.refreshToken);
  const deviceId = text(payload.deviceId);
  const challenge = text(payload.codeChallenge);
  const expiresAt = text(payload.expiresAt);
  if (
    payload.version !== 1
    || !refreshToken
    || !deviceId
    || !challenge
    || !expiresAt
    || !Number.isFinite(Date.parse(expiresAt))
    || Date.parse(expiresAt) <= Date.now()
  ) {
    throw new PlatformAuthError("native authorization code is invalid or expired", 401);
  }
  const verifier = requiredPkceVerifier(codeVerifier);
  const actualChallenge = createHash("sha256").update(verifier, "ascii").digest("base64url");
  if (!constantTimeText(actualChallenge, challenge)) {
    throw new PlatformAuthError("native authorization code PKCE verification failed", 401);
  }
  return { refreshToken, deviceId };
}

export function nativeSsoCallbackRedirect(
  redirectUri: string,
  authorizationCode: string,
  stateId: string
): string {
  const url = new URL(allowedNativeRedirectUri(redirectUri));
  url.searchParams.set("code", authorizationCode);
  url.searchParams.set("state", stateId);
  return url.toString();
}

export function allowedNativeRedirectUri(value: string): string {
  const candidate = normalizedRedirectUri(value);
  const configured = (envValue(PLATFORM_AUTH_NATIVE_REDIRECT_URIS_ENV_FLAG) ?? "")
    .split(",")
    .map(normalizedRedirectUri)
    .filter(Boolean);
  if (!configured.length) {
    throw new PlatformAuthError("native SSO redirect URI allowlist is not configured", 503);
  }
  if (!configured.includes(candidate)) {
    throw new PlatformAuthError("native SSO redirect URI is not allowed", 400);
  }
  return candidate;
}

function normalizedRedirectUri(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2_048) return "";
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return "";
  }
  if (
    !/^[a-z][a-z0-9+.-]*:$/u.test(url.protocol)
    || url.username
    || url.password
    || url.search
    || url.hash
  ) return "";
  return url.toString();
}

function requiredPkceChallenge(value: string): string {
  const challenge = value.trim();
  if (challenge.length !== 43 || !/^[A-Za-z0-9_-]{43}$/u.test(challenge)) {
    throw new PlatformAuthError("native SSO codeChallenge must be an S256 challenge", 400);
  }
  return challenge;
}

function requiredPkceVerifier(value: string): string {
  const verifier = value.trim();
  if (verifier.length < 43 || verifier.length > 128 || !PKCE_VALUE_PATTERN.test(verifier)) {
    throw new PlatformAuthError("native SSO codeVerifier is invalid", 400);
  }
  return verifier;
}

function sealNativePayload(prefix: string, payload: Record<string, unknown>, secret: string): string {
  const iv = randomBytes(NATIVE_SSO_IV_BYTES);
  const cipher = createCipheriv(NATIVE_SSO_AEAD, nativeSsoKey(secret), iv);
  cipher.setAAD(Buffer.from(prefix, "ascii"));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${prefix}.${iv.toString("base64url")}.${encrypted.toString("base64url")}.${tag.toString("base64url")}`;
}

function openNativePayload(prefix: string, value: string, secret: string): Record<string, unknown> {
  if (!value || value.length > PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS) {
    throw new PlatformAuthError(`${prefix === NATIVE_SSO_REQUEST_PREFIX ? "native SSO request" : "native authorization code"} is invalid`, 401);
  }
  const parts = value.split(".");
  if (parts.length !== 4 || parts[0] !== prefix) {
    throw new PlatformAuthError("native authorization payload is invalid", 401);
  }
  try {
    const iv = decodeBoundedBase64Url(parts[1]!, 64, "native authorization IV");
    const encrypted = decodeBoundedBase64Url(parts[2]!, PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS, "native authorization payload");
    const tag = decodeBoundedBase64Url(parts[3]!, 64, "native authorization tag");
    if (iv.length !== NATIVE_SSO_IV_BYTES || tag.length !== NATIVE_SSO_TAG_BYTES) throw new Error("invalid envelope");
    const decipher = createDecipheriv(NATIVE_SSO_AEAD, nativeSsoKey(secret), iv);
    decipher.setAAD(Buffer.from(prefix, "ascii"));
    decipher.setAuthTag(tag);
    const decoded = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(decoded) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid payload");
    return parsed as Record<string, unknown>;
  } catch {
    throw new PlatformAuthError("native authorization payload is invalid", 401);
  }
}

function nativeSsoKey(secret: string): Buffer {
  return createHash("sha256").update("foundry-native-sso-code\0", "utf8").update(secret, "utf8").digest();
}

function constantTimeText(left: string, right: string): boolean {
  const leftHash = createHash("sha256").update(left).digest();
  const rightHash = createHash("sha256").update(right).digest();
  return leftHash.equals(rightHash);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
