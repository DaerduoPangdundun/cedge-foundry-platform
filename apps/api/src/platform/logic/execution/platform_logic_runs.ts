import type { LogicFunctionRunRecord } from "#shared/logic";
import {
  platformDatasetKernelDatasetRefFromLogicRunHistory,
  type PlatformDatasetKernelActiveView,
  type PlatformExecutionHistoryDatasetKernelReadDiagnostic,
  platformDatasetKernelWriteProjectionFromLogicRun
} from "#shared/platform-dataset-kernel";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../../core/persistence/platform_persistence_service.js";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead,
  type PlatformDatasetKernelReadPlanResult
} from "../../../core/persistence/platform_dataset_kernel_read_planner.js";
import {
  commitPlatformDatasetKernelProjectionWriteBatch
} from "../../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import {
  planPlatformDatasetKernelProjectionWriteBatch
} from "../../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../tenancy/platform_tenant_scope.js";
import type {
  PlatformLogicDraftPersistence,
  PlatformLogicRunHistorySummary
} from "../drafts/platform_logic_draft_persistence.js";
import { withPlatformLogicHistoryWriteLock } from "../support/platform_logic_history_write_lock.js";
import {
  logicHistoryRecordVisibleToActor,
  type LogicHistoryIdentityFilters
} from "../access/platform_logic_execution_scope.js";

const LOGIC_AREA = "logic";
const LOGIC_RUN_RECORD_TYPE = "logic-run";

export interface LogicRunListFilters extends PlatformTenantScope, LogicHistoryIdentityFilters {
  projectId?: string;
  resourceId?: string;
  functionId?: string;
}

export interface LogicRunHistoryKernelRead {
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead: PlatformExecutionHistoryDatasetKernelReadDiagnostic;
}

class LogicRunStoreError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function logicPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function logicPersistenceRecordPath(storage: PlatformStorageOptions, runId: string): string {
  return `postgres://${logicPersistenceNamespace(storage)}/${LOGIC_AREA}/${LOGIC_RUN_RECORD_TYPE}/${runId}`;
}

function requireLogicRunPersistence(
  persistence?: PlatformPersistenceService
): PlatformPersistenceService {
  if (!persistence) {
    throw new LogicRunStoreError("PostgreSQL persistence is required for Logic run storage", 503);
  }
  return persistence;
}

function requireDedicatedLogicRunPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["logicDrafts"]> {
  if (!persistence.logicDrafts) {
    throw new LogicRunStoreError("PostgreSQL Logic run persistence is required", 503);
  }
  return persistence.logicDrafts;
}

export async function persistLogicRun(
  _appRoot: string,
  run: LogicFunctionRunRecord,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<{ written: true; path: string }> {
  const persistenceService = requireLogicRunPersistence(persistence);
  try {
    const namespace = logicPersistenceNamespace(storage);
    const tenant = platformTenantScope(tenantScope);
    return await withPlatformLogicHistoryWriteLock(
      persistenceService,
      {
        namespace,
        tenant,
        projectId: run.projectId,
        resourceId: run.resourceId
      },
      async () => {
        const activeViewSummary = await logicHistoryActiveViewSummaryAfterRunUpsert(
          persistenceService,
          namespace,
          run,
          tenant
        );
        const writeProjection = platformDatasetKernelWriteProjectionFromLogicRun(run, {
          generatedAt: run.completedAt ?? run.startedAt,
          rowCount: activeViewSummary.rowCount,
          contentDigest: activeViewSummary.contentDigest
        });
        const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(
          persistenceService,
          logicRunRecordWriteOperations(run, namespace, tenant),
          writeProjection,
          {
            namespace,
            ...tenant
          }
        );
        if (!projectionLedger.activeView) {
          throw new LogicRunStoreError("DatasetKernel Logic run history did not publish an active view", 500);
        }
        return { written: true, path: logicPersistenceRecordPath(storage, run.runId) };
      }
    );
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist Logic run");
    throw error;
  }
}

export function logicRunRecordWriteOperations(
  run: LogicFunctionRunRecord,
  namespace: string,
  tenant: PlatformTenantScope
): PlatformPersistenceWriteOperation[] {
  return [
    {
      kind: "logic-run.upsert",
      namespace,
      run,
      ...tenant
    },
    {
      kind: "event.append",
      event: {
        namespace,
        ...tenant,
        area: LOGIC_AREA,
        eventType: "logic.run.completed",
        recordId: run.runId,
        payload: {
          runId: run.runId,
          functionId: run.functionId,
          projectId: run.projectId,
          resourceId: run.resourceId,
          status: run.status,
          mode: run.mode,
          startedAt: run.startedAt,
          completedAt: run.completedAt,
          blockCount: run.blocks.length,
          problemCount: run.problems.length,
          proposalRequired: run.proposalRequired,
          toolCalls: run.audit.toolCalls,
          actionProposals: run.audit.actionProposals,
          llmBlocks: run.audit.llmBlocks
        }
      }
    }
  ];
}

export function logicRunAtomicWriteOperations(
  run: LogicFunctionRunRecord,
  namespace: string,
  tenant: PlatformTenantScope,
  summary: PlatformLogicRunHistorySummary
): PlatformPersistenceWriteOperation[] {
  const projection = platformDatasetKernelWriteProjectionFromLogicRun(run, {
    generatedAt: run.completedAt ?? run.startedAt,
    rowCount: summary.rowCount,
    contentDigest: summary.contentDigest
  });
  return [
    ...logicRunRecordWriteOperations(run, namespace, tenant),
    ...planPlatformDatasetKernelProjectionWriteBatch([], projection, {
      namespace,
      ...tenant
    })
  ];
}

async function logicHistoryActiveViewSummaryAfterRunUpsert(
  persistence: PlatformPersistenceService,
  namespace: string,
  run: LogicFunctionRunRecord,
  tenant: PlatformTenantScope
): Promise<{ rowCount: number; contentDigest: string }> {
  const logicRuns = requireDedicatedLogicRunPersistence(persistence);
  const filters = { projectId: run.projectId, resourceId: run.resourceId, ...tenant };
  return await logicRunHistorySummaryWithCurrentRun(logicRuns, namespace, filters, run);
}

async function logicRunHistorySummaryWithCurrentRun(
  logicRuns: PlatformLogicDraftPersistence,
  namespace: string,
  filters: LogicRunListFilters,
  run: LogicFunctionRunRecord
): Promise<PlatformLogicRunHistorySummary> {
  return await logicRuns.summarizeRunHistory(namespace, filters, { run });
}

export async function listPersistedLogicRuns(
  _appRoot: string,
  limit = 20,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: LogicRunListFilters = {}
): Promise<LogicFunctionRunRecord[]> {
  const max = Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 500) : 20;
  const rows: LogicFunctionRunRecord[] = [];
  const seen = new Set<string>();
  const persistenceService = requireLogicRunPersistence(persistence);

  try {
    const logicRuns = requireDedicatedLogicRunPersistence(persistenceService);
    for (const run of await logicRuns.listRuns(logicPersistenceNamespace(storage), max * 2, filters)) {
      if (!seen.has(run.runId) && logicRunMatchesFilters(run, filters)) {
        seen.add(run.runId);
        rows.push(run);
      }
    }
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List Logic runs");
    throw error;
  } 

  return rows
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, max);
}

