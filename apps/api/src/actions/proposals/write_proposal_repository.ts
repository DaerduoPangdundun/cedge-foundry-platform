import { randomUUID } from "node:crypto";
import {
  writeProposalTargetsObjectFocus,
  type WriteExecutionOutboxAlertRecord,
  type WriteProposalObjectFocus,
  type WriteExecutionOutboxRecord,
  type WriteProposalRecord
} from "#shared/actions";
import {
  platformDatasetKernelWriteProjectionFromActionWriteExecutionOutbox,
  platformDatasetKernelWriteProjectionFromActionWriteProposal
} from "#shared/platform-dataset-kernel";
import { commitPlatformDatasetKernelProjectionWriteBatch } from "../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import type {
  PlatformGovernedWriteAuditEvent,
  PlatformWriteExecutionOutboxClaim,
  PlatformWriteExecutionOutboxClaimFence,
  PlatformWriteExecutionOutboxDrainQuery
} from "./write_proposal_persistence.js";
import { requiredActionWriteTenantScope } from "./write_proposal_lifecycle.js";
import { writeExecutionOutboxAlert } from "./write_proposal_outbox_alerts.js";
import type { PlatformWriteProposalServicesOptions } from "./write_proposal_service.js";

type ProposalScope = Parameters<import("../../core/runtime/platform_runtime_services.js").PlatformWriteProposalService["list"]>[1] | undefined;

const WRITE_EXECUTION_CLAIM_LEASE_MS = 5 * 60 * 1000;

export function isNotFoundError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "status" in error && error.status === 404);
}

function outboxEligibleForDrain(
  outbox: WriteExecutionOutboxRecord,
  now: Date,
  force: boolean
): boolean {
  if (!["waiting_executor", "ready_for_retry"].includes(outbox.status)) return false;
  if (force) return true;
  return !outbox.nextRetryAt || outbox.nextRetryAt <= now.toISOString();
}

export async function listVisibleProposals(
  records: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  limit: number,
  filters: ProposalScope
): Promise<WriteProposalRecord[]> {
  const tenantFilters = requiredActionWriteTenantScope(filters);
  const bounded = boundedLimit(limit);
  const persisted = await listPersistedProposals(options, bounded, tenantFilters);
  if (persisted) return persisted;
  return Array.from(records.values())
    .filter((proposal) => proposalVisibleForScope(proposal, tenantFilters))
    .filter((proposal) => proposalMatchesListQuery(proposal, tenantFilters))
    .sort(compareProposals)
    .slice(0, bounded);
}

export async function getVisibleProposal(
  records: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  proposalId: string,
  filters: ProposalScope
): Promise<WriteProposalRecord> {
  const tenantFilters = requiredActionWriteTenantScope(filters);
  const proposal = options.persistence
    ? await getPersistedProposal(options, proposalId, tenantFilters)
    : records.get(actionWriteCacheKey(proposalId, tenantFilters)) ?? null;
  if (!proposal || !proposalVisibleForScope(proposal, tenantFilters)) {
    throw new HttpRouteError("proposal not found", 404);
  }
  return proposal;
}

export async function optionalVisibleProposal(
  records: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  proposalId: string,
  filters: ProposalScope
): Promise<WriteProposalRecord | undefined> {
  try {
    return await getVisibleProposal(records, options, proposalId, filters);
  } catch (error) {
    if (isNotFoundError(error)) return undefined;
    throw error;
  }
}

export async function listVisibleOutbox(
  outboxRecords: Map<string, WriteExecutionOutboxRecord>,
  options: PlatformWriteProposalServicesOptions,
  limit: number,
  filters: ProposalScope
): Promise<WriteExecutionOutboxRecord[]> {
  const tenantFilters = requiredActionWriteTenantScope(filters);
  const bounded = boundedLimit(limit);
  const persisted = await listPersistedOutbox(options, bounded, tenantFilters);
  if (persisted) return persisted;
  return Array.from(outboxRecords.values())
    .filter((outbox) => outboxVisibleForScope(outbox, tenantFilters))
    .sort(compareOutbox)
    .slice(0, bounded);
}

