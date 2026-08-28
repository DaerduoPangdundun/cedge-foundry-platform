import { randomBytes } from "node:crypto";
import type {
  MarketplaceProductExportResponse,
  MarketplaceProductTransferFile,
} from "#shared/marketplace";
import { MarketplaceError } from "../core/marketplace_error.js";
import { MARKETPLACE_PRODUCT_TRANSFER_DOWNLOAD_TTL_MS } from "./marketplace_product_transfer.js";

export const MARKETPLACE_PRODUCT_TRANSFER_MAX_PENDING_DOWNLOADS = 64;
export const MARKETPLACE_PRODUCT_TRANSFER_MAX_DOWNLOAD_BYTES = 40 * 1024 * 1024;
export const MARKETPLACE_PRODUCT_TRANSFER_MAX_PENDING_BYTES = 64 * 1024 * 1024;

export interface MarketplaceProductTransferDownloadScope {
  actor?: string;
  projectId?: string;
  organizationId?: string;
  spaceId?: string;
}

export interface MarketplaceProductTransferDownload {
  body: string;
  fileName: string;
  expiresAt: string;
}

interface MarketplaceProductTransferDownloadEntry
  extends MarketplaceProductTransferDownload {
  token: string;
  actor: string;
  projectId: string;
  organizationId: string;
  spaceId: string;
  expiresAtMs: number;
  sizeBytes: number;
}

export interface MarketplaceProductTransferDownloadRegistry {
  issue(input: {
    artifact: MarketplaceProductTransferFile;
    fileName: string;
    scope: MarketplaceProductTransferDownloadScope;
  }): MarketplaceProductExportResponse;
  consume(
    token: string,
    scope: MarketplaceProductTransferDownloadScope,
  ): MarketplaceProductTransferDownload;
}

export function createMarketplaceProductTransferDownloadRegistry(options: {
  now?: () => number;
  maxPending?: number;
  maxPendingBytes?: number;
} = {}): MarketplaceProductTransferDownloadRegistry {
  const now = options.now ?? Date.now;
  const maxPending = boundedPositiveInteger(
    options.maxPending ?? MARKETPLACE_PRODUCT_TRANSFER_MAX_PENDING_DOWNLOADS,
    "maximum pending Marketplace product downloads",
  );
  const maxPendingBytes = boundedPositiveInteger(
    options.maxPendingBytes ?? MARKETPLACE_PRODUCT_TRANSFER_MAX_PENDING_BYTES,
    "maximum pending Marketplace product download bytes",
  );
  const entries = new Map<string, MarketplaceProductTransferDownloadEntry>();
  let pendingBytes = 0;

  const remove = (token: string): MarketplaceProductTransferDownloadEntry | undefined => {
    const entry = entries.get(token);
    if (!entry) return undefined;
    entries.delete(token);
    pendingBytes -= entry.sizeBytes;
    return entry;
  };

  const pruneExpired = (currentTime: number): void => {
    for (const [token, entry] of entries) {
      if (entry.expiresAtMs <= currentTime) remove(token);
    }
  };

  return {
    issue: ({ artifact, fileName, scope }) => {
      const normalizedScope = requiredDownloadScope(scope);
      const normalizedFileName = marketplaceTransferDownloadFileName(fileName);
      const body = JSON.stringify(artifact, null, 2);
      const sizeBytes = Buffer.byteLength(body, "utf8");
      if (sizeBytes > MARKETPLACE_PRODUCT_TRANSFER_MAX_DOWNLOAD_BYTES) {
        throw new MarketplaceError(
          `Marketplace product export exceeds the ${MARKETPLACE_PRODUCT_TRANSFER_MAX_DOWNLOAD_BYTES} byte download limit.`,
          413,
        );
      }
      const issuedAt = now();
      pruneExpired(issuedAt);
      if (entries.size >= maxPending || pendingBytes + sizeBytes > maxPendingBytes) {
        throw new MarketplaceError(
          "Marketplace product export download capacity is temporarily exhausted; retry after an existing download expires.",
          503,
        );
      }
      const token = randomBytes(32).toString("base64url");
      const expiresAtMs = issuedAt + MARKETPLACE_PRODUCT_TRANSFER_DOWNLOAD_TTL_MS;
      const expiresAt = new Date(expiresAtMs).toISOString();
      entries.set(token, {
        token,
        body,
        fileName: normalizedFileName,
        expiresAt,
        expiresAtMs,
        sizeBytes,
        ...normalizedScope,
      });
      pendingBytes += sizeBytes;
      return {
        downloadUrl: `/api/marketplace/product-exports/${encodeURIComponent(token)}?projectId=${encodeURIComponent(normalizedScope.projectId)}`,
        fileName: normalizedFileName,
        downloadExpiresAt: expiresAt,
        contentType: "application/json",
        encrypted: false,
        oneTime: true,
      };
    },
    consume: (token, scope) => {
      if (!/^[A-Za-z0-9_-]{43}$/u.test(token)) {
        throw unavailableDownload();
      }
      const currentTime = now();
      const entry = entries.get(token);
      if (!entry || entry.expiresAtMs <= currentTime) {
        if (entry) remove(token);
        throw unavailableDownload();
      }
      const normalizedScope = requiredDownloadScope(scope);
      if (
        entry.actor !== normalizedScope.actor
        || entry.projectId !== normalizedScope.projectId
        || entry.organizationId !== normalizedScope.organizationId
        || entry.spaceId !== normalizedScope.spaceId
      ) {
        throw new MarketplaceError(
          "Marketplace product export download is outside the authenticated tenant, project, or actor scope.",
          403,
        );
      }
      remove(token);
      return {
        body: entry.body,
        fileName: entry.fileName,
        expiresAt: entry.expiresAt,
      };
    },
  };
}

function requiredDownloadScope(scope: MarketplaceProductTransferDownloadScope): {
  actor: string;
  projectId: string;
  organizationId: string;
  spaceId: string;
} {
  return {
    actor: requiredScopeValue(scope.actor, "actor"),
    projectId: requiredScopeValue(scope.projectId, "project"),
    organizationId: requiredScopeValue(scope.organizationId, "organization"),
    spaceId: requiredScopeValue(scope.spaceId, "space"),
  };
}

function requiredScopeValue(value: string | undefined, label: string): string {
  const normalized = value?.trim();
  if (!normalized) {
    throw new MarketplaceError(`Marketplace product export download requires an authenticated ${label} scope.`, 400);
  }
  return normalized;
}

function marketplaceTransferDownloadFileName(value: string): string {
  const normalized = value.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,239}\.marketplace\.json$/u.test(normalized)) {
    throw new MarketplaceError("Marketplace product export file name is invalid.", 500);
  }
  return normalized;
}

function boundedPositiveInteger(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new MarketplaceError(`${label} must be a positive integer.`, 500);
  }
  return value;
}

function unavailableDownload(): MarketplaceError {
  return new MarketplaceError(
    "Marketplace product export download is unavailable, already consumed, or expired.",
    410,
  );
}
