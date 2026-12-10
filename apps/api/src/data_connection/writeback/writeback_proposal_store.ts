import type {
  DataConnectionConnectorWriteBackResponse,
  DataConnectionOperationRecord,
  DataConnectionWriteBackProposalDecisionRequest,
  DataConnectionWriteBackProposalDispatchReason,
  DataConnectionWriteBackProposalExecutionDispatch,
  DataConnectionWriteBackProposalFieldReconciliation,
  DataConnectionWriteBackProposalQueueSummary,
  DataConnectionWriteBackProposalReconcileRequest,
  DataConnectionWriteBackProposalRecord
} from "#shared/data-connection";
import { hasUnresolvedDataConnectionWriteBackDispatch } from "#shared/data-connection";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import {
  persistenceNamespace,
  PlatformPersistenceConflictError,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import { dataConnectionOperationWriteOperations } from "../storage/operation_store.js";

const DATA_CONNECTION_AREA = "data-connection";

export interface DataConnectionWriteBackProposalStore {
  write(proposal: DataConnectionWriteBackProposalRecord): Promise<void>;
  get(proposalId: string, filters?: DataConnectionProjectScope): Promise<DataConnectionWriteBackProposalRecord | null>;
  list(limit?: number, filters?: DataConnectionProjectScope): Promise<DataConnectionWriteBackProposalRecord[]>;
  summarize(now: string, filters?: DataConnectionProjectScope): Promise<DataConnectionWriteBackProposalQueueSummary>;
  listCandidates(
    selection: "runnable" | "non_runnable",
    dueAt: string,
    limit?: number,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionWriteBackProposalRecord[]>;
  decide(
    proposalId: string,
    decision: "approved" | "rejected",
    request: DataConnectionWriteBackProposalDecisionRequest,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionWriteBackProposalRecord | null>;
  /** The caller holds the proposal lock until the dispatch is committed. */
  beginExecution(
    proposal: DataConnectionWriteBackProposalRecord,
    dispatch: DataConnectionWriteBackProposalExecutionDispatch
  ): Promise<DataConnectionWriteBackProposalRecord>;
  recordExecution(
    proposalId: string,
    execution: DataConnectionWriteBackProposalExecutionUpdate,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionWriteBackProposalRecord>;
  reconcileRevision(
    proposalId: string,
    request: DataConnectionWriteBackProposalReconcileRequest,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionWriteBackProposalRecord | null>;
}

export interface DataConnectionWriteBackProposalExecutionUpdate {
  connector: DataConnectionConnectorWriteBackResponse;
  operation: DataConnectionOperationRecord;
  executedAt: string;
  executedBy?: string;
  executionReason?: string;
  dispatchId: string;
  uncertainReason?: DataConnectionWriteBackProposalDispatchReason;
}

export interface DataConnectionWriteBackProposalStoreOptions {
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
}

export function createDataConnectionWriteBackProposalStore(
  options: DataConnectionWriteBackProposalStoreOptions
): DataConnectionWriteBackProposalStore {
  const storage = options.storage ?? {};
  return {
    write: (proposal) => writeProposal(proposal, storage, options.persistence),
    get: (proposalId, filters = {}) => getProposal(proposalId, storage, options.persistence, filters),
    list: (limit = 30, filters = {}) => listProposals(storage, options.persistence, limit, filters),
    summarize: (now, filters = {}) => summarizeProposals(storage, options.persistence, now, filters),
    listCandidates: (selection, dueAt, limit = 10, filters = {}) =>
      listProposalCandidates(storage, options.persistence, selection, dueAt, limit, filters),
    decide: (proposalId, decision, request, filters = {}) =>
      decideProposal(proposalId, decision, request, storage, options.persistence, filters),
    beginExecution: (proposal, dispatch) => beginProposalExecution(proposal, dispatch, storage, options.persistence),
    recordExecution: (proposalId, execution, filters = {}) =>
      recordProposalExecution(proposalId, execution, storage, options.persistence, filters),
    reconcileRevision: (proposalId, request, filters = {}) =>
      reconcileProposalRevision(proposalId, request, storage, options.persistence, filters)
  };
}

async function writeProposal(
  proposal: DataConnectionWriteBackProposalRecord,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined
): Promise<void> {
  if (!persistence) return;
  const namespace = persistenceNamespace(storage.namespace);
  try {
    const audit = requireDedicatedDataConnectionWriteBackProposalPersistence(persistence);
    await writeProposalLifecycleBatch(persistence, [
        {
          kind: "data-connection.writeback-proposal.upsert",
          namespace,
          ...proposalTenantScope(proposal),
          proposal
        },
        {
          kind: "event.append",
          event: {
            namespace,
            ...proposalTenantScope(proposal),
            area: DATA_CONNECTION_AREA,
            eventType: "data_connection.writeback.proposal_recorded",
            recordId: proposal.proposalId,
            payload: {
              proposalId: proposal.proposalId,
              projectId: proposal.projectId,
              resourceId: proposal.resourceId,
              resourceType: proposal.resourceType,
              sourceTypeId: proposal.sourceTypeId,
              objectRef: proposal.objectRef,
              status: proposal.status,
              executionMode: proposal.executionMode,
              dryRun: proposal.dryRun,
              operationId: proposal.operationId,
              createdAt: proposal.createdAt
            }
          }
        }
      ]);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Persist Data Connection writeback proposal");
    throw error;
  }
}

async function listProposals(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  limit: number,
  filters: DataConnectionProjectScope
): Promise<DataConnectionWriteBackProposalRecord[]> {
  if (!persistence) return [];
  const namespace = persistenceNamespace(storage.namespace);
  const bounded = Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 30, 200));
  try {
    const audit = requireDedicatedDataConnectionWriteBackProposalPersistence(persistence);
    return (await audit.listWriteBackProposalsPage(namespace, { ...filters, limit: bounded })).proposals;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "List Data Connection writeback proposals");
    throw error;
  }
}

async function summarizeProposals(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  now: string,
  filters: DataConnectionProjectScope
): Promise<DataConnectionWriteBackProposalQueueSummary> {
  if (!persistence) return emptyWriteBackProposalSummary();
  const namespace = persistenceNamespace(storage.namespace);
  try {
    const audit = requireDedicatedDataConnectionWriteBackProposalPersistence(persistence);
    return audit.summarizeWriteBackProposals(namespace, { ...filters, now });
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Summarize Data Connection writeback proposals");
    throw error;
  }
}

async function listProposalCandidates(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  selection: "runnable" | "non_runnable",
  dueAt: string,
  limit: number,
  filters: DataConnectionProjectScope
): Promise<DataConnectionWriteBackProposalRecord[]> {
  if (!persistence) return [];
  const namespace = persistenceNamespace(storage.namespace);
  const bounded = Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 10, 50));
  try {
    const audit = requireDedicatedDataConnectionWriteBackProposalPersistence(persistence);
    return audit.listWriteBackProposalCandidates(namespace, { ...filters, selection, dueAt, limit: bounded });
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Select Data Connection writeback proposal candidates");
    throw error;
  }
}

