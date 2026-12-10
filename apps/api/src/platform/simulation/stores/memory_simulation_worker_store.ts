import {
  applySimulationWorkerDecisionToJob,
  cancelSimulationWorkerJob,
  expireSimulationWorkerJob,
  leaseSimulationWorkerJob,
  releaseSimulationWorkerJobLease,
  type SimulationWorkerJobRecord,
  type SimulationWorkerJobStatus
} from "../workers/contracts/simulation_worker_job_lifecycle.js";
import type {
  SimulationProjectScope,
  SimulationWorkerFleetAlert,
  SimulationWorkerFleetAlertTransitionEvent,
  SimulationWorkerFleetObservation,
  SimulationWorkerRegistrationRecord
} from "#shared/simulation";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import type {
  SimulationWorkerJobClaimQuery,
  SimulationWorkerJobQuery,
  SimulationWorkerResultRecord,
  SimulationWorkerStores
} from "./simulation_worker_store.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export function createMemorySimulationWorkerStores(
  defaultScope: SimulationProjectScope = {}
): SimulationWorkerStores {
  const jobs = new Map<string, SimulationWorkerJobRecord>();
  const results = new Map<string, SimulationWorkerResultRecord>();
  const registrations = new Map<string, SimulationWorkerRegistrationRecord>();
  const resultKeyToId = new Map<string, string>();
  const telemetryObservations = new Map<string, SimulationWorkerFleetObservation[]>();
  const telemetryAlertEvents = new Map<string, SimulationWorkerFleetAlertTransitionEvent[]>();

  function storedJob(jobId: string, scope?: SimulationProjectScope): SimulationWorkerJobRecord {
    const job = jobs.get(scopedKey(jobId, defaultScope, scope));
    if (!job || !projectScopeMatches(job, scope)) {
      throw new SimulationServiceError("simulation worker job not found", 404);
    }
    return job;
  }

  function putJob(job: SimulationWorkerJobRecord, scope?: SimulationProjectScope): SimulationWorkerJobRecord {
    const saved = clone(job);
    jobs.set(scopedKey(saved.jobId, defaultScope, scope), saved);
    return clone(saved);
  }

  return {
    jobs: {
      async claimNextJob(query, request, scope) {
        if (request.maxConcurrency !== undefined) {
          const active = tenantValues(jobs, defaultScope, scope).filter((candidate) => (
            candidate.status === "leased"
            && candidate.leaseOwner === request.leaseOwner
            && Boolean(candidate.leaseExpiresAt && candidate.leaseExpiresAt > request.now)
          )).length;
          if (active >= request.maxConcurrency) return null;
        }
        const job = tenantValues(jobs, defaultScope, scope)
          .filter((candidate) => isClaimableJob(candidate)
            && projectScopeMatches(candidate, scope)
            && claimQueryMatches(candidate, query))
          .sort(compareJobs)[0];
        return job ? putJob(leaseSimulationWorkerJob(job, request), scope) : null;
      },

      async createJob(job, scope) {
        const key = scopedKey(job.jobId, defaultScope, scope);
        if (jobs.has(key)) {
          throw new SimulationServiceError("simulation worker job already exists", 409);
        }
        return putJob(job, scope);
      },

      async getJob(jobId, scope) {
        const job = jobs.get(scopedKey(jobId, defaultScope, scope));
        return job && projectScopeMatches(job, scope) ? clone(job) : null;
      },

      async listJobs(query, limit, scope) {
        return tenantValues(jobs, defaultScope, scope)
          .filter((job) => projectScopeMatches(job, scope) && jobMatches(job, query))
          .sort(compareJobs)
          .slice(0, normalizedLimit(limit))
          .map(clone);
      },

      async leaseJob(jobId, request, scope) {
        return putJob(leaseSimulationWorkerJob(storedJob(jobId, scope), request), scope);
      },

      async releaseJobLease(jobId, request, scope) {
        return putJob(releaseSimulationWorkerJobLease(storedJob(jobId, scope), request), scope);
      },

      async applyDecisionToJob(jobId, decision, now, scope) {
        return putJob(applySimulationWorkerDecisionToJob(storedJob(jobId, scope), decision, now), scope);
      },

      async cancelJob(jobId, now, scope) {
        return putJob(cancelSimulationWorkerJob(storedJob(jobId, scope), now), scope);
      },

      async expireJob(jobId, now, scope) {
        return putJob(expireSimulationWorkerJob(storedJob(jobId, scope), now), scope);
      }
    },

    operations: {
      async snapshot(input, scope) {
        const projectId = requiredProjectId(scope ?? defaultScope);
        const allRegistrations = registrationValues(registrations, defaultScope, scope)
          .sort((left, right) => left.workerId.localeCompare(right.workerId));
        const projectJobs = tenantValues(jobs, defaultScope, scope)
          .filter((job) => projectScopeMatches(job, { ...defaultScope, ...scope, projectId }));
        const activeByOwner = new Map<string, number>();
        const jobCounts = {
          queued: 0, leased: 0, retry_wait: 0, succeeded: 0, failed: 0,
          cancelled: 0, expired: 0, conflict: 0,
          claimable: 0, activeLeases: 0, staleLeases: 0
        };
        for (const job of projectJobs) {
          jobCounts[job.status] += 1;
          if (job.status === "queued" || job.status === "retry_wait") jobCounts.claimable += 1;
          if (job.status === "leased") {
            if (job.leaseExpiresAt && job.leaseExpiresAt > input.now && job.leaseOwner) {
              jobCounts.activeLeases += 1;
              activeByOwner.set(job.leaseOwner, (activeByOwner.get(job.leaseOwner) ?? 0) + 1);
            } else {
              jobCounts.staleLeases += 1;
            }
          }
        }
        const health = { total: 0, ready: 0, draining: 0, blocked: 0, expired: 0 };
        let declaredSlots = 0;
        let availableSlots = 0;
        let saturatedWorkers = 0;
        const pools = new Set<string>();
        const readyWorkers = new Set<string>();
        const projected = allRegistrations.map((registration) => {
          const status = registration.lease.expiresAt <= input.now ? "expired" as const : registration.status;
          const activeLeases = activeByOwner.get(registration.workerId) ?? 0;
          const available = status === "ready" ? Math.max(0, registration.maxConcurrency - activeLeases) : 0;
          pools.add(`${registration.pool.ownerPrincipalId}\0${registration.pool.poolId}`);
          health.total += 1;
          health[status] += 1;
          if (status === "ready") {
            readyWorkers.add(registration.workerId);
            declaredSlots += registration.maxConcurrency;
            availableSlots += available;
            if (activeLeases >= registration.maxConcurrency) saturatedWorkers += 1;
          }
          return {
            workerId: registration.workerId,
            workerVersion: registration.workerVersion,
            status,
            labels: clone(registration.labels),
            pool: clone(registration.pool),
            capabilityCount: registration.capabilityKeys.length,
            maxConcurrency: registration.maxConcurrency,
            activeLeases,
            availableSlots: available,
            utilizationPercent: status === "ready"
              ? Math.min(100, Math.round(activeLeases * 100 / registration.maxConcurrency))
              : 0,
            leaseExpiresAt: registration.lease.expiresAt,
            ...(registration.lastHeartbeatAt ? { lastHeartbeatAt: registration.lastHeartbeatAt } : {})
          };
        });
        const orphanedActiveLeases = Array.from(activeByOwner.entries())
          .filter(([workerId]) => !readyWorkers.has(workerId))
          .reduce((total, [, count]) => total + count, 0);
        const after = input.afterWorkerId;
        const selected = projected.filter((worker) => !after || worker.workerId > after);
        const hasMore = selected.length > input.limit;
        const workers = selected.slice(0, input.limit);
        return {
          projectId,
          items: workers,
          page: {
            limit: input.limit,
            nextCursor: hasMore && workers.length > 0
              ? { workerId: workers[workers.length - 1]!.workerId }
              : null
          },
          summary: {
            registrations: health,
            capacity: {
              declaredSlots,
              activeLeases: jobCounts.activeLeases,
              availableSlots,
              pools: pools.size,
              saturatedWorkers,
              orphanedActiveLeases
            },
            jobs: jobCounts
          }
        };
      }
    },

    telemetry: {
      async recordObservation(observation, retention, scope) {
        const projectId = requiredProjectId(scope ?? defaultScope);
        if (observation.projectId !== projectId) {
          throw new SimulationServiceError("simulation worker observation project mismatch", 409);
        }
        const key = telemetryProjectKey(defaultScope, scope);
        const currentObservations = telemetryObservations.get(key) ?? [];
        const existing = currentObservations.find((candidate) => candidate.observationId === observation.observationId);
        if (existing) {
          const transitions = (telemetryAlertEvents.get(key) ?? [])
            .filter((event) => event.observationId === existing.observationId)
            .sort((left, right) => left.alertKind.localeCompare(right.alertKind))
            .map(clone);
          return { observation: clone(existing), replayed: true, transitions };
        }
        const previous = [...currentObservations].sort(compareObservationsNewestFirst)[0];
        if (previous && observation.observedAt <= previous.observedAt) {
          throw new SimulationServiceError(
            "simulation worker observation time must advance beyond the latest durable observation",
            409
          );
        }
        const saved = clone(observation);
        const transitions = alertTransitions(previous?.alerts ?? [], saved.alerts, saved);
        const observationCutoff = retentionCutoff(saved.observedAt, retention.observationRetentionDays);
        const retainedObservations = [...currentObservations, saved]
          .filter((candidate) => candidate.observedAt >= observationCutoff)
          .sort(compareObservationsNewestFirst)
          .slice(0, retention.maxObservationsPerProject);
        const eventCutoff = retentionCutoff(saved.observedAt, retention.alertEventRetentionDays);
        const retainedEvents = [...(telemetryAlertEvents.get(key) ?? []), ...transitions]
          .filter((candidate) => candidate.timestamp >= eventCutoff)
          .sort(compareAlertEventsNewestFirst)
          .slice(0, retention.maxAlertEventsPerProject);
        telemetryObservations.set(key, retainedObservations.map(clone));
        telemetryAlertEvents.set(key, retainedEvents.map(clone));
        return { observation: clone(saved), replayed: false, transitions: transitions.map(clone) };
      },
      async listObservations(query, scope) {
        requiredProjectId(scope ?? defaultScope);
        const selected = [...(telemetryObservations.get(telemetryProjectKey(defaultScope, scope)) ?? [])]
          .sort(compareObservationsNewestFirst)
          .filter((candidate) => telemetryCursorBefore(
            candidate.observedAt,
            candidate.observationId,
            query.beforeObservedAt,
            query.beforeObservationId
          ));
        const hasMore = selected.length > query.limit;
        const observations = selected.slice(0, query.limit).map(clone);
        const last = hasMore ? observations[observations.length - 1] : undefined;
        return {
          observations,
          ...(last ? { nextCursor: { observedAt: last.observedAt, observationId: last.observationId } } : {})
        };
      },
      async listAlertTransitions(query, scope) {
        requiredProjectId(scope ?? defaultScope);
        const selected = [...(telemetryAlertEvents.get(telemetryProjectKey(defaultScope, scope)) ?? [])]
          .sort(compareAlertEventsNewestFirst)
          .filter((candidate) => telemetryCursorBefore(
            candidate.timestamp,
            candidate.eventId,
            query.beforeTimestamp,
            query.beforeEventId
          ));
        const hasMore = selected.length > query.limit;
        const events = selected.slice(0, query.limit).map(clone);
        const last = hasMore ? events[events.length - 1] : undefined;
        return {
          events,
          ...(last ? { nextCursor: { timestamp: last.timestamp, eventId: last.eventId } } : {})
        };
      }
    },

    registrations: {
      async getRegistration(workerId, scope) {
        return cloneOrNull(registrations.get(registrationScopedKey(workerId, defaultScope, scope)));
      },
      async listRegistrationPage(query, scope) {
        return registrationValues(registrations, defaultScope, scope)
          .filter((record) => !query.afterWorkerId || record.workerId > query.afterWorkerId)
          .sort((left, right) => left.workerId.localeCompare(right.workerId))
          .slice(0, normalizedLimit(query.limit))
          .map(clone);
      },
      async summarizeRegistrations(now, scope) {
        const summary = { total: 0, ready: 0, draining: 0, blocked: 0, expired: 0 };
        for (const record of registrationValues(registrations, defaultScope, scope)) {
          const status = record.lease.expiresAt <= now ? "expired" : record.status;
          summary.total += 1;
          summary[status] += 1;
        }
        return summary;
      },
      async putRegistration(registration, expectedUpdatedAt, scope) {
        const key = registrationScopedKey(registration.workerId, defaultScope, scope);
        const current = registrations.get(key);
        if ((current && current.updatedAt !== expectedUpdatedAt)
          || (!current && expectedUpdatedAt !== undefined)) {
          throw new SimulationServiceError("simulation worker registration changed concurrently", 409);
        }
        const saved = clone(registration);
        registrations.set(key, saved);
        return clone(saved);
      }
    },

    results: {
      async createResult(result, scope) {
        const key = resultKey(result.runId, result.tickIndex, result.outputHash, defaultScope, scope);
        const existingKeyId = resultKeyToId.get(key);
        if (existingKeyId) return clone(results.get(scopedKey(existingKeyId, defaultScope, scope))!);
        const resultStorageKey = scopedKey(result.resultId, defaultScope, scope);
        if (results.has(resultStorageKey)) {
          throw new SimulationServiceError("simulation worker result id conflict", 409);
        }
        const saved = clone(result);
        results.set(resultStorageKey, saved);
        resultKeyToId.set(key, saved.resultId);
        return clone(saved);
      },

      async getResult(resultId, scope) {
        return cloneOrNull(results.get(scopedKey(resultId, defaultScope, scope)));
      },

      async getResultByOutputHash(runId, tickIndex, outputHash, scope) {
        const resultId = resultKeyToId.get(resultKey(runId, tickIndex, outputHash, defaultScope, scope));
        return resultId ? cloneOrNull(results.get(scopedKey(resultId, defaultScope, scope))) : null;
      },

      async listPendingCommit(limit, scope) {
        return tenantValues(results, defaultScope, scope)
          .filter((result) => result.status === "pending_commit" && result.decisionKind === "ready_to_commit")
          .sort(compareResults)
          .slice(0, normalizedLimit(limit))
          .map(clone);
      },

      async listResultsForJob(jobId, limit, scope) {
        return tenantValues(results, defaultScope, scope)
          .filter((result) => result.jobId === jobId)
          .sort(compareResults)
          .slice(0, normalizedLimit(limit))
          .map(clone);
      },

      async listResultsForTick(runId, tickIndex, limit, scope) {
        return tenantValues(results, defaultScope, scope)
          .filter((result) => result.runId === runId && result.tickIndex === tickIndex)
          .sort(compareResults)
          .slice(0, normalizedLimit(limit))
          .map(clone);
      },

      async markResultCommitted(resultId, now, scope) {
        const key = scopedKey(resultId, defaultScope, scope);
        const result = results.get(key);
        if (!result) throw new SimulationServiceError("simulation worker result not found", 404);
        if (result.status === "committed") return clone(result);
        if (result.status !== "pending_commit") {
          throw new SimulationServiceError("simulation worker result cannot be marked committed", 409);
        }
        const updated = {
          ...result,
          committedAt: now,
          status: "committed" as const
        };
        results.set(key, updated);
        return clone(updated);
      }
    }
  };
}

