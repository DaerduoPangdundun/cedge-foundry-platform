import type {
  ActionDataConnectionExecutorBinding,
  WriteExecutionOutboxRecord,
  WriteExecutorDryRunResult,
  WriteExecutorExecutionResult,
  WriteProposalAction,
  WriteProposalRecord
} from "#shared/actions";
import type {
  DataConnectionSource,
  DataConnectionWriteBackRequest
} from "#shared/data-connection";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import type {
  PlatformGovernedWriteExecutor,
  PlatformGovernedWriteExecutorReadiness
} from "../proposals/write_proposal_service.js";

const EXECUTOR_NAME = "data_connection_writeback";
const PREVIEW_KIND = "action_data_connection_writeback";
const CURRENT_OBJECT_EDIT_MAX_BYTES = 3 * 1024 * 1024;

interface DataConnectionOntologyEditPreview {
  kind: typeof PREVIEW_KIND;
  source: {
    sourceId: string;
    sourceTypeId: string;
    objectRef: string;
  };
  request: DataConnectionWriteBackRequest;
  createdObjects?: Array<{
    editId: string;
    objectTypeId: string;
  }>;
}

export function createDataConnectionOntologyEditExecutor(
  dataConnection: DataConnectionService
): PlatformGovernedWriteExecutor {
  return {
    name: EXECUTOR_NAME,
    readiness: proposalReadiness,
    dryRun: async (proposal) => buildDryRun(dataConnection, proposal),
    execute: async (outbox, options) => executeWriteBack(dataConnection, outbox, options)
  };
}

function proposalReadiness(proposal: WriteProposalRecord): PlatformGovernedWriteExecutorReadiness {
  const blockers = bindingBlockers(proposal.executorBinding?.dataConnection, proposal);
  return {
    blockers,
    checks: blockers.length ? [] : [
      "Verified immutable Data Connection executor binding.",
      proposal.inlineEditBatch
        ? "Verified explicit tenant scope and one bulk inline-edit mutation request."
        : proposal.actions.filter((action) => action.ruleKind === proposal.executorBinding?.dataConnection?.action).length > 1
          ? "Verified explicit tenant scope and reconciliation-governed multi-record mutation."
          : "Verified explicit tenant scope and single-record object mutation."
    ]
  };
}

async function buildDryRun(
  dataConnection: DataConnectionService,
  proposal: WriteProposalRecord
): Promise<WriteExecutorDryRunResult> {
  const checkedAt = new Date().toISOString();
  const binding = proposal.executorBinding?.dataConnection;
  const blockers = bindingBlockers(binding, proposal);
  if (!binding || blockers.length) {
    return dryRunResult(proposal, checkedAt, blockers);
  }

  const registry = await dataConnection.registry({
    projectId: proposal.projectId,
    resourceId: proposal.resourceId,
    resourceType: proposal.resourceType,
    actor: proposal.requestedBy,
    organizationId: proposal.organizationId,
    spaceId: proposal.spaceId,
    sourceAccessMode: "operate"
  });
  const sourceType = registry.sourceTypes?.find((candidate) => candidate.id === binding.sourceTypeId);
  const source = registry.sources.find((candidate) => candidate.id === binding.sourceId);
  blockers.push(...registryBindingBlockers(binding, sourceType?.capabilities ?? [], source));
  if (!dataConnection.writeBackRecords) {
    blockers.push("Data Connection service does not expose governed writeBackRecords.");
  }
  if (blockers.length) return dryRunResult(proposal, checkedAt, blockers);

  const request = writeBackRequest(proposal, binding);
  const preview: DataConnectionOntologyEditPreview = {
    kind: PREVIEW_KIND,
    source: {
      sourceId: binding.sourceId,
      sourceTypeId: binding.sourceTypeId,
      objectRef: binding.objectRef
    },
    request,
    ...(binding.action === "create" && binding.createdObjectTypeId
      ? {
          createdObjects: dataConnectionObjectActions(proposal, binding).map((action) => ({
            editId: action.id,
            objectTypeId: binding.createdObjectTypeId!
          }))
        }
      : {})
  };
  return {
    ok: true,
    checkedAt,
    executorName: EXECUTOR_NAME,
    operation: proposal.operation,
    method: "POST",
    endpoint: "data-connection/writeback-records",
    payloadPreview: preview,
    blockers: [],
    warnings: [],
    realWriteEnabled: false,
    mutationSubmitted: false
  };
}