function emptyWriteBackProposalSummary(): DataConnectionWriteBackProposalQueueSummary {
  return {
    total: 0,
    review: 0,
    approved: 0,
    runnable: 0,
    waitingRetry: 0,
    failed: 0,
    executed: 0,
    rejected: 0,
    fieldConflicts: 0,
    editedResolutions: 0,
    activity: []
  };
}

async function getProposal(
  proposalId: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionProjectScope
): Promise<DataConnectionWriteBackProposalRecord | null> {
  if (!persistence) return null;
  const namespace = persistenceNamespace(storage.namespace);
  try {
    const audit = requireDedicatedDataConnectionWriteBackProposalPersistence(persistence);
    const proposal = await audit.getWriteBackProposal(namespace, proposalId, filters);
    return proposal && proposalVisibleForScope(proposal, filters) ? proposal : null;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Read Data Connection writeback proposal");
    throw error;
  }
}

async function decideProposal(
  proposalId: string,
  decision: "approved" | "rejected",
  request: DataConnectionWriteBackProposalDecisionRequest,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionProjectScope
): Promise<DataConnectionWriteBackProposalRecord | null> {
  if (!persistence) return null;
  const namespace = persistenceNamespace(storage.namespace);
  try {
    const audit = requireDedicatedDataConnectionWriteBackProposalPersistence(persistence);
    const proposal = await audit.getWriteBackProposal(namespace, proposalId, filters);
    if (!proposal || !proposalVisibleForScope(proposal, filters)) return null;
    assertNoExecutionDispatch(proposal);
    if (proposal.status === decision) return proposal;
    const canReject = decision === "rejected" &&
      (proposal.status === "approved" || proposal.status === "blocked" || proposal.status === "execution_failed");
    if (proposal.status !== "dry_run_ready" && !canReject) {
      throw new PlatformPersistenceConflictError(`Data Connection writeback proposal ${proposalId} cannot be ${decision} from ${proposal.status}.`);
    }
    const decidedAt = new Date().toISOString();
    const updated: DataConnectionWriteBackProposalRecord = {
      ...proposal,
      status: decision,
      decidedAt,
      nextActions: decision === "approved"
        ? ["Approval recorded.", "Execute live write only with CODEBEAMER_ENABLE_WRITEBACK=true.", "Reconcile Codebeamer item state after execution."]
        : ["Approval rejected.", "Revise the proposed writeback and prepare a new dry-run proposal."],
      ...(decision === "approved" && request.actor ? { approvedBy: request.actor } : {}),
      ...(decision === "rejected" && request.actor ? { rejectedBy: request.actor } : {}),
      ...(request.reason ? { decisionReason: request.reason } : {}),
      ...(request.changeTicket ? { changeTicket: request.changeTicket } : {}),
      ...(decision === "approved" ? { nextRetryAt: undefined, retryAfterSeconds: undefined } : {})
    };
    await writeProposalLifecycleBatch(persistence, [
        {
          kind: "data-connection.writeback-proposal.upsert",
          namespace,
          ...proposalTenantScope(updated),
          proposal: updated
        },
        {
          kind: "event.append",
          event: {
            namespace,
            ...proposalTenantScope(updated),
            area: DATA_CONNECTION_AREA,
            eventType: `data_connection.writeback.proposal_${decision}`,
            recordId: proposalId,
            payload: {
              proposalId,
              decision,
              actor: request.actor,
              reason: request.reason,
              changeTicket: request.changeTicket,
              projectId: updated.projectId,
              resourceId: updated.resourceId,
              resourceType: updated.resourceType,
              sourceTypeId: updated.sourceTypeId,
              objectRef: updated.objectRef,
              operationId: updated.operationId,
              decidedAt
            }
          }
        }
      ]);
    return updated;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Decide Data Connection writeback proposal");
    throw error;
  }
}

