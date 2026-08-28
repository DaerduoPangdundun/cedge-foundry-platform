import { describe, expect, it } from "vitest";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { WorkshopVariable } from "#shared/workshop";
import {
  workshopMapFunctionArgumentValuesBySource,
  workshopMapFunctionInputAcceptsVariable,
  workshopMapFunctionStyleCandidates,
  workshopMapFunctionValueSource
} from "./workshopMapFunctionStyle";

describe("Workshop Map Function styling", () => {
  it("accepts a governed batch Function with primitive arguments", () => {
    const candidate = workshopMapFunctionStyleCandidates([definition()], "project")[0]!;
    expect(candidate.additionalInputs.map((input) => input.id)).toEqual(["threshold", "enabled"]);
    expect(workshopMapFunctionValueSource(candidate, {
      threshold: "threshold-variable",
      enabled: "enabled-variable"
    })).toMatchObject({
      type: "function",
      functionId: "risk-score",
      argumentBindings: {
        threshold: "threshold-variable",
        enabled: "enabled-variable"
      }
    });
  });

  it("rejects additional ObjectSet arguments and enforces variable compatibility", () => {
    const invalid = definition();
    invalid.inputs.push({
      id: "ports",
      label: "Ports",
      type: "object_set",
      objectTypeId: "Port",
      required: false
    });
    expect(workshopMapFunctionStyleCandidates([invalid], "project")).toEqual([]);
    const numeric: WorkshopVariable = {
      id: "threshold-variable",
      name: "Threshold",
      type: { kind: "numeric" },
      definition: { kind: "static", value: 10 }
    };
    const boolean: WorkshopVariable = {
      id: "enabled-variable",
      name: "Enabled",
      type: { kind: "boolean" },
      definition: { kind: "static", value: true }
    };
    expect(workshopMapFunctionInputAcceptsVariable(definition().inputs[1]!, numeric)).toBe(true);
    expect(workshopMapFunctionInputAcceptsVariable(definition().inputs[1]!, boolean)).toBe(false);
    expect(workshopMapFunctionInputAcceptsVariable(definition().inputs[2]!, boolean)).toBe(true);
  });

  it("resolves bound Workshop variables into per-source runtime inputs", () => {
    const candidate = workshopMapFunctionStyleCandidates([definition()], "project")[0]!;
    const valueSource = workshopMapFunctionValueSource(candidate, {
      threshold: "threshold-variable",
      enabled: "missing-variable"
    });
    const values = workshopMapFunctionArgumentValuesBySource([{
      id: "vessels",
      style: {
        color: { mode: "continuous", valueSource },
        displays: [{
          type: "circle",
          label: {
            rows: [{ type: "function", valueSource }]
          }
        }, {
          type: "geoshape",
          widthStyle: { mode: "value", valueSource, mapping: "none" }
        }]
      }
    } as never], {
      "threshold-variable": 25
    });

    expect(Object.values(values)).toEqual([{ threshold: 25 }]);
  });
});

function definition(): LogicFunctionDefinition {
  return {
    id: "risk-score",
    title: "Risk score",
    description: "Risk score by vessel",
    version: "1.0.0",
    status: "stable",
    inputs: [{
      id: "vessels",
      label: "Vessels",
      type: "object_set",
      required: true,
      objectTypeId: "Vessel"
    }, {
      id: "threshold",
      label: "Threshold",
      type: "number",
      required: true
    }, {
      id: "enabled",
      label: "Enabled",
      type: "boolean",
      required: false
    }],
    outputs: [{ id: "scores", label: "Scores", type: "object", mapValueType: "double", required: true }],
    blocks: [{
      id: "calculate",
      kind: "create_variable",
      label: "Calculate",
      outputKey: "scores",
      batchCalculation: {
        sourceRef: "vessels",
        identityPath: "objectId",
        calculationSource: "item.properties.risk"
      }
    }],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: ["Vessel"], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "block"
    },
    evalSuiteIds: [],
    tags: [],
    projectBinding: { projectId: "project", resourceId: "function-resource" },
    updatedAt: ""
  };
}
