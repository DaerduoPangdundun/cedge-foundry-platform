import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import {
  actionTrainingLabelApprovalIdempotencyKey,
  actionTrainingLabelRecordFromApproval,
  buildActionTrainingLabelApprovalRequest
} from "./action_training_label_approvals.js";
import { actionTypePreflightTargetSnapshotDigest } from "../validation/action_preflight_service.js";

describe("action training label approvals", () => {
  it("builds a deterministic approval from the published contract and immutable evidence", () => {
    const first = request();
    const retry = request();
    assert.equal(first.moduleId, "actions");
    assert.equal(first.requestedByPrincipalId, "reviewer-candidate");
    assert.equal(first.payload?.labelObjectTypeId, "DocumentReviewLabel");
    assert.equal(first.payload?.labelValue, "accepted");
    assert.equal(first.payload?.actionResourceId, "document-review-actions");
    assert.equal(first.payload?.actionResourceType, "action-type");
    assert.deepEqual(first.payload?.requiredApprovalGroups, ["document-review-approvers"]);
    assert.match(actionTrainingLabelApprovalIdempotencyKey(first), /^action-training-label:[a-f0-9]{64}$/);
    assert.equal(actionTrainingLabelApprovalIdempotencyKey(first), actionTrainingLabelApprovalIdempotencyKey(retry));
  });

  it("rejects label values outside the published contract", () => {
    assert.throws(
      () => request("invented"),
      /labelValue must be one of accepted, rejected/
    );
  });

  it("rejects retired role-based approval authority", () => {
    const legacyAction = action();
    legacyAction.authorization = {
      ...legacyAction.authorization,
      approvalRoles: ["document-review-approver"]
    };
    assert.throws(
      () => request("accepted", legacyAction),
      /retired training-label approval roles/
    );
  });

  it("projects only independently approved records using contract field names", () => {
    const pending = approval({ status: "pending" });
    const selfReviewed = approval({ reviewedByPrincipalId: "reviewer-candidate" });
    const breakGlass = approval({
      reviewException: {
        kind: "platform_admin_self_approval",
        actorPrincipalId: "platform-admin",
        reason: "break glass"
      }
    });
    const wrongApprovalGroup = approval({ reviewedByGroups: ["other-reviewers"] });
    assert.equal(actionTrainingLabelRecordFromApproval(action(), "project-one", pending), null);
    assert.equal(actionTrainingLabelRecordFromApproval(action(), "project-one", selfReviewed), null);
    assert.equal(actionTrainingLabelRecordFromApproval(action(), "project-one", breakGlass), null);
    assert.equal(actionTrainingLabelRecordFromApproval(action(), "project-one", wrongApprovalGroup), null);

    const record = actionTrainingLabelRecordFromApproval(action(), "project-one", approval());
    assert.equal(record?.objectTypeId, "DocumentReviewLabel");
    assert.equal(record?.objectId, "approval-label-one");
    assert.equal(record?.properties.labelId, "approval-label-one");
    assert.equal(record?.properties.sourceDocumentId, "document-one");
    assert.equal(record?.properties.reviewDecision, "accepted");
    assert.equal(record?.properties.contract, "document_review@1.0.0");
    assert.equal(record?.properties.state, "approved");
    assert.equal(record?.properties.proposer, "reviewer-candidate");
    assert.equal(record?.properties.reviewer, "independent-reviewer");
    assert.equal(record?.properties.dataClass, "internal_governed");
    assert.equal(record?.source?.providerId, "control-panel-approvals");
  });

  it("does not reuse an approval across projects or contract versions", () => {
    assert.equal(actionTrainingLabelRecordFromApproval(action(), "project-two", approval()), null);
    const changed = action();
    changed.preflight!.version = "2.0.0";
    assert.equal(actionTrainingLabelRecordFromApproval(changed, "project-one", approval()), null);
  });

  it("rejects a label when the persisted evidence snapshot no longer matches its digest", () => {
    const compromised = approval();
    const snapshot = compromised.payload?.evidenceSnapshot as { properties: Record<string, unknown> };
    compromised.payload = {
      ...compromised.payload,
      evidenceSnapshot: { ...snapshot, properties: { ...snapshot.properties, reviewDecision: "accepted" } }
    };
    assert.equal(actionTrainingLabelRecordFromApproval(action(), "project-one", compromised), null);
  });
});