export async function listVisibleOutboxAlerts(
  outboxRecords: Map<string, WriteExecutionOutboxRecord>,
  options: PlatformWriteProposalServicesOptions,
  limit: number,
  filters: ProposalScope
): Promise<WriteExecutionOutboxAlertRecord[]> {
  const tenantFilters = requiredActionWriteTenantScope(filters);
  const bounded = boundedLimit(limit);
  const persistence = options.persistence ?? options.kernelPersistence?.writeProposals;
  if (persistence?.listWriteExecutionOutboxAlerts) {
    return persistence.listWriteExecutionOutboxAlerts(proposalNamespace(options), bounded, tenantFilters);
  }
  return Array.from(outboxRecords.values())
    .filter((outbox) => outbox.status === "failed" && outboxVisibleForScope(outbox, tenantFilters))
    .sort(compareOutbox)
    .slice(0, bounded)
    .map((outbox) => writeExecutionOutboxAlert(outbox));
}

export async function getVisibleOutbox(
  outboxRecords: Map<string, WriteExecutionOutboxRecord>,
  options: PlatformWriteProposalServicesOptions,
  outboxId: string,
  filters: ProposalScope
): Promise<WriteExecutionOutboxRecord | null> {
  const tenantFilters = requiredActionWriteTenantScope(filters);
  const outbox = options.persistence
    ? await getPersistedOutbox(options, outboxId, tenantFilters)
    : outboxRecords.get(actionWriteCacheKey(outboxId, tenantFilters)) ?? null;
  return outbox && outboxVisibleForScope(outbox, tenantFilters) ? outbox : null;
}

async function listOutboxForDrain(
  outboxRecords: Map<string, WriteExecutionOutboxRecord>,
  options: PlatformWriteProposalServicesOptions,
  limit: number,
  now: Date,
  force: boolean,
  filters: ProposalScope
): Promise<WriteExecutionOutboxRecord[]> {
  const bounded = boundedLimit(limit);
  const persisted = await listPersistedOutboxForDrain(options, bounded, {
    ...filters,
    now: now.toISOString(),
    force
  });
  if (persisted) return persisted;
  return Array.from(outboxRecords.values())
    .filter((outbox) => outboxVisibleForScope(outbox, filters))
    .filter((outbox) => outboxEligibleForDrain(outbox, now, force))
    .sort(compareOutbox)
    .slice(0, bounded);
}

export async function claimOutboxForDrain(
  outboxRecords: Map<string, WriteExecutionOutboxRecord>,
  options: PlatformWriteProposalServicesOptions,
  limit: number,
  now: Date,
  force: boolean,
  filters: ProposalScope
): Promise<Array<PlatformWriteExecutionOutboxClaim | ({ outbox: WriteExecutionOutboxRecord } & Partial<PlatformWriteExecutionOutboxClaimFence>)>> {
  if (options.persistence?.claimWriteExecutionOutbox) {
    const workerId = `governed-write-drain-${randomUUID()}`;
    const claimed = await options.persistence.claimWriteExecutionOutbox(
      proposalNamespace(options),
      boundedLimit(limit),
      {
        ...filters,
        now: now.toISOString(),
        force,
        workerId,
        leaseTokenSeed: randomUUID(),
        leaseUntil: new Date(now.getTime() + boundedWriteExecutionClaimLeaseMs(options.writeExecutionClaimLeaseMs)).toISOString()
      }
    );
    for (const claim of claimed) {
      outboxRecords.set(actionWriteCacheKey(claim.outbox.outboxId, claim.outbox), claim.outbox);
    }
    return claimed;
  }
  const selected = await listOutboxForDrain(outboxRecords, options, limit, now, force, filters);
  return selected.map((outbox) => ({ outbox }));
}

interface WriteExecutionOutboxClaimHeartbeat {
  current(): PlatformWriteExecutionOutboxClaim | ({ outbox: WriteExecutionOutboxRecord } & Partial<PlatformWriteExecutionOutboxClaimFence>);
  lostLease(): boolean;
  signal: AbortSignal;
  stop(): Promise<void>;
}

