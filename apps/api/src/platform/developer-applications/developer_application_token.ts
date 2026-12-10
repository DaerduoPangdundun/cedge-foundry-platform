import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { closeSync, openSync, writeFileSync } from "node:fs";
import type { DeveloperApplicationAuthorizationProfile } from "#shared/developer-applications";
import {
  platformRuntimeSecretPath,
  readPlatformRuntimeSecretFile
} from "../../core/runtime/security/platform_runtime_secret_file.js";
import {
  decodeBoundedBase64UrlJson,
  PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS
} from "../../core/limits/platform_bounded_encoding.js";

export const DEVELOPER_APPLICATION_TOKEN_HEADER = "x-foundry-application-token";
export const DEVELOPER_APPLICATION_TOKEN_PREFIX = "fat1";
export const DEFAULT_DEVELOPER_APPLICATION_TOKEN_TTL_SECONDS = 5 * 60;
export const MAX_DEVELOPER_APPLICATION_TOKEN_TTL_SECONDS = 15 * 60;

export interface DeveloperApplicationTokenClaims {
  version: 1;
  tokenId: string;
  actor: string;
  applicationId: string;
  projectId: string;
  versionId: string;
  semver: string;
  manifestSha256: string;
  authorizationClientId?: string;
  authorizationClientCredentialVersion?: number;
  primaryCredentialSource?: "api_key" | "verified_session";
  organizationId: string;
  spaceId: string;
  authorizationMode: DeveloperApplicationAuthorizationProfile["mode"];
  issuedAt: number;
  expiresAt: number;
}

export type VerifyDeveloperApplicationTokenResult =
  | { ok: true; claims: DeveloperApplicationTokenClaims }
  | { ok: false; reason: string };

