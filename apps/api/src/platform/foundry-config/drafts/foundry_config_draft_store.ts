import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../../core/persistence/platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type {
  FoundryConfigDraftKind,
  FoundryConfigDraftRecord,
  FoundryConfigDraftStatus
} from "../contracts/foundry_config_types.js";
import type {
  FoundryConfigDraftWriteExpectation,
  FoundryConfigPersistence,
  FoundryConfigPublishedDraftListOptions
} from "../persistence/foundry_config_persistence.js";
import {
  encodeFoundryConfigDraftCursor,
  encodeFoundryConfigPublishedDraftCursor
} from "../persistence/foundry_config_persistence.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

const FOUNDRY_CONFIG_DRAFT_PAGE_LIMIT = 100;
const FOUNDRY_CONFIG_PUBLISHED_DRAFT_PAGE_LIMIT = 500;
export const FOUNDRY_CONFIG_PUBLISHED_DRAFT_MAX_RECORDS = 10_000;

class FoundryConfigDraftStoreError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function configPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

export function assertFoundryConfigDraftId(draftId: string): void {
  if (!/^[a-zA-Z0-9-]+$/.test(draftId)) {
    throw new FoundryConfigDraftStoreError("invalid draft id", 400);
  }
}

function requireFoundryConfigDraftPersistence(
  persistence?: PlatformPersistenceService
): PlatformPersistenceService & { foundryConfig: FoundryConfigPersistence } {
  if (!persistence?.foundryConfig) {
    throw new FoundryConfigDraftStoreError("PostgreSQL persistence is required for Foundry Config draft storage", 503);
  }
  return persistence as PlatformPersistenceService & { foundryConfig: FoundryConfigPersistence };
}

function sortPublished(records: FoundryConfigDraftRecord[]): FoundryConfigDraftRecord[] {
  return [...records].sort((left, right) =>
    (left.publishedAt ?? left.updatedAt).localeCompare(right.publishedAt ?? right.updatedAt)
    || left.draftId.localeCompare(right.draftId)
    || (left.publishedVersion ?? "").localeCompare(right.publishedVersion ?? "")
  );
}

export function foundryConfigPublishedRecordId(record: FoundryConfigDraftRecord): string {
  return `${record.draftId}-${record.publishedVersion ?? "imported"}`;
}

export function foundryConfigDraftRecordOperation(
  draft: FoundryConfigDraftRecord,
  storage: PlatformStorageOptions = {},
  expected?: FoundryConfigDraftWriteExpectation,
  tenant: PlatformTenantScope = {}
): PlatformPersistenceWriteOperation {
  return {
    kind: "foundry-config.draft.upsert",
    namespace: configPersistenceNamespace(storage),
    ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
    ...(tenant.spaceId ? { spaceId: tenant.spaceId } : {}),
    draft,
    ...(expected ? { expected } : {})
  };
}

export function foundryConfigPublishedDraftRecordOperation(
  draft: FoundryConfigDraftRecord,
  recordId = foundryConfigPublishedRecordId(draft),
  updatedAt = draft.updatedAt,
  storage: PlatformStorageOptions = {},
  tenant: PlatformTenantScope = {},
  ontologyProjectionWritten?: true
): PlatformPersistenceWriteOperation {
  return {
    kind: "foundry-config.published-draft.upsert",
    namespace: configPersistenceNamespace(storage),
    ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
    ...(tenant.spaceId ? { spaceId: tenant.spaceId } : {}),
    recordId,
    draft,
    updatedAt,
    ...(ontologyProjectionWritten ? { ontologyProjectionWritten } : {})
  };
}

export async function writeFoundryConfigDraftRecord(
  _appRoot: string,
  draft: FoundryConfigDraftRecord,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): Promise<void> {
  const persistenceService = requireFoundryConfigDraftPersistence(persistence);
  await persistenceService.writeBatch([foundryConfigDraftRecordOperation(draft, storage)]);
}