export function startWriteExecutionOutboxClaimHeartbeat(
  options: PlatformWriteProposalServicesOptions,
  claimed: PlatformWriteExecutionOutboxClaim | ({ outbox: WriteExecutionOutboxRecord } & Partial<PlatformWriteExecutionOutboxClaimFence>),
  filters: ProposalScope
): WriteExecutionOutboxClaimHeartbeat {
  const controller = new AbortController();
  let active = claimed;
  let lost = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> = Promise.resolve();
  const renew = options.persistence?.renewWriteExecutionOutboxClaim;
  if (!isCompleteClaimFence(claimed)) {
    return {
      current: () => active,
      lostLease: () => false,
      signal: controller.signal,
      stop: async () => undefined
    };
  }
  if (!renew) {
    lost = true;
    controller.abort(new Error(`Governed write execution claim renewal is unavailable for '${claimed.outbox.outboxId}'.`));
    return {
      current: () => active,
      lostLease: () => lost,
      signal: controller.signal,
      stop: async () => undefined
    };
  }
  const leaseMs = boundedWriteExecutionClaimLeaseMs(options.writeExecutionClaimLeaseMs);
  const heartbeatMs = Math.max(250, Math.min(10_000, Math.floor(leaseMs / 3)));
  const tenant = requiredActionWriteTenantScope(filters);

  const loseLease = (): void => {
    lost = true;
    controller.abort(new Error(`Governed write execution claim lease was lost for '${claimed.outbox.outboxId}'.`));
  };
  const schedule = (): void => {
    if (stopped || lost) return;
    timer = setTimeout(() => {
      timer = undefined;
      inFlight = (async () => {
        const renewedAt = new Date();
        const renewed = await renew.call(options.persistence, proposalNamespace(options), {
          ...tenant,
          outboxId: claimed.outbox.outboxId,
          workerId: active.workerId!,
          leaseToken: active.leaseToken!,
          fence: active.fence!,
          now: renewedAt.toISOString(),
          leaseUntil: new Date(renewedAt.getTime() + leaseMs).toISOString()
        });
        if (!renewed) {
          loseLease();
          return;
        }
        active = { ...active, ...renewed };
      })().catch(loseLease).finally(schedule);
    }, heartbeatMs);
    timer.unref?.();
  };

  schedule();
  return {
    current: () => active,
    lostLease: () => lost,
    signal: controller.signal,
    stop: async () => {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      await inFlight;
    }
  };
}

function boundedWriteExecutionClaimLeaseMs(value: number | undefined): number {
  return Math.max(
    1_000,
    Math.min(Number.isFinite(value) ? Math.floor(value ?? WRITE_EXECUTION_CLAIM_LEASE_MS) : WRITE_EXECUTION_CLAIM_LEASE_MS, 30 * 60 * 1_000)
  );
}

async function getPersistedProposal(
  options: PlatformWriteProposalServicesOptions,
  proposalId: string,
  filters: ProposalScope
): Promise<WriteProposalRecord | null> {
  if (!options.persistence) return null;
  return await options.persistence.getWriteProposal(proposalNamespace(options), proposalId, filters);
}

async function listPersistedProposals(
  options: PlatformWriteProposalServicesOptions,
  limit: number,
  filters: ProposalScope
): Promise<WriteProposalRecord[] | null> {
  if (!options.persistence) return null;
  return await options.persistence.listWriteProposals(proposalNamespace(options), limit, filters);
}

async function listPersistedOutbox(
  options: PlatformWriteProposalServicesOptions,
  limit: number,
  filters: ProposalScope
): Promise<WriteExecutionOutboxRecord[] | null> {
  if (!options.persistence) return null;
  return await options.persistence.listWriteExecutionOutbox(proposalNamespace(options), limit, filters);
}

async function getPersistedOutbox(
  options: PlatformWriteProposalServicesOptions,
  outboxId: string,
  filters: ProposalScope
): Promise<WriteExecutionOutboxRecord | null> {
  if (!options.persistence) return null;
  return await options.persistence.getWriteExecutionOutbox(proposalNamespace(options), outboxId, filters);
}