async function beginProposalExecution(
  proposal: DataConnectionWriteBackProposalRecord,
  dispatch: DataConnectionWriteBackProposalExecutionDispatch,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined
): Promise<DataConnectionWriteBackProposalRecord> {
  if (!persistence) throw new Error("Data Connection writeback proposal persistence is unavailable");
  const namespace = persistenceNamespace(storage.namespace);
  const { proposalId } = proposal;
  try {
    const audit = requireDedicatedDataConnectionWriteBackProposalPersistence(persistence);
    const persisted = await audit.getWriteBackProposal(namespace, proposalId, proposal);
    if (!persisted || !proposalVisibleForScope(persisted, proposal)) {
      throw new PlatformPersistenceConflictError(`Data Connection writeback proposal ${proposalId} is no longer available.`);
    }
    assertNoExecutionDispatch(persisted);
    if (persisted.status !== "approved" && persisted.status !== "execution_failed") {
      throw new PlatformPersistenceConflictError(`Data Connection writeback proposal ${proposalId} must be approved or retryable before execution.`);
    }
    if (dispatch.state !== "dispatching") {
      throw new PlatformPersistenceConflictError(`Data Connection writeback proposal ${proposalId} must start in the dispatching state.`);
    }
    const updated: DataConnectionWriteBackProposalRecord = {
      ...persisted,
      executionDispatch: dispatch,
      nextRetryAt: undefined,
      retryAfterSeconds: undefined,
      nextActions: ["Live write dispatch started. Review and reconcile the connector state if no outcome is recorded."]
    };
    const tenant = proposalTenantScope(updated);
    await writeProposalLifecycleBatch(persistence, [
      { kind: "data-connection.writeback-proposal.upsert", namespace, ...tenant, proposal: updated },
      {
        kind: "event.append",
        event: {
          namespace,
          ...tenant,
          area: DATA_CONNECTION_AREA,
          eventType: "data_connection.writeback.proposal_dispatch_started",
          recordId: proposalId,
          payload: {
            proposalId,
            dispatchId: dispatch.dispatchId,
            startedAt: dispatch.startedAt,
            projectId: updated.projectId,
            resourceId: updated.resourceId,
            resourceType: updated.resourceType,
            sourceTypeId: updated.sourceTypeId,
            objectRef: updated.objectRef
          }
        }
      }
    ]);
    return updated;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Begin Data Connection writeback proposal execution");
    throw error;
  }
}