function request(labelValue = "accepted", actionType = action()) {
  const evidenceSnapshot = {
    objectTypeId: "Document",
    objectId: "document-one",
    displayName: "Document one",
    updatedAt: "2026-07-22T10:00:00.000Z",
    properties: { documentId: "document-one", reviewDecision: "pending" },
    evidencePropertyIds: ["documentId", "reviewDecision"],
    missingEvidencePropertyIds: [],
    snapshotDigest: ""
  };
  evidenceSnapshot.snapshotDigest = actionTypePreflightTargetSnapshotDigest(evidenceSnapshot);
  return buildActionTrainingLabelApprovalRequest({
    actionType,
    projectId: "project-one",
    target: {
      objectTypeId: "Document",
      objectId: "document-one",
      displayName: "Document one",
      updatedAt: "2026-07-22T10:00:00.000Z",
      properties: { documentId: "document-one", reviewDecision: "pending" }
    },
    principal: { id: "reviewer-candidate", groups: ["document-reviewers"] },
    evidenceSnapshot,
    request: { labelValue }
  });
}

function approval(overrides: Partial<ControlPanelApprovalRecord> = {}): ControlPanelApprovalRecord {
  return {
    approvalId: "approval-label-one",
    kind: "control_panel_approval",
    moduleId: "actions",
    title: "Document label",
    status: "approved",
    createdAt: "2026-07-22T10:01:00.000Z",
    updatedAt: "2026-07-22T10:02:00.000Z",
    requestedAt: "2026-07-22T10:01:00.000Z",
    requestedBy: "reviewer-candidate",
    requestedByPrincipalId: "reviewer-candidate",
    reviewedAt: "2026-07-22T10:02:00.000Z",
    reviewedBy: "independent-reviewer",
    reviewedByPrincipalId: "independent-reviewer",
    reviewedByGroups: ["document-review-approvers"],
    payload: request().payload,
    ...overrides
  };
}

function action(): ActionTypeDefinition {
  return {
    id: "documents.request_review",
    version: "1.0.0",
    title: "Request document review",
    description: "Governed document review.",
    projectId: "project-one",
    resourceId: "document-review-actions",
    resourceType: "action-type",
    operation: "documents.request_review",
    objectTypes: ["Document"],
    ontology: { primaryObjectType: "Document", affectedObjectTypes: ["Document"], effectObjectTypes: [] },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "DOCUMENT_WRITES_ENABLED",
    parameters: [{ id: "document", label: "Document", type: "object_ref", required: true, objectType: "Document" }],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: [],
    authorization: {
      allowedGroups: ["document-reviewers"],
      approvalGroups: ["document-review-approvers"]
    },
    preflight: {
      id: "document_review_v1",
      version: "1.0.0",
      objectParameterId: "document",
      evidencePropertyIds: ["documentId", "reviewDecision"],
      model: {
        required: true,
        training: {
          labelObjectTypeId: "DocumentReviewLabel",
          labelPropertyId: "reviewDecision",
          labelContractVersion: "document_review@1.0.0",
          allowedLabelValues: ["accepted", "rejected"],
          labelIdPropertyId: "labelId",
          sourceObjectIdPropertyId: "sourceDocumentId",
          contractVersionPropertyId: "contract",
          workflowStatusPropertyId: "state",
          approvedWorkflowStatus: "approved",
          proposerPropertyId: "proposer",
          reviewerPropertyId: "reviewer",
          evidenceDigestPropertyId: "evidenceDigest",
          evidenceSnapshotPropertyId: "evidenceSnapshot",
          sourceObjectUpdatedAtPropertyId: "sourceUpdatedAt",
          reviewedAtPropertyId: "reviewedAt",
          minimumLabeledRecords: 2,
          minimumDistinctLabelValues: 2
        }
      }
    }
  };
}