async function executeWriteBack(
  dataConnection: DataConnectionService,
  outbox: WriteExecutionOutboxRecord,
  options?: { signal?: AbortSignal }
): Promise<WriteExecutorExecutionResult> {
  const executedAt = new Date().toISOString();
  const preview = parsedPreview(outbox.executorDryRun?.payloadPreview);
  const blockers = executionPreviewBlockers(outbox, preview);
  if (!preview || blockers.length || !dataConnection.writeBackRecords) {
    if (!dataConnection.writeBackRecords) {
      blockers.push("Data Connection service does not expose governed writeBackRecords.");
    }
    return {
      ok: false,
      executed: false,
      executedAt,
      executorName: EXECUTOR_NAME,
      operation: outbox.operation,
      mutationSubmitted: false,
      retryable: false,
      blockers,
      warnings: []
    };
  }
  if (options?.signal?.aborted) {
    return {
      ok: false,
      executed: false,
      executedAt,
      executorName: EXECUTOR_NAME,
      operation: outbox.operation,
      mutationSubmitted: false,
      retryable: true,
      blockers: ["Action execution was cancelled before Data Connection mutation submission."],
      warnings: []
    };
  }
  try {
    const registry = await dataConnection.registry({
      projectId: outbox.projectId,
      resourceId: outbox.resourceId,
      resourceType: outbox.resourceType,
      actor: outbox.requestedBy,
      organizationId: outbox.organizationId,
      spaceId: outbox.spaceId,
      sourceAccessMode: "operate"
    });
    const sourceType = registry.sourceTypes?.find((candidate) =>
      candidate.id === preview.source.sourceTypeId
    );
    const source = registry.sources.find((candidate) =>
      candidate.id === preview.source.sourceId
    );
    const currentBindingBlockers = registryBindingBlockers(
      outbox.executorBinding!.dataConnection!,
      sourceType?.capabilities ?? [],
      source
    );
    if (currentBindingBlockers.length) {
      return {
        ok: false,
        executed: false,
        executedAt,
        executorName: EXECUTOR_NAME,
        operation: outbox.operation,
        mutationSubmitted: false,
        retryable: false,
        blockers: currentBindingBlockers,
        warnings: []
      };
    }
  } catch (error) {
    return {
      ok: false,
      executed: false,
      executedAt,
      executorName: EXECUTOR_NAME,
      operation: outbox.operation,
      mutationSubmitted: false,
      retryable: true,
      blockers: [error instanceof Error ? error.message : String(error)],
      warnings: ["Data Connection binding could not be revalidated before mutation submission."]
    };
  }

  const request: DataConnectionWriteBackRequest = {
    ...preview.request,
    idempotencyKey: `action-outbox:${outbox.outboxId}`,
    dryRun: false,
    requestedBy: outbox.requestedBy,
    projectId: outbox.projectId,
    resourceId: outbox.resourceId,
    resourceType: outbox.resourceType,
    organizationId: outbox.organizationId,
    spaceId: outbox.spaceId
  };
  try {
    const response = await dataConnection.writeBackRecords(request);
    const responseBlockers = response.connector.writes
      .flatMap((write) => write.blockers)
      .filter(Boolean);
    const blockedWrites = response.connector.writes
      .filter((write) => write.status === "blocked")
      .map((write) => ({
        ...(write.recordId ? { recordId: write.recordId } : {}),
        ...(write.objectRef ? { objectRef: write.objectRef } : {}),
        ...(write.expectedRevision !== undefined ? { expectedRevision: write.expectedRevision } : {}),
        ...(write.currentRevision !== undefined ? { currentRevision: write.currentRevision } : {}),
        detail: write.detail,
        blockers: write.blockers,
        ...(write.fieldConflicts?.length ? { fieldConflicts: write.fieldConflicts } : {})
      }));
    const completedWrites = response.connector.writes
      .filter((write) => write.status === "completed")
      .map((write) => ({
        ...(write.recordId ? { recordId: write.recordId } : {}),
        ...(write.objectRef ? { objectRef: write.objectRef } : {}),
        detail: write.detail
      }));
    const writeCompleted = response.ok
      && response.summary.completed === response.summary.requested
      && response.summary.blocked === 0
      && response.summary.dryRun === false;
    const createdObjects = writeCompleted && preview.createdObjects?.length
      ? preview.createdObjects.flatMap((createdObject, index) => {
        const objectId = response.connector.writes[index]?.recordId?.trim();
        return objectId ? [{ ...createdObject, objectId }] : [];
      })
      : [];
    const missingCreatedObjectId = writeCompleted
      && Boolean(preview.createdObjects?.length)
      && createdObjects.length !== preview.createdObjects!.length;
    const executed = writeCompleted && !missingCreatedObjectId;
    const partialCompletion = response.summary.completed > 0 && response.summary.blocked > 0;
    return {
      ok: executed,
      executed,
      executedAt,
      executorName: EXECUTOR_NAME,
      operation: outbox.operation,
      mutationSubmitted: true,
      retryable: missingCreatedObjectId,
      blockers: executed
        ? []
        : missingCreatedObjectId
          ? ["Data Connection completed the create write without returning an authoritative created object ID."]
        : responseBlockers.length
          ? responseBlockers
          : partialCompletion
            ? ["Data Connection partially completed the multi-record write; operator reconciliation is required before retry."]
          : ["Data Connection writeback did not complete every requested record."],
      warnings: partialCompletion
        ? ["Completed records must not be replayed; reconcile the immutable per-record results before any manual retry."]
        : [],
      ...(executed && createdObjects.length
        ? { createdObjects }
        : {}),
      responsePreview: {
        proposalId: response.proposal.proposalId,
        operationId: response.operation.operationId,
        summary: response.summary,
        ...(completedWrites.length ? { completedWrites } : {}),
        ...(blockedWrites.length ? { blockedWrites } : {}),
        ...(createdObjects.length ? { createdObjectIds: createdObjects.map((item) => item.objectId) } : {})
      }
    };
  } catch (error) {
    return {
      ok: false,
      executed: false,
      executedAt,
      executorName: EXECUTOR_NAME,
      operation: outbox.operation,
      mutationSubmitted: true,
      retryable: true,
      blockers: [error instanceof Error ? error.message : String(error)],
      warnings: ["The stable Action outbox idempotency key must be reused for retry."]
    };
  }
}

