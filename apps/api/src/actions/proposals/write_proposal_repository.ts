import {authorizeProposalActionRuntime, createProposalActionRuntimeBatch} from "../registry/action_runtime_authority.js";
import {actionEvidenceOrigin} from "../authority/action_evidence_origin.js";
import { randomUUID } from "node:crypto";
import {
  type WriteExecutionOutboxAlertRecord,
  type WriteExecutionOutboxInterruptedDispatch,
  type WriteExecutionOutboxRecord,
  type WriteProposalRecord
} from "#shared/actions";
import {
  platformDatasetKernelDatasetRefFromActionWriteExecutionOutboxHistory,
  platformDatasetKernelDatasetRefFromActionWriteProposalHistory,
  platformDatasetKernelWriteProjectionFromActionWriteExecutionOutbox,
  platformDatasetKernelWriteProjectionFromActionWriteProposal,
  type PlatformDatasetKernelDatasetRef
} from "#shared/platform-dataset-kernel";
import { commitPlatformDatasetKernelProjectionWriteBatch } from "../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import { platformDatasetKernelDatasetScopeFields } from "../../core/persistence/platform_dataset_kernel_projection_head_persistence.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceRecordCursor } from "../../core/persistence/platform_persistence_primitives.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformIntakePageFilters, PlatformWriteProposalService } from "../../core/runtime/platform_runtime_services.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import {
  WRITE_EXECUTION_OUTBOX_MAX_LEASE_MS,
  WRITE_EXECUTION_OUTBOX_MIN_LEASE_MS,
  hasTerminalExecutionReceipt,
  inMemoryTerminalOutboxRecoveryPage,
  writeProposalMatchesListQuery,
  type PlatformGovernedWriteAuditEvent,
  type PlatformWriteExecutionOutboxClaim,
  type PlatformWriteExecutionOutboxClaimFence,
  type PlatformWriteExecutionOutboxDrainQuery,
  type PlatformWriteProposalPersistenceFilters,
  type ProposalLifecycleScope,
  type WriteExecutionOutboxRecoveryRow
} from "./write_proposal_persistence.js";
import { requiredActionWriteTenantScope } from "./write_proposal_lifecycle.js";
import { writeExecutionOutboxAlert } from "./write_proposal_outbox_alerts.js";
import type { PlatformWriteProposalServicesOptions } from "./write_proposal_service.js";

type ProposalScope = Parameters<PlatformWriteProposalService["list"]>[1];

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
  const raw = await listProposalRows(records, options, boundedLimit(limit), requiredActionWriteTenantScope(filters));
  return runtimeAuthorizedRecords(raw, options);
}

export async function listIntakePage(
  records: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  limit: number,
  filters: PlatformIntakePageFilters
) {
  if (!filters.projectId.trim() || !filters.actionTypeIds.length || filters.actionTypeIds.some(id => !id.trim())) {
    throw new HttpRouteError("Intake scanning requires an explicit project and Actions", 400);
  }
  const bounded = boundedLimit(limit);
  const { stage, ...query } = filters;
  const proposalStatuses: WriteProposalRecord["status"][] = stage === "pending" ? ["draft", "approved"] : ["executed"];
  const tenantFilters = requiredActionWriteTenantScope({ ...query, proposalStatuses });
  const raw = await listProposalRows(records, options, bounded, tenantFilters);
  const last = raw.length === bounded ? raw.at(-1) : undefined;
  return {
    records: await runtimeAuthorizedRecords(raw, options),
    nextBefore: last && { createdAt: last.createdAt, proposalId: last.proposalId }
  };
}

async function listProposalRows(
  records: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  limit: number,
  filters: NonNullable<ProposalScope> & PlatformWriteProposalPersistenceFilters
): Promise<WriteProposalRecord[]> {
  const persisted = await listPersistedProposals(options, limit, filters);
  if (persisted) return persisted;
  return Array.from(records.values())
    .filter((proposal) => proposalVisibleForScope(proposal, filters) && writeProposalMatchesListQuery(proposal, filters))
    .sort(compareProposals)
    .slice(0, limit);
}

/** Private scheduler hint only. False authorizes no work and is never cached. */
export async function hasPendingIntakeCandidates(
  records: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  scope: { organizationId: string; spaceId: string; projectId: string }
): Promise<boolean> {
  const tenant = requiredActionWriteTenantScope(scope);
  if (!tenant.projectId?.trim()) throw new HttpRouteError("Pending intake probe requires a project", 400);
  const persistence = options.persistence ?? options.kernelPersistence?.writeProposals;
  if (persistence) {
    // Older providers cannot prove an empty durable queue. Keep the original
    // full policy path until they implement the narrow existence projection.
    if (!persistence.hasPendingIntakeProposals) return true;
    const pending = await persistence.hasPendingIntakeProposals(proposalNamespace(options), tenant);
    if (typeof pending !== "boolean") throw new HttpRouteError("Pending intake probe is unavailable", 503);
    return pending;
  }
  return Array.from(records.values()).some(record => proposalVisibleForScope(record, tenant)
    && (record.status === "draft" || record.status === "approved"
      && typeof record.approvalPolicy?.policyId === "string" && record.approvalPolicy.policyId.length > 0));
}

