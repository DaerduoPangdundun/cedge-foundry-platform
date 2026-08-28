import type {
  PlatformBlobListItem,
  PlatformBlobStore
} from "../../core/persistence/platform_blob_store.js";
import { PLATFORM_BLOB_LIST_PAGE_MAX } from "../../core/persistence/platform_blob_store.js";

export const MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_GRACE_DAYS = 7;
export const MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_PAGE_LIMIT = 500;
export const MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_MAX_PAGES = 100;
export const MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_MAX_BLOBS = 500;

export interface MarketplaceProductBlobRetentionOptions {
  now?: Date | string;
  gracePeriodMs?: number;
  pageLimit?: number;
  maxPages?: number;
  maxBlobs?: number;
}

export interface MarketplaceProductBlobRetentionCandidate {
  blob: PlatformBlobListItem;
  ageMs: number;
}

export interface MarketplaceProductBlobRetentionPlan {
  collection: string;
  checkedAt: string;
  cutoff: string;
  scannedPages: number;
  scannedBlobs: number;
  protectedBlobs: number;
  youngBlobs: number;
  missingAgeBlobs: number;
  candidates: MarketplaceProductBlobRetentionCandidate[];
  candidateLimitReached: boolean;
  complete: boolean;
  nextCursor?: string;
}

export interface MarketplaceProductBlobRetentionApplyResult {
  recheckedProtectedBlobs: number;
  deletedBlobRefs: string[];
  alreadyMissingBlobRefs: string[];
  skippedReprotectedBlobRefs: string[];
}

/**
 * Build a bounded, fail-closed retention plan.  A blob without trustworthy
 * age evidence is never a deletion candidate.  The caller supplies the
 * tenant-scoped reference set so this module cannot accidentally broaden the
 * database query to another organization or space.
 */
export async function planMarketplaceProductBlobRetention(
  blobStore: PlatformBlobStore,
  collection: string,
  protectedBlobRefs: ReadonlySet<string>,
  options: MarketplaceProductBlobRetentionOptions = {}
): Promise<MarketplaceProductBlobRetentionPlan> {
  const listPage = blobStore.listPage;
  if (!listPage) throw new Error("Marketplace product Blob retention requires a paginated Blob Store listing.");
  const now = parseDate(options.now ?? new Date(), "retention check time");
  const gracePeriodMs = positiveFinite(options.gracePeriodMs ?? daysToMilliseconds(MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_GRACE_DAYS), "grace period");
  const pageLimit = boundedInteger(options.pageLimit ?? MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_PAGE_LIMIT, "page limit", PLATFORM_BLOB_LIST_PAGE_MAX);
  const maxPages = boundedInteger(options.maxPages ?? MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_MAX_PAGES, "maximum pages", 100_000);
  const maxBlobs = boundedInteger(options.maxBlobs ?? MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_MAX_BLOBS, "maximum candidates", 100_000);
  if (!collection.trim()) throw new Error("Marketplace product Blob retention requires a collection.");

  const cutoffMs = now.getTime() - gracePeriodMs;
  const candidates: MarketplaceProductBlobRetentionCandidate[] = [];
  const seenCursors = new Set<string>();
  const seenBlobRefs = new Set<string>();
  let cursor: string | undefined;
  let nextCursor: string | undefined;
  let complete = false;
  let candidateLimitReached = false;
  let scannedPages = 0;
  let scannedBlobs = 0;
  let protectedBlobs = 0;
  let youngBlobs = 0;
  let missingAgeBlobs = 0;

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const page = await listPage({
      collection,
      limit: pageLimit,
      ...(cursor ? { cursor } : {})
    });
    scannedPages += 1;
    if (!Array.isArray(page.blobs) || page.blobs.length > pageLimit) {
      throw new Error("Marketplace product Blob retention received an invalid or oversized listing page.");
    }

    for (const blob of page.blobs) {
      if (!blob || typeof blob.blobRef !== "string" || !blob.blobRef.trim()) {
        throw new Error("Marketplace product Blob retention received a blob without a valid reference.");
      }
      if (blob.collection !== collection) {
        throw new Error("Marketplace product Blob retention received a blob outside its requested collection.");
      }
      if (seenBlobRefs.has(blob.blobRef)) {
        throw new Error(`Marketplace product Blob retention listing repeated blob '${blob.blobRef}'.`);
      }
      seenBlobRefs.add(blob.blobRef);
      scannedBlobs += 1;

      if (protectedBlobRefs.has(blob.blobRef)) {
        protectedBlobs += 1;
        continue;
      }
      const createdAt = parseOptionalDate(blob.createdAt);
      if (!createdAt) {
        missingAgeBlobs += 1;
        continue;
      }
      const ageMs = Math.max(0, now.getTime() - createdAt.getTime());
      if (createdAt.getTime() > cutoffMs) {
        youngBlobs += 1;
        continue;
      }
      if (candidates.length >= maxBlobs) {
        candidateLimitReached = true;
        continue;
      }
      candidates.push({ blob, ageMs });
    }

    const pageNextCursor = page.nextCursor;
    if (!pageNextCursor) {
      complete = true;
      nextCursor = undefined;
      break;
    }
    if (
      typeof pageNextCursor !== "string"
      || !pageNextCursor.trim()
      || pageNextCursor === cursor
      || seenCursors.has(pageNextCursor)
    ) {
      throw new Error("Marketplace product Blob retention pagination cursor did not advance.");
    }
    seenCursors.add(pageNextCursor);
    cursor = pageNextCursor;
    nextCursor = pageNextCursor;
    if (candidateLimitReached) break;
  }

  return {
    collection,
    checkedAt: now.toISOString(),
    cutoff: new Date(cutoffMs).toISOString(),
    scannedPages,
    scannedBlobs,
    protectedBlobs,
    youngBlobs,
    missingAgeBlobs,
    candidates,
    candidateLimitReached,
    complete,
    ...(nextCursor ? { nextCursor } : {})
  };
}