function bindingBlockers(
  binding: ActionDataConnectionExecutorBinding | undefined,
  proposal: WriteProposalRecord
): string[] {
  const blockers: string[] = [];
  if (proposal.executorBinding?.name !== EXECUTOR_NAME || proposal.executorBinding.supported !== true) {
    blockers.push(`Action requires a supported ${EXECUTOR_NAME} executor binding.`);
  }
  if (!binding) blockers.push("Action has no immutable Data Connection executor binding.");
  if (!proposal.organizationId || !proposal.spaceId) {
    blockers.push("Action execution requires explicit organizationId and spaceId.");
  }
  if (!proposal.projectId) blockers.push("Action execution requires an explicit projectId.");
  const objectActions = binding ? dataConnectionObjectActions(proposal, binding) : [];
  const unmanagedActions = binding ? unmanagedDataConnectionActions(proposal, binding) : proposal.actions;
  if (!objectActions.length) blockers.push("Data Connection ontology edits require at least one typed object effect.");
  if (unmanagedActions.length) {
    blockers.push(`Data Connection executor cannot manage proposal rules: ${unmanagedActions.map((action) => action.id).join(", ")}.`);
  }
  if (objectActions.length > 1 && binding?.multiRecordWriteMode !== "partial_with_reconciliation") {
    blockers.push("Multi-record Data Connection writes require explicit partial-with-reconciliation governance.");
  }
  if (objectActions.length > 1 && binding?.expectedRevisionParameterId) {
    blockers.push("Multi-record Data Connection writes cannot share one expected revision parameter across different objects.");
  }
  const revisionParameterMap = binding?.expectedRevisionParameterIdsByObjectParameterId;
  if (objectActions.length <= 1 && revisionParameterMap) {
    blockers.push("Per-object revision parameter maps are only valid for multi-record Data Connection writes.");
  }
  if (objectActions.length > 1 && revisionParameterMap) {
    const missingRevisionMapping = objectActions.find((action) =>
      !action.objectParameterId || !revisionParameterMap[action.objectParameterId]
    );
    if (missingRevisionMapping) {
      blockers.push(`Multi-record revision mapping does not cover Action rule '${missingRevisionMapping.id}'.`);
    }
  }
  if (binding?.objectStorageVersion !== "osv2") {
    blockers.push("Data Connection ontology edit requires the current object storage.");
  }
  if (
    binding?.action === "update"
    && !proposal.inlineEditBatch
    && objectActions.some((action) => !recordIdValue(proposal, action.objectParameterId))
  ) {
    blockers.push("Every Data Connection update requires a resolved record id parameter.");
  }
  if (proposal.inlineEditBatch && binding?.action !== "update") {
    blockers.push("Inline edit batches require a Data Connection update binding.");
  }
  if (proposal.branchContext && binding?.branchWritebackSupported !== true) {
    blockers.push("Branch Action execution requires an explicit branch-isolated Data Connection binding.");
  }
  if (binding?.action === "create" && !binding.createdObjectTypeId?.trim()) {
    blockers.push("Data Connection create requires an explicit created object type.");
  }
  const fieldPayloads = proposal.inlineEditBatch
    ? proposal.inlineEditBatch.rows.map((row) => row.fields)
    : objectActions.map((action) => action.payloadPreview);
  if (fieldPayloads.some((payload) => !isRecord(payload))) {
    blockers.push("Every Action object effect must resolve a field payload.");
  }
  if (binding?.objectStorageVersion === "osv2") {
    for (const [index, fields] of fieldPayloads.entries()) {
      if (!isRecord(fields)) {
        blockers.push(`Action object edit ${index + 1} did not resolve a field payload.`);
        continue;
      }
      const payloadBytes = Buffer.byteLength(JSON.stringify(fields), "utf8");
      if (payloadBytes > CURRENT_OBJECT_EDIT_MAX_BYTES) {
        blockers.push(
          `Action object edit ${index + 1} is ${payloadBytes.toLocaleString("en-US")} bytes and exceeds the `
          + `${CURRENT_OBJECT_EDIT_MAX_BYTES.toLocaleString("en-US")} byte object edit limit.`
        );
      }
    }
  }
  return blockers;
}

