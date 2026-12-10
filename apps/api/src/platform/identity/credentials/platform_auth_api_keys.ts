import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { headerText, tokenHash } from "../sessions/platform_auth_session_model.js";

export type PlatformAuthApiKeyCredentialSource =
  | "authorization_bearer"
  | "x_platform_api_key"
  | "x_api_key";

export interface PlatformAuthApiKeyCredential {
  token: string;
  source: PlatformAuthApiKeyCredentialSource;
}

export interface PlatformAuthApiKeyLocator {
  apiKeyId: string;
  organizationId: string;
  spaceId: string;
}

export interface PlatformAuthApiKeyMaterial {
  token: string;
  tokenHash: string;
  tokenPrefix: string;
}

export type PlatformAuthApiKeyTokenInspection =
  | {
      kind: "accepted";
      format: "v2";
      locator: PlatformAuthApiKeyLocator;
    }
  | {
      kind: "invalid";
      format: "invalid";
      locator: null;
    };

const PLATFORM_API_KEY_PREFIX = "fpat";
const PLATFORM_API_KEY_VERSION = "v2";
const TOKEN_PREFIX_DISPLAY_LENGTH = 18;
const API_KEY_SECRET_LENGTH = 26;
const API_KEY_LOCATOR_MAX_ENCODED_LENGTH = 2048;
const API_KEY_TOKEN_MAX_LENGTH = 4096;
const API_KEY_TENANT_COMPONENT_MAX_LENGTH = 512;
export const PLATFORM_AUTH_API_KEY_LAST_USED_WRITE_INTERVAL_MS = 5 * 60 * 1000;

export const PLATFORM_AUTH_API_KEY_ACCEPTED_HEADERS = [
  "Authorization: Bearer",
  "X-Platform-API-Key",
  "X-API-Key"
] as const;

export function apiKeyCredentialFromRequest(request: IncomingMessage): PlatformAuthApiKeyCredential | null {
  const bearer = bearerTokenFromAuthorizationHeader(headerText(request, "authorization"));
  if (bearer) return { token: bearer, source: "authorization_bearer" };

  const platformApiKey = headerText(request, "x-platform-api-key")?.trim();
  if (platformApiKey) return { token: platformApiKey, source: "x_platform_api_key" };

  const apiKey = headerText(request, "x-api-key")?.trim();
  if (apiKey) return { token: apiKey, source: "x_api_key" };

  return null;
}

export function createPlatformAuthApiKeyMaterial(locator: PlatformAuthApiKeyLocator): PlatformAuthApiKeyMaterial {
  const secret = randomBytes(19).toString("base64url");
  const requiredLocator = requiredApiKeyLocator(locator);
  const apiKeyLocator = apiKeyIdTokenLocator(requiredLocator.apiKeyId);
  const encodedTenant = Buffer.from(JSON.stringify({
    organizationId: requiredLocator.organizationId,
    spaceId: requiredLocator.spaceId
  }), "utf8").toString("base64url");
  if (encodedTenant.length > API_KEY_LOCATOR_MAX_ENCODED_LENGTH) {
    throw new Error("api key tenant locator is too large");
  }
  const token = `${PLATFORM_API_KEY_PREFIX}_${PLATFORM_API_KEY_VERSION}_${apiKeyLocator}_${encodedTenant}_${secret}`;
  return {
    token,
    tokenHash: platformAuthApiKeyTokenHash(token),
    tokenPrefix: token.slice(0, TOKEN_PREFIX_DISPLAY_LENGTH)
  };
}

export function platformAuthApiKeyTokenHash(token: string): string {
  return tokenHash(token.trim());
}

export function shouldPersistPlatformAuthApiKeyLastUsed(previous: string | undefined, candidate: string): boolean {
  const candidateMs = Date.parse(candidate);
  if (!Number.isFinite(candidateMs)) return false;
  if (!previous) return true;
  const previousMs = Date.parse(previous);
  if (!Number.isFinite(previousMs)) return true;
  return candidateMs - previousMs >= PLATFORM_AUTH_API_KEY_LAST_USED_WRITE_INTERVAL_MS;
}