async function recordProposalExecution(
  proposalId: string,
  execution: DataConnectionWriteBackProposalExecutionUpdate,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionProjectScope
): Promise<DataConnectionWriteBackProposalRecord> {
  if (!persistence) throw new Error("Data Connection writeback proposal persistence is unavailable");
  const namespace = persistenceNamespace(storage.namespace);
  try {
    const audit = requireDedicatedDataConnectionWriteBackProposalPersistence(persistence);
    const proposal = await audit.getWriteBackProposal(namespace, proposalId, filters);
    if (!proposal || !proposalVisibleForScope(proposal, filters)) {
      throw new Error(`Data Connection writeback proposal ${proposalId} was not found`);
    }
    const dispatch = proposal.executionDispatch;
    if (!dispatch || dispatch.state !== "dispatching" || dispatch.dispatchId !== execution.dispatchId) {
      throw new PlatformPersistenceConflictError(`Data Connection writeback proposal ${proposalId} does not have the expected execution dispatch.`);
    }
    const blockedCount = execution.connector.writes.filter((write) => write.status === "blocked").length;
    const completedCount = execution.connector.writes.filter((write) => write.status === "completed").length;
    const uncertainReason = execution.uncertainReason
      ?? (blockedCount > 0 && completedCount > 0 ? "partial_completion" : undefined);
    const failed = blockedCount > 0 || uncertainReason !== undefined;
    const status = failed ? "execution_failed" : "execution_recorded";
    const attempt = {
      attemptId: execution.operation.operationId,
      operationId: execution.operation.operationId,
      status: failed ? "blocked" as const : "completed" as const,
      attemptedAt: execution.executedAt,
      ...(execution.executedBy ? { attemptedBy: execution.executedBy } : {}),
      recordCount: execution.connector.writes.length,
      completedCount,
      blockedCount,
      detail: execution.operation.detail,
      blockers: execution.operation.diagnostics,
      writes: execution.connector.writes
    };
    const updated: DataConnectionWriteBackProposalRecord = {
      ...proposal,
      status,
      executionMode: "live_write",
      dryRun: false,
      executionOperationId: execution.operation.operationId,
      executionDispatch: uncertainReason ? { ...dispatch, state: "uncertain", reason: uncertainReason } : undefined,
      nextActions: uncertainReason
        ? ["Review the live execution outcome and reconcile the connector state before any further writes."]
        : blockedCount
          ? ["Review live execution blockers.", "Reconcile Codebeamer item state before retrying.", "Retry this approved proposal after the blocker is resolved."]
          : ["Review execution evidence and reconcile the tracker item state."],
      recordCount: execution.connector.writes.length,
      blockedCount,
      completedCount,
      executionAttempts: [...(proposal.executionAttempts ?? []), attempt],
      ...(blockedCount && !uncertainReason ? retrySchedule(execution.executedAt, proposal.executionAttempts?.length ?? 0) : {
        nextRetryAt: undefined,
        retryAfterSeconds: undefined
      }),
      ...(failed ? {} : { executedAt: execution.executedAt }),
      ...(execution.executedBy ? { executedBy: execution.executedBy } : {}),
      ...(execution.executionReason ? { executionReason: execution.executionReason } : {})
    };
    await writeProposalLifecycleBatch(persistence, [
        ...dataConnectionOperationWriteOperations(namespace, execution.operation, updated),
        {
          kind: "data-connection.writeback-proposal.upsert",
          namespace,
          ...proposalTenantScope(updated),
          proposal: updated,
          expectedExecutionDispatchId: execution.dispatchId
        },
        {
          kind: "event.append",
          event: {
            namespace,
            ...proposalTenantScope(updated),
            area: DATA_CONNECTION_AREA,
            eventType: "data_connection.writeback.proposal_executed",
            recordId: proposalId,
            payload: {
              proposalId,
              operationId: execution.operation.operationId,
              executedBy: execution.executedBy,
              executionReason: execution.executionReason,
              projectId: updated.projectId,
              resourceId: updated.resourceId,
              resourceType: updated.resourceType,
              sourceTypeId: updated.sourceTypeId,
              objectRef: updated.objectRef,
              recordCount: updated.recordCount,
              completedCount: updated.completedCount,
              blockedCount: updated.blockedCount,
              status,
              attemptId: attempt.attemptId,
              dispatchId: execution.dispatchId,
              ...(uncertainReason !== undefined ? { uncertainReason } : {}),
              executedAt: execution.executedAt
            }
          }
        }
      ]);
    return updated;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Record Data Connection writeback proposal execution");
    throw error;
  }
}