function projectScopeMatches(job: SimulationWorkerJobRecord, scope?: SimulationProjectScope): boolean {
  return !scope?.projectId || job.projectId === scope.projectId;
}

function isClaimableJob(job: SimulationWorkerJobRecord): boolean {
  return (job.status === "queued" || job.status === "retry_wait") && job.attempt < job.maxAttempts;
}

function claimQueryMatches(job: SimulationWorkerJobRecord, query: SimulationWorkerJobClaimQuery): boolean {
  return (!query.runId || job.runId === query.runId)
    && (!query.scenarioId || job.scenarioId === query.scenarioId)
    && (query.tickIndex === undefined || job.tickIndex === query.tickIndex)
    && capabilityQueryMatches(job, query.capabilityKeys);
}

function capabilityQueryMatches(job: SimulationWorkerJobRecord, capabilityKeys?: string[]): boolean {
  const required = job.requiredCapabilityKeys;
  if (!required?.length) return true;
  if (!capabilityKeys?.length) return false;
  const advertised = new Set(capabilityKeys);
  return required.some((key) => advertised.has(key));
}

function jobMatches(job: SimulationWorkerJobRecord, query: SimulationWorkerJobQuery): boolean {
  return (!query.runId || job.runId === query.runId)
    && (!query.scenarioId || job.scenarioId === query.scenarioId)
    && (query.tickIndex === undefined || job.tickIndex === query.tickIndex)
    && (!query.status || statusMatches(job.status, query.status));
}