export function inspectPlatformAuthApiKeyToken(token: string): PlatformAuthApiKeyTokenInspection {
  const value = token.trim();
  if (!value || value.length > API_KEY_TOKEN_MAX_LENGTH) return invalidTokenInspection();

  if (value.startsWith(`${PLATFORM_API_KEY_PREFIX}_${PLATFORM_API_KEY_VERSION}_`)) {
    return inspectV2PlatformAuthApiKeyToken(value);
  }

  return invalidTokenInspection();
}

export function locatorFromPlatformAuthApiKeyToken(token: string): PlatformAuthApiKeyLocator | null {
  return inspectPlatformAuthApiKeyToken(token).locator;
}

function inspectV2PlatformAuthApiKeyToken(token: string): PlatformAuthApiKeyTokenInspection {
  const match = token.match(new RegExp(
    `^${PLATFORM_API_KEY_PREFIX}_${PLATFORM_API_KEY_VERSION}_([a-f0-9]{32})_([A-Za-z0-9_-]{1,${API_KEY_LOCATOR_MAX_ENCODED_LENGTH}})_([A-Za-z0-9_-]{${API_KEY_SECRET_LENGTH}})$`,
    "i"
  ));
  const apiKeyLocator = match?.[1];
  const encodedTenant = match?.[2];
  if (!apiKeyLocator || !encodedTenant) return invalidTokenInspection();
  try {
    const tenant = requiredApiKeyTenant(decodeCanonicalBase64UrlJson(encodedTenant));
    return {
      kind: "accepted",
      format: "v2",
      locator: {
        apiKeyId: apiKeyIdFromTokenLocator(apiKeyLocator),
        ...tenant
      }
    };
  } catch {
    return invalidTokenInspection();
  }
}

function decodeCanonicalBase64UrlJson(encoded: string): unknown {
  if (!encoded || encoded.length > API_KEY_LOCATOR_MAX_ENCODED_LENGTH) {
    throw new Error("api key token locator is too large");
  }
  const decoded = Buffer.from(encoded, "base64url");
  if (decoded.toString("base64url") !== encoded) {
    throw new Error("api key token locator is not canonical base64url");
  }
  return JSON.parse(decoded.toString("utf8")) as unknown;
}

function requiredApiKeyLocator(value: unknown): PlatformAuthApiKeyLocator {
  const record = objectRecord(value);
  const apiKeyId = requiredLocatorComponent(record.apiKeyId, "api key");
  const tenant = requiredApiKeyTenant(record);
  return { apiKeyId, ...tenant };
}

function requiredApiKeyTenant(value: unknown): Pick<PlatformAuthApiKeyLocator, "organizationId" | "spaceId"> {
  const record = objectRecord(value);
  return {
    organizationId: requiredLocatorComponent(record.organizationId, "organization"),
    spaceId: requiredLocatorComponent(record.spaceId, "space")
  };
}

function requiredLocatorComponent(value: unknown, label: string): string {
  const component = typeof value === "string" ? value : "";
  if (
    !component ||
    component !== component.trim() ||
    component.length > API_KEY_TENANT_COMPONENT_MAX_LENGTH ||
    /[\u0000-\u001f\u007f]/.test(component)
  ) {
    throw new Error(`api key token requires a canonical ${label} locator`);
  }
  return component;
}

function apiKeyIdTokenLocator(apiKeyId: string): string {
  const raw = apiKeyId.trim().replace(/^apikey_/, "").replaceAll("-", "").toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(raw)) {
    throw new Error("api key id cannot be encoded into a fixed-length token locator");
  }
  return raw;
}

function apiKeyIdFromTokenLocator(locator: string): string {
  const value = locator.toLowerCase();
  return `apikey_${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

function objectRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("api key token locator must be an object");
  }
  return value as Record<string, unknown>;
}

function invalidTokenInspection(): PlatformAuthApiKeyTokenInspection {
  return {
    kind: "invalid",
    format: "invalid",
    locator: null
  };
}

function bearerTokenFromAuthorizationHeader(header: string | undefined): string | null {
  const match = header?.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return token || null;
}
