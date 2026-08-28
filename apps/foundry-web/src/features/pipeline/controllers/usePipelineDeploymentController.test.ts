import { describe, expect, it } from "vitest";
import { ApiError } from "../../../shared/api";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import {
  pipelineBlockedWorkspaceSaveResult,
  pipelineDeploymentStatusAfterPersistedResult,
  pipelineDeploymentRequiresOntologyPublication,
  pipelineDeploymentSaveButtonState,
  pipelineMissingWorkspaceSaveResult,
  pipelineWorkspacePersistenceErrorNoticeKey,
  pipelineWorkspaceSaveStateAfterEdit
} from "./usePipelineDeploymentController";

const labels = {
  save: "Save",
  saved: "Saved",
  saving: "Saving"
};

describe("usePipelineDeploymentController", () => {
  it("maps save state to stable button affordances", () => {
    expect(pipelineDeploymentSaveButtonState("dirty", labels)).toEqual({
      icon: "floppy-disk",
      label: "Save",
      loading: false
    });
    expect(pipelineDeploymentSaveButtonState("saving", labels)).toEqual({
      icon: "refresh",
      label: "Saving",
      loading: true
    });
    expect(pipelineDeploymentSaveButtonState("saved", labels)).toEqual({
      icon: "tick-circle",
      label: "Saved",
      loading: false
    });
  });

  it("keeps save state dirty when no durable pipeline workspace exists", () => {
    expect(pipelineMissingWorkspaceSaveResult()).toEqual({
      noticeKey: "pipeline.notice.savedLocally",
      workspaceSaveState: "dirty"
    });
  });

  it("fails closed while the authoritative pipeline workspace is not hydrated", () => {
    expect(pipelineBlockedWorkspaceSaveResult()).toEqual({
      noticeKey: "pipeline.notice.workspaceHydrationRequired",
      workspaceSaveState: "dirty"
    });
  });

  it("returns the save button to dirty after a visual workspace edit", () => {
    expect(pipelineWorkspaceSaveStateAfterEdit()).toBe("dirty");
  });

  it("maps only the authoritative workspace version conflict to a localized notice", () => {
    expect(pipelineWorkspacePersistenceErrorNoticeKey(new ApiError(
      "pipeline workspace changed since it was loaded; reload before saving",
      409,
      { error: "pipeline workspace changed since it was loaded; reload before saving" }
    ))).toBe("pipeline.notice.workspaceVersionConflict");
    expect(pipelineWorkspacePersistenceErrorNoticeKey(new ApiError(
      "protected main requires a proposal",
      409,
      { error: "protected main requires a proposal" }
    ))).toBeNull();
    expect(pipelineWorkspacePersistenceErrorNoticeKey(new Error("offline"))).toBeNull();
  });

  it("closes a stale running state when the persisted deployment is terminal", () => {
    expect(pipelineDeploymentStatusAfterPersistedResult("running", "succeeded")).toBe("succeeded");
    expect(pipelineDeploymentStatusAfterPersistedResult("running", "dirty")).toBe("dirty");
    expect(pipelineDeploymentStatusAfterPersistedResult("running", "running")).toBe("running");
    expect(pipelineDeploymentStatusAfterPersistedResult("succeeded", "dirty")).toBe("succeeded");
  });

  it("requires ontology publication authority only for ontology deployment outputs", () => {
    const workspace = {
      localOutputs: [
        { id: "dataset-output" },
        { id: "ontology-output", ontologyOutput: { objectTypeId: "Asset" } }
      ],
      ontologyLinkOutputs: []
    } as unknown as PipelineWorkspaceState;

    expect(pipelineDeploymentRequiresOntologyPublication(workspace)).toBe(true);
    expect(pipelineDeploymentRequiresOntologyPublication(workspace, {
      mode: "selectedOutputs",
      outputCount: 1,
      outputIds: ["dataset-output"],
      syncCount: 0,
      syncIds: []
    })).toBe(false);
    expect(pipelineDeploymentRequiresOntologyPublication({
      ...workspace,
      localOutputs: [{ id: "dataset-output" }]
    } as unknown as PipelineWorkspaceState)).toBe(false);
    expect(pipelineDeploymentRequiresOntologyPublication({
      ...workspace,
      localOutputs: [{ id: "dataset-output" }],
      ontologyLinkOutputs: [{ id: "asset-link" }]
    } as unknown as PipelineWorkspaceState)).toBe(true);
  });
});
