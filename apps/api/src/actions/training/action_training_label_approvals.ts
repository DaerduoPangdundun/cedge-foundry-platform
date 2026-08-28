import { createHash } from "node:crypto";
import type {
  ActionTrainingLabelApprovalCreateRequest,
  ActionTypeDefinition,
  ActionPreflightTrainingContractDefinition,
  ActionTypePreflightTargetSnapshot
} from "#shared/actions";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalRecord
} from "#shared/control-panel";
import type { PlatformObjectRecord, PlatformObjectSetPrincipal } from "#shared/objects";
import { actionTypePreflightTargetSnapshotDigest } from "../validation/action_preflight_service.js";

export const ACTION_TRAINING_LABEL_APPROVAL_KIND = "action_training_label" as const;
export const ACTION_TRAINING_LABEL_APPROVAL_MODULE_ID = "actions" as const;

export class ActionTrainingLabelApprovalError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export interface BuildActionTrainingLabelApprovalInput {
  actionType: ActionTypeDefinition;
  projectId: string;
  target: PlatformObjectRecord;
  principal: PlatformObjectSetPrincipal;
  evidenceSnapshot: ActionTypePreflightTargetSnapshot;
  request: ActionTrainingLabelApprovalCreateRequest;
}

export function buildActionTrainingLabelApprovalRequest(
  input: BuildActionTrainingLabelApprovalInput
): ControlPanelApprovalCreateRequest {
  const contract = trainingContract(input.actionType);
  const principalId = requiredText(input.principal.id, "verified requester principal");
  const projectId = requiredText(input.projectId, "projectId");
  const labelValue = requiredText(input.request.labelValue, "labelValue");
  const sourceObjectUpdatedAt = requiredTimestamp(input.target.updatedAt, "source object updatedAt");
  const evidenceSnapshot = requiredEvidenceSnapshot(input.evidenceSnapshot, input.target, input.actionType);
  const evidenceSnapshotDigest = requiredDigest(evidenceSnapshot.snapshotDigest, "evidence snapshot digest");
  const requiredApprovalRoles = input.actionType.authorization?.approvalRoles ?? [];
  const requiredApprovalGroups = input.actionType.authorization?.approvalGroups ?? [];
  if (requiredApprovalRoles.length) {
    throw new ActionTrainingLabelApprovalError(
      `action type ${input.actionType.id} uses retired training-label approval roles; publish group-based approval authority`,
      422
    );
  }
  const actionResourceId = text(input.actionType.resourceId) || text(input.actionType.projectBinding?.resourceId);
  const actionResourceType = text(input.actionType.resourceType) || text(input.actionType.projectBinding?.resourceType);
  if (!actionResourceId || !actionResourceType) {
    throw new ActionTrainingLabelApprovalError(
      `action type ${input.actionType.id} must be bound to a governed project resource before training labels can be requested`,
      422
    );
  }
  if (!requiredApprovalGroups.length) {
    throw new ActionTrainingLabelApprovalError(
      `action type ${input.actionType.id} has no published training-label approval authority`,
      422
    );
  }
  if (input.target.objectTypeId !== input.actionType.ontology.primaryObjectType) {
    throw new ActionTrainingLabelApprovalError(
      `training label target must be ${input.actionType.ontology.primaryObjectType}`,
      422
    );
  }
  if (!contract.allowedLabelValues.includes(labelValue)) {
    throw new ActionTrainingLabelApprovalError(
      `labelValue must be one of ${contract.allowedLabelValues.join(", ")}`,
      422
    );
  }

  const payload = {
    kind: ACTION_TRAINING_LABEL_APPROVAL_KIND,
    projectId,
    actionResourceId,
    actionResourceType,
    actionTypeId: input.actionType.id,
    actionTypeVersion: input.actionType.version,
    preflightPolicyId: input.actionType.preflight!.id,
    preflightPolicyVersion: input.actionType.preflight!.version,
    labelObjectTypeId: contract.labelObjectTypeId,
    labelPropertyId: contract.labelPropertyId,
    labelContractVersion: contract.labelContractVersion,
    labelValue,
    sourceObjectTypeId: input.target.objectTypeId,
    sourceObjectId: input.target.objectId,
    sourceObjectDisplayName: input.target.displayName ?? input.target.objectId,
    sourceObjectUpdatedAt,
    evidenceSnapshotDigest,
    evidenceSnapshot,
    requiredApprovalGroups: [...requiredApprovalGroups]
  };
  const idempotencyKey = `action-training-label:${digest(payload)}`;
  return {
    moduleId: ACTION_TRAINING_LABEL_APPROVAL_MODULE_ID,
    title: `${input.actionType.title}: ${payload.sourceObjectDisplayName} -> ${labelValue}`,
    requestedBy: principalId,
    requestedByPrincipalId: principalId,
    summary: `Independent review of ${contract.labelContractVersion} for ${input.target.objectTypeId}/${input.target.objectId}.`,
    notes: [
      "The label is a governed assertion, not a mutation of the source object.",
      "Only an independent approved review without a break-glass exception may enter the training projection."
    ],
    payload: { ...payload, idempotencyKey }
  };
}

