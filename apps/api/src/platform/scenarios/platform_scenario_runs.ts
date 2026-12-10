import type { AgentAuditResult } from "#shared";
import type { AiScenarioRunRecord } from "#shared/ai";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import {
  projectContextMatches,
  type PlatformProjectContextFilters
} from "../projects/access/project_context_filtering.js";
import { platformTenantScope, type PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

const AI_AREA = "ai";
const SCENARIO_RUN_RECORD_TYPE = "scenario-run";

export class PlatformScenarioRunStoreError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function scenarioPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function scenarioPersistenceRecordPath(storage: PlatformStorageOptions, runId: string): string {
  return `postgres://${scenarioPersistenceNamespace(storage)}/${AI_AREA}/${SCENARIO_RUN_RECORD_TYPE}/${runId}`;
}

function requireScenarioRunPersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformPersistenceService {
  if (!persistence) {
    throw new PlatformScenarioRunStoreError("PostgreSQL persistence is required for platform scenario runs", 503);
  }
  return persistence;
}

function requireDedicatedScenarioRunPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["scenarioRuns"]> {
  if (!persistence.scenarioRuns) {
    throw new PlatformScenarioRunStoreError("PostgreSQL scenario run persistence is required", 503);
  }
  return persistence.scenarioRuns;
}

export async function persistPlatformScenarioRun(
  _appRoot: string,
  run: AiScenarioRunRecord,
  persist: boolean,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): Promise<AgentAuditResult> {
  if (!persist) {
    return { written: false };
  }
  const persistenceService = requireScenarioRunPersistence(persistence);
  try {
    const namespace = scenarioPersistenceNamespace(storage);
    const tenant = platformTenantScope(run);
    await persistenceService.writeBatch([
      {
        kind: "scenario-run.upsert",
        namespace,
        ...tenant,
        run
      },
      {
        kind: "event.append",
        event: {
          namespace,
          area: AI_AREA,
          ...tenant,
          eventType: "ai.scenario_run.completed",
          recordId: run.runId,
          payload: {
            runId: run.runId,
            scenarioId: run.scenarioId,
            status: run.status,
            riskLevel: run.riskLevel,
            createdAt: run.createdAt,
            completedAt: run.completedAt,
            targetKind: run.executionTarget?.kind,
            stepCount: run.steps.length
          }
        }
      }
    ]);
    return { written: true, path: scenarioPersistenceRecordPath(storage, run.runId) };
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist platform scenario run");
    throw error;
  }
}

export async function getPlatformScenarioRun(
  _appRoot: string,
  runId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: PlatformProjectContextFilters & PlatformTenantScope = {}
): Promise<AiScenarioRunRecord | null> {
  const persistenceService = requireScenarioRunPersistence(persistence);
  const tenant = platformTenantScope(filters);
  try {
    const run = await requireDedicatedScenarioRunPersistence(persistenceService)
      .getRun(scenarioPersistenceNamespace(storage), runId, tenant);
    return run && projectContextMatches(run, filters) ? run : null;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read platform scenario run");
    throw error;
  }
}

export async function listPlatformScenarioRuns(
  _appRoot: string,
  limit = 20,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: PlatformProjectContextFilters & PlatformTenantScope = {}
): Promise<AiScenarioRunRecord[]> {
  const max = Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 500) : 20;
  const rows: AiScenarioRunRecord[] = [];
  const seen = new Set<string>();

  const persistenceService = requireScenarioRunPersistence(persistence);
  const tenant = platformTenantScope(filters);
  try {
    const runs = await requireDedicatedScenarioRunPersistence(persistenceService)
      .listRuns(scenarioPersistenceNamespace(storage), max * 2, { ...filters, ...tenant });
    for (const run of runs) {
      if (!seen.has(run.runId) && projectContextMatches(run, filters)) {
        seen.add(run.runId);
        rows.push(run);
      }
    }
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List platform scenario runs");
    throw error;
  }

  return rows
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, max);
}
