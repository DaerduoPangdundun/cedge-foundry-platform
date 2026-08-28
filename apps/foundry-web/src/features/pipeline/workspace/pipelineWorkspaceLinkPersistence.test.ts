import { describe, expect, it } from "vitest";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import { pipelineWorkspaceCacheFromRemote } from "./pipelineWorkspacePersistence";

describe("Pipeline Link type workspace persistence", () => {
  it("preserves Pipeline-level Link type contracts during remote hydration", () => {
    const workspace: PipelineWorkspaceState = {
      version: 1,
      projectBinding: { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" },
      layout: {},
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: [],
      ontologyLinkOutputs: [{
        id: "vessel-port",
        label: "Vessel at port",
        fromOutputId: "vessels",
        toOutputId: "ports",
        fromSide: { displayName: "Port", apiName: "port" },
        toSide: { displayName: "Vessels", apiName: "vessels" },
        joinMethod: "foreign_key",
        cardinality: "many_to_one",
        sourcePropertyColumnKey: "port_id",
        targetPropertyColumnKey: "port_id"
      }]
    };
    expect(pipelineWorkspaceCacheFromRemote(workspace).ontologyLinkOutputs?.[0]?.id).toBe("vessel-port");
  });
});