export function actionTrainingLabelApprovalIdempotencyKey(
  request: ControlPanelApprovalCreateRequest
): string {
  return text(request.payload?.idempotencyKey);
}

export function actionTrainingLabelRecordFromApproval(
  actionType: ActionTypeDefinition,
  projectId: string,
  approval: ControlPanelApprovalRecord
): PlatformObjectRecord | null {
  const contract = actionType.preflight?.model?.training;
  const payload = approval.payload;
  if (!contract || !payload || approval.moduleId !== ACTION_TRAINING_LABEL_APPROVAL_MODULE_ID) return null;
  if (approval.status !== "approved" || approval.reviewException || !approval.reviewedAt) return null;
  const proposedBy = text(approval.requestedByPrincipalId) || text(approval.requestedBy);
  const reviewedBy = text(approval.reviewedByPrincipalId) || text(approval.reviewedBy);
  const requiredApprovalRoles = stringArray(payload.requiredApprovalRoles);
  const requiredApprovalGroups = stringArray(payload.requiredApprovalGroups);
  const reviewedByGroups = stringArray(approval.reviewedByGroups);
  if (!proposedBy || !reviewedBy || sameActor(proposedBy, reviewedBy)) return null;
  const labelValue = text(payload.labelValue);
  const sourceObjectId = text(payload.sourceObjectId);
  const sourceObjectTypeId = text(payload.sourceObjectTypeId);
  const sourceObjectUpdatedAt = text(payload.sourceObjectUpdatedAt);
  const evidenceSnapshotDigest = text(payload.evidenceSnapshotDigest);
  const evidenceSnapshot = evidenceSnapshotValue(payload.evidenceSnapshot);
  if (
    payload.kind !== ACTION_TRAINING_LABEL_APPROVAL_KIND
    || text(payload.projectId) !== projectId
    || text(payload.actionTypeId) !== actionType.id
    || text(payload.preflightPolicyId) !== actionType.preflight?.id
    || text(payload.preflightPolicyVersion) !== actionType.preflight?.version
    || text(payload.labelObjectTypeId) !== contract.labelObjectTypeId
    || text(payload.labelPropertyId) !== contract.labelPropertyId
    || text(payload.labelContractVersion) !== contract.labelContractVersion
    || sourceObjectTypeId !== actionType.ontology.primaryObjectType
    || !sourceObjectId
    || !contract.allowedLabelValues.includes(labelValue)
    || !validTimestamp(sourceObjectUpdatedAt)
    || !validTimestamp(approval.reviewedAt)
    || !isDigest(evidenceSnapshotDigest)
    || !evidenceSnapshot
    || evidenceSnapshot.objectTypeId !== sourceObjectTypeId
    || evidenceSnapshot.objectId !== sourceObjectId
    || evidenceSnapshot.updatedAt !== sourceObjectUpdatedAt
    || actionTypePreflightTargetSnapshotDigest(evidenceSnapshot) !== evidenceSnapshotDigest
    || requiredApprovalRoles.length > 0
    || !requiredApprovalGroups.length
    || (requiredApprovalGroups.length > 0 && !requiredApprovalGroups.some((group) => reviewedByGroups.includes(group)))
  ) return null;

  return {
    objectTypeId: contract.labelObjectTypeId,
    objectId: approval.approvalId,
    displayName: `${text(payload.sourceObjectDisplayName) || sourceObjectId}: ${labelValue}`,
    updatedAt: approval.reviewedAt,
    source: {
      sourceSystem: "control-panel",
      dataSourceId: `action-training-labels:${projectId}`,
      providerId: "control-panel-approvals",
      recordId: approval.approvalId
    },
    properties: labelProperties(contract, {
      labelId: approval.approvalId,
      sourceObjectId,
      sourceObjectUpdatedAt,
      labelValue,
      proposedBy,
      reviewedBy,
      evidenceSnapshotDigest,
      evidenceSnapshot,
      reviewedAt: approval.reviewedAt
    })
  };
}

