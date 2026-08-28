import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import { pipelineVersionControlScopedWorkspace } from "./version_control.js";

const resource = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline",
  name: "Links pipeline"
} as PlatformProjectResourceRecord;

test("branch workspace snapshots preserve Pipeline-level Link type outputs", () => {
  const workspace = pipelineVersionControlScopedWorkspace(resource, {
    version: 1,
    projectBinding: {
      projectId: "forged-project",
      resourceId: "forged-pipeline",
      resourceType: "data-pipeline"
    },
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
  });

  assert.equal(workspace.projectBinding.projectId, "project-1");
  assert.equal(workspace.ontologyLinkOutputs?.[0]?.id, "vessel-port");
  assert.equal(workspace.ontologyLinkOutputs?.[0]?.fromOutputId, "vessels");
});