async function reconcileProposalRevision(
  proposalId: string,
  request: DataConnectionWriteBackProposalReconcileRequest,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionProjectScope
): Promise<DataConnectionWriteBackProposalRecord | null> {
  if (!persistence) return null;
  const namespace = persistenceNamespace(storage.namespace);
  try {
    const audit = requireDedicatedDataConnectionWriteBackProposalPersistence(persistence);
    const proposal = await audit.getWriteBackProposal(namespace, proposalId, filters);
    if (!proposal || !proposalVisibleForScope(proposal, filters)) return null;
    assertNoExecutionDispatch(proposal);
    if (proposal.status !== "execution_failed") {
      throw new PlatformPersistenceConflictError(`Data Connection writeback proposal ${proposalId} has no failed execution to reconcile.`);
    }
    const latestAttempt = proposal.executionAttempts?.[proposal.executionAttempts.length - 1];
    const updates = latestAttempt?.writes
      ?.filter((write) => write.status === "blocked" && write.currentRevision !== undefined)
      .map((write) => ({
        recordId: write.recordId,
        objectRef: write.objectRef,
        currentRevision: write.currentRevision,
        fieldConflicts: write.fieldConflicts ?? []
      })) ?? [];
    if (!updates.length) {
      const error = new Error(`Data Connection writeback proposal ${proposalId} has no revision conflict to reconcile.`);
      (error as { status?: number }).status = 409;
      throw error;
    }
    const fieldReconciliations = fieldReconciliationsFromRequest(request, updates);
    const acceptedCurrentFields = new Map(
      fieldReconciliations
        .filter((reconciliation) => reconciliation.action === "accept_current")
        .map((reconciliation) => [`${reconciliation.recordId ?? ""}:${reconciliation.field}`, reconciliation])
    );
    const resolvedFields = new Map(
      fieldReconciliations
        .filter((reconciliation) => reconciliation.action === "use_value")
        .map((reconciliation) => [`${reconciliation.recordId ?? ""}:${reconciliation.field}`, reconciliation])
    );
    const updatedRecords = proposal.records.map((record) => {
      const update = updates.find((candidate) => writeMatchesProposalRecord(candidate.recordId, candidate.objectRef, record.recordId));
      if (!update) return record;
      const fields = { ...record.fields };
      const currentFields = { ...(record.currentFields ?? {}) };
      for (const field of Object.keys(record.fields)) {
        const reconciliation = acceptedCurrentFields.get(`${record.recordId ?? ""}:${field}`);
        if (reconciliation) {
          delete fields[field];
          if (reconciliation.currentValue !== undefined) currentFields[field] = reconciliation.currentValue;
          continue;
        }
        const resolved = resolvedFields.get(`${record.recordId ?? ""}:${field}`);
        if (resolved) fields[field] = resolved.resolvedValue;
      }
      return {
        ...record,
        expectedRevision: update.currentRevision,
        fields,
        ...(Object.keys(currentFields).length ? { currentFields } : {})
      };
    });
    const changed = updatedRecords.some((record, index) =>
      record.expectedRevision !== proposal.records[index]?.expectedRevision
      || Object.keys(record.fields).length !== Object.keys(proposal.records[index]?.fields ?? {}).length
    );
    if (!changed) {
      const error = new Error(`Data Connection writeback proposal ${proposalId} revision conflict did not match proposal records.`);
      (error as { status?: number }).status = 409;
      throw error;
    }
    const reconciledAt = new Date().toISOString();
    const updated: DataConnectionWriteBackProposalRecord = {
      ...proposal,
      status: "approved",
      records: updatedRecords,
      nextActions: [
        "Revision conflict reconciled from latest Codebeamer state.",
        "Retry this approved proposal.",
        "Review execution evidence after the next live attempt."
      ],
      reconciledAt,
      nextRetryAt: undefined,
      retryAfterSeconds: undefined,
      ...(fieldReconciliations.length ? { fieldReconciliations } : {}),
      ...(request.actor ? { reconciledBy: request.actor } : {}),
      ...(request.reason ? { reconciliationReason: request.reason } : {})
    };
    await writeProposalLifecycleBatch(persistence, [
        {
          kind: "data-connection.writeback-proposal.upsert",
          namespace,
          ...proposalTenantScope(updated),
          proposal: updated
        },
        {
          kind: "event.append",
          event: {
            namespace,
            ...proposalTenantScope(updated),
            area: DATA_CONNECTION_AREA,
            eventType: "data_connection.writeback.proposal_revision_reconciled",
            recordId: proposalId,
            payload: {
              proposalId,
              actor: request.actor,
              reason: request.reason,
              projectId: updated.projectId,
              resourceId: updated.resourceId,
              resourceType: updated.resourceType,
              sourceTypeId: updated.sourceTypeId,
              objectRef: updated.objectRef,
              operationId: updated.operationId,
              reconciledAt,
              revisions: updates.map(({ fieldConflicts: _fieldConflicts, ...revision }) => revision),
              ...(fieldReconciliations.length ? { fieldReconciliations } : {})
            }
          }
        }
      ]);
    return updated;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Reconcile Data Connection writeback proposal revision");
    throw error;
  }
}

