import { createHash, randomUUID } from "node:crypto";
import type {
  ActionTypeDefinition,
  ActionLogicEvidenceReceipt,
  WriteOperation,
  WriteProposalAction,
  WriteProposalRecord,
  WriteProposalRequest
} from "#shared/actions";
import type { AgentRiskLevel } from "#shared";
import type { PlatformWriteProposalService } from "../../core/runtime/platform_runtime_services.js";
import { requiredActionWriteTenantScope } from "./write_proposal_lifecycle.js";
import { idempotentProposalId, proposalIdempotency } from "./write_proposal_idempotency.js";
import { HttpRouteError } from "../../http/route_helpers.js";

type ProposalScope = Parameters<PlatformWriteProposalService["list"]>[1] | undefined;

export function createProposalRecord(
  request: WriteProposalRequest & NonNullable<ProposalScope>,
  actionTypes: ActionTypeDefinition[],
  logicEvidence?: ActionLogicEvidenceReceipt
): WriteProposalRecord {
  const tenantScope = requiredActionWriteTenantScope(request);
  const now = new Date().toISOString();
  const actionType = actionTypes.find((action) => action.id === (request.actionTypeId ?? request.operation));
  if (request.expectedActionTypeVersion !== undefined && request.expectedActionTypeVersion !== actionType?.version) {
    throw new HttpRouteError("Action definition version changed; reload before submitting a new proposal", 409);
  }
  if ((request.logicEvidence || actionType?.logicEvidence) && !logicEvidence) {
    throw new HttpRouteError("Action Logic evidence must be verified before proposal construction", 400);
  }
  const operation = writeOperationFromRequest(request.operation ?? actionType?.operation);
  const target = request.target
    ?? request.targetValidation?.target
    ?? actionType?.ontology.primaryObjectType
    ?? operation;
  const riskLevel = actionType?.riskLevel ?? "medium";
  return {
    proposalId: idempotentProposalId(request) ?? simulationProposalId(request) ?? `proposal-${randomUUID()}`,
    ...(request.idempotencyKey ? { idempotency: proposalIdempotency(request) } : {}),
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    organizationId: tenantScope.organizationId,
    spaceId: tenantScope.spaceId,
    ...(request.requestedBy ? { requestedBy: request.requestedBy } : {}),
    createdAt: now,
    status: "draft",
    mode: "write_proposed",
    riskLevel,
    title: actionType?.title ?? titleFromOperation(operation),
    question: request.question,
    operation,
    ...(actionType ? { actionTypeId: actionType.id, actionTypeVersion: actionType.version } : {}),
    ...(actionType?.executor ? { executorBinding: structuredClone(actionType.executor) } : {}),
    ...(actionType?.realWriteEnvironmentFlag
      ? { realWriteEnvironmentFlag: actionType.realWriteEnvironmentFlag }
      : {}),
    target,
    ...(request.executionTarget ? { executionTarget: request.executionTarget } : {}),
    ...(request.targetValidation ? { targetValidation: request.targetValidation } : {}),
    ...(request.interfaceResolutions?.length
      ? { interfaceResolutions: structuredClone(request.interfaceResolutions) }
      : {}),
    rationale: request.rationale ?? "Governed write proposal created from a platform action request.",
    ...(request.simulationEvidence ? { simulationEvidence: request.simulationEvidence } : {}),
    ...(logicEvidence ? { logicEvidence: structuredClone(logicEvidence) } : {}),
    ...(request.branchContext ? { branchContext: structuredClone(request.branchContext) } : {}),
    ...(request.inlineEditBatch ? { inlineEditBatch: structuredClone(request.inlineEditBatch) } : {}),
    ...(request.functionBatch ? { functionBatch: structuredClone(request.functionBatch) } : {}),
    ...(request.parameters ? { parameters: request.parameters } : {}),
    evidencePreview: [],
    actions: proposalActions(request, actionType, target, riskLevel, now),
    approvalRequired: true,
    ...(actionType?.authorization?.approvalRoles?.length
      ? { approvalRoles: [...actionType.authorization.approvalRoles] }
      : {}),
    ...(actionType?.authorization?.approvalGroups?.length
      ? { approvalGroups: [...actionType.authorization.approvalGroups] }
      : {}),
    separationOfDuties: true,
    blockedReason: "Approval and an explicit real-write executor are required before any external mutation."
  };
}

