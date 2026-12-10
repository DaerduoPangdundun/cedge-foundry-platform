import type { LogicEvalRunRecord, LogicFunctionRunRecord } from "#shared/logic";
import {
  platformDatasetKernelWriteProjectionFromLogicEvalRun
} from "#shared/platform-dataset-kernel";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../../core/persistence/platform_persistence_service.js";
import {
  commitPlatformDatasetKernelProjectionWriteBatch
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
import { logicRunAtomicWriteOperations } from "../execution/platform_logic_runs.js";
import {
  logicHistoryRecordVisibleToActor,
  type LogicHistoryIdentityFilters
} from "../access/platform_logic_execution_scope.js";

const LOGIC_AREA = "logic";
const LOGIC_EVAL_RUN_RECORD_TYPE = "logic-eval-run";

export interface LogicEvalRunListFilters extends PlatformTenantScope, LogicHistoryIdentityFilters {
  projectId?: string;
  resourceId?: string;
  experimentId?: string;
}

class LogicEvalRunStoreError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function logicPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function logicPersistenceRecordPath(storage: PlatformStorageOptions, evalRunId: string): string {
  return `postgres://${logicPersistenceNamespace(storage)}/${LOGIC_AREA}/${LOGIC_EVAL_RUN_RECORD_TYPE}/${evalRunId}`;
}

function requireLogicEvalRunPersistence(
  persistence?: PlatformPersistenceService
): PlatformPersistenceService {
  if (!persistence) {
    throw new LogicEvalRunStoreError("PostgreSQL persistence is required for Logic eval run storage", 503);
  }
  return persistence;
}

function requireDedicatedLogicEvalRunPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["logicDrafts"]> {
  if (!persistence.logicDrafts) {
    throw new LogicEvalRunStoreError("PostgreSQL Logic eval run persistence is required", 503);
  }
  return persistence.logicDrafts;
}

export async function persistLogicEvalRun(
  _appRoot: string,
  evalRun: LogicEvalRunRecord,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<{ written: true; path: string }> {
  const persistenceService = requireLogicEvalRunPersistence(persistence);
  try {
    const namespace = logicPersistenceNamespace(storage);
    const tenant = platformTenantScope(tenantScope);
    return await withPlatformLogicHistoryWriteLock(
      persistenceService,
      {
        namespace,
        tenant,
        projectId: evalRun.projectId,
        resourceId: evalRun.resourceId
      },
      async () => {
        const activeViewSummary = await logicHistoryActiveViewSummaryAfterEvalRunUpsert(
          persistenceService,
          namespace,
          evalRun,
          tenant
        );
        const writeProjection = platformDatasetKernelWriteProjectionFromLogicEvalRun(evalRun, {
          generatedAt: evalRun.completedAt ?? evalRun.startedAt,
          rowCount: activeViewSummary.rowCount,
          contentDigest: activeViewSummary.contentDigest
        });
        const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(
          persistenceService,
          logicEvalRunRecordWriteOperations(evalRun, namespace, tenant),
          writeProjection,
          {
            namespace,
            ...tenant
          }
        );
        if (!projectionLedger.activeView) {
          throw new LogicEvalRunStoreError("DatasetKernel Logic eval run history did not publish an active view", 500);
        }
        return { written: true, path: logicPersistenceRecordPath(storage, evalRun.evalRunId) };
      }
    );
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist Logic eval run");
    throw error;
  }
}

export async function persistLogicEvalSuiteRun(
  _appRoot: string,
  functionRuns: LogicFunctionRunRecord[],
  evalRun: LogicEvalRunRecord,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<{ written: true; path: string }> {
  const persisted = await persistLogicEvalExperimentRuns(
    _appRoot,
    [{ functionRuns, evalRun }],
    storage,
    persistence,
    tenantScope
  );
  return { written: true, path: persisted.paths[0]! };
}

export async function persistLogicEvalExperimentRuns(
  _appRoot: string,
  results: Array<{ functionRuns: LogicFunctionRunRecord[]; evalRun: LogicEvalRunRecord }>,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<{ written: true; paths: string[] }> {
  if (!results.length) throw new LogicEvalRunStoreError("Logic eval experiment contains no runs", 400);
  const persistenceService = requireLogicEvalRunPersistence(persistence);
  try {
    const namespace = logicPersistenceNamespace(storage);
    const tenant = platformTenantScope(tenantScope);
    const evalRuns = results.map((result) => result.evalRun);
    const functionRuns = results.flatMap((result) => result.functionRuns);
    const latest = evalRuns[evalRuns.length - 1]!;
    if (evalRuns.some((run) => run.projectId !== latest.projectId || run.resourceId !== latest.resourceId)) {
      throw new LogicEvalRunStoreError("Logic eval experiment runs must share one Function resource", 409);
    }
    return await withPlatformLogicHistoryWriteLock(
      persistenceService,
      {
        namespace,
        tenant,
        projectId: latest.projectId,
        resourceId: latest.resourceId
      },
      async () => {
        const summary = await requireDedicatedLogicEvalRunPersistence(persistenceService).summarizeRunHistory(
          namespace,
          { projectId: latest.projectId, resourceId: latest.resourceId, ...tenant },
          { runs: functionRuns, evalRuns }
        );
        const evalProjection = platformDatasetKernelWriteProjectionFromLogicEvalRun(latest, {
          generatedAt: latest.completedAt ?? latest.startedAt,
          rowCount: summary.rowCount,
          contentDigest: summary.contentDigest
        });
        const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(
          persistenceService,
          [
            ...functionRuns.flatMap((run) => logicRunAtomicWriteOperations(run, namespace, tenant, summary)),
            ...evalRuns.flatMap((run) => logicEvalRunRecordWriteOperations(run, namespace, tenant))
          ],
          evalProjection,
          { namespace, ...tenant }
        );
        if (!projectionLedger.activeView) {
          throw new LogicEvalRunStoreError("DatasetKernel Logic eval experiment history did not publish an active view", 500);
        }
        return {
          written: true as const,
          paths: evalRuns.map((run) => logicPersistenceRecordPath(storage, run.evalRunId))
        };
      }
    );
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist Logic eval experiment runs");
    throw error;
  }
}

function logicEvalRunRecordWriteOperations(
  evalRun: LogicEvalRunRecord,
  namespace: string,
  tenant: PlatformTenantScope
): PlatformPersistenceWriteOperation[] {
  return [
    {
      kind: "logic-eval-run.upsert",
      namespace,
      evalRun,
      ...tenant
    },
    {
      kind: "event.append",
      event: {
        namespace,
        ...tenant,
        area: LOGIC_AREA,
        eventType: "logic.eval.completed",
        recordId: evalRun.evalRunId,
        payload: {
          evalRunId: evalRun.evalRunId,
          suiteId: evalRun.suiteId,
          functionId: evalRun.functionId,
          projectId: evalRun.projectId,
          resourceId: evalRun.resourceId,
          status: evalRun.status,
          mode: evalRun.mode,
          startedAt: evalRun.startedAt,
          completedAt: evalRun.completedAt,
          total: evalRun.summary.total,
          passed: evalRun.summary.passed,
          failed: evalRun.summary.failed,
          blocked: evalRun.summary.blocked,
          experimentId: evalRun.experiment?.experimentId,
          experimentName: evalRun.experiment?.name,
          experimentCombinationIndex: evalRun.experiment?.combinationIndex,
          experimentCombinationCount: evalRun.experiment?.combinationCount
        }
      }
    }
  ];
}

async function logicHistoryActiveViewSummaryAfterEvalRunUpsert(
  persistence: PlatformPersistenceService,
  namespace: string,
  evalRun: LogicEvalRunRecord,
  tenant: PlatformTenantScope
): Promise<{ rowCount: number; contentDigest: string }> {
  const logicEvalRuns = requireDedicatedLogicEvalRunPersistence(persistence);
  const filters = { projectId: evalRun.projectId, resourceId: evalRun.resourceId, ...tenant };
  return await logicRunHistorySummaryWithCurrentEvalRun(logicEvalRuns, namespace, filters, evalRun);
}

async function logicRunHistorySummaryWithCurrentEvalRun(
  logicEvalRuns: PlatformLogicDraftPersistence,
  namespace: string,
  filters: LogicEvalRunListFilters,
  evalRun: LogicEvalRunRecord
): Promise<PlatformLogicRunHistorySummary> {
  return await logicEvalRuns.summarizeRunHistory(namespace, filters, { evalRun });
}

export async function listPersistedLogicEvalRuns(
  _appRoot: string,
  limit = 20,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: LogicEvalRunListFilters = {}
): Promise<LogicEvalRunRecord[]> {
  const max = Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 500) : 20;
  const rows: LogicEvalRunRecord[] = [];
  const seen = new Set<string>();
  const persistenceService = requireLogicEvalRunPersistence(persistence);

  try {
    const logicEvalRuns = requireDedicatedLogicEvalRunPersistence(persistenceService);
    for (const evalRun of await logicEvalRuns.listEvalRuns(logicPersistenceNamespace(storage), max * 2, filters)) {
      if (!seen.has(evalRun.evalRunId) && logicEvalRunMatchesFilters(evalRun, filters)) {
        seen.add(evalRun.evalRunId);
        rows.push(evalRun);
      }
    }
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List Logic eval runs");
    throw error;
  } 

  return rows
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, max);
}

function logicEvalRunMatchesFilters(evalRun: LogicEvalRunRecord, filters: LogicEvalRunListFilters): boolean {
  if (filters.projectId && evalRun.projectId !== filters.projectId) return false;
  if (filters.resourceId && evalRun.resourceId !== filters.resourceId) return false;
  if (filters.experimentId && evalRun.experiment?.experimentId !== filters.experimentId) return false;
  return logicHistoryRecordVisibleToActor(evalRun, filters);
}

export async function getPersistedLogicEvalRun(
  _appRoot: string,
  evalRunId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<LogicEvalRunRecord | null> {
  const persistenceService = requireLogicEvalRunPersistence(persistence);
  try {
    const logicEvalRuns = requireDedicatedLogicEvalRunPersistence(persistenceService);
    return await logicEvalRuns.getEvalRun(logicPersistenceNamespace(storage), evalRunId, platformTenantScope(tenantScope));
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read Logic eval run");
    throw error;
  }
}