async function listPersistedOutboxForDrain(
  options: PlatformWriteProposalServicesOptions,
  limit: number,
  query: PlatformWriteExecutionOutboxDrainQuery
): Promise<WriteExecutionOutboxRecord[] | null> {
  if (!options.persistence) return null;
  return await options.persistence.listWriteExecutionOutboxForDrain(proposalNamespace(options), limit, query);
}

async function withCachedRecordRollback<T>(
  records: Map<string, T>,
  key: string,
  value: T,
  persist: () => Promise<void>
): Promise<void> {
  const previous = records.get(key);
  records.set(key, value);
  try {
    await persist();
  } catch (error) {
    if (records.get(key) === value) {
      if (previous === undefined) records.delete(key);
      else records.set(key, previous);
    }
    throw error;
  }
}

export async function cacheAndPersistProposal(
  records: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  proposal: WriteProposalRecord,
  eventType: string,
  eventPayload: Record<string, unknown>
): Promise<void> {
  await withCachedRecordRollback(records, actionWriteCacheKey(proposal.proposalId, proposal), proposal, () =>
    persistProposal(records, options, proposal, eventType, eventPayload)
  );
}

export async function cacheAndPersistExecutionOutbox(
  records: Map<string, WriteExecutionOutboxRecord>,
  options: PlatformWriteProposalServicesOptions,
  outbox: WriteExecutionOutboxRecord,
  eventType: string,
  eventPayload: Record<string, unknown>,
  expectedClaim?: Partial<PlatformWriteExecutionOutboxClaimFence>
): Promise<void> {
  await withCachedRecordRollback(records, actionWriteCacheKey(outbox.outboxId, outbox), outbox, () =>
    persistExecutionOutbox(records, options, outbox, eventType, eventPayload, expectedClaim)
  );
}

async function persistProposal(
  records: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  proposal: WriteProposalRecord,
  eventType: string,
  eventPayload: Record<string, unknown>
): Promise<void> {
  if (!options.persistence && !options.kernelPersistence) return;
  const namespace = proposalNamespace(options);
  const updatedAt = new Date().toISOString();
  const event = proposalAuditEvent(namespace, proposal, eventType, eventPayload, updatedAt);
    const decisionActor = proposal.approvedBy ?? proposal.rejectedBy ?? proposal.withdrawnBy ?? proposal.requestedBy;
  if (options.kernelPersistence) {
    const activeViewProposals = await authoritativeProposalActiveView(records, options, proposal);
    const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(
      options.kernelPersistence,
      [{ kind: "governed-write.proposal.upsert", namespace, proposal, event }],
      platformDatasetKernelWriteProjectionFromActionWriteProposal(proposal, {
        generatedAt: updatedAt,
        actor: decisionActor,
        operation: eventType === "governed_write.proposal.created" ? "append" : "update",
        activeViewProposals
      }),
      {
        namespace,
        ...(proposal.organizationId ? { organizationId: proposal.organizationId } : {}),
        ...(proposal.spaceId ? { spaceId: proposal.spaceId } : {}),
        actor: decisionActor
      }
    );
    if (!projectionLedger.activeView) {
      throw new HttpRouteError("DatasetKernel governed write proposal did not publish an active view", 500);
    }
    return;
  }
  await options.persistence?.upsertWriteProposal(namespace, proposal, event);
}

