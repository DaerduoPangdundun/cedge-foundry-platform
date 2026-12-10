import {publicAgentJobRecord} from "../registry/platform_agent_publication.js";
import { randomUUID } from "node:crypto";
import {preserveAgentJobCancellation} from "./platform_agent_job_write_fence.js";
import type {
  PlatformAgentJobListCursor,
  PlatformAgentJobRecord
} from "#shared/agents";
import type {
  PlatformPersistenceService
} from "../../../core/persistence/platform_persistence_service.js";
import {
  projectContextMatches
} from "../../projects/access/project_context_filtering.js";
import { requireAgentTenantScope as platformTenantScope } from "../access/platform_agent_tenant_scope.js";
import type {
  PlatformAgentJobClaimFilters,
  PlatformAgentJobProgressPublisher,
  PlatformAgentProjectResourceFilters,
  PlatformAgentRuntimeDynamicNodeClaimResponse
} from "../platform_agent_contract.js";
import type {
  PlatformAgentJobPage,
  PlatformAgentPersistence
} from "../support/platform_agent_persistence.js";
import {
  boundedLimit,
  nowIso,
  PlatformAgentError,
  stringValue
} from "../models/platform_agent_model.js";
import {
  platformAgentJobHasRuntimeContinuationClaimAffinity
} from "../runtime/platform_agent_runtime_continuation.js";
import {
  claimPlatformAgentRuntimeDynamicSubplanLease,
  platformAgentJobHasRuntimeDynamicSubplanClaimAffinity
} from "../runtime/platform_agent_runtime_dynamic_subplan.js";

export interface PlatformAgentJobStoreOptions {
  namespace: string;
  persistence?: PlatformPersistenceService;
  jobProgressPublisher?: PlatformAgentJobProgressPublisher;
  agentPlanMaxParallelNodes: number;
}

