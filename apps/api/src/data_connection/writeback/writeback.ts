import { randomUUID } from "node:crypto";
import type {
  DataConnectionConnectorDiagnostic,
  DataConnectionConnectorWriteBackResponse,
  DataConnectionOperationRecord,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionWriteBackProposal,
  DataConnectionWriteBackProposalDispatchReason,
  DataConnectionWriteBackProposalExecutionRequest,
  DataConnectionWriteBackProposalExecutionResponse,
  DataConnectionWriteBackProposalRecord,
  DataConnectionWriteBackRequest,
  DataConnectionWriteBackResponse
} from "#shared/data-connection";
import { dataConnectionScopeFromRecord } from "../scope/scope.js";
import type { DataConnectionConnectorAdapter } from "../connectors/adapter.js";
import { createDataConnectionConnectorRegistry } from "../connectors/registry.js";
import type { DataConnectionOperationStore } from "../storage/operation_store.js";
import { DataConnectionWriteBackDispatchConflict } from "./writeback_proposal_dispatch.js";
import type { DataConnectionWriteBackProposalStore } from "./writeback_proposal_store.js";

export interface DataConnectionWriteBackOptions {
  /** Trusted current source runtime reauthorization, including the admitted installation epoch. */
  authorize?: () => Promise<void>;
  adapters: DataConnectionConnectorAdapter[];
  proposalStore?: DataConnectionWriteBackProposalStore;
  now?: () => string;
  randomId?: () => string;
}

export async function executeDataConnectionWriteBackForRegistry(
  operationStore: DataConnectionOperationStore,
  registry: DataConnectionRegistryResponse,
  request: DataConnectionWriteBackRequest,
  options: DataConnectionWriteBackOptions
): Promise<DataConnectionWriteBackResponse> {
  if (request.dryRun === false) {
    throw new DataConnectionWriteBackDispatchConflict("Create and approve a writeback proposal before executing a live mutation.");
  }
  request = { ...request, dryRun: true };
  await options.authorize?.();
  const now = options.now ?? (() => new Date().toISOString());
  const randomId = options.randomId ?? randomUUID;
  const source = sourceForWriteBack(registry, request);
  const result = await connectorWriteBack(registry, request, options.adapters, now);
  const connector = writeBackResponseMatchesRequest(result, request) ? result : blockedWriteBackResponse(
    request, result?.connectorId ?? "unknown.connector", now(), "connector.writeback.invalid_response",
    "The dry-run response did not provide a valid result for each proposed record."
  );

  const createdAt = now();
  await options.authorize?.();
  const proposal = writeBackProposal(request, connector, source, createdAt, randomId);
  const operation = writeBackOperationRecord(registry, request, connector, source, proposal, createdAt, randomId);
  await operationStore.write(operation, request);
  await options.authorize?.();
  await options.proposalStore?.write(writeBackProposalRecord(request, connector, source, proposal, operation));
  return {
    ok: connector.ok,
    kind: "data_connection_writeback",
    generatedAt: connector.generatedAt,
    proposal,
    connector,
    operation,
    summary: {
      requested: connector.writes.length,
      completed: connector.writes.filter((write) => write.status === "completed").length,
      blocked: connector.writes.filter((write) => write.status === "blocked").length,
      dryRun: connector.dryRun
    }
  };
}

function writeBackProposalRecord(
  request: DataConnectionWriteBackRequest,
  connector: DataConnectionConnectorWriteBackResponse,
  source: DataConnectionSource | undefined,
  proposal: DataConnectionWriteBackProposal,
  operation: DataConnectionOperationRecord
): DataConnectionWriteBackProposalRecord {
  return {
    ...proposal,
    ...dataConnectionScopeFromRecord(request),
    ...(request.branchName ? { branchName: request.branchName } : {}),
    sourceTypeId: request.sourceTypeId,
    objectRef: request.objectRef,
    ...(source ? { sourceId: source.id } : {}),
    operationId: operation.operationId,
    action: request.action,
    records: request.records,
    recordCount: connector.writes.length,
    blockedCount: connector.writes.filter((write) => write.status === "blocked").length,
    completedCount: connector.writes.filter((write) => write.status === "completed").length
  };
}

