import { describe, expect, it } from "vitest";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import { WORKSHOP_RESOURCE_TYPE } from "#shared/workshop-resource";
import {
  buildActionTrainingLabelDecisionUrl,
  buildApprovalProductSummary,
  buildPipelineEventReplayApprovalUrl,
  buildWorkshopApprovalDraftUrl
} from "./ApprovalsPanelModel";

describe("ApprovalsPanelModel", () => {
  it("does not build product summaries for generic approvals", () => {
    expect(buildApprovalProductSummary(approval({
      moduleId: "aip-settings",
      payload: { setting: "modelAccess" }
    }))).toBeNull();
  });

  it("builds a reviewer summary for Workshop publish approvals", () => {
    const summary = buildApprovalProductSummary(approval({
      moduleId: "workshop",
      payload: {
        producer: "workshop",
        action: "publish",
        draftId: "draft-one",
        title: "Document search app",
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: WORKSHOP_RESOURCE_TYPE,
        draftVersion: 3,
        validation: {
          ok: true,
          errors: 0,
          warnings: 2
        }
      }
    }));

    expect(summary?.titleKey).toBe("controlPanel.approvals.workshop.title");
    expect(summary?.href).toBe("/foundry/?section=workshop&workshopAppId=draft-one&projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop");
    expect(summary?.rows).toEqual([
      { labelKey: "controlPanel.approvals.workshop.app", value: "Document search app" },
      { labelKey: "controlPanel.approvals.workshop.project", value: "project-one" },
      { labelKey: "controlPanel.approvals.workshop.resource", value: "resource-one" },
      { labelKey: "controlPanel.approvals.workshop.version", value: "v3" },
      { labelKey: "controlPanel.approvals.workshop.validation", value: "0 / 2" }
    ]);
    expect(summary?.tags.map((tag) => tag.labelKey)).toEqual([
      "controlPanel.approvals.workshop.publishRequest",
      "controlPanel.approvals.workshop.validationPassed"
    ]);
  });

  it("omits draft links when the Workshop approval scope is incomplete", () => {
    expect(buildWorkshopApprovalDraftUrl({
      producer: "workshop",
      action: "publish",
      draftId: "draft-one"
    })).toBeNull();
  });

  it("builds the resource-scoped governed decision route for training labels", () => {
    const request = approval({
      approvalId: "approval-label-one",
      moduleId: "actions",
      payload: {
        kind: "action_training_label",
        projectId: "project-one",
        actionResourceId: "sg-maritime-actions",
        actionResourceType: "action-type",
        actionTypeId: "sg.maritime.request_port_call_readiness_assessment",
        actionTypeVersion: "1.6.0",
        sourceObjectDisplayName: "TENAGA BARU I",
        labelValue: "ready",
        labelContractVersion: "port_call_readiness_label@2.0.0",
        sourceObjectUpdatedAt: "2026-07-22T00:10:00.000Z",
        evidenceSnapshotDigest: "a".repeat(64),
        requiredApprovalRoles: ["maritime_approver"],
        requiredApprovalGroups: ["sg-maritime-approvers"]
      }
    });
    expect(buildActionTrainingLabelDecisionUrl(request, "approve")).toBe(
      "/api/action-types/sg.maritime.request_port_call_readiness_assessment/training-label-approvals/approval-label-one/approve"
      + "?projectId=project-one&resourceId=sg-maritime-actions&resourceType=action-type"
    );
    const summary = buildApprovalProductSummary(request);
    expect(summary?.titleKey).toBe("controlPanel.approvals.trainingLabel.title");
    expect(summary?.rows).toContainEqual({
      labelKey: "controlPanel.approvals.trainingLabel.groups",
      value: "sg-maritime-approvers"
    });
  });

  it("builds a reviewer summary for Pipeline event replay lifecycle approvals", () => {
    const payload = {
      producer: "pipeline",
      action: "supersede",
      projectId: "project-one",
      resourceId: "pipeline-one",
      outputId: "output-one",
      contractDigest: "contract-next",
      currentContractDigest: "contract-current",
      licenceValidUntil: "2027-01-01T00:00:00.000Z",
      retentionPolicyId: "retain-365-days"
    };
    const summary = buildApprovalProductSummary(approval({
      moduleId: "pipeline-event-replay",
      payload,
      reviewException: {
        kind: "platform_admin_self_approval",
        actorPrincipalId: "user_admin",
        reason: "Platform administrator break-glass self approval"
      },
      consumption: {
        consumer: "pipeline-event-replay",
        idempotencyKey: "pipeline-event-replay:approval-one",
        consumedAt: "2026-06-19T00:01:00.000Z",
        consumedBy: "operator-one"
      }
    }));

    expect(summary).toEqual({
      descriptionKey: "controlPanel.approvals.pipelineReplay.description",
      href: "/foundry/?section=pipeline&projectId=project-one&resourceId=pipeline-one&resourceType=data-pipeline",
      linkLabelKey: "controlPanel.approvals.pipelineReplay.openPipeline",
      rows: [
        { labelKey: "controlPanel.approvals.pipelineReplay.action", value: "supersede" },
        { labelKey: "controlPanel.approvals.pipelineReplay.project", value: "project-one" },
        { labelKey: "controlPanel.approvals.pipelineReplay.resource", value: "pipeline-one" },
        { labelKey: "controlPanel.approvals.pipelineReplay.output", value: "output-one" },
        { labelKey: "controlPanel.approvals.pipelineReplay.contract", value: "contract-next" },
        { labelKey: "controlPanel.approvals.pipelineReplay.predecessor", value: "contract-current" },
        { labelKey: "controlPanel.approvals.pipelineReplay.licenceValidUntil", value: "2027-01-01T00:00:00.000Z" },
        { labelKey: "controlPanel.approvals.pipelineReplay.retentionPolicy", value: "retain-365-days" },
        { labelKey: "controlPanel.approvals.pipelineReplay.reviewException", value: "user_admin · Platform administrator break-glass self approval" },
        { labelKey: "controlPanel.approvals.pipelineReplay.consumption", value: "pipeline-event-replay · operator-one" }
      ],
      tags: [
        { labelKey: "controlPanel.approvals.pipelineReplay.lifecycle", value: "supersede" },
        { labelKey: "controlPanel.approvals.pipelineReplay.adminSelfApproval" },
        { labelKey: "controlPanel.approvals.pipelineReplay.consumed" }
      ],
      titleKey: "controlPanel.approvals.pipelineReplay.title"
    });
    expect(buildPipelineEventReplayApprovalUrl(payload)).toBe(summary?.href);
  });
});

function approval(overrides: Partial<ControlPanelApprovalRecord> = {}): ControlPanelApprovalRecord {
  return {
    approvalId: "approval-one",
    kind: "control_panel_approval",
    moduleId: "workshop",
    title: "Publish Workshop app",
    status: "pending",
    createdAt: "2026-06-19T00:00:00.000Z",
    updatedAt: "2026-06-19T00:00:00.000Z",
    requestedAt: "2026-06-19T00:00:00.000Z",
    ...overrides
  };
}
