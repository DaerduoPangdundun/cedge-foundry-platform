import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineWorkspaceState } from "./pipeline.js";
import {
  pipelineParametersFingerprint,
  pipelineWorkspaceParameterIssues
} from "./pipeline_parameters.js";

function workspace(patch: Partial<PipelineWorkspaceState> = {}): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline",
      resourceName: "Pipeline"
    },
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [],
    ...patch
  };
}

test("allows unused blank placeholders but blocks referenced blank parameters", () => {
  const parameters = [{
    id: "delimiter",
    name: "Delimiter",
    kind: "constant" as const,
    valueType: "String" as const
  }];
  assert.deepEqual(pipelineWorkspaceParameterIssues(workspace({ parameters })), []);

  const issues = pipelineWorkspaceParameterIssues(workspace({
    parameters,
    localTransforms: [{
      id: "transform-1",
      sourceNodeId: "source-1",
      label: "Transform",
      createdAt: "2026-07-29T00:00:00.000Z",
      steps: [{
        id: "concat-1",
        kind: "concatenateStrings",
        columnKey: "name",
        expressionValues: [{ kind: "parameter", parameterId: "delimiter" }]
      }],
      preview: {
        kind: "tabular",
        fileName: "transform.csv",
        sizeBytes: 1,
        columns: [],
        rows: [],
        rowCount: 0,
        datasetName: "Transform"
      }
    }]
  }));

  assert.ok(issues.some((issue) => issue.code === "missing_value"));
  assert.ok(issues.some((issue) => issue.code === "stale_transform"));
});

test("requires current parameter digests through downstream transforms and outputs", () => {
  const parameters = [{
    id: "multiplier",
    name: "Multiplier",
    kind: "constant" as const,
    valueType: "Double" as const,
    value: 2
  }];
  const digest = pipelineParametersFingerprint(parameters);
  const preview = {
    kind: "tabular" as const,
    fileName: "preview.csv",
    sizeBytes: 1,
    columns: [],
    rows: [],
    rowCount: 0,
    datasetName: "Preview"
  };
  const issues = pipelineWorkspaceParameterIssues(workspace({
    parameters,
    localTransforms: [{
      id: "transform-1",
      sourceNodeId: "source-1",
      label: "Parameterized",
      createdAt: "2026-07-29T00:00:00.000Z",
      parameterDigest: digest,
      steps: [{
        id: "multiply-1",
        kind: "multiplyNumbers",
        columnKey: "amount",
        expressionValues: [{ kind: "parameter", parameterId: "multiplier" }]
      }],
      preview
    }, {
      id: "transform-2",
      sourceNodeId: "transform-1",
      label: "Downstream",
      createdAt: "2026-07-29T00:00:00.000Z",
      steps: [{ id: "trim-1", kind: "trimWhitespace", columnKey: "name" }],
      preview
    }],
    localOutputs: [{
      id: "output-1",
      sourceNodeId: "transform-2",
      targetName: "Output",
      createdAt: "2026-07-29T00:00:00.000Z",
      preview
    }]
  }));

  assert.ok(issues.some((issue) => issue.code === "stale_transform" && issue.transformId === "transform-2"));
  assert.ok(issues.some((issue) => issue.code === "stale_output" && issue.outputId === "output-1"));
});

test("rejects malformed typed values and duplicate names", () => {
  const issues = pipelineWorkspaceParameterIssues(workspace({
    parameters: [{
      id: "one",
      name: "Count",
      kind: "constant",
      valueType: "Integer",
      value: "not-a-number"
    }, {
      id: "two",
      name: "count",
      kind: "constant",
      valueType: "Integer",
      value: 2
    }] as unknown as PipelineWorkspaceState["parameters"]
  }));

  assert.ok(issues.some((issue) => issue.code === "invalid_definition"));
  assert.ok(issues.some((issue) => issue.code === "duplicate_name"));
});