export function configureDeveloperApplicationTokenSecret(appRoot: string): string {
  const configured = process.env.PLATFORM_DEVELOPER_APPLICATION_TOKEN_SECRET?.trim();
  if (configured) {
    if (Buffer.byteLength(configured, "utf8") < 32) {
      throw new Error("PLATFORM_DEVELOPER_APPLICATION_TOKEN_SECRET must contain at least 32 bytes");
    }
    return configured;
  }
  const secretPath = platformRuntimeSecretPath(appRoot, "developer-application-token-secret");
  const existing = readPlatformRuntimeSecretFile(secretPath);
  if (existing) {
    process.env.PLATFORM_DEVELOPER_APPLICATION_TOKEN_SECRET = existing;
    return existing;
  }
  const generated = randomBytes(32).toString("base64url");
  try {
    const descriptor = openSync(secretPath, "wx", 0o600);
    try {
      writeFileSync(descriptor, `${generated}\n`, "utf8");
    } finally {
      closeSync(descriptor);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const raced = readPlatformRuntimeSecretFile(secretPath);
    if (!raced) throw new Error("persisted Developer Application token secret is empty");
    process.env.PLATFORM_DEVELOPER_APPLICATION_TOKEN_SECRET = raced;
    return raced;
  }
  process.env.PLATFORM_DEVELOPER_APPLICATION_TOKEN_SECRET = generated;
  return generated;
}

export function issueDeveloperApplicationToken(
  input: Omit<DeveloperApplicationTokenClaims, "version" | "tokenId" | "issuedAt" | "expiresAt"> & { ttlSeconds?: number },
  secret: string,
  now = new Date()
): { token: string; claims: DeveloperApplicationTokenClaims } {
  const issuedAt = Math.floor(now.getTime() / 1000);
  const claims: DeveloperApplicationTokenClaims = {
    version: 1,
    tokenId: randomUUID(),
    actor: requiredText(input.actor),
    applicationId: requiredText(input.applicationId),
    projectId: requiredText(input.projectId),
    versionId: requiredText(input.versionId),
    semver: requiredText(input.semver),
    manifestSha256: requiredDigest(input.manifestSha256),
    ...(input.authorizationClientId ? {
      authorizationClientId: requiredText(input.authorizationClientId),
      authorizationClientCredentialVersion: requiredPositiveInteger(input.authorizationClientCredentialVersion)
    } : {}),
    ...(input.primaryCredentialSource ? { primaryCredentialSource: input.primaryCredentialSource } : {}),
    organizationId: requiredText(input.organizationId),
    spaceId: requiredText(input.spaceId),
    authorizationMode: input.authorizationMode,
    issuedAt,
    expiresAt: issuedAt + boundedTtl(input.ttlSeconds)
  };
  const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  return { token: `${DEVELOPER_APPLICATION_TOKEN_PREFIX}.${payload}.${signature(payload, secret)}`, claims };
}

export function verifyDeveloperApplicationToken(
  token: string,
  secret: string,
  now = new Date()
): VerifyDeveloperApplicationTokenResult {
  if (token.length > PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS) {
    return { ok: false, reason: "invalid application token" };
  }
  const [prefix, payload, suppliedSignature, ...rest] = token.split(".");
  if (prefix !== DEVELOPER_APPLICATION_TOKEN_PREFIX || !payload || !suppliedSignature || rest.length) {
    return { ok: false, reason: "invalid application token" };
  }
  if (!constantTimeEqual(suppliedSignature, signature(payload, secret))) {
    return { ok: false, reason: "invalid application token signature" };
  }
  let value: unknown;
  try {
    value = decodeBoundedBase64UrlJson(
      payload,
      PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS,
      "application token payload"
    );
  } catch {
    return { ok: false, reason: "invalid application token payload" };
  }
  if (!isClaims(value)) return { ok: false, reason: "invalid application token claims" };
  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (value.expiresAt <= nowSeconds) return { ok: false, reason: "application token expired" };
  if (value.issuedAt > nowSeconds + 30 || value.expiresAt - value.issuedAt > MAX_DEVELOPER_APPLICATION_TOKEN_TTL_SECONDS) {
    return { ok: false, reason: "invalid application token lifetime" };
  }
  return { ok: true, claims: value };
}

function signature(payload: string, secret: string): string {
  return createHmac("sha256", requiredText(secret))
    .update(`${DEVELOPER_APPLICATION_TOKEN_PREFIX}.${payload}`)
    .digest("base64url");
}

function boundedTtl(value: number | undefined): number {
  const ttl = value === undefined ? DEFAULT_DEVELOPER_APPLICATION_TOKEN_TTL_SECONDS : Math.floor(value);
  if (!Number.isFinite(ttl) || ttl <= 0 || ttl > MAX_DEVELOPER_APPLICATION_TOKEN_TTL_SECONDS) {
    throw new Error(`application token TTL must be between 1 and ${MAX_DEVELOPER_APPLICATION_TOKEN_TTL_SECONDS} seconds`);
  }
  return ttl;
}

function isClaims(value: unknown): value is DeveloperApplicationTokenClaims {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const claims = value as Partial<DeveloperApplicationTokenClaims>;
  return claims.version === 1
    && isText(claims.tokenId)
    && isText(claims.actor)
    && isText(claims.applicationId)
    && isText(claims.projectId)
    && isText(claims.versionId)
    && isText(claims.semver)
    && typeof claims.manifestSha256 === "string" && /^[a-f0-9]{64}$/.test(claims.manifestSha256)
    && isText(claims.organizationId)
    && isText(claims.spaceId)
    && (claims.authorizationMode === "user_delegated" || claims.authorizationMode === "service_principal")
    && (claims.authorizationClientId === undefined || isText(claims.authorizationClientId))
    && (claims.authorizationClientId === undefined
      ? claims.authorizationClientCredentialVersion === undefined
      : Number.isInteger(claims.authorizationClientCredentialVersion) && Number(claims.authorizationClientCredentialVersion) > 0)
    && (claims.primaryCredentialSource === undefined || claims.primaryCredentialSource === "api_key" || claims.primaryCredentialSource === "verified_session")
    && Number.isInteger(claims.issuedAt)
    && Number.isInteger(claims.expiresAt);
}

function requiredPositiveInteger(value: unknown): number {
  if (!Number.isInteger(value) || Number(value) <= 0) throw new Error("authorization client credential version is invalid");
  return Number(value);
}

function requiredDigest(value: string): string {
  const digest = requiredText(value);
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error("invalid application token manifest digest");
  return digest;
}

function requiredText(value: string): string {
  const normalized = value?.trim();
  if (!normalized) throw new Error("application token claim is required");
  return normalized;
}

function isText(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim());
}

function constantTimeEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}
