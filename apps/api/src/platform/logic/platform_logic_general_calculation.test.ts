import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";

describe("platform Logic generic geographic, string, and vector calculations", () => {
  it("executes configured operators through the system Function runtime", async () => {
    const definition = genericCalculationFunction();
    const logic = createStaticLogicService({
      version: "logic-general-calculation-test",
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });

    const response = await logic.previewFunction({
      functionId: definition.id,
      input: {
        latitudeA: 0,
        longitudeA: 0,
        latitudeB: 0,
        longitudeB: 1,
        label: "  north-east  ",
        vectorX: 3,
        vectorY: 4
      },
      actor: "calculation-test"
    });

    assert.equal(response.run.status, "completed");
    assert.ok(Math.abs(Number(response.run.outputs.distanceMeters) - 111_195.08) < 1);
    assert.equal(response.run.outputs.initialBearingDegrees, 90);
    assert.equal(response.run.outputs.normalizedLabel, "NORTH EAST");
    assert.equal(response.run.outputs.vectorMagnitude, 5);
    assert.equal(response.run.blocks.length, 4);
    assert.equal(response.run.audit.llmBlocks, 0);
    assert.equal(response.run.audit.toolCalls, 0);
  });
});

function genericCalculationFunction(): LogicFunctionDefinition {
  const coordinateBindings = {
    latitudeA: "latitudeA",
    longitudeA: "longitudeA",
    latitudeB: "latitudeB",
    longitudeB: "longitudeB"
  };
  return {
    id: "logic.calculation.generic-measurements",
    title: { default: "Generic measurements" },
    description: { default: "Versioned calculations configured through Function bindings." },
    version: "1.0.0",
    status: "beta",
    inputs: [
      ...Object.keys(coordinateBindings).map(numberParameter),
      stringParameter("label"),
      numberParameter("vectorX"),
      numberParameter("vectorY")
    ],
    outputs: [
      output("distanceMeters", "number"),
      output("initialBearingDegrees", "number"),
      output("normalizedLabel", "string"),
      output("vectorMagnitude", "number")
    ],
    blocks: [
      calculationBlock(
        "calculate-distance",
        "distanceMeters",
        coordinateBindings,
        "greatCircleDistanceMeters(bindings.latitudeA, bindings.longitudeA, bindings.latitudeB, bindings.longitudeB)"
      ),
      calculationBlock(
        "calculate-bearing",
        "initialBearingDegrees",
        coordinateBindings,
        "initialBearingDegrees(bindings.latitudeA, bindings.longitudeA, bindings.latitudeB, bindings.longitudeB)"
      ),
      calculationBlock(
        "normalize-label",
        "normalizedLabel",
        { label: "label" },
        "uppercase(trim(replaceAll(bindings.label, '-', ' ')))"
      ),
      calculationBlock(
        "calculate-vector-magnitude",
        "vectorMagnitude",
        { vectorX: "vectorX", vectorY: "vectorY" },
        "hypot(bindings.vectorX, bindings.vectorY)"
      )
    ],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    publication: {
      ontologySpaceId: "ontology-main",
      objectTypeIds: [],
      surfaces: ["api", "workshop"]
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    evalSuiteIds: [],
    tags: ["calculation", "deterministic"],
    updatedAt: "2026-07-27T00:00:00.000Z"
  };
}

function calculationBlock(
  id: string,
  outputKey: string,
  inputBindings: Record<string, string>,
  calculationSource: string
): LogicFunctionDefinition["blocks"][number] {
  return {
    id,
    kind: "create_variable",
    label: { default: id },
    outputKey,
    inputBindings,
    calculationSource
  };
}

function numberParameter(id: string): LogicFunctionDefinition["inputs"][number] {
  return { id, label: { default: id }, type: "number", required: true };
}

function stringParameter(id: string): LogicFunctionDefinition["inputs"][number] {
  return { id, label: { default: id }, type: "string", required: true };
}

function output(
  id: string,
  type: "number" | "string"
): LogicFunctionDefinition["outputs"][number] {
  return { id, label: { default: id }, type, required: true };
}