function fieldReconciliationsFromRequest(
  request: DataConnectionWriteBackProposalReconcileRequest,
  updates: Array<{
    fieldConflicts: NonNullable<NonNullable<DataConnectionWriteBackProposalRecord["executionAttempts"]>[number]["writes"]>[number]["fieldConflicts"];
    recordId?: string;
  }>
): DataConnectionWriteBackProposalFieldReconciliation[] {
  const requested = request.fieldResolutions ?? [];
  return updates.flatMap((update) => (update.fieldConflicts ?? []).map((conflict) => {
    const matched = requested.find((resolution) =>
      resolution.field === conflict.field && (!resolution.recordId || resolution.recordId === update.recordId)
    );
    const action = matched?.action ?? "keep_proposed";
    return {
      ...(update.recordId ? { recordId: update.recordId } : {}),
      field: conflict.field,
      action,
      ...(conflict.proposedValue !== undefined ? { proposedValue: conflict.proposedValue } : {}),
      ...(conflict.currentValue !== undefined ? { currentValue: conflict.currentValue } : {}),
      ...(conflict.baselineValue !== undefined ? { baselineValue: conflict.baselineValue } : {}),
      ...(action === "use_value" && matched?.resolvedValue !== undefined ? { resolvedValue: matched.resolvedValue } : {})
    };
  }));
}