function statusMatches(
  actual: SimulationWorkerJobStatus,
  expected: SimulationWorkerJobStatus | SimulationWorkerJobStatus[]
): boolean {
  return Array.isArray(expected) ? expected.includes(actual) : actual === expected;
}

function compareJobs(left: SimulationWorkerJobRecord, right: SimulationWorkerJobRecord): number {
  return left.createdAt.localeCompare(right.createdAt) || left.jobId.localeCompare(right.jobId);
}

function compareResults(left: SimulationWorkerResultRecord, right: SimulationWorkerResultRecord): number {
  return left.createdAt.localeCompare(right.createdAt) || left.resultId.localeCompare(right.resultId);
}

function resultKey(
  runId: string,
  tickIndex: number,
  outputHash: string,
  defaultScope: SimulationProjectScope,
  scope?: SimulationProjectScope
): string {
  return scopedKey(`${runId}\0${tickIndex}\0${outputHash}`, defaultScope, scope);
}

function tenantValues<T>(
  records: Map<string, T>,
  defaultScope: SimulationProjectScope,
  scope?: SimulationProjectScope
): T[] {
  const prefix = `${tenantPrefix(defaultScope, scope)}\0`;
  return Array.from(records.entries())
    .filter(([key]) => key.startsWith(prefix))
    .map(([, record]) => record);
}