function registryBindingBlockers(
  binding: ActionDataConnectionExecutorBinding,
  sourceTypeCapabilities: string[],
  source: DataConnectionSource | undefined
): string[] {
  const blockers: string[] = [];
  if (!sourceTypeCapabilities.includes("governed_writeback")) {
    blockers.push(`Data Connection source type '${binding.sourceTypeId}' does not advertise governed_writeback.`);
  }
  if (binding.branchWritebackSupported && !sourceTypeCapabilities.includes("governed_branch_writeback")) {
    blockers.push(
      `Data Connection source type '${binding.sourceTypeId}' does not advertise governed_branch_writeback.`
    );
  }
  if (!source) {
    blockers.push(`Data Connection source '${binding.sourceId}' is unavailable in the verified tenant/project scope.`);
    return blockers;
  }
  if (source.kind !== binding.sourceTypeId) {
    blockers.push(`Data Connection source '${binding.sourceId}' is not of type '${binding.sourceTypeId}'.`);
  }
  if (source.status !== "ready") {
    blockers.push(`Data Connection source '${binding.sourceId}' is not ready.`);
  }
  if (!source.objectRefs?.includes(binding.objectRef)) {
    blockers.push(`Data Connection source '${binding.sourceId}' is not explicitly bound to '${binding.objectRef}'.`);
  }
  return blockers;
}