export async function prepareApprovedDataConnectionWriteBackProposal(
  proposalStore: DataConnectionWriteBackProposalStore,
  registry: DataConnectionRegistryResponse,
  proposal: DataConnectionWriteBackProposalRecord,
  request: DataConnectionWriteBackProposalExecutionRequest,
  options: DataConnectionWriteBackOptions
): Promise<() => Promise<DataConnectionWriteBackProposalExecutionResponse>> {
  await options.authorize?.();
  const now = options.now ?? (() => new Date().toISOString());
  const randomId = options.randomId ?? randomUUID;
  const writeBackRequest: DataConnectionWriteBackRequest = {
    sourceTypeId: proposal.sourceTypeId,
    idempotencyKey: `writeback-proposal:${proposal.proposalId}`,
    objectRef: proposal.objectRef,
    action: proposal.action,
    records: proposal.records,
    dryRun: false,
    ...(request.reason ?? proposal.decisionReason ? { justification: request.reason ?? proposal.decisionReason } : {}),
    ...(request.actor ? { requestedBy: request.actor } : {}),
    ...(proposal.projectId ? { projectId: proposal.projectId } : {}),
    ...(proposal.resourceId ? { resourceId: proposal.resourceId } : {}),
    ...(proposal.resourceType ? { resourceType: proposal.resourceType } : {}),
    ...(proposal.organizationId ? { organizationId: proposal.organizationId } : {}),
    ...(proposal.spaceId ? { spaceId: proposal.spaceId } : {}),
    ...(proposal.branchName ? { branchName: proposal.branchName } : {})
  };
  const source = sourceForWriteBack(registry, writeBackRequest);
  const dispatchId = randomId();
  await proposalStore.beginExecution(proposal, { dispatchId, startedAt: now(), state: "dispatching" });

  return async () => {
    const { connector, uncertainReason } = await approvedConnectorWriteBack(registry, writeBackRequest, options.adapters, now);
    const createdAt = now();
    await options.authorize?.();
    const operation = writeBackOperationRecord(registry, writeBackRequest, connector, source, proposal, createdAt, () => dispatchId);
    const updatedProposal = await proposalStore.recordExecution(proposal.proposalId, {
      connector,
      operation,
      dispatchId,
      uncertainReason,
      executedAt: createdAt,
      executedBy: request.actor,
      executionReason: request.reason
    }, proposal);
    return {
      ok: connector.ok && !uncertainReason,
      kind: "data_connection_writeback_proposal_execution",
      generatedAt: connector.generatedAt,
      proposal: updatedProposal,
      connector,
      operation,
      summary: {
        requested: connector.writes.length,
        completed: connector.writes.filter((write) => write.status === "completed").length,
        blocked: connector.writes.filter((write) => write.status === "blocked").length,
        dryRun: connector.dryRun
      }
    };
  };
}

async function approvedConnectorWriteBack(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionWriteBackRequest,
  adapters: DataConnectionConnectorAdapter[],
  now: () => string
): Promise<{ connector: DataConnectionConnectorWriteBackResponse; uncertainReason?: DataConnectionWriteBackProposalDispatchReason }> {
  let connector: DataConnectionConnectorWriteBackResponse;
  try {
    connector = await connectorWriteBack(registry, request, adapters, now);
  } catch {
    return {
      connector: blockedWriteBackResponse(request, "unknown.connector", now(), "connector.writeback.outcome_unknown",
        "The connector returned no confirmed outcome. Review the remote record before proceeding."),
      uncertainReason: "connector_outcome_unknown"
    };
  }
  if (!writeBackResponseMatchesRequest(connector, request)) {
    return {
      connector: blockedWriteBackResponse(request, connector?.connectorId ?? "unknown.connector", now(), "connector.writeback.invalid_response",
        "The connector response did not confirm a valid outcome for each record."),
      uncertainReason: "invalid_connector_response"
    };
  }
  if (connector.writes.some((write) => write.outcomeUncertain)) {
    return { connector, uncertainReason: "connector_outcome_unknown" };
  }
  if (connector.writes.some((write) => write.status === "completed") && connector.writes.some((write) => write.status === "blocked")) {
    return { connector, uncertainReason: "partial_completion" };
  }
  return { connector };
}

