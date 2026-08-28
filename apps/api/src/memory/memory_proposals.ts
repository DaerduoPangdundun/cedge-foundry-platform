import type {
  AgentAuditResult
} from "#shared";
import { pageEnvelope } from "#shared";
import type {
  PlatformMemoryProposalsResponse,
  PlatformMemoryProposalRecord
} from "#shared/memory";
import type {
  PlatformMemoryProposalCursor
} from "./memory_persistence.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../core/persistence/platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import { MemoryError } from "./memory_errors.js";

const MEMORY_AREA = "memory";
const MEMORY_PROPOSAL_RECORD_TYPE = "proposal";
const MEMORY_PROPOSAL_PAGE_SIZE = 500;
const MEMORY_PROPOSAL_LIST_LIMIT = 5_000;

function memoryPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function requireMemoryProposalPersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformPersistenceService {
  if (!persistence) {
    throw new MemoryError("PostgreSQL persistence is required for memory proposals", 503);
  }
  return persistence;
}

function requireDedicatedMemoryPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["memory"]> {
  if (!persistence.memory) {
    throw new MemoryError("PostgreSQL memory persistence is required", 503);
  }
  return persistence.memory;
}

export async function ensureProposalDir(_appRoot: string, _storage: PlatformStorageOptions = {}): Promise<void> {
  return undefined;
}

export async function listMemoryProposalRecords(
  _appRoot: string,
  limit = 20,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemoryProposalRecord[]> {
  const persistenceService = requireMemoryProposalPersistence(persistence);
  try {
    return listPagedMemoryProposalRecords(
      persistenceService,
      storage,
      Math.max(1, Math.min(MEMORY_PROPOSAL_LIST_LIMIT, limit)),
      tenant
    );
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List memory proposals");
    throw error;
  }
}

export async function listMemoryProposalRecordPage(
  _appRoot: string,
  options: PlatformTenantScope & {
    limit?: number;
    cursor?: PlatformMemoryProposalCursor;
  } = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): Promise<PlatformMemoryProposalsResponse> {
  const persistenceService = requireMemoryProposalPersistence(persistence);
  try {
    const limit = Math.max(1, Math.min(MEMORY_PROPOSAL_PAGE_SIZE, options.limit ?? 20));
    const page = await requireDedicatedMemoryPersistence(persistenceService)
      .listProposalsPage(memoryPersistenceNamespace(storage), {
        ...options,
        limit,
        ...(options.cursor ? { cursor: options.cursor } : {})
      });
    return pageEnvelope(page.proposals, limit, page.nextCursor);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List memory proposal page");
    throw error;
  }
}

export async function listAllMemoryProposalRecords(
  _appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemoryProposalRecord[]> {
  const persistenceService = requireMemoryProposalPersistence(persistence);
  try {
    const proposals = await listPagedMemoryProposalRecords(
      persistenceService,
      storage,
      MEMORY_PROPOSAL_LIST_LIMIT + 1,
      tenant
    );
    if (proposals.length > MEMORY_PROPOSAL_LIST_LIMIT) {
      throw new MemoryError(
        `memory proposal full scan exceeds the ${MEMORY_PROPOSAL_LIST_LIMIT}-record safety limit; use the paginated proposal API`,
        413
      );
    }
    return proposals;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List all memory proposals");
    throw error;
  }
}

async function listPagedMemoryProposalRecords(
  persistenceService: PlatformPersistenceService,
  storage: PlatformStorageOptions,
  maxRecords?: number,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemoryProposalRecord[]> {
  const memory = requireDedicatedMemoryPersistence(persistenceService);
  const proposals: PlatformMemoryProposalRecord[] = [];
  let cursor: PlatformMemoryProposalCursor | undefined;
  const seenCursors = new Set<string>();
  do {
    const remaining = typeof maxRecords === "number"
      ? Math.max(0, maxRecords - proposals.length)
      : MEMORY_PROPOSAL_PAGE_SIZE;
    if (remaining === 0) break;
    const page = await memory.listProposalsPage(memoryPersistenceNamespace(storage), {
      limit: Math.min(MEMORY_PROPOSAL_PAGE_SIZE, remaining),
      ...tenant,
      ...(cursor ? { cursor } : {})
    });
    proposals.push(...page.proposals);
    const nextCursor = page.nextCursor;
    if (!nextCursor) break;
    const cursorKey = memoryProposalCursorKey(nextCursor);
    if (seenCursors.has(cursorKey)) {
      throw new Error("memory proposal pagination cursor did not advance");
    }
    seenCursors.add(cursorKey);
    cursor = nextCursor;
  } while (cursor);
  return proposals;
}

function memoryProposalCursorKey(cursor: PlatformMemoryProposalCursor): string {
  return `${cursor.createdAt}\u0000${cursor.proposalId}`;
}

export async function readMemoryProposal(
  _appRoot: string,
  proposalId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemoryProposalRecord> {
  if (!/^[a-f0-9-]{36}$/i.test(proposalId)) {
    throw new MemoryError("invalid memory proposal id", 400);
  }
  const persistenceService = requireMemoryProposalPersistence(persistence);
  try {
    const proposal = await requireDedicatedMemoryPersistence(persistenceService)
      .getProposal(memoryPersistenceNamespace(storage), proposalId, tenant);
    if (!proposal) {
      throw new MemoryError("memory proposal not found", 404);
    }
    return proposal;
  } catch (error) {
    if (error instanceof MemoryError) throw error;
    rethrowConfiguredPersistenceError(persistenceService, error, "Read memory proposal");
    throw error;
  }
}

export async function persistMemoryProposal(
  _appRoot: string,
  proposal: PlatformMemoryProposalRecord,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  eventType = "memory.proposal.saved",
  tenant: PlatformTenantScope = {}
): Promise<AgentAuditResult> {
  const persistenceService = requireMemoryProposalPersistence(persistence);
  try {
    await persistenceService.writeBatch(memoryProposalWriteOperations(proposal, storage, eventType, tenant));
    return memoryProposalAuditResult(proposal, storage);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist memory proposal");
    throw error;
  }
}

export function memoryProposalWriteOperations(
  proposal: PlatformMemoryProposalRecord,
  storage: PlatformStorageOptions = {},
  eventType = "memory.proposal.saved",
  tenant: PlatformTenantScope = {}
): PlatformPersistenceWriteOperation[] {
  const namespace = memoryPersistenceNamespace(storage);
  return [
    {
      kind: "memory-proposal.upsert",
      namespace,
      ...tenant,
      proposal
    },
    {
      kind: "event.append",
      event: {
        namespace,
        area: MEMORY_AREA,
        ...tenant,
        eventType,
        recordId: proposal.proposalId,
        payload: {
          proposalId: proposal.proposalId,
          status: proposal.status,
          scope: proposal.proposedEntry.scope,
          title: proposal.proposedEntry.title,
          updatedAt: proposal.updatedAt
        }
      }
    }
  ];
}

export function memoryProposalAuditResult(
  proposal: PlatformMemoryProposalRecord,
  storage: PlatformStorageOptions = {}
): AgentAuditResult {
  const namespace = memoryPersistenceNamespace(storage);
  return {
    written: true,
    path: `platform://${namespace}/${MEMORY_AREA}/${MEMORY_PROPOSAL_RECORD_TYPE}/${proposal.proposalId}`
  };
}