function writeBackRequest(
  proposal: WriteProposalRecord,
  binding: ActionDataConnectionExecutorBinding
): DataConnectionWriteBackRequest {
  const objectActions = dataConnectionObjectActions(proposal, binding);
  const records = proposal.inlineEditBatch
    ? proposal.inlineEditBatch.rows.map((row) => {
        const expectedRevision = binding.expectedRevisionParameterId
          ? scalarValue(row.parameters[binding.expectedRevisionParameterId])
          : undefined;
        return {
          recordId: row.objectId,
          fields: structuredClone(row.fields ?? {}),
          ...(expectedRevision !== undefined ? { expectedRevision } : {})
        };
      })
    : objectActions.map((action) => {
      const expectedRevisionParameterId = action.objectParameterId
        ? binding.expectedRevisionParameterIdsByObjectParameterId?.[action.objectParameterId]
          ?? binding.expectedRevisionParameterId
        : binding.expectedRevisionParameterId;
      const expectedRevision = expectedRevisionParameterId
        ? scalarValue(proposal.parameters?.[expectedRevisionParameterId])
        : undefined;
      return {
        ...(binding.action === "update" && recordIdValue(proposal, action.objectParameterId)
          ? { recordId: recordIdValue(proposal, action.objectParameterId) }
          : {}),
        fields: structuredClone(action.payloadPreview as Record<string, unknown>),
        ...(expectedRevision !== undefined ? { expectedRevision } : {})
      };
    });
  return {
    sourceTypeId: binding.sourceTypeId,
    idempotencyKey: `action-proposal:${proposal.proposalId}`,
    objectRef: binding.objectRef,
    action: binding.action,
    records,
    dryRun: false,
    justification: proposal.rationale,
    requestedBy: proposal.requestedBy,
    projectId: proposal.projectId,
    resourceId: proposal.resourceId,
    resourceType: proposal.resourceType,
    organizationId: proposal.organizationId,
    spaceId: proposal.spaceId,
    ...(proposal.branchContext ? { branchName: proposal.branchContext.branchName } : {})
  };
}

const DATA_CONNECTION_SIDE_EFFECT_KINDS = new Set(["webhook", "notify", "schedule"]);

function dataConnectionObjectActions(
  proposal: WriteProposalRecord,
  binding: ActionDataConnectionExecutorBinding
): WriteProposalAction[] {
  return proposal.actions.filter((action) => action.ruleKind === binding.action);
}

function unmanagedDataConnectionActions(
  proposal: WriteProposalRecord,
  binding: ActionDataConnectionExecutorBinding
): WriteProposalAction[] {
  return proposal.actions.filter((action) =>
    action.ruleKind !== binding.action
    && !DATA_CONNECTION_SIDE_EFFECT_KINDS.has(action.ruleKind ?? "")
  );
}

function recordIdValue(proposal: WriteProposalRecord, parameterId: string | undefined): string {
  if (!parameterId) return "";
  const value = proposal.parameters?.[parameterId];
  if (typeof value === "string") return value.trim();
  if (!isRecord(value)) return "";
  return stringValue(value.objectId) || stringValue(value.id) || stringValue(value.recordId);
}