function scopedKey(id: string, defaultScope: SimulationProjectScope, scope?: SimulationProjectScope): string {
  return `${tenantPrefix(defaultScope, scope)}\0${id}`;
}

function registrationScopedKey(
  workerId: string,
  defaultScope: SimulationProjectScope,
  scope?: SimulationProjectScope
): string {
  return `${tenantPrefix(defaultScope, scope)}\0${scope?.projectId ?? defaultScope.projectId ?? ""}\0${workerId}`;
}

function registrationValues<T>(
  records: Map<string, T>,
  defaultScope: SimulationProjectScope,
  scope?: SimulationProjectScope
): T[] {
  const prefix = `${tenantPrefix(defaultScope, scope)}\0${scope?.projectId ?? defaultScope.projectId ?? ""}\0`;
  return Array.from(records.entries()).filter(([key]) => key.startsWith(prefix)).map(([, record]) => record);
}

function tenantPrefix(defaultScope: SimulationProjectScope, scope?: SimulationProjectScope): string {
  const tenant = platformTenantScope({ ...defaultScope, ...scope });
  return `${tenant.organizationId}\0${tenant.spaceId}`;
}

function normalizedLimit(limit: number): number {
  return Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : 0;
}

function requiredProjectId(scope: SimulationProjectScope): string {
  const projectId = scope.projectId?.trim();
  if (!projectId) throw new SimulationServiceError("simulation worker operations projectId is required", 400);
  return projectId;
}

