import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import {
  pipelineDeploymentRequiresOntologyPublication,
  requirePipelineOntologyAuthorization
} from "./ontology_deployment_authorization.js";

describe("pipeline ontology deployment authorization", () => {
  it("requires governance only for selected main-branch ontology outputs", () => {
    const workspace = pipelineWorkspace();
    assert.equal(pipelineDeploymentRequiresOntologyPublication(workspace, undefined, "main"), true);
    assert.equal(pipelineDeploymentRequiresOntologyPublication(workspace, undefined, "feature"), false);
    assert.equal(pipelineDeploymentRequiresOntologyPublication(workspace, selected(["plain-output"]), "main"), false);
    assert.equal(pipelineDeploymentRequiresOntologyPublication(workspace, selected(["ontology-output"]), "main"), true);
  });

  it("requires edit, review, and publish from the same verified actor", () => {
    const complete = {
      principalId: "pipeline-user",
      source: "verified_session" as const,
      capabilities: { edit: true, review: true, publish: true }
    };
    assert.doesNotThrow(() => requirePipelineOntologyAuthorization("pipeline-user", complete));
    assert.throws(
      () => requirePipelineOntologyAuthorization("different-user", complete),
      errorWithStatus(403)
    );
    assert.throws(
      () => requirePipelineOntologyAuthorization("pipeline-user", {
        ...complete,
        capabilities: { ...complete.capabilities, publish: false }
      }),
      errorWithStatus(403)
    );
    assert.throws(() => requirePipelineOntologyAuthorization("pipeline-user", undefined), errorWithStatus(403));
  });
});

function selected(outputIds: string[]) {
  return { mode: "selectedOutputs" as const, outputCount: outputIds.length, outputIds, syncCount: 0, syncIds: [] };
}

function pipelineWorkspace(): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: { projectId: "project-one", resourceId: "pipeline-one", resourceType: "data-pipeline" },
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [
      output("plain-output", false),
      output("ontology-output", true)
    ]
  };
}

function output(id: string, ontology: boolean): PipelineWorkspaceState["localOutputs"][number] {
  return {
    id,
    sourceNodeId: `source-${id}`,
    targetName: id,
    createdAt: new Date(0).toISOString(),
    preview: {
      kind: "tabular",
      fileName: `${id}.csv`,
      sizeBytes: 0,
      columns: [],
      rows: [],
      rowCount: 0,
      datasetName: id
    },
    ...(ontology ? { ontologyOutput: { objectTypeId: "Asset", objectTypeName: "Asset", primaryKeyColumnKey: "id" } } : {})
  };
}

function errorWithStatus(status: number): (error: unknown) => boolean {
  return (error: unknown) => {
    assert.equal((error as { status?: number }).status, status);
    return true;
  };
}
