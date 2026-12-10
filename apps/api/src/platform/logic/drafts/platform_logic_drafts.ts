import type { LogicDraftRecord } from "#shared/logic";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../../core/persistence/platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { PlatformLogicDraftCursor } from "./platform_logic_draft_persistence.js";

const LOGIC_AREA = "logic";
const LOGIC_DRAFT_RECORD_TYPE = "logic-draft";
const LOGIC_DRAFT_COMPLETE_SCAN_LIMIT = 5_000;

export interface LogicDraftListFilters extends PlatformTenantScope {
  projectId?: string;
  resourceId?: string;
  functionId?: string;
  branchName?: string;
  includeArchived?: boolean;
}

class LogicDraftStoreError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function logicPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function logicDraftPersistenceRecordPath(storage: PlatformStorageOptions, draftId: string): string {
  return `postgres://${logicPersistenceNamespace(storage)}/${LOGIC_AREA}/${LOGIC_DRAFT_RECORD_TYPE}/${draftId}`;
}

export function assertLogicDraftId(draftId: string): void {
  if (!/^[a-zA-Z0-9_.-]+$/.test(draftId)) {
    throw new LogicDraftStoreError("invalid logic draft id", 400);
  }
}

function requireLogicDraftPersistence(
  persistence?: PlatformPersistenceService
): PlatformPersistenceService {
  if (!persistence) {
    throw new LogicDraftStoreError("PostgreSQL persistence is required for Logic draft storage", 503);
  }
  return persistence;
}

function requireDedicatedLogicDraftPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["logicDrafts"]> {
  if (!persistence.logicDrafts) {
    throw new LogicDraftStoreError("PostgreSQL Logic draft persistence is required", 503);
  }
  return persistence.logicDrafts;
}

export async function persistLogicDraft(
  _appRoot: string,
  draft: LogicDraftRecord,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {},
  additionalOperations: readonly PlatformPersistenceWriteOperation[] = [],
  expectedDraft?: LogicDraftRecord | null
): Promise<{ written: true; path: string }> {
  assertLogicDraftId(draft.draftId);
  const persistenceService = requireLogicDraftPersistence(persistence);
  try {
    const namespace = logicPersistenceNamespace(storage);
    const tenant = platformTenantScope(tenantScope);
    await persistenceService.writeBatch([
      {
        kind: "logic-draft.upsert",
        ...(expectedDraft === undefined ? {} : {expectedDraft}),
        namespace,
        ...tenant,
        draft
      },
      {
        kind: "event.append",
        event: {
          namespace,
          ...tenant,
          area: LOGIC_AREA,
          eventType: "logic.draft.saved",
          recordId: draft.draftId,
          payload: {
            draftId: draft.draftId,
            projectId: draft.projectId,
            resourceId: draft.resourceId,
            functionId: draft.definition.id,
            status: draft.status,
            blockCount: draft.definition.blocks.length,
            problemCount: draft.validationProblems.length,
            updatedAt: draft.updatedAt
          }
        }
      },
      ...additionalOperations
    ]);
    return { written: true, path: logicDraftPersistenceRecordPath(storage, draft.draftId) };
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist Logic draft");
    throw error;
  }
}

export async function listPersistedLogicDrafts(
  _appRoot: string,
  limit = 20,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: LogicDraftListFilters = {}
): Promise<LogicDraftRecord[]> {
  const max = Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 500) : 20;
  const rows: LogicDraftRecord[] = [];
  const seen = new Set<string>();
  const persistenceService = requireLogicDraftPersistence(persistence);

  try {
    const logicDrafts = requireDedicatedLogicDraftPersistence(persistenceService);
    let cursor: PlatformLogicDraftCursor | undefined;
    const seenCursors = new Set<string>();
    do {
      const page = await logicDrafts.listDraftsPage(logicPersistenceNamespace(storage), {
        ...filters,
        limit: Math.min(max * 2, 500),
        ...(cursor ? { cursor } : {})
      });
      for (const draft of page.drafts) {
        if (!seen.has(draft.draftId) && logicDraftMatchesFilters(draft, filters)) {
          seen.add(draft.draftId);
          rows.push(draft);
        }
      }
      cursor = nextLogicDraftPaginationCursor(page.nextCursor, seenCursors);
    } while (cursor && rows.length < max);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List Logic drafts");
    throw error;
  }

  return rows
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.draftId.localeCompare(a.draftId))
    .slice(0, max);
}

export async function listAllPersistedLogicDrafts(
  _appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: LogicDraftListFilters = {}
): Promise<LogicDraftRecord[]> {
  const rows: LogicDraftRecord[] = [];
  const seen = new Set<string>();
  const persistenceService = requireLogicDraftPersistence(persistence);

  try {
    const logicDrafts = requireDedicatedLogicDraftPersistence(persistenceService);
    let cursor: PlatformLogicDraftCursor | undefined;
    const seenCursors = new Set<string>();
    do {
      const page = await logicDrafts.listDraftsPage(logicPersistenceNamespace(storage), {
        ...filters,
        limit: 500,
        ...(cursor ? { cursor } : {})
      });
      for (const draft of page.drafts) {
        if (!seen.has(draft.draftId) && logicDraftMatchesFilters(draft, filters)) {
          seen.add(draft.draftId);
          rows.push(draft);
          if (rows.length > LOGIC_DRAFT_COMPLETE_SCAN_LIMIT) {
            throw new LogicDraftStoreError(
              `Logic draft complete scan exceeds the ${LOGIC_DRAFT_COMPLETE_SCAN_LIMIT}-record safety limit`,
              413
            );
          }
        }
      }
      cursor = nextLogicDraftPaginationCursor(page.nextCursor, seenCursors);
    } while (cursor);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List Logic drafts");
    throw error;
  }

  return rows
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.draftId.localeCompare(a.draftId));
}

function nextLogicDraftPaginationCursor(
  nextCursor: PlatformLogicDraftCursor | undefined,
  seenCursors: Set<string>
): PlatformLogicDraftCursor | undefined {
  if (!nextCursor) return undefined;
  const cursorKey = `${nextCursor.updatedAt}\0${nextCursor.draftId}`;
  if (seenCursors.has(cursorKey)) {
    throw new Error("Logic draft pagination cursor did not advance");
  }
  seenCursors.add(cursorKey);
  return nextCursor;
}

function logicDraftMatchesFilters(draft: LogicDraftRecord, filters: LogicDraftListFilters): boolean {
  if (!filters.includeArchived && draft.archivedAt) return false;
  if (filters.projectId && draft.projectId !== filters.projectId) return false;
  if (filters.resourceId && draft.resourceId !== filters.resourceId) return false;
  if (filters.functionId) {
    return draft.publishedFunctionId === filters.functionId && draft.branch?.branchName === filters.branchName;
  }
  if (filters.branchName) {
    if (draft.branch && draft.branch.branchName !== filters.branchName) return false;
  } else if (draft.branch) {
    return false;
  }
  return true;
}

export async function getPersistedLogicDraft(
  _appRoot: string,
  draftId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<LogicDraftRecord | null> {
  assertLogicDraftId(draftId);
  const persistenceService = requireLogicDraftPersistence(persistence);
  try {
    const logicDrafts = requireDedicatedLogicDraftPersistence(persistenceService);
    return await logicDrafts.getDraft(logicPersistenceNamespace(storage), draftId, tenantScope);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read Logic draft");
    throw error;
  }
  return null;
}
