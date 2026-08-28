import { describe, expect, it } from "vitest";
import type { PipelineWorkspaceState } from "./pipeline.js";
import {
  materializePipelineCustomTransformSteps,
  normalizePipelineCustomFunctions,
  parameterizePipelineCustomTransformSteps,
  pipelineCustomTransformExternalColumnReferences,
  pipelineCustomFunctionIssues,
  pipelineCustomFunctionsFingerprint
} from "./pipeline_custom_functions.js";

function workspace(): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: { projectId: "project", resourceId: "pipeline", resourceType: "data-pipeline" },
    layout: {},
    localUploads: [],
    localJoins: [],
    localOutputs: [],
    localTransforms: [],
    customFunctions: []
  };
}

describe("pipeline custom functions", () => {
  it("normalizes an executable custom expression", () => {
    const definitions = normalizePipelineCustomFunctions([{
      id: "join-values",
      kind: "expression",
      name: "Join values",
      arguments: [{ id: "left", name: "left", valueType: "String" }],
      definition: {
        language: "calculation",
        source: "concat(uppercase(left), '!')"
      }
    }]);
    expect(definitions).toHaveLength(1);
    expect(definitions[0]?.kind).toBe("expression");
    if (definitions[0]?.kind === "expression") {
      expect(definitions[0].definition.expression).toEqual({
        kind: "operator",
        operator: "concat",
        args: [{
          kind: "operator",
          operator: "uppercase",
          args: [{ kind: "input", path: "left" }]
        }, { kind: "literal", value: "!" }]
      });
    }
    expect(pipelineCustomFunctionsFingerprint(definitions)).toMatch(/^fnv1a32:/);
  });

  it("rejects expressions that read inputs outside their declared arguments", () => {
    expect(normalizePipelineCustomFunctions([{
      id: "unsafe-input",
      kind: "expression",
      name: "Unsafe input",
      arguments: [{ id: "left", name: "left", valueType: "String" }],
      definition: {
        language: "calculation",
        source: "concat(left, undeclared)"
      }
    }])).toEqual([]);
  });

  it("parameterizes and materializes transform-board column references", () => {
    const parameterized = parameterizePipelineCustomTransformSteps([{
      id: "trim-source",
      kind: "trimWhitespace",
      columnKey: "vessel_name"
    }, {
      id: "select",
      kind: "selectColumns",
      columnKey: "",
      sourceColumnKeys: ["vessel_name", "imo"]
    }], { source: "vessel_name" });

    expect(parameterized[0]?.columnKey).toBe("{{customFunctionArgument:source}}");
    expect(parameterized[1]?.sourceColumnKeys).toEqual([
      "{{customFunctionArgument:source}}",
      "imo"
    ]);
    expect(materializePipelineCustomTransformSteps(parameterized, {
      source: "ship_name"
    })[0]?.columnKey).toBe("ship_name");
  });

  it("exposes only external inputs and keeps intermediate outputs inside a custom transform", () => {
    expect(pipelineCustomTransformExternalColumnReferences([{
      id: "concat",
      kind: "concatenateStrings",
      columnKey: "",
      sourceColumnKeys: ["first_name", "last_name"],
      outputColumnKey: "primary_key"
    }, {
      id: "trim-generated",
      kind: "trimWhitespace",
      columnKey: "primary_key"
    }, {
      id: "aggregate",
      kind: "aggregate",
      columnKey: "",
      groupColumnKeys: ["primary_key"],
      aggregateColumnKey: "age",
      aggregateFunction: "average"
    }])).toEqual(["first_name", "last_name", "age"]);
  });

  it("fails closed for missing calls, bindings, and recursion", () => {
    const state = workspace();
    state.customFunctions = [{
      id: "recursive",
      kind: "transform",
      name: "Recursive",
      arguments: [{ id: "value", name: "value", valueType: "String" }],
      steps: [{
        id: "nested",
        kind: "customFunction",
        columnKey: "",
        customFunctionId: "recursive"
      }]
    }];
    state.localTransforms = [{
      id: "transform",
      sourceNodeId: "input",
      label: "transform",
      createdAt: "2026-07-29T00:00:00.000Z",
      steps: [{
        id: "call",
        kind: "customFunction",
        columnKey: "",
        customFunctionId: "missing"
      }],
      preview: {
        kind: "tabular",
        fileName: "preview.csv",
        datasetName: "preview",
        sizeBytes: 1,
        columns: [],
        rows: [],
        rowCount: 0
      }
    }];
    const codes = pipelineCustomFunctionIssues(state).map((issue) => issue.code);
    expect(codes).toContain("recursive_function");
    expect(codes).toContain("missing_argument");
    expect(codes).toContain("missing_function");
    expect(codes).toContain("stale_transform");
  });
});
