import { describe, expect, it, vi } from "vitest";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import { apiGet, apiPost } from "../../../shared/api";
import {
  deployPipelineWorkspaceState,
  loadPipelineEventReplaySourceGovernanceState,
  loadPipelineBuildSchedulesState,
  loadPipelineVersionControlState,
  materializePipelineMappingBlueprintState,
  mutatePipelineVersionControlState,
  mutatePipelineBuildScheduleState,
  onboardPipelineEventReplaySourceState,
  requestPipelineEventReplaySourceApprovalState,
  savePipelineWorkspaceState
} from "./pipelineWorkspaceClient";

vi.mock("../../../shared/api", () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(async () => ({ ok: true }))
}));

const workspace: PipelineWorkspaceState = {
  version: 1,
  projectBinding: {
    projectId: "project-1",
    resourceId: "pipeline-1",
    resourceName: "Orders pipeline",
    resourceType: "data-pipeline"
  },
  layout: {},
  localUploads: [],
  localTransforms: [],
  localJoins: [],
  localOutputs: []
};

describe("pipelineWorkspaceClient", () => {
  it("keeps explicit workspace saves on normal auth handling", async () => {
    await savePipelineWorkspaceState((path) => path, {
      expectedResourceUpdatedAt: "2026-07-30T00:00:00.000Z",
      workspace
    });

    expect(apiPost).toHaveBeenCalledWith("/api/pipeline/workspace", {
      expectedResourceUpdatedAt: "2026-07-30T00:00:00.000Z",
      workspace
    });
  });

  it("handles background deploy persistence failures inside the pipeline UI", async () => {
    await deployPipelineWorkspaceState(
      (path) => path,
      workspace,
      {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: ["output-1"],
        syncCount: 1,
        syncIds: ["sync-1"],
        joinIds: []
      },
      "2026-07-30T00:00:00.000Z",
      {
        branchName: "feature/orders",
        expectedBranchHeadRevisionId: "revision-feature-orders"
      }
    );

    expect(apiPost).toHaveBeenCalledWith("/api/pipeline/deploy", {
      expectedResourceUpdatedAt: "2026-07-30T00:00:00.000Z",
      branchName: "feature/orders",
      expectedBranchHeadRevisionId: "revision-feature-orders",
      workspace,
      scope: {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: ["output-1"],
        syncCount: 1,
        syncIds: ["sync-1"],
        joinIds: []
      }
    }, {
      suppressAuthRequired: true
    });
  });

  it("materializes a mapping draft through the scoped governed endpoint", async () => {
    await materializePipelineMappingBlueprintState((path) => path, "weather-blueprint");
    expect(apiPost).toHaveBeenCalledWith("/api/pipeline/mapping-blueprints/materialize", {
      draftId: "weather-blueprint"
    }, {
      suppressAuthRequired: true
    });
  });

  it("onboards an event replay source through the scoped server-attested endpoint", async () => {
    const request = {
      outputId: "asset-events",
      expectedOutputCreatedAt: "2026-07-21T00:00:00.000Z",
      declaration: {
        mode: "change_log" as const,
        payloadMode: "full_object_state" as const,
        eventTimeColumnKey: "eventAt",
        completenessWatermarkColumnKey: "watermarkAt",
        objectIdentityColumnKeys: ["assetId"],
        sequenceColumnKey: "sequence",
        operationColumnKey: "operation",
        allowedUse: "operational_replay" as const,
        sourceContract: {
          version: 1 as const,
          licence: { policyId: "policy", grantId: "grant", validFrom: "2026-01-01T00:00:00.000Z", validUntil: "2099-01-01T00:00:00.000Z" },
          retention: { policyId: "retention", mode: "append_only" as const, retentionStartColumnKey: "retentionStartAt", minimumRetentionDays: 1 }
        }
      }
    };
    await onboardPipelineEventReplaySourceState((path) => path, request);
    expect(apiPost).toHaveBeenCalledWith("/api/pipeline/event-replay-sources/onboard", request, {
      suppressAuthRequired: true
    });
  });

  it("requests independent event replay source approval through the scoped Pipeline endpoint", async () => {
    const declaration = {
      mode: "change_log" as const,
      payloadMode: "full_object_state" as const,
      eventTimeColumnKey: "eventAt",
      completenessWatermarkColumnKey: "watermarkAt",
      objectIdentityColumnKeys: ["assetId"],
      sequenceColumnKey: "sequence",
      operationColumnKey: "operation",
      allowedUse: "operational_replay" as const,
      sourceContract: {
        version: 1 as const,
        licence: { policyId: "policy", grantId: "grant", validFrom: "2026-01-01T00:00:00.000Z", validUntil: "2099-01-01T00:00:00.000Z" },
        retention: { policyId: "retention", mode: "append_only" as const, retentionStartColumnKey: "retentionStartAt", minimumRetentionDays: 1 }
      }
    };
    const request = {
      action: "onboard" as const,
      outputId: "asset-events",
      expectedOutputCreatedAt: "2026-07-21T00:00:00.000Z",
      declaration
    };
    await requestPipelineEventReplaySourceApprovalState((path) => path, request);
    expect(apiPost).toHaveBeenCalledWith(
      "/api/pipeline/event-replay-sources/approval-requests",
      request,
      { suppressAuthRequired: true }
    );
  });

  it("revalidates event replay source governance through the scoped read endpoint", async () => {
    await loadPipelineEventReplaySourceGovernanceState((path) => path);
    expect(apiGet).toHaveBeenCalledWith("/api/pipeline/event-replay-sources/governance");
  });

  it("forwards cancellation through event replay governance reads", async () => {
    const controller = new AbortController();
    await loadPipelineEventReplaySourceGovernanceState((path) => path, controller.signal);
    expect(apiGet).toHaveBeenCalledWith(
      "/api/pipeline/event-replay-sources/governance",
      { signal: controller.signal }
    );
  });

  it("loads version control through the scoped project resource endpoint", async () => {
    await loadPipelineVersionControlState((path) => path);
    expect(apiGet).toHaveBeenCalledWith("/api/pipeline/version-control");
  });

  it("saves a branch through the governed version control mutation endpoint", async () => {
    const request = {
      operation: "saveBranch" as const,
      branchName: "feature/orders",
      expectedHeadRevisionId: "revision-feature-orders-1",
      workspace
    };
    await mutatePipelineVersionControlState((path) => path, request);
    expect(apiPost).toHaveBeenCalledWith("/api/pipeline/version-control", request);
  });

  it("loads build schedules through the scoped project resource endpoint", async () => {
    await loadPipelineBuildSchedulesState((path) => path);
    expect(apiGet).toHaveBeenCalledWith("/api/pipeline/schedules");
  });

  it("creates a build schedule through the governed mutation endpoint", async () => {
    const request = {
      operation: "create" as const,
      targetOutputId: "output-1",
      enabled: true,
      trigger: {
        kind: "parent_update" as const,
        parentResourceId: "source-1"
      }
    };
    await mutatePipelineBuildScheduleState((path) => path, request);
    expect(apiPost).toHaveBeenCalledWith("/api/pipeline/schedules", request);
  });
});