export async function getVisibleProposal(
  records: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  proposalId: string,
  filters: ProposalScope,
  evidenceMode:"read"|"act"|"receipt"="act"
): Promise<WriteProposalRecord> {
  const tenantFilters = requiredActionWriteTenantScope(filters);
  const proposal = options.persistence
    ? await getPersistedProposal(options, proposalId, tenantFilters)
    : records.get(actionWriteCacheKey(proposalId, tenantFilters)) ?? null;
  if (!proposal || !proposalVisibleForScope(proposal, tenantFilters)) {
    throw new HttpRouteError("proposal not found", 404);
  }
  await authorizeProposalActionRuntime(proposal, options,evidenceMode);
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
  if (persisted) return runtimeAuthorizedRecords(persisted, options);
  return runtimeAuthorizedRecords(Array.from(outboxRecords.values())
    .filter((outbox) => outboxVisibleForScope(outbox, tenantFilters))
    .sort(compareOutbox)
    .slice(0, bounded), options);
}

/** Internal recovery scan, not a business read surface. Only terminal durable
 * records in the requested tenant/project may reach the status preflight. */
export async function listTerminalOutboxForProposalRecovery(
  outboxRecords: Map<string, WriteExecutionOutboxRecord>,
  options: PlatformWriteProposalServicesOptions,
  limit: number,
  filters: ProposalScope,
  before?: PlatformPersistenceRecordCursor
): Promise<WriteExecutionOutboxRecoveryRow[]> {
  const tenant = requiredActionWriteTenantScope(filters);
  const persistence = options.persistence ?? options.kernelPersistence?.writeProposals;
  const bounded = boundedLimit(limit);
  const page = persistence
    ? await persistence.listWriteExecutionOutboxRecoveryPage(proposalNamespace(options), bounded, tenant, before)
    : inMemoryTerminalOutboxRecoveryPage(
      Array.from(outboxRecords.values()).filter(outbox => outboxVisibleForScope(outbox, tenant)), bounded, before
    );
  return page.filter(({ outbox }) => outboxVisibleForScope(outbox, tenant) && hasTerminalExecutionReceipt(outbox));
}

/** An internal status-only preflight: no Action discovery or authority resolution
 * is needed when recovery would do nothing. Never substitute a cached proposal
 * for configured durable persistence, or expose its raw business payload. */