export interface PlatformAgentJobStore {
  saveJob(job: PlatformAgentJobRecord): Promise<PlatformAgentJobRecord>;
  loadJobRecord(
    jobId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentJobRecord | null>;
  listJobRecords(
    agentId: string,
    limit: number,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentJobRecord[]>;
  listJobRecordsPage(
    agentId: string,
    limit: number,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentJobPage>;
  claimNextJob(
    workerId: string,
    leaseMs: number,
    filters?: PlatformAgentJobClaimFilters
  ): Promise<PlatformAgentJobRecord | null>;
  claimNextRuntimeDynamicNodes(
    workerId: string,
    leaseMs: number,
    filters?: PlatformAgentJobClaimFilters
  ): Promise<PlatformAgentRuntimeDynamicNodeClaimResponse | null>;
}

function requireAgentDedicatedPersistence(
  persistence: PlatformPersistenceService
): PlatformAgentPersistence {
  if (!persistence.agents) {
    throw new PlatformAgentError("PostgreSQL dedicated Agent persistence is required", 503);
  }
  return persistence.agents;
}

function normalizedExcludeProjectIds(values: string[] | undefined): string[] {
  return Array.from(new Set((values ?? []).map((value) => value.trim()).filter(Boolean)));
}

export function platformAgentJobProgressChanged(
  previous: PlatformAgentJobRecord | undefined,
  current: PlatformAgentJobRecord
): boolean {
  if (!current.progress) return false;
  if (!previous?.progress) return true;
  const previousEventId = previous.progress.events?.at(-1)?.eventId;
  const currentEventId = current.progress.events?.at(-1)?.eventId;
  return previous.progress.updatedAt !== current.progress.updatedAt ||
    previous.progress.stage !== current.progress.stage ||
    previousEventId !== currentEventId;
}

export function createPlatformAgentJobStore(options: PlatformAgentJobStoreOptions): PlatformAgentJobStore {
  const fallbackJobs = new Map<string, PlatformAgentJobRecord>();

  function jobKey(jobId: string, tenantScope: { organizationId?: string; spaceId?: string }): string {
    const tenant = platformTenantScope(tenantScope);
    return `${tenant.organizationId}\0${tenant.spaceId}\0${jobId}`;
  }

  function scopedFilters(filters: PlatformAgentProjectResourceFilters = {}): PlatformAgentProjectResourceFilters {
    return {
      ...platformTenantScope(filters),
      ...(stringValue(filters.projectId, "") ? { projectId: stringValue(filters.projectId, "") } : {}),
      ...(stringValue(filters.resourceId, "") ? { resourceId: stringValue(filters.resourceId, "") } : {}),
      ...(stringValue(filters.resourceType, "") ? { resourceType: stringValue(filters.resourceType, "") } : {})
    };
  }

  function jobTenantMatches(job: PlatformAgentJobRecord, filters: PlatformAgentProjectResourceFilters): boolean {
    const jobTenant = platformTenantScope(job);
    const filterTenant = platformTenantScope(filters);
    return jobTenant.organizationId === filterTenant.organizationId
      && jobTenant.spaceId === filterTenant.spaceId;
  }

  async function publishJobProgressChange(
    previous: PlatformAgentJobRecord | undefined,
    current: PlatformAgentJobRecord
  ): Promise<void> {
    if (!options.jobProgressPublisher || !platformAgentJobProgressChanged(previous, current) || !current.progress) return;
    try {
      await options.jobProgressPublisher.publish({
        job: publicAgentJobRecord(current),
        progress: current.progress,
        latestEvent: current.progress.events?.at(-1),
        terminal: current.status === "completed" ||
          current.status === "failed" ||
          current.status === "canceled"
      });
    } catch {
      // Fanout is best-effort; persistence remains the source of truth.
    }
  }

  async function saveJob(job: PlatformAgentJobRecord): Promise<PlatformAgentJobRecord> {
    const tenant = platformTenantScope(job);
    const save = () => saveJobLocked(job);
    return options.persistence?.withAdvisoryLock
      ? options.persistence.withAdvisoryLock(`agent-job-write:${options.namespace}:${tenant.organizationId}:${tenant.spaceId}:${job.jobId}`, save)
      : save();
  }
  async function saveJobLocked(job: PlatformAgentJobRecord): Promise<PlatformAgentJobRecord> {
    const tenant = platformTenantScope(job);
    const previous = options.persistence
      ? (await requireAgentDedicatedPersistence(options.persistence).getAgentJob(options.namespace, job.jobId, tenant)) ?? undefined
      : fallbackJobs.get(jobKey(job.jobId, tenant));
    job = preserveAgentJobCancellation(previous, job);
    if (options.persistence) {
      await options.persistence.writeBatch([
        {
          kind: "agent-job.upsert",
          namespace: options.namespace,
          ...tenant,
          job,
          updatedAt: job.updatedAt
        },
        {
          kind: "event.append",
          event: {
            namespace: options.namespace,
            ...tenant,
            area: "agents",
            eventType: "agents.agent.job.saved",
            recordId: job.jobId,
            payload: {
              jobId: job.jobId,
              agentId: job.agentId,
              projectId: job.projectId,
              resourceId: job.resourceId,
              resourceType: job.resourceType,
              jobType: job.jobType,
              status: job.status,
              updatedAt: job.updatedAt,
              updatedBy: job.updatedBy
            }
          }
        }
      ]);
    } else {
      fallbackJobs.set(jobKey(job.jobId, tenant), job);
    }
    await publishJobProgressChange(previous, job);
    return job;
  }

  async function loadJobRecord(
    jobId: string,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentJobRecord | null> {
    if (options.persistence) {
      return await requireAgentDedicatedPersistence(options.persistence).getAgentJob(options.namespace, jobId, scopedFilters(filters));
    }
    const job = fallbackJobs.get(jobKey(jobId, filters)) ?? null;
    return job && projectContextMatches(job, filters) ? job : null;
  }

  async function listJobRecords(
    agentId: string,
    limit: number,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentJobRecord[]> {
    return (await listJobRecordsPage(agentId, limit, filters)).jobs;
  }

  async function listJobRecordsPage(
    agentId: string,
    limit: number,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentJobPage> {
    const cappedLimit = boundedLimit(limit);
    const projectFilters = scopedFilters(filters);
    const dedicated = options.persistence ? requireAgentDedicatedPersistence(options.persistence) : undefined;
    if (dedicated?.listAgentJobsPage) {
      const page = await dedicated.listAgentJobsPage(options.namespace, agentId, {
        ...projectFilters,
        ...(filters.jobStatus ? { status: filters.jobStatus } : {}),
        limit: cappedLimit,
        ...(filters.jobCursor ? { jobCursor: filters.jobCursor } : {})
      });
      const jobs = page.jobs
        .filter((job) => job.agentId === agentId)
        .filter((job) => jobTenantMatches(job, projectFilters))
        .filter((job) => projectContextMatches(job, projectFilters))
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId));
      return {
        jobs,
        ...(page.nextCursor ? { nextCursor: page.nextCursor } : {})
      };
    }

    const records = dedicated
      ? await dedicated.listAgentJobs(
          options.namespace,
          agentId,
          Math.min(cappedLimit * 3, 300),
          { ...projectFilters, ...(filters.jobStatus ? { status: filters.jobStatus } : {}) }
        )
      : Array.from(fallbackJobs.values());
    const cursor = filters.jobCursor;
    const jobs = records
      .filter((job) => job.agentId === agentId)
      .filter((job) => !filters.jobStatus || job.status === filters.jobStatus)
      .filter((job) => jobTenantMatches(job, projectFilters))
      .filter((job) => projectContextMatches(job, projectFilters))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId))
      .filter((job) => !cursor || job.updatedAt < cursor.updatedAt || (
        job.updatedAt === cursor.updatedAt && job.jobId < cursor.jobId
      ));
    const visible = jobs.slice(0, cappedLimit);
    const last = jobs.length > cappedLimit ? visible.at(-1) : undefined;
    return {
      jobs: visible,
      ...(last ? { nextCursor: { updatedAt: last.updatedAt, jobId: last.jobId } satisfies PlatformAgentJobListCursor } : {})
    };
  }

  async function claimNextJob(
    workerId: string,
    leaseMs: number,
    filters: PlatformAgentJobClaimFilters = {}
  ): Promise<PlatformAgentJobRecord | null> {
    const excludeProjectIds = normalizedExcludeProjectIds(filters.excludeProjectIds);
    if (options.persistence) {
      return await requireAgentDedicatedPersistence(options.persistence).claimNextAgentJob(options.namespace, {
        ...platformTenantScope(filters),
        workerId,
        leaseMs,
        ...(filters.jobId ? {jobId:filters.jobId} : {}),
        ...(stringValue(filters.projectId, "") ? { projectId: stringValue(filters.projectId, "") } : {}),
        ...(stringValue(filters.resourceId, "") ? { resourceId: stringValue(filters.resourceId, "") } : {}),
        ...(stringValue(filters.resourceType, "") ? { resourceType: stringValue(filters.resourceType, "") } : {}),
        ...(excludeProjectIds.length
          ? { excludeProjectIds }
          : {}),
        ...(filters.preferRuntimeContinuations === true ? { preferRuntimeContinuations: true } : {}),
        ...(filters.preferRuntimeDynamicSubplans === true ? { preferRuntimeDynamicSubplans: true } : {})
      });
    }
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const leaseUntil = new Date(nowMs + Math.max(1000, leaseMs)).toISOString();
    const preferRuntimeContinuations = filters.preferRuntimeContinuations === true;
    const preferRuntimeDynamicSubplans = filters.preferRuntimeDynamicSubplans === true;
    const candidate = Array.from(fallbackJobs.values())
      .filter((job) =>
        jobTenantMatches(job, filters) &&
        (!filters.jobId || job.jobId === filters.jobId) &&
        projectContextMatches(job, filters) &&
        !excludeProjectIds.includes(job.projectId) &&
        (job.status === "queued" || (["running", "cancel_requested"].includes(job.status) && job.leaseUntil !== undefined && job.leaseUntil <= now))
      )
      .sort((left, right) =>
        right.priority - left.priority ||
        (preferRuntimeContinuations
          ? Number(platformAgentJobHasRuntimeContinuationClaimAffinity(right)) -
            Number(platformAgentJobHasRuntimeContinuationClaimAffinity(left))
          : 0) ||
        (preferRuntimeDynamicSubplans
          ? Number(platformAgentJobHasRuntimeDynamicSubplanClaimAffinity(right)) -
            Number(platformAgentJobHasRuntimeDynamicSubplanClaimAffinity(left))
          : 0) ||
        left.queuedAt.localeCompare(right.queuedAt) ||
        left.jobId.localeCompare(right.jobId)
      )[0] ?? null;
    if (!candidate) return null;
    const claimed: PlatformAgentJobRecord = {
      ...candidate,
      status: candidate.status === "cancel_requested" ? "cancel_requested" : "running",
      attempts: candidate.attempts + (candidate.status === "cancel_requested" ? 0 : 1),
      startedAt: candidate.startedAt ?? now,
      updatedAt: now,
      updatedBy: workerId,
      workerId,
      leaseToken: randomUUID(),
      leaseUntil,
      error: undefined
    };
    fallbackJobs.set(jobKey(claimed.jobId, claimed), claimed);
    return claimed;
  }

  async function claimNextRuntimeDynamicNodes(
    workerId: string,
    leaseMs: number,
    filters: PlatformAgentJobClaimFilters = {}
  ): Promise<PlatformAgentRuntimeDynamicNodeClaimResponse | null> {
    const resolvedWorkerId = stringValue(workerId, "agent-worker");
    const excludeProjectIds = normalizedExcludeProjectIds(filters.excludeProjectIds);
    if (options.persistence) {
      const dedicatedPersistence = requireAgentDedicatedPersistence(options.persistence);
      const claim = dedicatedPersistence.claimNextAgentJobRuntimeDynamicNodes
          ? await dedicatedPersistence.claimNextAgentJobRuntimeDynamicNodes(options.namespace, {
            ...platformTenantScope(filters),
            workerId: resolvedWorkerId,
            leaseMs,
            maxWorkItems: options.agentPlanMaxParallelNodes,
            ...(stringValue(filters.projectId, "") ? { projectId: stringValue(filters.projectId, "") } : {}),
            ...(stringValue(filters.resourceId, "") ? { resourceId: stringValue(filters.resourceId, "") } : {}),
            ...(stringValue(filters.resourceType, "") ? { resourceType: stringValue(filters.resourceType, "") } : {}),
            ...(excludeProjectIds.length ? { excludeProjectIds } : {})
          })
        : null;
      if (claim?.job) {
        await publishJobProgressChange(undefined, claim.job);
      }
      return claim;
    }
    const now = nowIso();
    const candidate = Array.from(fallbackJobs.values())
      .filter((job) =>
        jobTenantMatches(job, filters) &&
        projectContextMatches(job, filters) &&
        !excludeProjectIds.includes(job.projectId) &&
        job.jobType === "agent_run" &&
        job.status === "running" &&
        job.workerId === resolvedWorkerId &&
        job.leaseUntil !== undefined &&
        job.leaseUntil > now &&
        platformAgentJobHasRuntimeDynamicSubplanClaimAffinity(job)
      )
      .sort((left, right) =>
        right.priority - left.priority ||
        left.queuedAt.localeCompare(right.queuedAt) ||
        left.jobId.localeCompare(right.jobId)
      )[0];
    if (!candidate?.progress) return null;
    const claim = claimPlatformAgentRuntimeDynamicSubplanLease(candidate.progress, {
      workerId: resolvedWorkerId,
      leaseMs,
      now: nowIso,
      maxWorkItems: options.agentPlanMaxParallelNodes
    });
    const updated: PlatformAgentJobRecord = {
      ...candidate,
      updatedAt: claim.lease?.claimedAt ?? candidate.updatedAt,
      updatedBy: claim.lease?.workerId ?? candidate.updatedBy,
      progress: claim.progress
    };
    fallbackJobs.set(jobKey(updated.jobId, updated), updated);
    await publishJobProgressChange(candidate, updated);
    return {
      job: updated,
      claimedWorkItems: claim.claimedWorkItems,
      ...(claim.lease ? { lease: claim.lease } : {})
    };
  }

  return {
    saveJob,
    loadJobRecord,
    listJobRecords,
    listJobRecordsPage,
    claimNextJob,
    claimNextRuntimeDynamicNodes
  };
}