async function persistExecutionOutbox(
  outboxRecords: Map<string, WriteExecutionOutboxRecord>,
  options: PlatformWriteProposalServicesOptions,
  outbox: WriteExecutionOutboxRecord,
  eventType: string,
  eventPayload: Record<string, unknown>,
  expectedClaim?: Partial<PlatformWriteExecutionOutboxClaimFence>
): Promise<void> {
  if (!options.persistence && !options.kernelPersistence) return;
  const namespace = proposalNamespace(options);
  const event = outboxAuditEvent(namespace, outbox, eventType, eventPayload);
  if (options.kernelPersistence) {
    const activeViewOutbox = await authoritativeOutboxActiveView(outboxRecords, options, outbox);
    const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(
      options.kernelPersistence,
      [{
        kind: "governed-write.execution-outbox.upsert",
        namespace,
        outbox,
        event,
        ...(isCompleteClaimFence(expectedClaim) ? { expectedClaim } : {})
      }],
      platformDatasetKernelWriteProjectionFromActionWriteExecutionOutbox(outbox, {
        generatedAt: outbox.updatedAt,
        operation: eventType === "governed_write.proposal.execution_outbox_recorded" ? "append" : "update",
        activeViewOutbox
      }),
      {
        namespace,
        ...(outbox.organizationId ? { organizationId: outbox.organizationId } : {}),
        ...(outbox.spaceId ? { spaceId: outbox.spaceId } : {})
      }
    );
    if (!projectionLedger.activeView) {
      throw new HttpRouteError("DatasetKernel governed write execution outbox did not publish an active view", 500);
    }
    return;
  }
  await options.persistence?.upsertWriteExecutionOutbox(
    namespace,
    outbox,
    event,
    isCompleteClaimFence(expectedClaim) ? expectedClaim : undefined
  );
}

function isCompleteClaimFence(
  claim: Partial<PlatformWriteExecutionOutboxClaimFence> | undefined
): claim is PlatformWriteExecutionOutboxClaimFence {
  return Boolean(
    claim?.workerId &&
    claim.leaseToken &&
    claim.leaseUntil &&
    Number.isInteger(claim.fence) &&
    Number(claim.fence) > 0
  );
}

async function authoritativeProposalActiveView(
  records: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  proposal: WriteProposalRecord
): Promise<WriteProposalRecord[]> {
  const persistence = options.persistence ?? options.kernelPersistence?.writeProposals;
  const scoped = persistence
    ? await persistence.listAllWriteProposals(proposalNamespace(options), actionWriteScope(proposal))
    : Array.from(records.values());
  const proposals = new Map(scoped.map((record) => [actionWriteCacheKey(record.proposalId, record), record]));
  proposals.set(actionWriteCacheKey(proposal.proposalId, proposal), proposal);
  return Array.from(proposals.values())
    .filter((record) => proposalVisibleForScope(record, actionWriteScope(proposal)))
    .sort(compareProposals);
}

async function authoritativeOutboxActiveView(
  outboxRecords: Map<string, WriteExecutionOutboxRecord>,
  options: PlatformWriteProposalServicesOptions,
  outbox: WriteExecutionOutboxRecord
): Promise<WriteExecutionOutboxRecord[]> {
  const persistence = options.persistence ?? options.kernelPersistence?.writeProposals;
  const scoped = persistence
    ? await persistence.listAllWriteExecutionOutbox(proposalNamespace(options), actionWriteScope(outbox))
    : Array.from(outboxRecords.values());
  const records = new Map(scoped.map((record) => [actionWriteCacheKey(record.outboxId, record), record]));
  records.set(actionWriteCacheKey(outbox.outboxId, outbox), outbox);
  return Array.from(records.values())
    .filter((record) => outboxVisibleForScope(record, actionWriteScope(outbox)))
    .sort(compareOutbox);
}

export function actionWriteScope(record: {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
}): ProposalScope {
  return {
    ...(record.projectId ? { projectId: record.projectId } : {}),
    ...(record.resourceId ? { resourceId: record.resourceId } : {}),
    ...(record.resourceType ? { resourceType: record.resourceType } : {}),
    ...(record.organizationId ? { organizationId: record.organizationId } : {}),
    ...(record.spaceId ? { spaceId: record.spaceId } : {})
  };
}

export function actionWriteCacheKey(
  id: string,
  scope: { organizationId?: string; spaceId?: string } | undefined
): string {
  const tenant = requiredActionWriteTenantScope(scope);
  return `${tenant.organizationId}\u0000${tenant.spaceId}\u0000${id}`;
}