export async function alignedTerminalOutboxesForProposalRecovery(
  proposalRecords: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  outboxes: readonly WriteExecutionOutboxRecord[]
): Promise<ReadonlySet<WriteExecutionOutboxRecord>> {
  if (outboxes.length > 200) throw new Error("Proposal recovery status reads exceed the 200-record bound.");
  const persistence = options.persistence ?? options.kernelPersistence?.writeProposals;
  const groups = new Map<string, { scope: ProposalLifecycleScope; outboxes: WriteExecutionOutboxRecord[] }>();
  for (const outbox of outboxes) {
    if (!hasTerminalExecutionReceipt(outbox)) continue;
    const scope = requiredActionWriteTenantScope(actionWriteScope(outbox));
    const key = JSON.stringify([scope.organizationId, scope.spaceId, scope.projectId, scope.resourceId, scope.resourceType]);
    let group = groups.get(key);
    if (!group) { group = { scope, outboxes: [] }; groups.set(key, group); }
    group.outboxes.push(outbox);
  }
  const aligned = new Set<WriteExecutionOutboxRecord>();
  for (const { scope, outboxes: group } of groups.values()) {
    const ids = [...new Set(group.map(outbox => outbox.proposalId))];
    const states = new Map<string, WriteProposalRecord["status"]>();
    if (persistence?.getWriteProposalLifecycleStates) {
      const rows = await persistence.getWriteProposalLifecycleStates(proposalNamespace(options), ids, scope);
      for (const row of rows) {
        if (!ids.includes(row.proposalId) || states.has(row.proposalId)) throw new Error("Invalid proposal lifecycle projection.");
        states.set(row.proposalId, row.status);
      }
    } else {
      // Explicit compatibility path for older providers. Durable configured
      // storage remains authoritative; process cache is only the no-provider mode.
      for (const id of ids) {
        const proposal = persistence
          ? await persistence.getWriteProposal(proposalNamespace(options), id, scope)
          : proposalRecords.get(actionWriteCacheKey(id, scope));
        if (proposal?.proposalId === id && proposalVisibleForScope(proposal, scope)) states.set(id, proposal.status);
      }
    }
    for (const outbox of group) if (states.get(outbox.proposalId) === outbox.status) aligned.add(outbox);
  }
  return aligned;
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
  filters: ProposalScope,
  evidenceMode:"read"|"act"|"receipt"="act"
): Promise<WriteExecutionOutboxRecord | null> {
  const tenantFilters = requiredActionWriteTenantScope(filters);
  const outbox = options.persistence
    ? await getPersistedOutbox(options, outboxId, tenantFilters)
    : outboxRecords.get(actionWriteCacheKey(outboxId, tenantFilters)) ?? null;
  if (!outbox || !outboxVisibleForScope(outbox, tenantFilters)) return null;
  await authorizeProposalActionRuntime(outbox, options,evidenceMode);
  return outbox;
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
        force,
        workerId,
        leaseTokenSeed: randomUUID(),
        leaseDurationMs: boundedWriteExecutionClaimLeaseMs(options.writeExecutionClaimLeaseMs)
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
  confirmActive(beginDispatch?: boolean): Promise<WriteExecutionOutboxInterruptedDispatch | undefined>;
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
  let inFlight: Promise<void> | undefined;
  let dispatchStartedAt: string | undefined;
  const renew = options.persistence?.renewWriteExecutionOutboxClaim;
  if (!isCompleteClaimFence(claimed)) {
    return {
      current: () => active,
      lostLease: () => false,
      signal: controller.signal,
      confirmActive: async () => undefined,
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
      confirmActive: async () => { controller.signal.throwIfAborted(); return undefined; },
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
  const renewLease = (beginDispatch = false): Promise<void> => {
    const markDispatch = beginDispatch && !dispatchStartedAt;
    if (inFlight) return markDispatch ? inFlight.then(() => renewLease(true)) : inFlight;
    if (lost || stopped) return Promise.resolve();
    inFlight = (async () => {
      const renewed = await renew.call(options.persistence, proposalNamespace(options), {
        ...tenant,
        outboxId: claimed.outbox.outboxId,
        workerId: claimed.workerId,
        leaseToken: claimed.leaseToken,
        fence: claimed.fence,
        leaseDurationMs: leaseMs,
        ...(markDispatch ? { beginDispatch: true as const } : {})
      });
      if (!renewed || (markDispatch && !renewed.dispatchStartedAt)) {
        loseLease();
        return;
      }
      active = { ...active, ...renewed };
      if (renewed.dispatchStartedAt) dispatchStartedAt = renewed.dispatchStartedAt;
    })().catch(loseLease).finally(() => { inFlight = undefined; });
    return inFlight;
  };
  const schedule = (): void => {
    if (stopped || lost) return;
    timer = setTimeout(() => {
      timer = undefined;
      void renewLease().then(schedule);
    }, heartbeatMs);
    timer.unref?.();
  };

  schedule();
  return {
    current: () => active,
    lostLease: () => lost,
    signal: controller.signal,
    confirmActive: async (beginDispatch = false) => {
      await renewLease(beginDispatch);
      controller.signal.throwIfAborted();
      return dispatchStartedAt ? { startedAt: dispatchStartedAt, fence: claimed.fence } : undefined;
    },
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
    WRITE_EXECUTION_OUTBOX_MIN_LEASE_MS,
    Math.min(Number.isFinite(value) ? Math.floor(value ?? WRITE_EXECUTION_CLAIM_LEASE_MS) : WRITE_EXECUTION_CLAIM_LEASE_MS, WRITE_EXECUTION_OUTBOX_MAX_LEASE_MS)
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
  filters: PlatformWriteProposalPersistenceFilters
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

function persistedActionPayload<T extends WriteProposalRecord | WriteExecutionOutboxRecord>(record: T): T {
  // Hash the same payload stored in JSONB, including its treatment of absent optional fields.
  return JSON.parse(JSON.stringify(record)) as T;
}

export async function cacheAndPersistProposal(
  records: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  proposal: WriteProposalRecord,
  eventType: string,
  eventPayload: Record<string, unknown>
): Promise<void> {
  const record = options.kernelPersistence ? persistedActionPayload(proposal) : proposal;
  await withCachedRecordRollback(records, actionWriteCacheKey(record.proposalId, record), record, () =>
    persistProposal(records, options, record, eventType, eventPayload)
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
  const record = options.kernelPersistence ? persistedActionPayload(outbox) : outbox;
  await withCachedRecordRollback(records, actionWriteCacheKey(record.outboxId, record), record, () =>
    persistExecutionOutbox(records, options, record, eventType, eventPayload, expectedClaim)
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
  const kernel = options.kernelPersistence;
  if (kernel) {
    const tenant = requiredActionWriteTenantScope(proposal);
    const dataset = platformDatasetKernelDatasetRefFromActionWriteProposalHistory(proposal);
    const actor = proposal.approvedBy ?? proposal.rejectedBy ?? proposal.withdrawnBy ?? proposal.requestedBy;
    await withActionProjectionLock(kernel, namespace, tenant, dataset, async () => {
      const activeViewProposals = await authoritativeProposalActiveView(records, options, proposal);
      const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(
        kernel,
        [{ kind: "governed-write.proposal.upsert", namespace, proposal, event }],
        platformDatasetKernelWriteProjectionFromActionWriteProposal(proposal, {
          generatedAt: new Date().toISOString(),
          actor,
          operation: eventType === "governed_write.proposal.created" ? "append" : "update",
          activeViewProposals
        }),
        { namespace, organizationId: tenant.organizationId, spaceId: tenant.spaceId, actor }
      );
      if (!projectionLedger.activeView) {
        throw new HttpRouteError("DatasetKernel governed write proposal did not publish an active view", 500);
      }
    });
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
  const kernel = options.kernelPersistence;
  if (kernel) {
    const tenant = requiredActionWriteTenantScope(outbox);
    const dataset = platformDatasetKernelDatasetRefFromActionWriteExecutionOutboxHistory(outbox);
    await withActionProjectionLock(kernel, namespace, tenant, dataset, async () => {
      const activeViewOutbox = await authoritativeOutboxActiveView(outboxRecords, options, outbox);
      const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(
        kernel,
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
        { namespace, organizationId: tenant.organizationId, spaceId: tenant.spaceId }
      );
      if (!projectionLedger.activeView) {
        throw new HttpRouteError("DatasetKernel governed write execution outbox did not publish an active view", 500);
      }
    });
    return;
  }
  await options.persistence?.upsertWriteExecutionOutbox(
    namespace,
    outbox,
    event,
    isCompleteClaimFence(expectedClaim) ? expectedClaim : undefined
  );
}

function withActionProjectionLock(
  persistence: PlatformPersistenceService,
  namespace: string,
  tenant: { organizationId: string; spaceId: string },
  dataset: PlatformDatasetKernelDatasetRef,
  publish: () => Promise<void>
): Promise<void> {
  if (!persistence.withAdvisoryLock) {
    throw new HttpRouteError("DatasetKernel governed write requires a durable projection lock", 503);
  }
  // The snapshot must be loaded after acquiring the same lock used by every writer of this head.
  const key = JSON.stringify([
    tenant.organizationId, tenant.spaceId, namespace, dataset.datasetId,
    ...platformDatasetKernelDatasetScopeFields.map(field => dataset[field] ?? "")
  ]);
  return persistence.withAdvisoryLock(`governed-write:projection:${key}`, publish);
}

export function isCompleteClaimFence(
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

export async function recordBlockedOutboxProjection(
  options: PlatformWriteProposalServicesOptions,
  outbox: WriteExecutionOutboxRecord,
  status: number
): Promise<void> {
  const event = outboxAuditEvent(proposalNamespace(options), outbox, "governed_write.execution_outbox.projection_blocked", {
    outboxStatus: outbox.status,
    projectionBlocked: true,
    status
  });
  event.createdAt = new Date().toISOString();
  if (options.kernelPersistence) {
    const tenant = requiredActionWriteTenantScope(outbox);
    await options.kernelPersistence.appendEvent({
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      namespace: event.namespace,
      area: "governed-write",
      recordId: event.subjectId,
      eventType: event.eventType,
      payload: event.payload
    });
  } else {
    await options.persistence?.appendWriteAuditEvent?.(event);
  }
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

async function runtimeAuthorizedRecords<T extends Parameters<typeof authorizeProposalActionRuntime>[0]>(records: T[], options: PlatformWriteProposalServicesOptions): Promise<T[]> {
  if (!options.actionRuntimeAuthority&&!options.nativeSourceAuthority&&!options.evidenceOriginAuthority&&!records.some(record=>actionEvidenceOrigin(record)!==undefined)) return records;
  const visible: T[] = [];
  const authorize = createProposalActionRuntimeBatch(options,"read");
  for (const record of records) {
    try {await authorize(record); visible.push(record);}
    catch (error) {if (![403, 404].includes((error as {status?: number}).status ?? 0)) throw error;}
  }
  return visible;
}