export async function getPersistedLogicRunHistoryActiveView(
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: LogicRunListFilters = {}
): Promise<PlatformDatasetKernelActiveView | undefined> {
  return (await getPersistedLogicRunHistoryKernelRead(storage, persistence, filters))?.activeView;
}

export async function getPersistedLogicRunHistoryKernelRead(
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: LogicRunListFilters = {}
): Promise<LogicRunHistoryKernelRead | undefined> {
  // DatasetKernel projections aggregate the project. Do not attach them to an
  // actor-filtered history response where they could disclose hidden activity.
  if (filters.actorId) return undefined;
  if (!persistence) return undefined;
  const tenant = platformTenantScope(filters);
  const dataset = platformDatasetKernelDatasetRefFromLogicRunHistory({
    projectId: filters.projectId,
    resourceId: filters.resourceId
  });
  const readPlan = planPlatformDatasetKernelGovernedActiveViewRead(dataset, {
    namespace: logicPersistenceNamespace(storage),
    limit: 1,
    ...tenant
  }, { proofMode: "projection_head" });
  const readResult = await executePlatformDatasetKernelReadPlan(persistence, readPlan);
  return {
    ...(readResult.read.status === "ready" ? { activeView: readResult.read.activeView } : {}),
    kernelRead: executionHistoryDatasetKernelReadDiagnostic(readResult)
  };
}

function executionHistoryDatasetKernelReadDiagnostic(
  result: PlatformDatasetKernelReadPlanResult
): PlatformExecutionHistoryDatasetKernelReadDiagnostic {
  return {
    kind: "execution_history_dataset_kernel_read_diagnostic",
    datasetId: result.plan.dataset.datasetId,
    planId: result.plan.planId,
    status: result.read.status,
    recommendedAction: result.recommendedAction,
    ...(result.failedProofStep ? { failedProofStep: result.failedProofStep } : {}),
    ...(result.read.activeView?.transactionId ? { activeViewTransactionId: result.read.activeView.transactionId } : {}),
    ...(result.read.ledgerTransactionId ? { ledgerTransactionId: result.read.ledgerTransactionId } : {})
  };
}

function logicRunMatchesFilters(run: LogicFunctionRunRecord, filters: LogicRunListFilters): boolean {
  if (filters.projectId && run.projectId !== filters.projectId) return false;
  if (filters.resourceId && run.resourceId !== filters.resourceId) return false;
  if (filters.functionId && run.functionId !== filters.functionId) return false;
  return logicHistoryRecordVisibleToActor(run, filters);
}

export async function getPersistedLogicRun(
  _appRoot: string,
  runId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<LogicFunctionRunRecord | null> {
  const persistenceService = requireLogicRunPersistence(persistence);
  try {
    const logicRuns = requireDedicatedLogicRunPersistence(persistenceService);
    return await logicRuns.getRun(logicPersistenceNamespace(storage), runId, platformTenantScope(tenantScope));
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read Logic run");
    throw error;
  }
}