function scalarValue(value: unknown): string | number | undefined {
  return typeof value === "string" || typeof value === "number" ? value : undefined;
}

function dryRunResult(
  proposal: WriteProposalRecord,
  checkedAt: string,
  blockers: string[]
): WriteExecutorDryRunResult {
  return {
    ok: false,
    checkedAt,
    executorName: EXECUTOR_NAME,
    operation: proposal.operation,
    blockers,
    warnings: [],
    realWriteEnabled: false,
    mutationSubmitted: false
  };
}

function parsedPreview(value: unknown): DataConnectionOntologyEditPreview | null {
  if (!isRecord(value) || value.kind !== PREVIEW_KIND || !isRecord(value.source) || !isRecord(value.request)) {
    return null;
  }
  const request = value.request;
  const records = Array.isArray(request.records) ? request.records : [];
  if (
    !stringValue(request.sourceTypeId)
    || !stringValue(request.objectRef)
    || (request.action !== "create" && request.action !== "update")
    || !records.length
    || records.some((record) => !isRecord(record) || !isRecord(record.fields))
    || (request.action === "update" && records.some((record) => !stringValue((record as Record<string, unknown>).recordId)))
    || (request.action === "create"
      && (!Array.isArray(value.createdObjects)
        || value.createdObjects.length !== records.length
        || value.createdObjects.some((createdObject) =>
          !isRecord(createdObject)
          || !stringValue(createdObject.editId)
          || !stringValue(createdObject.objectTypeId)
        )))
  ) {
    return null;
  }
  return value as unknown as DataConnectionOntologyEditPreview;
}

function executionPreviewBlockers(
  outbox: WriteExecutionOutboxRecord,
  preview: DataConnectionOntologyEditPreview | null
): string[] {
  if (!preview) return ["Action outbox has no valid immutable Data Connection dry-run payload."];
  const binding = outbox.executorBinding?.dataConnection;
  const blockers: string[] = [];
  if (outbox.executorBinding?.name !== EXECUTOR_NAME || !binding) {
    blockers.push("Action outbox has no Data Connection executor binding.");
    return blockers;
  }
  if (
    preview.source.sourceId !== binding.sourceId
    || preview.source.sourceTypeId !== binding.sourceTypeId
    || preview.source.objectRef !== binding.objectRef
    || preview.request.action !== binding.action
    || (binding.action === "create"
      && preview.createdObjects?.some((createdObject) =>
        createdObject.objectTypeId !== binding.createdObjectTypeId
      ))
  ) {
    blockers.push("Action outbox Data Connection dry-run payload does not match its immutable executor binding.");
  }
  if (preview.request.records.length > 1 && binding.multiRecordWriteMode !== "partial_with_reconciliation") {
    blockers.push("Action outbox multi-record write is missing immutable reconciliation governance.");
  }
  if (binding.objectStorageVersion !== "osv2") {
    blockers.push("Action outbox is not bound to the current object storage.");
  } else {
    for (const [index, record] of preview.request.records.entries()) {
      if (!isRecord(record.fields)) continue;
      const payloadBytes = Buffer.byteLength(JSON.stringify(record.fields), "utf8");
      if (payloadBytes > CURRENT_OBJECT_EDIT_MAX_BYTES) {
        blockers.push(
          `Action object edit ${index + 1} is ${payloadBytes.toLocaleString("en-US")} bytes and exceeds the `
          + `${CURRENT_OBJECT_EDIT_MAX_BYTES.toLocaleString("en-US")} byte object edit limit.`
        );
      }
    }
  }
  for (const key of ["projectId", "resourceId", "resourceType", "organizationId", "spaceId"] as const) {
    if ((preview.request[key] ?? "") !== (outbox[key] ?? "")) {
      blockers.push(`Action outbox scope '${key}' changed after dry-run.`);
    }
  }
  return blockers;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
