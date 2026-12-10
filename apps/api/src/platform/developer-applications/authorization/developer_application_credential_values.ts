import { DeveloperApplicationError } from "../developer_application_error.js";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { DeveloperApplicationAuthorizationClientRecord, DeveloperApplicationLongLivedTokenSummary } from "#shared/developer-applications";
import { safeSecretRefSegment } from "../../secrets/platform_secret_store.js";
import { type StoredDeveloperApplicationAuthorizationClient, type StoredDeveloperApplicationLongLivedToken } from "../developer_application_persistence.js";
import { normalizeUrls } from "../lifecycle/developer_application_configuration.js";

export const LONG_LIVED_TOKEN_PREFIX = "falt1";

export const DEFAULT_LONG_LIVED_TOKEN_DAYS = 90;

export const MAX_LONG_LIVED_TOKEN_DAYS = 365;

export function publicAuthorizationClient(
  client: StoredDeveloperApplicationAuthorizationClient,
): DeveloperApplicationAuthorizationClientRecord {
  const { secretRef: _secretRef, ...publicClient } = client;
  return publicClient;
}

export function publicLongLivedToken(
  token: StoredDeveloperApplicationLongLivedToken,
): DeveloperApplicationLongLivedTokenSummary {
  const {
    tokenHash: _tokenHash,
    organizationId: _organizationId,
    spaceId: _spaceId,
    authorizationMode: _authorizationMode,
    ...summary
  } = token;
  return summary;
}

export function authorizationClientAllowlist(
  requested: string[] | undefined,
  allowed: string[],
  label: "redirect URI" | "CORS origin",
): string[] {
  if (requested === undefined) return [...allowed];
  const normalized = normalizeUrls(requested, label === "CORS origin");
  if (
    normalized.length !== requested.length ||
    normalized.some((value) => !allowed.includes(value))
  ) {
    throw new DeveloperApplicationError(
      `authorization client ${label} must be an exact entry in the application allowlist`,
      422,
      "AUTHORIZATION_CLIENT_ALLOWLIST_VIOLATION",
      { field: label === "redirect URI" ? "redirectUris" : "corsOrigins" },
    );
  }
  return normalized;
}

export function generateAuthorizationClientSecret(clientId: string): string {
  return `fdcs1.${createHash("sha256").update(clientId).digest("hex").slice(0, 12)}.${randomBytes(32).toString("base64url")}`;
}

export function authorizationClientSecretRef(
  applicationId: string,
  clientId: string,
): string {
  return safeSecretRefSegment(
    `developer-application:${applicationId}:authorization-client:${clientId}:secret`,
  );
}

export function constantTimeTextEqual(left: string, right: string): boolean {
  const leftDigest = createHash("sha256").update(left).digest();
  const rightDigest = createHash("sha256").update(right).digest();
  return timingSafeEqual(leftDigest, rightDigest);
}