function telemetryProjectKey(defaultScope: SimulationProjectScope, scope?: SimulationProjectScope): string {
  return `${tenantPrefix(defaultScope, scope)}\0${requiredProjectId({ ...defaultScope, ...scope })}`;
}

function retentionCutoff(observedAt: string, days: number): string {
  return new Date(Date.parse(observedAt) - days * 86_400_000).toISOString();
}

function compareObservationsNewestFirst(
  left: SimulationWorkerFleetObservation,
  right: SimulationWorkerFleetObservation
): number {
  return right.observedAt.localeCompare(left.observedAt) || right.observationId.localeCompare(left.observationId);
}

function compareAlertEventsNewestFirst(
  left: SimulationWorkerFleetAlertTransitionEvent,
  right: SimulationWorkerFleetAlertTransitionEvent
): number {
  return right.timestamp.localeCompare(left.timestamp) || right.eventId.localeCompare(left.eventId);
}

function telemetryCursorBefore(
  timestamp: string,
  id: string,
  beforeTimestamp?: string,
  beforeId?: string
): boolean {
  if (!beforeTimestamp && !beforeId) return true;
  if (!beforeTimestamp || !beforeId) {
    throw new SimulationServiceError("simulation worker telemetry cursor requires timestamp and id", 400);
  }
  return timestamp < beforeTimestamp || (timestamp === beforeTimestamp && id < beforeId);
}