function simulationProposalId(request: WriteProposalRequest & NonNullable<ProposalScope>): string | undefined {
  const evidence = request.simulationEvidence;
  if (!evidence) return undefined;
  const identity = canonicalJson({
    organizationId: request.organizationId ?? "",
    spaceId: request.spaceId ?? "",
    projectId: request.projectId ?? "",
    resourceType: request.resourceType ?? "",
    resourceId: request.resourceId ?? "",
    actionTypeId: request.actionTypeId ?? request.operation ?? "",
    branchName: request.branchContext?.branchName ?? "",
    candidateRunId: evidence.candidateRunId,
    baselineRunId: evidence.baselineRunId ?? "",
    eventIds: [...evidence.eventIds].sort(),
    metricIds: [...evidence.metricIds].sort(),
    profileBinding: evidence.profileBinding
  });
  return `proposal-simulation-${createHash("sha256").update(identity).digest("hex").slice(0, 32)}`;
}

function proposalActions(
  request: WriteProposalRequest,
  actionType: ActionTypeDefinition | undefined,
  fallbackTarget: string,
  fallbackRisk: AgentRiskLevel,
  proposalCreatedAt: string
): WriteProposalAction[] {
  if (request.functionBatch) {
    const effect = actionType?.effects.find((candidate) =>
      candidate.kind === "function" && candidate.function?.batchExecution
    );
    return [{
      id: effect?.id ?? "function-batch",
      ...(effect ? { ruleKind: effect.kind } : {}),
      label: effect?.description ?? actionType?.title ?? "Function batch",
      permission: "write",
      target: `${actionType?.id ?? fallbackTarget}/function-batch`,
      payloadPreview: {
        mode: "function_batch",
        itemCount: request.functionBatch.items.length,
        items: request.functionBatch.items.map((item) => ({
          itemId: item.itemId,
          parameters: structuredClone(item.parameters)
        }))
      },
      riskLevel: actionType?.riskLevel ?? fallbackRisk
    }];
  }
  if (request.inlineEditBatch) {
    const effect = actionType?.effects.find((candidate) => candidate.id === request.inlineEditBatch?.effectId);
    return [{
      id: effect?.id ?? request.inlineEditBatch.effectId ?? "inline-edit-batch",
      ...(effect ? { ruleKind: effect.kind } : {}),
      label: effect?.description ?? actionType?.title ?? "Inline edit batch",
      permission: "write",
      target: `${request.inlineEditBatch.objectTypeId ?? fallbackTarget}/inline-edit-batch`,
      payloadPreview: {
        mode: "inline_edit",
        records: request.inlineEditBatch.rows.map((row) => ({
          rowId: row.rowId,
          objectId: row.objectId,
          fields: row.fields
        }))
      },
      riskLevel: actionType?.riskLevel ?? fallbackRisk
    }];
  }
  if (!actionType?.effects.length) {
    return [{
      id: request.actionTypeId ?? request.operation ?? "unknown",
      label: actionType?.title ?? titleFromOperation(writeOperationFromRequest(request.operation)),
      permission: "write",
      target: fallbackTarget,
      payloadPreview: request.parameters,
      riskLevel: fallbackRisk
    }];
  }
  const actions = actionType.effects.map((effect) => {
    const interfaceResolution = request.interfaceResolutions?.find((candidate) =>
      candidate.effectId === effect.id
    );
    const payloadPreview = effect.propertyMappings?.length
      ? Object.fromEntries(effect.propertyMappings.map((mapping) => {
          const propertyId = interfaceResolution?.propertyMappings.find((candidate) =>
            candidate.interfacePropertyId === mapping.propertyId
          )?.objectPropertyId ?? mapping.propertyId;
          return [propertyId, actionRuleValue(request, mapping.value, proposalCreatedAt)];
        }))
      : request.parameters;
    const action: WriteProposalAction = {
      id: effect.id,
      ruleKind: effect.kind,
      ...(effect.objectParameterId ? { objectParameterId: effect.objectParameterId } : {}),
      label: effect.description,
      permission: "write",
      target: interfaceResolution
        ? interfaceEffectTarget(interfaceResolution)
        : actionEffectTarget(request, effect, fallbackTarget),
      endpoint: effect.endpoint,
      payloadPreview,
      riskLevel: actionType.riskLevel
    };
    return { action, effect };
  });
  return compileOrderedObjectUpdates(actions);
}

/**
 * Foundry evaluates rules from top to bottom, but submits one final edit for an
 * object. Keep unrelated rules in place while folding compatible update rules
 * that resolve to the same concrete target; later property mappings win.
 */