function outboxAuditEvent(
  namespace: string,
  outbox: WriteExecutionOutboxRecord,
  eventType: string,
  payload: Record<string, unknown>
): PlatformGovernedWriteAuditEvent {
  return {
    namespace,
    ...(outbox.organizationId ? { organizationId: outbox.organizationId } : {}),
    ...(outbox.spaceId ? { spaceId: outbox.spaceId } : {}),
    eventType,
    subjectId: outbox.outboxId,
    createdAt: outbox.updatedAt,
    payload: {
      outboxId: outbox.outboxId,
      proposalId: outbox.proposalId,
      projectId: outbox.projectId,
      resourceId: outbox.resourceId,
      resourceType: outbox.resourceType,
      operation: outbox.operation,
      actionTypeId: outbox.actionTypeId,
      ...payload
    }
  };
}

function proposalAuditEvent(
  namespace: string,
  proposal: WriteProposalRecord,
  eventType: string,
  payload: Record<string, unknown>,
  createdAt: string
): PlatformGovernedWriteAuditEvent {
  return {
    namespace,
    ...(proposal.organizationId ? { organizationId: proposal.organizationId } : {}),
    ...(proposal.spaceId ? { spaceId: proposal.spaceId } : {}),
    eventType,
    subjectId: proposal.proposalId,
    createdAt,
    payload: {
      proposalId: proposal.proposalId,
      projectId: proposal.projectId,
      resourceId: proposal.resourceId,
      resourceType: proposal.resourceType,
      requestedBy: proposal.requestedBy,
      operation: proposal.operation,
      actionTypeId: proposal.actionTypeId,
      ...payload
    }
  };
}

export function proposalNamespace(options: PlatformWriteProposalServicesOptions): string {
  return persistenceNamespace(options.namespace ?? process.env.PLATFORM_PRESET_ID ?? "foundry-platform");
}

function compareProposals(left: WriteProposalRecord, right: WriteProposalRecord): number {
  return right.createdAt.localeCompare(left.createdAt) || right.proposalId.localeCompare(left.proposalId);
}

function compareOutbox(left: WriteExecutionOutboxRecord, right: WriteExecutionOutboxRecord): number {
  return right.updatedAt.localeCompare(left.updatedAt)
    || right.createdAt.localeCompare(left.createdAt)
    || right.outboxId.localeCompare(left.outboxId);
}

export function proposalVisibleForScope(proposal: WriteProposalRecord, filters: ProposalScope): boolean {
  if (!filters) return true;
  if (filters.projectId && proposal.projectId !== filters.projectId) return false;
  if (filters.resourceId && proposal.resourceId !== filters.resourceId) return false;
  if (filters.resourceType && proposal.resourceType !== filters.resourceType) return false;
  if (filters.organizationId && proposal.organizationId !== filters.organizationId) return false;
  if (filters.spaceId && proposal.spaceId !== filters.spaceId) return false;
  return true;
}

function proposalMatchesListQuery(
  proposal: WriteProposalRecord,
  filters: ProposalScope & {
    actionTypeIds?: string[];
    objectFocus?: WriteProposalObjectFocus;
  }
): boolean {
  if (
    filters?.actionTypeIds?.length
    && (!proposal.actionTypeId || !filters.actionTypeIds.includes(proposal.actionTypeId))
  ) {
    return false;
  }
  return !filters?.objectFocus
    || writeProposalTargetsObjectFocus(proposal, filters.objectFocus);
}

function outboxVisibleForScope(outbox: WriteExecutionOutboxRecord, filters: ProposalScope): boolean {
  if (!filters) return true;
  if (filters.projectId && outbox.projectId !== filters.projectId) return false;
  if (filters.resourceId && outbox.resourceId !== filters.resourceId) return false;
  if (filters.resourceType && outbox.resourceType !== filters.resourceType) return false;
  if (filters.organizationId && outbox.organizationId !== filters.organizationId) return false;
  if (filters.spaceId && outbox.spaceId !== filters.spaceId) return false;
  return true;
}

export function boundedLimit(limit: number): number {
  return Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 20, 200));
}