function writeBackResponseMatchesRequest(
  connector: DataConnectionConnectorWriteBackResponse,
  request: DataConnectionWriteBackRequest
): boolean {
  const dryRun = request.dryRun ?? true;
  return connector?.operation === "writeBackRecords" && connector.action === request.action && connector.dryRun === dryRun &&
    typeof connector.generatedAt === "string" && Array.isArray(connector.diagnostics) && Array.isArray(connector.writes) &&
    connector.writes.length === request.records.length && connector.writes.every((write) =>
      write && write.dryRun === dryRun && Array.isArray(write.blockers) &&
      (write.status === "blocked" || (write.status === "completed" && !write.outcomeUncertain))
    ) && connector.ok === (connector.writes.length > 0 && connector.writes.every((write) => write.status === "completed"));
}

async function connectorWriteBack(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionWriteBackRequest,
  adapters: DataConnectionConnectorAdapter[],
  now: () => string
): Promise<DataConnectionConnectorWriteBackResponse> {
  const adapter = createDataConnectionConnectorRegistry({ adapters }).findBySourceTypeId(request.sourceTypeId);
  const connectorId = adapter?.manifest.id ?? "unknown.connector";
  const branchBlocker = branchWritebackBlocker(registry, request);
  if (branchBlocker) {
    return blockedWriteBackResponse(request, connectorId, now(), "connector.writeback.branch_isolation_unavailable", branchBlocker);
  }
  if (!adapter?.writeback) {
    return blockedWriteBackResponse(request, connectorId, now(), "connector.writeback.unsupported",
      `Connector ${request.sourceTypeId} does not implement governed writeback.`);
  }
  return adapter.writeback.execute({
    operation: "writeBackRecords",
    connectorId: adapter.manifest.id,
    sourceTypeId: adapter.manifest.sourceTypeId,
    ...(request.idempotencyKey ? { idempotencyKey: request.idempotencyKey } : {}),
    objectRef: request.objectRef,
    action: request.action,
    records: request.records,
    dryRun: request.dryRun,
    justification: request.justification,
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    ...(request.organizationId ? { organizationId: request.organizationId } : {}),
    ...(request.spaceId ? { spaceId: request.spaceId } : {}),
    ...(request.branchName ? { branchName: request.branchName } : {}),
    ...(request.requestedBy ? { requestedBy: request.requestedBy } : {})
  });
}

function sourceForWriteBack(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionWriteBackRequest
): DataConnectionSource | undefined {
  return registry.sources.find((source) =>
    source.kind === request.sourceTypeId &&
    (source.objectRefs?.includes(request.objectRef) || source.id === request.objectRef)
  ) ?? registry.sources.find((source) => source.kind === request.sourceTypeId);
}

function branchWritebackBlocker(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionWriteBackRequest
): string | undefined {
  if (!request.branchName) return undefined;
  const sourceType = registry.sourceTypes?.find((candidate) =>
    candidate.id === request.sourceTypeId
  );
  if (sourceType?.capabilities.includes("governed_branch_writeback")) return undefined;
  return `Connector ${request.sourceTypeId} does not advertise governed_branch_writeback for branch '${request.branchName}'.`;
}

function blockedWriteBackResponse(
  request: DataConnectionWriteBackRequest,
  connectorId: string,
  generatedAt: string,
  code: string,
  blocker: string
): DataConnectionConnectorWriteBackResponse {
  return {
    ok: false,
    kind: "data_connection_connector_response",
    generatedAt,
    connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "writeBackRecords",
    diagnostics: [{
      severity: "error",
      code,
      message: blocker
    }],
    action: request.action,
    dryRun: request.dryRun ?? true,
    writes: request.records.map((record) => ({
      ...(record.recordId ? { recordId: record.recordId } : {}),
      objectRef: request.objectRef,
      status: "blocked",
      dryRun: request.dryRun ?? true,
      detail: blocker,
      blockers: [blocker]
    }))
  };
}