function compileOrderedObjectUpdates(
  entries: Array<{
    action: WriteProposalAction;
    effect: ActionTypeDefinition["effects"][number];
  }>
): WriteProposalAction[] {
  const compiled: WriteProposalAction[] = [];
  const compiledIndexByTarget = new Map<string, number>();
  for (const { action, effect } of entries) {
    const mergeable = (effect.kind === "update" || effect.interface?.operation === "update")
      && Boolean(effect.propertyMappings?.length);
    if (!mergeable || !isPropertyPayload(action.payloadPreview)) {
      compiled.push(action);
      continue;
    }
    const actionPayload = action.payloadPreview;
    const key = `${action.target}\u0000${action.endpoint ?? ""}`;
    const existingIndex = compiledIndexByTarget.get(key);
    if (existingIndex === undefined) {
      compiledIndexByTarget.set(key, compiled.length);
      compiled.push(action);
      continue;
    }
    const existing = compiled[existingIndex]!;
    if (!isPropertyPayload(existing.payloadPreview)) {
      compiled.push(action);
      continue;
    }
    compiled[existingIndex] = {
      ...existing,
      sourceRuleIds: [...(existing.sourceRuleIds ?? [existing.id]), action.id],
      payloadPreview: {
        ...existing.payloadPreview,
        ...actionPayload
      },
      riskLevel: action.riskLevel
    };
  }
  return compiled;
}

function isPropertyPayload(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function interfaceEffectTarget(
  resolution: NonNullable<WriteProposalRequest["interfaceResolutions"]>[number]
): string {
  if (
    resolution.concreteObjectTypeId
    && resolution.concreteObjectId
    && resolution.concreteTargetObjectTypeId
    && resolution.concreteTargetObjectId
  ) {
    return `${resolution.concreteLinkTypeIds?.join(",") ?? "interface-link"}:${
      resolution.concreteObjectTypeId
    }/${resolution.concreteObjectId}->${resolution.concreteTargetObjectTypeId}/${
      resolution.concreteTargetObjectId
    }`;
  }
  if (resolution.concreteObjectTypeId && resolution.concreteObjectId) {
    return `${resolution.concreteObjectTypeId}/${resolution.concreteObjectId}`;
  }
  return resolution.concreteObjectTypeId ?? resolution.interfaceId;
}

function actionEffectTarget(
  request: WriteProposalRequest,
  effect: ActionTypeDefinition["effects"][number],
  fallbackTarget: string
): string {
  if (!effect.objectParameterId) return effect.target || fallbackTarget;
  const reference = normalizedObjectReference(request.parameters?.[effect.objectParameterId]);
  if (!reference) return effect.target || fallbackTarget;
  return reference.objectTypeId
    ? `${reference.objectTypeId}/${reference.objectId}`
    : reference.objectId;
}

function normalizedObjectReference(value: unknown): { objectId: string; objectTypeId?: string } | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
      return normalizedObjectReference(JSON.parse(trimmed) as unknown);
    } catch {
      return { objectId: trimmed };
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const objectId = firstNonEmptyString(record.objectId, record.id, record.primaryKey);
  if (!objectId) return null;
  const objectTypeId = firstNonEmptyString(record.objectTypeId, record.objectType, record.type);
  return { objectId, ...(objectTypeId ? { objectTypeId } : {}) };
}

function actionRuleValue(
  request: WriteProposalRequest,
  value: NonNullable<ActionTypeDefinition["effects"][number]["propertyMappings"]>[number]["value"],
  proposalCreatedAt: string
): unknown {
  if (value.source === "static") return value.value;
  if (value.source === "current_user") return request.requestedBy;
  if (value.source === "current_time") return proposalCreatedAt;
  if (value.source === "writeback_response" && value.webhookEffectId && value.outputPath?.length) {
    return {
      kind: "action_writeback_response",
      webhookEffectId: value.webhookEffectId,
      outputPath: [...value.outputPath]
    };
  }
  if (value.source === "schedule_run_rid" && value.scheduleEffectId) {
    return { kind: "action_schedule_run_rid", scheduleEffectId: value.scheduleEffectId };
  }
  if (value.source === "parameter") return value.parameterId ? request.parameters?.[value.parameterId] : undefined;
  if (value.source === "object_parameter_property" && value.objectParameterId && value.objectPropertyId) {
    const objectParameter = request.parameters?.[value.objectParameterId];
    if (!objectParameter || typeof objectParameter !== "object" || Array.isArray(objectParameter)) return undefined;
    const record = objectParameter as Record<string, unknown>;
    const properties = record.properties;
    if (properties && typeof properties === "object" && !Array.isArray(properties)) {
      return (properties as Record<string, unknown>)[value.objectPropertyId];
    }
    return record[value.objectPropertyId];
  }
  return undefined;
}

function firstNonEmptyString(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === "string" && Boolean(value.trim()))?.trim();
}

function writeOperationFromRequest(operation: string | undefined): WriteOperation {
  switch (operation) {
    case "create_document":
    case "update_document":
    case "delete_document":
    case "create_part":
    case "delete_part":
    case "update_bom":
    case "import_content":
    case "create_capa":
      return operation;
    default:
      return "unknown";
  }
}

function titleFromOperation(operation: WriteOperation): string {
  return operation === "unknown"
    ? "Governed write proposal"
    : operation.split("_").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
    .join(",")}}`;
}