function alertTransitions(
  previousAlerts: SimulationWorkerFleetAlert[],
  alerts: SimulationWorkerFleetAlert[],
  observation: SimulationWorkerFleetObservation
): SimulationWorkerFleetAlertTransitionEvent[] {
  const previous = new Map(previousAlerts.map((alert) => [alert.kind, alert]));
  const current = new Map(alerts.map((alert) => [alert.kind, alert]));
  const events: SimulationWorkerFleetAlertTransitionEvent[] = [];
  for (const [kind, alert] of current) {
    const prior = previous.get(kind);
    if (prior?.severity === alert.severity) continue;
    const action = !prior ? "opened" as const
      : prior.severity === "warning" && alert.severity === "critical" ? "escalated" as const
      : "deescalated" as const;
    events.push({
      eventId: `${observation.observationId}:${kind}:${action}`,
      projectId: observation.projectId,
      timestamp: observation.observedAt,
      alertKind: kind,
      action,
      ...(prior ? { previousSeverity: prior.severity } : {}),
      severity: alert.severity,
      observed: alert.observed,
      ...(alert.threshold !== undefined ? { threshold: alert.threshold } : {}),
      message: alert.message,
      observationId: observation.observationId
    });
  }
  for (const [kind, prior] of previous) {
    if (current.has(kind)) continue;
    events.push({
      eventId: `${observation.observationId}:${kind}:resolved`,
      projectId: observation.projectId,
      timestamp: observation.observedAt,
      alertKind: kind,
      action: "resolved",
      previousSeverity: prior.severity,
      observed: prior.observed,
      ...(prior.threshold !== undefined ? { threshold: prior.threshold } : {}),
      message: prior.message,
      observationId: observation.observationId
    });
  }
  return events.sort((left, right) => left.alertKind.localeCompare(right.alertKind));
}

function cloneOrNull<T>(value: T | undefined): T | null {
  return value ? clone(value) : null;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
