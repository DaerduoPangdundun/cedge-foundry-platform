import { randomUUID } from "node:crypto";
import type {
  DataConnectionConnectorDiagnostic,
  DataConnectionConnectorWriteBackResponse,
  DataConnectionOperationRecord,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionWriteBackProposal,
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
import type { DataConnectionWriteBackProposalStore } from "./writeback_proposal_store.js";

export interface DataConnectionWriteBackOptions {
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
  const now = options.now ?? (() => new Date().toISOString());
  const randomId = options.randomId ?? randomUUID;
  const adapter = createDataConnectionConnectorRegistry({ adapters: options.adapters })
    .findBySourceTypeId(request.sourceTypeId);
  const source = sourceForWriteBack(registry, request);
  const branchWritebackBlocked = branchWritebackBlocker(registry, request);
  const connector = branchWritebackBlocked
    ? blockedBranchWriteBackResponse(
        request,
        adapter?.manifest.id ?? "unknown.connector",
        now(),
        branchWritebackBlocked
      )
    : adapter?.writeback
    ? await adapter.writeback.execute({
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
    })
    : unsupportedWriteBackResponse(request, adapter?.manifest.id ?? "unknown.connector", now());

  const createdAt = now();
  const proposal = writeBackProposal(request, connector, source, createdAt, randomId);
  const operation = writeBackOperationRecord(registry, request, connector, source, proposal, createdAt, randomId);
  await operationStore.write(operation, request);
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

export async function executeApprovedDataConnectionWriteBackProposal(
  operationStore: DataConnectionOperationStore,
  proposalStore: DataConnectionWriteBackProposalStore,
  registry: DataConnectionRegistryResponse,
  proposal: DataConnectionWriteBackProposalRecord,
  request: DataConnectionWriteBackProposalExecutionRequest,
  options: DataConnectionWriteBackOptions
): Promise<DataConnectionWriteBackProposalExecutionResponse> {
  const now = options.now ?? (() => new Date().toISOString());
  const randomId = options.randomId ?? randomUUID;
  const adapter = createDataConnectionConnectorRegistry({ adapters: options.adapters })
    .findBySourceTypeId(proposal.sourceTypeId);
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
  const branchWritebackBlocked = branchWritebackBlocker(registry, writeBackRequest);
  const connector = branchWritebackBlocked
    ? blockedBranchWriteBackResponse(
        writeBackRequest,
        adapter?.manifest.id ?? "unknown.connector",
        now(),
        branchWritebackBlocked
      )
    : adapter?.writeback
    ? await adapter.writeback.execute({
      operation: "writeBackRecords",
      connectorId: adapter.manifest.id,
      sourceTypeId: adapter.manifest.sourceTypeId,
      idempotencyKey: writeBackRequest.idempotencyKey,
      objectRef: writeBackRequest.objectRef,
      action: writeBackRequest.action,
      records: writeBackRequest.records,
      dryRun: false,
      justification: writeBackRequest.justification,
      ...(writeBackRequest.projectId ? { projectId: writeBackRequest.projectId } : {}),
      ...(writeBackRequest.resourceId ? { resourceId: writeBackRequest.resourceId } : {}),
      ...(writeBackRequest.resourceType ? { resourceType: writeBackRequest.resourceType } : {}),
      ...(writeBackRequest.organizationId ? { organizationId: writeBackRequest.organizationId } : {}),
      ...(writeBackRequest.spaceId ? { spaceId: writeBackRequest.spaceId } : {}),
      ...(writeBackRequest.branchName ? { branchName: writeBackRequest.branchName } : {}),
      ...(writeBackRequest.requestedBy ? { requestedBy: writeBackRequest.requestedBy } : {})
    })
    : unsupportedWriteBackResponse(writeBackRequest, adapter?.manifest.id ?? "unknown.connector", now());

  const createdAt = now();
  const operation = writeBackOperationRecord(registry, writeBackRequest, connector, source, proposal, createdAt, randomId);
  await operationStore.write(operation, writeBackRequest);
  const updatedProposal = await proposalStore.recordExecution(proposal.proposalId, {
    connector,
    operation,
    executedAt: createdAt,
    executedBy: request.actor,
    executionReason: request.reason
  }, proposal);
  return {
    ok: connector.ok,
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

function blockedBranchWriteBackResponse(
  request: DataConnectionWriteBackRequest,
  connectorId: string,
  generatedAt: string,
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
      code: "connector.writeback.branch_isolation_unavailable",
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

function unsupportedWriteBackResponse(
  request: DataConnectionWriteBackRequest,
  connectorId: string,
  generatedAt: string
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
      code: "connector.writeback.unsupported",
      message: `Connector ${request.sourceTypeId} does not implement governed writeback.`
    }],
    action: request.action,
    dryRun: request.dryRun ?? true,
    writes: request.records.map((record) => ({
      ...(record.recordId ? { recordId: record.recordId } : {}),
      objectRef: request.objectRef,
      status: "blocked",
      dryRun: request.dryRun ?? true,
      detail: `Connector ${request.sourceTypeId} does not implement governed writeback.`,
      blockers: [`Connector ${request.sourceTypeId} does not implement governed writeback.`]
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