function writeBackOperationRecord(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionWriteBackRequest,
  connector: DataConnectionConnectorWriteBackResponse,
  source: DataConnectionSource | undefined,
  proposal: DataConnectionWriteBackProposal,
  createdAt: string,
  randomId: () => string
): DataConnectionOperationRecord {
  const blocked = connector.writes.some((write) => write.status === "blocked");
  return {
    operationId: randomId(),
    ...dataConnectionScopeFromRecord(request),
    operationType: "writeback_records",
    targetKind: "connector_object",
    targetId: request.objectRef,
    targetName: source?.name ?? request.objectRef,
    ...(source ? { sourceId: source.id } : {}),
    status: blocked ? "blocked" : "completed",
    detail: writeBackOperationDetail(connector, proposal),
    diagnostics: writeBackDiagnostics(connector),
    icon: blocked ? "error" : connector.dryRun ? "clipboard" : "edit",
    writeBackProposal: {
      proposalId: proposal.proposalId,
      status: proposal.status,
      executionMode: proposal.executionMode,
      approvalRequired: proposal.approvalRequired
    },
    createdAt,
    finishedAt: createdAt,
    provenance: {
      provider: "data_connection_operation",
      registryVersion: registry.version,
      configurationMode: registry.configuration.mode,
      ...(request.requestedBy ? { requestedBy: request.requestedBy } : {})
    }
  };
}

function writeBackProposal(
  request: DataConnectionWriteBackRequest,
  connector: DataConnectionConnectorWriteBackResponse,
  source: DataConnectionSource | undefined,
  createdAt: string,
  randomId: () => string
): DataConnectionWriteBackProposal {
  const blocked = connector.writes.some((write) => write.status === "blocked");
  const dryRun = connector.dryRun;
  return {
    proposalId: `dcwb-${randomId()}`,
    status: blocked ? "blocked" : dryRun ? "dry_run_ready" : "execution_recorded",
    approvalRequired: true,
    executionMode: dryRun ? "dry_run" : "live_write",
    title: `${request.action === "create" ? "Create" : "Update"} ${source?.name ?? request.objectRef}`,
    target: request.objectRef,
    ...(request.requestedBy ? { requestedBy: request.requestedBy } : {}),
    createdAt,
    dryRun,
    nextActions: blocked
      ? ["Resolve connector blockers before requesting approval."]
      : dryRun
        ? ["Review the dry-run result.", "Request approval before live Codebeamer mutation.", "Execute only with CODEBEAMER_ENABLE_WRITEBACK=true."]
        : ["Review execution evidence and reconcile the tracker item state."]
  };
}

function writeBackOperationDetail(
  connector: DataConnectionConnectorWriteBackResponse,
  proposal: DataConnectionWriteBackProposal
): string {
  const completed = connector.writes.filter((write) => write.status === "completed").length;
  const blocked = connector.writes.filter((write) => write.status === "blocked").length;
  const firstDetail = connector.writes[0]?.detail;
  const proposalDetail = `Proposal ${proposal.proposalId} is ${proposal.status.replace(/_/g, " ")}.`;
  return firstDetail
    ? `${firstDetail} (${completed} completed, ${blocked} blocked). ${proposalDetail}`
    : `Connector writeback ${connector.operation} finished with ${completed} completed and ${blocked} blocked record(s). ${proposalDetail}`;
}

function writeBackDiagnostics(connector: DataConnectionConnectorWriteBackResponse): string[] {
  return [
    ...connector.diagnostics.map(diagnosticMessage),
    ...connector.writes.flatMap((write) => write.blockers)
  ];
}

function diagnosticMessage(diagnostic: DataConnectionConnectorDiagnostic): string {
  return diagnostic.target ? `${diagnostic.target}: ${diagnostic.message}` : diagnostic.message;
}