async function writeProposalLifecycleBatch(
  persistence: PlatformPersistenceService,
  operations: PlatformPersistenceWriteOperation[]
): Promise<void> {
  await persistence.writeBatch(operations);
}

function assertNoExecutionDispatch(proposal: DataConnectionWriteBackProposalRecord): void {
  if (hasUnresolvedDataConnectionWriteBackDispatch(proposal)) {
    throw new PlatformPersistenceConflictError(
      `Data Connection writeback proposal ${proposal.proposalId} has an unresolved execution dispatch. Review and reconcile the connector state.`
    );
  }
}

function writeMatchesProposalRecord(
  writeRecordId: string | undefined,
  writeObjectRef: string | undefined,
  proposalRecordId: string | undefined
): boolean {
  if (!proposalRecordId) return false;
  if (writeRecordId === proposalRecordId) return true;
  return writeObjectRef === `item:${proposalRecordId}`;
}

function proposalVisibleForScope(
  proposal: DataConnectionWriteBackProposalRecord,
  filters: DataConnectionProjectScope
): boolean {
  if (filters.projectId && proposal.projectId !== filters.projectId) return false;
  if (filters.resourceId && proposal.resourceId !== filters.resourceId) return false;
  if (filters.resourceType && proposal.resourceType !== filters.resourceType) return false;
  if (filters.organizationId && proposal.organizationId !== filters.organizationId) return false;
  if (filters.spaceId && proposal.spaceId !== filters.spaceId) return false;
  return true;
}

function proposalTenantScope(proposal: DataConnectionWriteBackProposalRecord | undefined): Pick<DataConnectionProjectScope, "organizationId" | "spaceId"> {
  return {
    ...(proposal?.organizationId ? { organizationId: proposal.organizationId } : {}),
    ...(proposal?.spaceId ? { spaceId: proposal.spaceId } : {})
  };
}

function requireDedicatedDataConnectionWriteBackProposalPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["dataConnectionAudit"]> {
  if (!persistence.dataConnectionAudit) {
    const error = new Error("Data Connection writeback proposal persistence is unavailable");
    (error as { status?: number }).status = 503;
    throw error;
  }
  return persistence.dataConnectionAudit;
}

function retrySchedule(executedAt: string, previousAttemptCount: number): Pick<DataConnectionWriteBackProposalRecord, "nextRetryAt" | "retryAfterSeconds"> {
  const retryAfterSeconds = Math.min(300 * (2 ** Math.max(0, previousAttemptCount)), 3600);
  const executedAtMs = Date.parse(executedAt);
  const baseMs = Number.isFinite(executedAtMs) ? executedAtMs : Date.now();
  return {
    retryAfterSeconds,
    nextRetryAt: new Date(baseMs + retryAfterSeconds * 1000).toISOString()
  };
}