/**
 * Apply only a previously produced bounded plan.  The protected reference
 * set is deliberately read again immediately before the first delete; a
 * newly published reference therefore wins over cleanup.  The grace period
 * in the plan also protects the write-before-draft transaction window.
 */
export async function applyMarketplaceProductBlobRetention(
  blobStore: PlatformBlobStore,
  plan: MarketplaceProductBlobRetentionPlan,
  recheckProtectedBlobRefs: () => Promise<ReadonlySet<string>>
): Promise<MarketplaceProductBlobRetentionApplyResult> {
  if (!plan.candidates.length) {
    return {
      recheckedProtectedBlobs: 0,
      deletedBlobRefs: [],
      alreadyMissingBlobRefs: [],
      skippedReprotectedBlobRefs: []
    };
  }
  const protectedBlobRefs = await recheckProtectedBlobRefs();
  const deletedBlobRefs: string[] = [];
  const alreadyMissingBlobRefs: string[] = [];
  const skippedReprotectedBlobRefs: string[] = [];
  for (const candidate of plan.candidates) {
    if (protectedBlobRefs.has(candidate.blob.blobRef)) {
      skippedReprotectedBlobRefs.push(candidate.blob.blobRef);
      continue;
    }
    const deleted = await blobStore.delete(candidate.blob.blobRef);
    if (deleted) deletedBlobRefs.push(candidate.blob.blobRef);
    else alreadyMissingBlobRefs.push(candidate.blob.blobRef);
  }
  return {
    recheckedProtectedBlobs: protectedBlobRefs.size,
    deletedBlobRefs,
    alreadyMissingBlobRefs,
    skippedReprotectedBlobRefs
  };
}

export function daysToMilliseconds(days: number): number {
  return positiveFinite(days, "retention days") * 24 * 60 * 60 * 1000;
}

function boundedInteger(value: number, label: string, max: number): number {
  if (!Number.isSafeInteger(value) || value <= 0 || value > max) {
    throw new Error(`Marketplace product Blob retention ${label} must be between 1 and ${max}.`);
  }
  return value;
}

function positiveFinite(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Marketplace product Blob retention ${label} must be positive.`);
  }
  return value;
}

function parseDate(value: Date | string, label: string): Date {
  const parsed = parseOptionalDate(value);
  if (!parsed) throw new Error(`Marketplace product Blob retention received an invalid ${label}.`);
  return parsed;
}

function parseOptionalDate(value: unknown): Date | undefined {
  const parsed = value instanceof Date ? new Date(value.getTime()) : typeof value === "string" ? new Date(value) : undefined;
  return parsed && Number.isFinite(parsed.getTime()) ? parsed : undefined;
}