export async function writeFoundryConfigPublishedDraftRecord(
  _appRoot: string,
  draft: FoundryConfigDraftRecord,
  recordId = foundryConfigPublishedRecordId(draft),
  updatedAt = draft.updatedAt,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): Promise<void> {
  const persistenceService = requireFoundryConfigDraftPersistence(persistence);
  await persistenceService.writeBatch([foundryConfigPublishedDraftRecordOperation(draft, recordId, updatedAt, storage)]);
}

export async function getFoundryConfigPublishedDraftRecord(
  _appRoot: string,
  recordId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryConfigDraftRecord | null> {
  try {
    const persistenceService = requireFoundryConfigDraftPersistence(persistence);
    assertFoundryConfigDraftId(recordId);
    return await persistenceService.foundryConfig.getPublishedDraft(
      configPersistenceNamespace(storage),
      recordId,
      tenant
    );
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Read Foundry Config published draft");
    return null;
  }
}

export async function getFoundryConfigDraftRecord(
  _appRoot: string,
  draftId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryConfigDraftRecord> {
  try {
    const persistenceService = requireFoundryConfigDraftPersistence(persistence);
    assertFoundryConfigDraftId(draftId);
    const draft = await persistenceService.foundryConfig.getDraft(
      configPersistenceNamespace(storage),
      draftId,
      tenant
    );
    if (!draft) {
      throw new FoundryConfigDraftStoreError("foundry config draft not found", 404);
    }
    return draft;
  } catch (error) {
    if (error instanceof FoundryConfigDraftStoreError) throw error;
    rethrowConfiguredPersistenceError(persistence, error, "Read Foundry Config draft");
    throw new FoundryConfigDraftStoreError("foundry config draft not found", 404);
  }
}

export async function listFoundryConfigDraftRecords(
  _appRoot: string,
  options: {
    limit?: number;
    cursor?: string;
    status?: FoundryConfigDraftStatus;
    kind?: FoundryConfigDraftKind;
    projectId?: string;
    branchId?: string;
    resourceId?: string;
    resourceType?: string;
  } & PlatformTenantScope = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): Promise<FoundryConfigDraftRecord[]> {
  const persistenceService = requireFoundryConfigDraftPersistence(persistence);
  const targetLimit = Math.max(1, Math.min(options.limit ?? 50, 500));
  const pageLimit = Math.min(targetLimit, FOUNDRY_CONFIG_DRAFT_PAGE_LIMIT);
  const drafts: FoundryConfigDraftRecord[] = [];
  const seenCursors = new Set<string>();
  let cursor = options.cursor;
  do {
    const page = await persistenceService.foundryConfig.listDrafts(configPersistenceNamespace(storage), {
      limit: Math.min(pageLimit + 1, 500),
      ...(cursor ? { cursor } : {}),
      ...(options.status ? { status: options.status } : {}),
      ...(options.kind ? { kind: options.kind } : {}),
      ...(options.projectId ? { projectId: options.projectId } : {}),
      ...(options.branchId && options.branchId !== "main" ? { branchId: options.branchId } : {}),
      ...(options.resourceId ? { resourceId: options.resourceId } : {}),
      ...(options.resourceType ? { resourceType: options.resourceType } : {}),
      ...(options.organizationId ? { organizationId: options.organizationId } : {}),
      ...(options.spaceId ? { spaceId: options.spaceId } : {})
    });
    const scanned = page.slice(0, pageLimit);
    drafts.push(...scanned
      .filter((record) => !options.status || record.status === options.status)
      .filter((record) => !options.kind || record.kind === options.kind)
      .filter((record) => !options.projectId || record.projectId === options.projectId)
      .filter((record) => !options.branchId || options.branchId === "main"
        ? !options.branchId || !record.branchId || record.branchId === "main"
        : record.branchId === options.branchId)
      .filter((record) => !options.resourceId || record.resourceId === options.resourceId)
      .filter((record) => !options.resourceType || record.resourceType === options.resourceType)
    );
    const lastScanned = scanned.at(-1);
    const nextCursor = page.length > pageLimit && lastScanned
      ? encodeFoundryConfigDraftCursor(lastScanned)
      : undefined;
    if (!nextCursor || seenCursors.has(nextCursor) || drafts.length >= targetLimit) {
      cursor = undefined;
    } else {
      seenCursors.add(nextCursor);
      cursor = nextCursor;
    }
  } while (cursor);
  return drafts
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.draftId.localeCompare(left.draftId))
    .slice(0, targetLimit);
}

export async function listPublishedFoundryConfigOntologyDrafts(
  _appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryConfigDraftRecord[]> {
  const persistenceService = requireFoundryConfigDraftPersistence(persistence);
  const pages = await Promise.all([
    listPublishedFoundryConfigDraftRecords(persistenceService, storage, { ...tenant, kind: "ontology_object_type" }),
    listPublishedFoundryConfigDraftRecords(persistenceService, storage, { ...tenant, kind: "ontology" })
  ]);
  return sortPublished(pages.flat());
}

export async function listPublishedFoundryConfigDrafts(
  _appRoot: string,
  options: FoundryConfigPublishedDraftListOptions = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): Promise<FoundryConfigDraftRecord[]> {
  const persistenceService = requireFoundryConfigDraftPersistence(persistence);
  return listPublishedFoundryConfigDraftRecords(persistenceService, storage, options);
}

async function listPublishedFoundryConfigDraftRecords(
  persistenceService: PlatformPersistenceService & { foundryConfig: FoundryConfigPersistence },
  storage: PlatformStorageOptions,
  options: FoundryConfigPublishedDraftListOptions
): Promise<FoundryConfigDraftRecord[]> {
  const explicitLimit = options.limit !== undefined;
  const targetLimit = explicitLimit
    ? boundedPublishedDraftLimit(options.limit)
    : FOUNDRY_CONFIG_PUBLISHED_DRAFT_MAX_RECORDS;
  const records: FoundryConfigDraftRecord[] = [];
  const seenCursors = new Set(options.cursor ? [options.cursor] : []);
  let cursor = options.cursor;
  do {
    if (records.length >= targetLimit) {
      if (explicitLimit || !cursor) break;
      const overflow = await persistenceService.foundryConfig.listPublishedDrafts(
        configPersistenceNamespace(storage),
        { ...options, limit: 1, cursor }
      );
      if (overflow.length) {
        throw new Error(
          `Foundry Config published draft scan exceeds ${FOUNDRY_CONFIG_PUBLISHED_DRAFT_MAX_RECORDS} records`
        );
      }
      break;
    }
    const pageLimit = Math.min(
      FOUNDRY_CONFIG_PUBLISHED_DRAFT_PAGE_LIMIT,
      targetLimit - records.length
    );
    const page = await persistenceService.foundryConfig.listPublishedDrafts(configPersistenceNamespace(storage), {
      ...options,
      limit: pageLimit,
      ...(cursor ? { cursor } : {})
    });
    if (page.length > pageLimit) {
      throw new Error("Foundry Config published draft persistence exceeded the requested page limit");
    }
    records.push(...page);
    const lastScanned = page.at(-1);
    const nextCursor = page.length >= pageLimit && lastScanned
      ? encodeFoundryConfigPublishedDraftCursor(lastScanned)
      : undefined;
    if (!nextCursor) {
      cursor = undefined;
    } else if (seenCursors.has(nextCursor)) {
      throw new Error("Foundry Config published draft pagination cursor did not advance");
    } else {
      seenCursors.add(nextCursor);
      cursor = nextCursor;
    }
  } while (cursor);
  return records;
}

function boundedPublishedDraftLimit(value: number | undefined): number {
  if (!Number.isSafeInteger(value) || Number(value) <= 0) {
    throw new FoundryConfigDraftStoreError("published draft limit must be a positive integer", 400);
  }
  return Math.min(Number(value), FOUNDRY_CONFIG_PUBLISHED_DRAFT_PAGE_LIMIT);
}
