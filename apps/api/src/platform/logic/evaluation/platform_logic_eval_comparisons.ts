import type {
  LogicEvalRunComparisonRecord,
  LogicEvalRunRecord
} from "#shared/logic";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { platformTenantScope, type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import {
  buildLogicEvalRunComparison,
  logicEvalComparisonId
} from "./platform_logic_eval_comparison_model.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";

const LOGIC_AREA = "logic";
const LOGIC_EVAL_COMPARISON_RECORD_TYPE = "logic-eval-comparison";

class LogicEvalComparisonStoreError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function logicPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function logicPersistenceRecordPath(storage: PlatformStorageOptions, comparisonId: string): string {
  return `postgres://${logicPersistenceNamespace(storage)}/${LOGIC_AREA}/${LOGIC_EVAL_COMPARISON_RECORD_TYPE}/${comparisonId}`;
}

function requireLogicEvalComparisonPersistence(
  persistence?: PlatformPersistenceService
): PlatformPersistenceService {
  if (!persistence) {
    throw new LogicEvalComparisonStoreError("PostgreSQL persistence is required for Logic eval comparison storage", 503);
  }
  return persistence;
}

function requireDedicatedLogicEvalComparisonPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["logicDrafts"]> {
  if (!persistence.logicDrafts) {
    throw new LogicEvalComparisonStoreError("PostgreSQL Logic eval comparison persistence is required", 503);
  }
  return persistence.logicDrafts;
}

export async function persistLogicEvalRunComparison(
  _appRoot: string,
  comparison: LogicEvalRunComparisonRecord,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<{ written: true; path: string }> {
  const persistenceService = requireLogicEvalComparisonPersistence(persistence);
  try {
    const namespace = logicPersistenceNamespace(storage);
    const tenant = platformTenantScope(tenantScope);
    await persistenceService.writeBatch([
      {
        kind: "logic-eval-comparison.upsert",
        namespace,
        ...tenant,
        comparison
      },
      {
        kind: "event.append",
        event: {
          namespace,
          ...tenant,
          area: LOGIC_AREA,
          eventType: "logic.eval.comparison.created",
          recordId: comparison.comparisonId,
          payload: {
            comparisonId: comparison.comparisonId,
            baselineEvalRunId: comparison.baselineEvalRunId,
            candidateEvalRunId: comparison.candidateEvalRunId,
            suiteId: comparison.suiteId,
            functionId: comparison.functionId,
            generatedAt: comparison.generatedAt,
            passRateDelta: comparison.summary.passRateDelta,
            recoveredCases: comparison.summary.recoveredCases,
            regressedCases: comparison.summary.regressedCases,
            newFailedCases: comparison.summary.newFailedCases
          }
        }
      }
    ]);
    return { written: true, path: logicPersistenceRecordPath(storage, comparison.comparisonId) };
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist Logic eval comparison");
    throw error;
  }
}

export async function getPersistedLogicEvalRunComparison(
  _appRoot: string,
  comparisonId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<LogicEvalRunComparisonRecord | null> {
  const persistenceService = requireLogicEvalComparisonPersistence(persistence);
  try {
    const logicComparisons = requireDedicatedLogicEvalComparisonPersistence(persistenceService);
    return await logicComparisons.getEvalComparison(
      logicPersistenceNamespace(storage),
      comparisonId,
      platformTenantScope(tenantScope)
    );
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read Logic eval comparison");
    throw error;
  }
}

export async function listPersistedLogicEvalRunComparisons(
  _appRoot: string,
  limit = 20,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<LogicEvalRunComparisonRecord[]> {
  const max = Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 500) : 20;
  const rows: LogicEvalRunComparisonRecord[] = [];
  const seen = new Set<string>();
  const persistenceService = requireLogicEvalComparisonPersistence(persistence);

  try {
    const logicComparisons = requireDedicatedLogicEvalComparisonPersistence(persistenceService);
    for (const comparison of await logicComparisons.listEvalComparisons(
      logicPersistenceNamespace(storage),
      max * 2,
      platformTenantScope(tenantScope)
    )) {
      if (!seen.has(comparison.comparisonId)) {
        seen.add(comparison.comparisonId);
        rows.push(comparison);
      }
    }
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List Logic eval comparisons");
    throw error;
  } 

  return rows
    .sort((a, b) => b.generatedAt.localeCompare(a.generatedAt))
    .slice(0, max);
}

export async function compareAndPersistLogicEvalRuns(
  appRoot: string,
  baseline: LogicEvalRunRecord,
  candidate: LogicEvalRunRecord,
  storage: PlatformStorageOptions,
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<LogicEvalRunComparisonRecord> {
  if (baseline.evalRunId === candidate.evalRunId) {
    throw new LogicServiceError("logic eval comparison requires two different eval runs", 409);
  }
  if (baseline.suiteId !== candidate.suiteId || baseline.functionId !== candidate.functionId) {
    throw new LogicServiceError("logic eval comparison requires runs from the same suite and function", 409);
  }
  const comparisonId = logicEvalComparisonId(baseline.evalRunId, candidate.evalRunId);
  const tenant = platformTenantScope(tenantScope);
  const existing = await getPersistedLogicEvalRunComparison(
    appRoot,
    comparisonId,
    storage,
    persistence,
    tenant
  );
  if (existing) return existing;
  const comparison = buildLogicEvalRunComparison(comparisonId, baseline, candidate);
  await persistLogicEvalRunComparison(appRoot, comparison, storage, persistence, tenant);
  return comparison;
}
