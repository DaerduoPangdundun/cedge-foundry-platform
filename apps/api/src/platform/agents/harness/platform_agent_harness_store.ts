import { randomUUID } from "node:crypto";
import type {
  PlatformAgentHarnessRunRecord,
  PlatformAgentHarnessSuiteRecord,
  PlatformAgentHarnessSuiteScheduleRecord,
  PlatformAgentHarnessSuiteUpsertRequest,
  PlatformAgentJobRecord
} from "#shared/agents";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { projectContextMatches } from "../../projects/access/project_context_filtering.js";
import { requireAgentTenantScope as platformTenantScope } from "../access/platform_agent_tenant_scope.js";
import type { PlatformAgentProjectResourceFilters } from "../platform_agent_contract.js";
import type { PlatformAgentPersistence } from "../support/platform_agent_persistence.js";
import {
  PlatformAgentError,
  boundedLimit,
  nowIso,
  stringValue
} from "../models/platform_agent_model.js";

export interface PlatformAgentHarnessStore {
  saveHarnessRun(run: PlatformAgentHarnessRunRecord): Promise<PlatformAgentHarnessRunRecord>;
  loadHarnessRunRecord(
    harnessRunId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentHarnessRunRecord | null>;
  listHarnessRunRecords(
    agentId: string,
    limit: number,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentHarnessRunRecord[]>;
  saveHarnessSuite(suite: PlatformAgentHarnessSuiteRecord): Promise<PlatformAgentHarnessSuiteRecord>;
  loadHarnessSuiteRecord(
    suiteId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentHarnessSuiteRecord | null>;
  listHarnessSuiteRecords(
    agentId: string,
    limit: number,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentHarnessSuiteRecord[]>;
  claimDueHarnessSuiteRecords(
    limit: number,
    now: string,
    workerId: string,
    leaseMs: number,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentHarnessSuiteRecord[]>;
  normalizeHarnessCases(
    cases: PlatformAgentHarnessSuiteUpsertRequest["cases"]
  ): PlatformAgentHarnessSuiteUpsertRequest["cases"];
  normalizeHarnessSuiteSchedule(
    request: PlatformAgentHarnessSuiteUpsertRequest,
    existing: PlatformAgentHarnessSuiteRecord | null,
    actor: string,
    updatedAt: string
  ): PlatformAgentHarnessSuiteScheduleRecord | undefined;
  validIsoDate(value: unknown): string | undefined;
  nextScheduleRunAt(schedule: PlatformAgentHarnessSuiteScheduleRecord, queuedAt: string): string;
  recordScheduledJobResult(
    job: PlatformAgentJobRecord,
    completedAt: string,
    harnessRun?: PlatformAgentHarnessRunRecord
  ): Promise<void>;
}

export interface PlatformAgentHarnessStoreOptions {
  namespace: string;
  persistence?: PlatformPersistenceService;
}

function harnessStoreKey(id: string, tenantScope: { organizationId?: string; spaceId?: string }): string {
  const tenant = platformTenantScope(tenantScope);
  return `${tenant.organizationId}\0${tenant.spaceId}\0${id}`;
}

function harnessTenantMatches(
  record: { organizationId?: string; spaceId?: string },
  filters: PlatformAgentProjectResourceFilters
): boolean {
  const recordTenant = platformTenantScope(record);
  const filterTenant = platformTenantScope(filters);
  return recordTenant.organizationId === filterTenant.organizationId
    && recordTenant.spaceId === filterTenant.spaceId;
}

export function createPlatformAgentHarnessStore(options: PlatformAgentHarnessStoreOptions): PlatformAgentHarnessStore {
  const fallbackHarnessRuns = new Map<string, PlatformAgentHarnessRunRecord>();
  const fallbackHarnessSuites = new Map<string, PlatformAgentHarnessSuiteRecord>();

  function dedicatedPersistence(): PlatformAgentPersistence {
    if (!options.persistence?.agents) {
      throw new PlatformAgentError("PostgreSQL dedicated Agent persistence is required", 503);
    }
    return options.persistence.agents;
  }

  function projectFilters(filters: PlatformAgentProjectResourceFilters = {}): PlatformAgentProjectResourceFilters {
    return {
      ...platformTenantScope(filters),
      ...(stringValue(filters.projectId, "") ? { projectId: stringValue(filters.projectId, "") } : {}),
      ...(stringValue(filters.resourceId, "") ? { resourceId: stringValue(filters.resourceId, "") } : {}),
      ...(stringValue(filters.resourceType, "") ? { resourceType: stringValue(filters.resourceType, "") } : {})
    };
  }

  async function saveHarnessRun(run: PlatformAgentHarnessRunRecord): Promise<PlatformAgentHarnessRunRecord> {
    const tenant = platformTenantScope(run);
    if (options.persistence) {
      await options.persistence.writeBatch([
        {
          kind: "agent-harness-run.upsert",
          namespace: options.namespace,
          ...tenant,
          run,
          updatedAt: run.generatedAt
        },
        {
          kind: "event.append",
          event: {
            namespace: options.namespace,
            ...tenant,
            area: "agents",
            eventType: "agents.agent.harness.completed",
            recordId: run.agentId,
            payload: {
              agentId: run.agentId,
              projectId: run.projectId,
              resourceId: run.resourceId,
              resourceType: run.resourceType,
              actor: run.actor,
              generatedAt: run.generatedAt,
              cases: run.total,
              passed: run.passed,
              failed: run.failed
            }
          }
        }
      ]);
    } else {
      fallbackHarnessRuns.set(harnessStoreKey(run.harnessRunId, tenant), run);
    }
    return run;
  }

  async function loadHarnessRunRecord(
    harnessRunId: string,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentHarnessRunRecord | null> {
    if (options.persistence) {
      return await dedicatedPersistence().getAgentHarnessRun(options.namespace, harnessRunId, projectFilters(filters));
    }
    const run = fallbackHarnessRuns.get(harnessStoreKey(harnessRunId, platformTenantScope(filters))) ?? null;
    return run && projectContextMatches(run, filters) ? run : null;
  }

  async function listHarnessRunRecords(
    agentId: string,
    limit: number,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentHarnessRunRecord[]> {
    const cappedLimit = boundedLimit(limit);
    const scopedFilters = projectFilters(filters);
    const records = options.persistence
      ? await dedicatedPersistence().listAgentHarnessRuns(
          options.namespace,
          agentId,
          Math.min(cappedLimit * 3, 300),
          scopedFilters
        )
      : Array.from(fallbackHarnessRuns.values());
    return records
      .filter((run) => run.agentId === agentId)
      .filter((run) => harnessTenantMatches(run, scopedFilters))
      .filter((run) => projectContextMatches(run, scopedFilters))
      .sort((left, right) => right.generatedAt.localeCompare(left.generatedAt))
      .slice(0, cappedLimit);
  }

  async function saveHarnessSuite(suite: PlatformAgentHarnessSuiteRecord): Promise<PlatformAgentHarnessSuiteRecord> {
    const tenant = platformTenantScope(suite);
    if (options.persistence) {
      await options.persistence.writeBatch([{
        kind: "agent-harness-suite.upsert",
        namespace: options.namespace,
        ...tenant,
        suite,
        updatedAt: suite.updatedAt
      }]);
    } else {
      fallbackHarnessSuites.set(harnessStoreKey(suite.suiteId, tenant), suite);
    }
    return suite;
  }

  async function loadHarnessSuiteRecord(
    suiteId: string,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentHarnessSuiteRecord | null> {
    if (options.persistence) {
      return await dedicatedPersistence().getAgentHarnessSuite(options.namespace, suiteId, projectFilters(filters));
    }
    const suite = fallbackHarnessSuites.get(harnessStoreKey(suiteId, platformTenantScope(filters))) ?? null;
    return suite && projectContextMatches(suite, filters) ? suite : null;
  }

  async function listHarnessSuiteRecords(
    agentId: string,
    limit: number,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentHarnessSuiteRecord[]> {
    const cappedLimit = boundedLimit(limit);
    const scopedFilters = projectFilters(filters);
    const records = options.persistence
      ? await dedicatedPersistence().listAgentHarnessSuites(
          options.namespace,
          agentId,
          Math.min(cappedLimit * 3, 300),
          scopedFilters
        )
      : Array.from(fallbackHarnessSuites.values());
    return records
      .filter((suite) => suite.agentId === agentId)
      .filter((suite) => harnessTenantMatches(suite, scopedFilters))
      .filter((suite) => suite.status !== "archived")
      .filter((suite) => harnessTenantMatches(suite, scopedFilters))
      .filter((suite) => projectContextMatches(suite, scopedFilters))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.suiteId.localeCompare(left.suiteId))
      .slice(0, cappedLimit);
  }

  async function claimDueHarnessSuiteRecords(
    limit: number,
    now: string,
    workerId: string,
    leaseMs: number,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentHarnessSuiteRecord[]> {
    const cappedLimit = boundedLimit(limit);
    const claimedAt = validIsoDate(now) ?? nowIso();
    const leaseUntil = new Date(Date.parse(claimedAt) + Math.max(1000, leaseMs)).toISOString();
    const leaseToken = randomUUID();
    const scopedFilters = projectFilters(filters);
    if (options.persistence) {
      return await dedicatedPersistence().claimDueAgentHarnessSuites(
        options.namespace,
        {
          now: claimedAt,
          workerId,
          leaseMs,
          limit: Math.min(cappedLimit * 3, 300),
          ...scopedFilters
        }
      );
    }
    return Array.from(fallbackHarnessSuites.values())
      .filter((suite) => harnessTenantMatches(suite, scopedFilters))
      .filter((suite) => suite.status !== "archived")
      .filter((suite) => suite.schedule?.enabled === true)
      .filter((suite) => (suite.schedule?.nextRunAt ?? "") <= claimedAt)
      .filter((suite) => !suite.schedule?.leaseUntil || suite.schedule.leaseUntil <= claimedAt)
      .filter((suite) => projectContextMatches(suite, scopedFilters))
      .sort((left, right) =>
        (left.schedule?.nextRunAt ?? "").localeCompare(right.schedule?.nextRunAt ?? "") ||
        left.suiteId.localeCompare(right.suiteId)
      )
      .slice(0, cappedLimit)
      .map((suite) => {
        if (!suite.schedule?.enabled) return suite;
        const claimed: PlatformAgentHarnessSuiteRecord = {
          ...suite,
          updatedAt: claimedAt,
          updatedBy: workerId,
          schedule: {
            ...suite.schedule,
            leaseUntil,
            leaseToken,
            leaseWorkerId: workerId,
            updatedAt: claimedAt,
            updatedBy: workerId
          }
        };
        fallbackHarnessSuites.set(harnessStoreKey(claimed.suiteId, claimed), claimed);
        return claimed;
      });
  }

  function normalizeHarnessCases(cases: PlatformAgentHarnessSuiteUpsertRequest["cases"]): PlatformAgentHarnessSuiteUpsertRequest["cases"] {
    const normalized = Array.isArray(cases)
      ? cases.filter((testCase) => stringValue(testCase.caseId, "") && stringValue(testCase.input, ""))
      : [];
    if (!normalized.length) {
      throw new PlatformAgentError("agent harness suite requires at least one case", 400);
    }
    if (normalized.length > 25) {
      throw new PlatformAgentError("agent harness suite supports at most 25 cases", 400);
    }
    return normalized.map((testCase) => ({
      caseId: stringValue(testCase.caseId, randomUUID()),
      ...(testCase.title ? { title: stringValue(testCase.title, "") } : {}),
      input: stringValue(testCase.input, "Run a platform agent harness case."),
      ...(testCase.variables ? { variables: testCase.variables } : {}),
      ...(testCase.runtimeBudget ? { runtimeBudget: testCase.runtimeBudget } : {}),
      ...(testCase.expect ? { expect: testCase.expect } : {})
    }));
  }

  function normalizeHarnessSuiteSchedule(
    request: PlatformAgentHarnessSuiteUpsertRequest,
    existing: PlatformAgentHarnessSuiteRecord | null,
    actor: string,
    updatedAt: string
  ): PlatformAgentHarnessSuiteScheduleRecord | undefined {
    if (!request.schedule) {
      return existing?.schedule;
    }
    if (request.schedule.enabled === false) {
      return undefined;
    }
    const intervalSeconds = Math.max(60, Math.min(30 * 24 * 60 * 60, Math.trunc(Number(
      request.schedule.intervalSeconds ?? existing?.schedule?.intervalSeconds ?? 24 * 60 * 60
    ))));
    const nextRunAt = validIsoDate(request.schedule.nextRunAt)
      ?? existing?.schedule?.nextRunAt
      ?? new Date(Date.now() + intervalSeconds * 1000).toISOString();
    const priority = Math.max(0, Math.min(100, Math.trunc(Number(
      request.schedule.priority ?? existing?.schedule?.priority ?? 50
    ))));
    const maxAttempts = Math.max(1, Math.min(5, Math.trunc(Number(
      request.schedule.maxAttempts ?? existing?.schedule?.maxAttempts ?? 1
    ))));
    return {
      enabled: request.schedule.enabled ?? existing?.schedule?.enabled ?? true,
      intervalSeconds,
      nextRunAt,
      actor: existing?.schedule?.actor ?? actor,
      priority,
      maxAttempts,
      ...(request.schedule.variables
        ? { variables: request.schedule.variables }
        : existing?.schedule?.variables
          ? { variables: existing.schedule.variables }
          : {}),
      ...(request.schedule.runtimeBudget
        ? { runtimeBudget: request.schedule.runtimeBudget }
        : existing?.schedule?.runtimeBudget
          ? { runtimeBudget: existing.schedule.runtimeBudget }
          : {}),
      updatedAt,
      updatedBy: actor,
      ...(existing?.schedule?.lastQueuedAt ? { lastQueuedAt: existing.schedule.lastQueuedAt } : {}),
      ...(existing?.schedule?.lastJobId ? { lastJobId: existing.schedule.lastJobId } : {})
    };
  }

  function validIsoDate(value: unknown): string | undefined {
    if (typeof value !== "string" || !value.trim()) return undefined;
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
  }

  function nextScheduleRunAt(schedule: PlatformAgentHarnessSuiteScheduleRecord, queuedAt: string): string {
    const threshold = Date.parse(queuedAt);
    let next = Date.parse(schedule.nextRunAt);
    const intervalMs = schedule.intervalSeconds * 1000;
    while (next <= threshold) {
      next += intervalMs;
    }
    return new Date(next).toISOString();
  }

  async function recordScheduledJobResult(
    job: PlatformAgentJobRecord,
    completedAt: string,
    harnessRun?: PlatformAgentHarnessRunRecord
  ): Promise<void> {
    if (job.trigger !== "scheduled" || !job.suiteId) {
      return;
    }
    const suite = await loadHarnessSuiteRecord(job.suiteId, {
      ...platformTenantScope(job),
      projectId: job.projectId,
      resourceId: job.resourceId,
      resourceType: job.resourceType
    });
    if (!suite?.schedule) {
      return;
    }
    await saveHarnessSuite({
      ...suite,
      updatedAt: completedAt,
      updatedBy: job.workerId ?? job.updatedBy,
      schedule: {
        ...suite.schedule,
        updatedAt: completedAt,
        updatedBy: job.workerId ?? job.updatedBy,
        lastResult: {
          jobId: job.jobId,
          jobStatus: job.status,
          completedAt,
          ...(job.harnessRunId ? { harnessRunId: job.harnessRunId } : {}),
          ...(harnessRun ? {
            harnessStatus: harnessRun.status,
            total: harnessRun.total,
            passed: harnessRun.passed,
            failed: harnessRun.failed
          } : {}),
          ...(job.error ? { error: job.error } : {})
        }
      }
    });
  }

  return {
    saveHarnessRun,
    loadHarnessRunRecord,
    listHarnessRunRecords,
    saveHarnessSuite,
    loadHarnessSuiteRecord,
    listHarnessSuiteRecords,
    claimDueHarnessSuiteRecords,
    normalizeHarnessCases,
    normalizeHarnessSuiteSchedule,
    validIsoDate,
    nextScheduleRunAt,
    recordScheduledJobResult
  };
}