function labelProperties(
  contract: ActionPreflightTrainingContractDefinition,
  values: {
    labelId: string;
    sourceObjectId: string;
    sourceObjectUpdatedAt: string;
    labelValue: string;
    proposedBy: string;
    reviewedBy: string;
    evidenceSnapshotDigest: string;
    evidenceSnapshot: ActionTypePreflightTargetSnapshot;
    reviewedAt: string;
  }
): Record<string, unknown> {
  return {
    [contract.labelIdPropertyId]: values.labelId,
    [contract.sourceObjectIdPropertyId]: values.sourceObjectId,
    [contract.contractVersionPropertyId]: contract.labelContractVersion,
    [contract.workflowStatusPropertyId]: contract.approvedWorkflowStatus,
    [contract.labelPropertyId]: values.labelValue,
    [contract.proposerPropertyId]: values.proposedBy,
    [contract.reviewerPropertyId]: values.reviewedBy,
    [contract.evidenceDigestPropertyId]: values.evidenceSnapshotDigest,
    [contract.evidenceSnapshotPropertyId]: values.evidenceSnapshot,
    [contract.sourceObjectUpdatedAtPropertyId]: values.sourceObjectUpdatedAt,
    [contract.reviewedAtPropertyId]: values.reviewedAt,
    dataClass: "internal_governed"
  };
}

function requiredEvidenceSnapshot(
  snapshot: ActionTypePreflightTargetSnapshot,
  target: PlatformObjectRecord,
  actionType: ActionTypeDefinition
): ActionTypePreflightTargetSnapshot {
  const policy = actionType.preflight;
  if (
    !snapshot
    || snapshot.objectTypeId !== target.objectTypeId
    || snapshot.objectId !== target.objectId
    || snapshot.updatedAt !== target.updatedAt
    || snapshot.evidencePropertyIds.length !== policy?.evidencePropertyIds.length
    || snapshot.evidencePropertyIds.some((propertyId, index) => propertyId !== policy?.evidencePropertyIds[index])
    || snapshot.missingEvidencePropertyIds.length > 0
    || actionTypePreflightTargetSnapshotDigest(snapshot) !== snapshot.snapshotDigest
  ) {
    throw new ActionTrainingLabelApprovalError("evidence snapshot does not match the published preflight target", 422);
  }
  return snapshot;
}

function evidenceSnapshotValue(value: unknown): ActionTypePreflightTargetSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const snapshot = value as Partial<ActionTypePreflightTargetSnapshot>;
  if (
    !text(snapshot.objectTypeId)
    || !text(snapshot.objectId)
    || !text(snapshot.updatedAt)
    || !snapshot.properties
    || typeof snapshot.properties !== "object"
    || Array.isArray(snapshot.properties)
    || !Array.isArray(snapshot.evidencePropertyIds)
    || !Array.isArray(snapshot.missingEvidencePropertyIds)
    || !isDigest(text(snapshot.snapshotDigest))
  ) return null;
  return snapshot as ActionTypePreflightTargetSnapshot;
}

function trainingContract(actionType: ActionTypeDefinition): ActionPreflightTrainingContractDefinition {
  const contract = actionType.preflight?.model?.training;
  if (!contract) {
    throw new ActionTrainingLabelApprovalError(
      `action type ${actionType.id} has no published training label contract`,
      422
    );
  }
  return contract;
}

function requiredText(value: unknown, label: string): string {
  const normalized = text(value);
  if (!normalized) throw new ActionTrainingLabelApprovalError(`${label} is required`);
  return normalized;
}

function requiredTimestamp(value: unknown, label: string): string {
  const normalized = requiredText(value, label);
  if (!validTimestamp(normalized)) throw new ActionTrainingLabelApprovalError(`${label} must be an ISO timestamp`, 422);
  return normalized;
}

function requiredDigest(value: unknown, label: string): string {
  const normalized = requiredText(value, label);
  if (!isDigest(normalized)) throw new ActionTrainingLabelApprovalError(`${label} must be a SHA-256 digest`, 422);
  return normalized;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
}

function validTimestamp(value: string): boolean {
  return Boolean(value && Number.isFinite(Date.parse(value)));
}

function isDigest(value: string): boolean {
  return /^[a-f0-9]{64}$/i.test(value);
}

function sameActor(left: string, right: string): boolean {
  return left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
