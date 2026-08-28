import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import { WORKSHOP_RESOURCE_TYPE } from "#shared/workshop-resource";
import type { MessageKey } from "../../../i18n";

export interface ApprovalProductSummaryRow {
  labelKey: MessageKey;
  value: string;
}

export interface ApprovalProductSummaryTag {
  labelKey: MessageKey;
  value?: string;
}

export interface ApprovalProductSummary {
  descriptionKey: MessageKey;
  href?: string;
  linkLabelKey?: MessageKey;
  rows: ApprovalProductSummaryRow[];
  tags: ApprovalProductSummaryTag[];
  titleKey: MessageKey;
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function buildWorkshopApprovalDraftUrl(payload: Record<string, unknown>): string | null {
  const draftId = stringValue(payload.draftId);
  const projectId = stringValue(payload.projectId);
  if (!draftId || !projectId) return null;
  const params = new URLSearchParams();
  params.set("section", "workshop");
  params.set("workshopAppId", draftId);
  params.set("projectId", projectId);
  const resourceId = stringValue(payload.resourceId);
  if (resourceId) params.set("resourceId", resourceId);
  params.set("resourceType", WORKSHOP_RESOURCE_TYPE);
  return `/foundry/?${params.toString()}`;
}

export function buildPipelineEventReplayApprovalUrl(payload: Record<string, unknown>): string | null {
  const projectId = stringValue(payload.projectId);
  const resourceId = stringValue(payload.resourceId);
  if (!projectId || !resourceId) return null;
  const params = new URLSearchParams();
  params.set("section", "pipeline");
  params.set("projectId", projectId);
  params.set("resourceId", resourceId);
  params.set("resourceType", "data-pipeline");
  return `/foundry/?${params.toString()}`;
}

export function isActionTrainingLabelApproval(approval: ControlPanelApprovalRecord): boolean {
  return approval.moduleId === "actions" && approval.payload?.kind === "action_training_label";
}

export function buildActionTrainingLabelDecisionUrl(
  approval: ControlPanelApprovalRecord,
  decision: "approve" | "reject"
): string | null {
  if (!isActionTrainingLabelApproval(approval)) return null;
  const payload = approval.payload!;
  const projectId = stringValue(payload.projectId);
  const resourceId = stringValue(payload.actionResourceId);
  const resourceType = stringValue(payload.actionResourceType);
  const actionTypeId = stringValue(payload.actionTypeId);
  if (!projectId || !resourceId || !resourceType || !actionTypeId) return null;
  const params = new URLSearchParams({ projectId, resourceId, resourceType });
  return `/api/action-types/${encodeURIComponent(actionTypeId)}/training-label-approvals/${encodeURIComponent(approval.approvalId)}/${decision}?${params.toString()}`;
}

export function buildApprovalProductSummary(approval: ControlPanelApprovalRecord): ApprovalProductSummary | null {
  const payload = recordValue(approval.payload);
  if (!payload) return null;
  if (isActionTrainingLabelApproval(approval)) {
    const rows: ApprovalProductSummaryRow[] = [];
    const sourceName = stringValue(payload.sourceObjectDisplayName) || stringValue(payload.sourceObjectId);
    const labelValue = stringValue(payload.labelValue);
    const contractVersion = stringValue(payload.labelContractVersion);
    const actionVersion = stringValue(payload.actionTypeVersion);
    const sourceUpdatedAt = stringValue(payload.sourceObjectUpdatedAt);
    const evidenceDigest = stringValue(payload.evidenceSnapshotDigest);
    const approvalRoles = Array.isArray(payload.requiredApprovalRoles) ? payload.requiredApprovalRoles.filter(stringValue).join(", ") : "";
    const approvalGroups = Array.isArray(payload.requiredApprovalGroups) ? payload.requiredApprovalGroups.filter(stringValue).join(", ") : "";
    if (sourceName) rows.push({ labelKey: "controlPanel.approvals.trainingLabel.source", value: sourceName });
    if (labelValue) rows.push({ labelKey: "controlPanel.approvals.trainingLabel.label", value: labelValue });
    if (contractVersion) rows.push({ labelKey: "controlPanel.approvals.trainingLabel.contract", value: contractVersion });
    if (actionVersion) rows.push({ labelKey: "controlPanel.approvals.trainingLabel.actionVersion", value: actionVersion });
    if (sourceUpdatedAt) rows.push({ labelKey: "controlPanel.approvals.trainingLabel.sourceUpdatedAt", value: sourceUpdatedAt });
    if (evidenceDigest) rows.push({ labelKey: "controlPanel.approvals.trainingLabel.evidenceDigest", value: evidenceDigest });
    if (approvalRoles) rows.push({ labelKey: "controlPanel.approvals.trainingLabel.roles", value: approvalRoles });
    if (approvalGroups) rows.push({ labelKey: "controlPanel.approvals.trainingLabel.groups", value: approvalGroups });
    return {
      titleKey: "controlPanel.approvals.trainingLabel.title",
      descriptionKey: "controlPanel.approvals.trainingLabel.description",
      rows,
      tags: [
        { labelKey: "controlPanel.approvals.trainingLabel.frozenEvidence" },
        { labelKey: "controlPanel.approvals.trainingLabel.independentReview" }
      ]
    };
  }
  if (approval.moduleId === "pipeline-event-replay" && stringValue(payload.producer) === "pipeline") {
    const action = stringValue(payload.action);
    const projectId = stringValue(payload.projectId);
    const resourceId = stringValue(payload.resourceId);
    const outputId = stringValue(payload.outputId);
    const contractDigest = stringValue(payload.contractDigest);
    const currentContractDigest = stringValue(payload.currentContractDigest);
    const licenceValidityMode = stringValue(payload.licenceValidityMode);
    const licenceValidUntil = stringValue(payload.licenceValidUntil);
    const retentionPolicyId = stringValue(payload.retentionPolicyId);
    const rows: ApprovalProductSummaryRow[] = [];
    if (action) rows.push({ labelKey: "controlPanel.approvals.pipelineReplay.action", value: action });
    if (projectId) rows.push({ labelKey: "controlPanel.approvals.pipelineReplay.project", value: projectId });
    if (resourceId) rows.push({ labelKey: "controlPanel.approvals.pipelineReplay.resource", value: resourceId });
    if (outputId) rows.push({ labelKey: "controlPanel.approvals.pipelineReplay.output", value: outputId });
    if (contractDigest) rows.push({ labelKey: "controlPanel.approvals.pipelineReplay.contract", value: contractDigest });
    if (currentContractDigest) rows.push({ labelKey: "controlPanel.approvals.pipelineReplay.predecessor", value: currentContractDigest });
    if (licenceValidityMode) rows.push({ labelKey: "controlPanel.approvals.pipelineReplay.licenceValidityMode", value: licenceValidityMode });
    if (licenceValidUntil) rows.push({ labelKey: "controlPanel.approvals.pipelineReplay.licenceValidUntil", value: licenceValidUntil });
    if (retentionPolicyId) rows.push({ labelKey: "controlPanel.approvals.pipelineReplay.retentionPolicy", value: retentionPolicyId });
    if (approval.reviewException?.kind === "platform_admin_self_approval") {
      rows.push({
        labelKey: "controlPanel.approvals.pipelineReplay.reviewException",
        value: `${approval.reviewException.actorPrincipalId} · ${approval.reviewException.reason}`
      });
    }
    rows.push({
      labelKey: "controlPanel.approvals.pipelineReplay.consumption",
      value: approval.consumption
        ? `${approval.consumption.consumer} · ${approval.consumption.consumedBy}`
        : "—"
    });
    return {
      descriptionKey: "controlPanel.approvals.pipelineReplay.description",
      href: buildPipelineEventReplayApprovalUrl(payload) ?? undefined,
      linkLabelKey: "controlPanel.approvals.pipelineReplay.openPipeline",
      rows,
      tags: [
        { labelKey: "controlPanel.approvals.pipelineReplay.lifecycle", value: action ?? undefined },
        ...(approval.reviewException?.kind === "platform_admin_self_approval"
          ? [{ labelKey: "controlPanel.approvals.pipelineReplay.adminSelfApproval" as MessageKey }]
          : []),
        { labelKey: approval.consumption
          ? "controlPanel.approvals.pipelineReplay.consumed"
          : "controlPanel.approvals.pipelineReplay.notConsumed" }
      ],
      titleKey: "controlPanel.approvals.pipelineReplay.title"
    };
  }
  if (approval.moduleId !== "workshop") return null;
  if (stringValue(payload.producer) !== "workshop" || stringValue(payload.action) !== "publish") return null;

  const validation = recordValue(payload.validation);
  const rows: ApprovalProductSummaryRow[] = [];
  const title = stringValue(payload.title);
  const projectId = stringValue(payload.projectId);
  const resourceId = stringValue(payload.resourceId);
  const draftVersion = numberValue(payload.draftVersion);
  const validationErrors = numberValue(validation?.errors);
  const validationWarnings = numberValue(validation?.warnings);

  if (title) rows.push({ labelKey: "controlPanel.approvals.workshop.app", value: title });
  if (projectId) rows.push({ labelKey: "controlPanel.approvals.workshop.project", value: projectId });
  if (resourceId) rows.push({ labelKey: "controlPanel.approvals.workshop.resource", value: resourceId });
  if (draftVersion !== null) rows.push({ labelKey: "controlPanel.approvals.workshop.version", value: `v${draftVersion}` });
  if (validationErrors !== null || validationWarnings !== null) {
    rows.push({
      labelKey: "controlPanel.approvals.workshop.validation",
      value: `${validationErrors ?? 0} / ${validationWarnings ?? 0}`
    });
  }
  const tags: ApprovalProductSummaryTag[] = [
    { labelKey: "controlPanel.approvals.workshop.publishRequest" }
  ];
  if (validation?.ok === true) {
    tags.push({ labelKey: "controlPanel.approvals.workshop.validationPassed" });
  }

  return {
    descriptionKey: "controlPanel.approvals.workshop.description",
    href: buildWorkshopApprovalDraftUrl(payload) ?? undefined,
    linkLabelKey: "controlPanel.approvals.workshop.openDraft",
    rows,
    tags,
    titleKey: "controlPanel.approvals.workshop.title"
  };
}
