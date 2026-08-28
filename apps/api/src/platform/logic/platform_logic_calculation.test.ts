import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";
import { activeLogicProjectService, governedLogicObjectInputService } from "./platform_logic_object_input_test_support.js";

describe("platform Logic deterministic calculations", () => {
  it("evaluates a Create variable calculation through semantic input bindings", async () => {
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
      functions: [calculationFunction()],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });

    const response = await logic.previewFunction({
      functionId: "logic.calculation.recommended-speed",
      input: {
        baseSpeed: 14,
        windSpeed: 20,
        windDirection: 90,
        course: 90,
        penaltyFactor: 0.1
      },
      actor: "calculation-test"
    });

    assert.equal(response.run.status, "completed");
    assert.equal(response.run.outputs.recommendedSpeed, 12);
    assert.deepEqual(
      response.run.blocks[0]?.inputPreview,
      {
        baseSpeedKnots: 14,
        windSpeedKnots: 20,
        windDirectionDegrees: 90,
        courseDegrees: 90,
        windPenaltyFactor: 0.1
      }
    );
    assert.equal(response.run.blocks[0]?.summary, "Create variable evaluated a deterministic calculation.");
    assert.equal(response.run.audit.llmBlocks, 0);
    assert.equal(response.run.audit.toolCalls, 0);
  });

  it("fails invalid Function input before calculation execution", async () => {
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
      functions: [calculationFunction()],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });

    const response = await logic.previewFunction({
      functionId: "logic.calculation.recommended-speed",
      input: {
        baseSpeed: 14,
        windSpeed: "not-a-number",
        windDirection: 90,
        course: 90,
        penaltyFactor: 0.1
      },
      actor: "calculation-test"
    });

    assert.equal(response.run.status, "failed");
    assert.equal(response.run.blocks[0]?.status, "failed");
    assert.equal(response.run.problems[0]?.code, "logic_input_type_mismatch");
  });

  it("fails closed when the expression result contradicts the declared Function output", async () => {
    const definition = calculationFunction();
    definition.outputs[0] = {
      ...definition.outputs[0]!,
      type: "string"
    };
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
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
        baseSpeed: 14,
        windSpeed: 20,
        windDirection: 90,
        course: 90,
        penaltyFactor: 0.1
      },
      actor: "asset-union-test"
    }, { principal: { id: "asset-union-test", source: "verified_session" } });

    assert.equal(response.run.status, "failed");
    assert.equal(response.run.problems[0]?.code, "logic_calculation_output_type_mismatch");
    assert.equal(response.run.blocks.length, 0);
  });

  it("does not execute any block when Create variable computation modes conflict", async () => {
    const definition = calculationFunction();
    definition.blocks[0] = {
      ...definition.blocks[0]!,
      calculationSource: "bindings.baseSpeedKnots"
    };
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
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
        baseSpeed: 14,
        windSpeed: 20,
        windDirection: 90,
        course: 90,
        penaltyFactor: 0.1
      }
    });

    assert.equal(response.run.status, "failed");
    assert.equal(response.run.problems[0]?.code, "logic_create_variable_computation_conflict");
    assert.equal(response.run.blocks.length, 0);
    assert.deepEqual(response.run.outputs, {});
    assert.deepEqual(response.run.audit, {
      toolCalls: 0,
      actionProposals: 0,
      llmBlocks: 0
    });
  });

  it("derives calculation validation on the server and refuses invalid publication", async () => {
    const persistence = createMemoryPlatformPersistence();
    const definition = calculationFunction();
    definition.blocks[0] = {
      ...definition.blocks[0]!,
      calculationSource: "clamp(bindings.baseSpeedKnots,"
    };
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence
    });

    const response = await logic.upsertDraft({
      draftId: "invalid-calculation-publication",
      status: "publish_ready",
      definition,
      validationProblems: [],
      actor: "calculation-test"
    });

    assert.equal(response.draft.status, "draft");
    assert.equal(response.draft.publishedFunctionId, undefined);
    assert.ok(response.draft.validationProblems.some(
      (problem) => problem.code === "logic_calculation_parse_error"
    ));
    assert.equal((await logic.listFunctionVersions?.(definition.id))?.length, 0);
  });

  it("parses and executes a human-editable formula source", async () => {
    const definition = calculationFunction();
    definition.blocks[0] = {
      ...definition.blocks[0]!,
      calculation: undefined,
      calculationSource: "clamp(bindings.baseSpeedKnots - bindings.windSpeedKnots * bindings.windPenaltyFactor, 2, 30)"
    };
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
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
        baseSpeed: 14,
        windSpeed: 20,
        windDirection: 90,
        course: 90,
        penaltyFactor: 0.1
      }
    });

    assert.equal(response.run.status, "completed");
    assert.equal(response.run.outputs.recommendedSpeed, 12);
  });

  it("publishes and executes first-class date and timestamp calculations", async () => {
    const definition = temporalFunction();
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });
    const response = await logic.previewFunction({
      functionId: definition.id,
      input: { observedAt: "2026-07-27T16:00:00+08:00" }
    });

    assert.equal(response.run.status, "completed");
    assert.equal(response.run.outputs.nextReviewAt, "2026-07-27T10:00:00.000Z");
  });

  it("fails an invalid formula source with a stable parse problem", async () => {
    const definition = calculationFunction();
    definition.blocks[0] = {
      ...definition.blocks[0]!,
      calculation: undefined,
      calculationSource: "clamp(bindings.baseSpeedKnots,"
    };
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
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
        baseSpeed: 14,
        windSpeed: 20,
        windDirection: 90,
        course: 90,
        penaltyFactor: 0.1
      }
    });

    assert.equal(response.run.status, "failed");
    assert.equal(response.run.problems[0]?.code, "logic_calculation_parse_error");
  });

  it("evaluates a two-dimensional aggregation through Create variable", async () => {
    const definition = aggregationFunction();
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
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
        vessels: [
          { status: "berthed", tonnage: 12_000 },
          { status: "berthed", tonnage: 8_000 },
          { status: "waiting", tonnage: 5_000 }
        ]
      }
    });

    assert.equal(response.run.status, "completed");
    assert.deepEqual(response.run.outputs.tonnageByStatus, {
      buckets: [
        { key: "berthed", value: 20_000 },
        { key: "waiting", value: 5_000 }
      ]
    });
    assert.deepEqual(response.run.blocks[0]?.inputPreview, {
      sourceRef: "vessels",
      itemCount: 3
    });
  });

  it("evaluates an ungrouped cardinality aggregation as a number output", async () => {
    const definition = cardinalityFunction();
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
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
        vessels: [
          { vesselId: "A" },
          { vesselId: "A" },
          { vesselId: "B" }
        ]
      }
    });

    assert.equal(response.run.status, "completed");
    assert.equal(response.run.outputs.distinctVesselCount, 2);
  });

  it("executes same-type Ontology ObjectSet union through Create variable", async () => {
    const definition = objectSetUnionFunction();
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      projects: activeLogicProjectService(),
      objects: governedLogicObjectInputService([
        { objectTypeId: "Asset", objectId: "A", properties: { rank: 1 } },
        { objectTypeId: "Asset", objectId: "B", properties: { rank: 2 } },
        { objectTypeId: "Asset", objectId: "C", properties: { rank: 3 } }
      ])
    });
    const response = await logic.previewFunction({
      functionId: definition.id,
      input: {
        primaryAssets: [
          { objectTypeId: "Asset", objectId: "A" },
          { objectTypeId: "Asset", objectId: "B" }
        ],
        secondaryAssets: [
          { objectTypeId: "Asset", objectId: "B" },
          { objectTypeId: "Asset", objectId: "C" }
        ]
      },
      actor: "asset-union-test"
    }, { principal: { id: "asset-union-test", source: "verified_session" } });

    assert.equal(response.run.status, "completed");
    assert.deepEqual(
      (response.run.outputs.assets as Array<{ objectId: string }>).map((record) => record.objectId),
      ["A", "B", "C"]
    );
    assert.deepEqual(response.run.blocks[0]?.inputPreview, {
      sourceRefs: ["primaryAssets", "secondaryAssets"],
      sourceCounts: [2, 2],
      identityPath: "objectId",
      objectTypePath: "objectTypeId"
    });
  });

  it("executes timestamp range bucketing through a Logic aggregation", async () => {
    const definition = temporalAggregationFunction();
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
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
        observations: [
          { observedAt: "2026-07-27T08:15:00.000Z" },
          { observedAt: "2026-07-27T08:45:00.000Z" },
          { observedAt: "2026-07-27T09:00:00.000Z" }
        ]
      }
    });

    assert.equal(response.run.status, "completed");
    assert.deepEqual(response.run.outputs.observationsByHour, {
      buckets: [
        {
          key: {
            min: "2026-07-27T08:00:00.000Z",
            max: "2026-07-27T09:00:00.000Z"
          },
          value: 2
        },
        {
          key: {
            min: "2026-07-27T09:00:00.000Z",
            max: "2026-07-27T10:00:00.000Z"
          },
          value: 1
        }
      ]
    });
  });

  it("returns a typed timestamp from an ungrouped temporal aggregation", async () => {
    const definition = latestObservationFunction();
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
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
        observations: [
          { observedAt: "2026-07-27T08:00:00.000Z" },
          { observedAt: "2026-07-27T09:00:00.000Z" }
        ]
      }
    });

    assert.equal(response.run.status, "completed");
    assert.equal(response.run.outputs.latestObservedAt, "2026-07-27T09:00:00.000Z");
  });

  it("enforces integer-family Function inputs and outputs during execution", async () => {
    const definition = integerCalculationFunction();
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });
    const completed = await logic.previewFunction({
      functionId: definition.id,
      input: { value: 41 }
    });
    assert.equal(completed.run.status, "completed");
    assert.equal(completed.run.outputs.result, 42);

    const overflow = await logic.previewFunction({
      functionId: definition.id,
      input: { value: 32_767 }
    });
    assert.equal(overflow.run.status, "failed");
    assert.equal(overflow.run.problems[0]?.code, "logic_calculation_output_type_mismatch");
  });

  it("fails an aggregation whose source is not a record list", async () => {
    const definition = aggregationFunction();
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });
    const response = await logic.previewFunction({
      functionId: definition.id,
      input: { vessels: ["not-a-record"] }
    });

    assert.equal(response.run.status, "failed");
    assert.equal(response.run.problems[0]?.code, "calculation_aggregation_input_invalid");
  });

  it("composes a published calculation through Execute function using its real output value", async () => {
    const child = calculationFunction();
    const parent = parentCalculationFunction(child.id);
    const logic = createStaticLogicService({
      version: "logic-calculation-test",
      functions: [child, parent],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });
    const response = await logic.previewFunction({
      functionId: parent.id,
      input: {
        baseSpeed: 14,
        windSpeed: 20,
        windDirection: 90,
        course: 90,
        penaltyFactor: 0.1
      }
    });

    assert.equal(response.run.status, "completed");
    assert.equal(response.run.blocks[0]?.outputPreview, 12);
    assert.equal(response.run.outputs.adjustedSpeed, 13);
  });

});

function calculationFunction(): LogicFunctionDefinition {
  return {
    id: "logic.calculation.recommended-speed",
    title: { default: "Recommended speed" },
    description: { default: "Deterministic calculation configured through semantic bindings." },
    version: "1.0.0",
    status: "beta",
    inputs: [
      parameter("baseSpeed"),
      parameter("windSpeed"),
      parameter("windDirection"),
      parameter("course"),
      parameter("penaltyFactor")
    ],
    outputs: [{
      id: "recommendedSpeed",
      label: { default: "Recommended speed" },
      type: "number",
      required: true
    }],
    blocks: [{
      id: "recommended-speed",
      kind: "create_variable",
      label: { default: "Calculate recommended speed" },
      outputKey: "recommendedSpeed",
      inputBindings: {
        baseSpeedKnots: "baseSpeed",
        windSpeedKnots: "windSpeed",
        windDirectionDegrees: "windDirection",
        courseDegrees: "course",
        windPenaltyFactor: "penaltyFactor"
      },
      calculation: {
        kind: "operator",
        operator: "clamp",
        args: [{
          kind: "operator",
          operator: "subtract",
          args: [
            { kind: "input", path: "bindings.baseSpeedKnots" },
            {
              kind: "operator",
              operator: "multiply",
              args: [
                { kind: "input", path: "bindings.windSpeedKnots" },
                { kind: "input", path: "bindings.windPenaltyFactor" },
                {
                  kind: "operator",
                  operator: "max",
                  args: [
                    { kind: "literal", value: 0 },
                    {
                      kind: "operator",
                      operator: "cos_degrees",
                      args: [{
                        kind: "operator",
                        operator: "angular_difference_degrees",
                        args: [
                          { kind: "input", path: "bindings.windDirectionDegrees" },
                          { kind: "input", path: "bindings.courseDegrees" }
                        ]
                      }]
                    }
                  ]
                }
              ]
            }
          ]
        }, { kind: "literal", value: 2 }, { kind: "literal", value: 30 }]
      }
    }],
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

function parameter(id: string): LogicFunctionDefinition["inputs"][number] {
  return {
    id,
    label: { default: id },
    type: "number",
    required: true
  };
}

function aggregationFunction(): LogicFunctionDefinition {
  const definition = calculationFunction();
  return {
    ...definition,
    id: "logic.calculation.tonnage-by-status",
    inputs: [{
      id: "vessels",
      label: "Vessels",
      type: "object_set",
      required: true
    }],
    outputs: [{
      id: "tonnageByStatus",
      label: "Tonnage by status",
      type: "object",
      required: true
    }],
    blocks: [{
      id: "aggregate-tonnage",
      kind: "create_variable",
      label: "Aggregate tonnage",
      outputKey: "tonnageByStatus",
      aggregation: {
        sourceRef: "vessels",
        definition: {
          id: "tonnage-by-status",
          dimensions: [{ id: "status", path: "status" }],
          reducer: "sum",
          valuePath: "tonnage"
        }
      }
    }]
  };
}

function temporalFunction(): LogicFunctionDefinition {
  const definition = calculationFunction();
  return {
    ...definition,
    id: "logic.calculation.next-review",
    inputs: [{
      id: "observedAt",
      label: "Observed at",
      type: "timestamp",
      required: true
    }],
    outputs: [{
      id: "nextReviewAt",
      label: "Next review at",
      type: "timestamp",
      required: true
    }],
    blocks: [{
      id: "calculate-next-review",
      kind: "create_variable",
      label: "Calculate next review",
      outputKey: "nextReviewAt",
      inputBindings: { observedAt: "observedAt" },
      calculationSource: "timestampAddHours(toTimestamp(bindings.observedAt), 2)"
    }]
  };
}

function cardinalityFunction(): LogicFunctionDefinition {
  const definition = aggregationFunction();
  return {
    ...definition,
    id: "logic.calculation.distinct-vessel-count",
    outputs: [{
      id: "distinctVesselCount",
      label: "Distinct vessel count",
      type: "number",
      required: true
    }],
    blocks: [{
      id: "count-distinct-vessels",
      kind: "create_variable",
      label: "Count distinct vessels",
      outputKey: "distinctVesselCount",
      aggregation: {
        sourceRef: "vessels",
        definition: {
          id: "distinct-vessel-count",
          dimensions: [],
          reducer: "cardinality",
          valuePath: "vesselId"
        }
      }
    }]
  };
}

function objectSetUnionFunction(): LogicFunctionDefinition {
  const definition = calculationFunction();
  return {
    ...definition,
    id: "logic.calculation.asset-union",
    projectBinding: { projectId: "project-calculation", resourceId: "logic-asset-union" },
    inputs: [
      {
        id: "primaryAssets",
        label: "Primary assets",
        type: "object_set",
        objectTypeId: "Asset",
        required: true
      },
      {
        id: "secondaryAssets",
        label: "Secondary assets",
        type: "object_set",
        objectTypeId: "Asset",
        required: true
      }
    ],
    outputs: [{
      id: "assets",
      label: "Assets",
      type: "object_set",
      objectTypeId: "Asset",
      required: true
    }],
    blocks: [{
      id: "union-assets",
      kind: "create_variable",
      label: "Union assets",
      outputKey: "assets",
      objectSetOperation: {
        sourceRefs: ["primaryAssets", "secondaryAssets"],
        definition: {
          id: "asset-union",
          operation: "union",
          identityPath: "objectId",
          objectTypePath: "objectTypeId"
        }
      }
    }]
  };
}

function temporalAggregationFunction(): LogicFunctionDefinition {
  const definition = aggregationFunction();
  return {
    ...definition,
    id: "logic.calculation.observations-by-hour",
    inputs: [{
      id: "observations",
      label: "Observations",
      type: "object_set",
      required: true
    }],
    outputs: [{
      id: "observationsByHour",
      label: "Observations by hour",
      type: "object",
      required: true
    }],
    blocks: [{
      id: "aggregate-observations",
      kind: "create_variable",
      label: "Aggregate observations",
      outputKey: "observationsByHour",
      aggregation: {
        sourceRef: "observations",
        definition: {
          id: "observations-by-hour",
          dimensions: [{
            id: "hour",
            path: "observedAt",
            bucket: { kind: "timestamp", unit: "hour" }
          }],
          reducer: "count"
        }
      }
    }]
  };
}

function latestObservationFunction(): LogicFunctionDefinition {
  const definition = temporalAggregationFunction();
  return {
    ...definition,
    id: "logic.calculation.latest-observation",
    outputs: [{
      id: "latestObservedAt",
      label: "Latest observed at",
      type: "timestamp",
      required: true
    }],
    blocks: [{
      id: "latest-observation",
      kind: "create_variable",
      label: "Latest observation",
      outputKey: "latestObservedAt",
      aggregation: {
        sourceRef: "observations",
        definition: {
          id: "latest-observation",
          dimensions: [],
          reducer: "max",
          valuePath: "observedAt",
          valueType: "timestamp"
        }
      }
    }]
  };
}

function integerCalculationFunction(): LogicFunctionDefinition {
  const definition = calculationFunction();
  return {
    ...definition,
    id: "logic.calculation.integer-result",
    inputs: [{
      id: "value",
      label: "Value",
      type: "integer",
      required: true
    }],
    outputs: [{
      id: "result",
      label: "Result",
      type: "short",
      required: true
    }],
    blocks: [{
      id: "increment",
      kind: "create_variable",
      label: "Increment",
      outputKey: "result",
      inputBindings: { value: "value" },
      calculationSource: "bindings.value + 1"
    }]
  };
}

function parentCalculationFunction(childFunctionId: string): LogicFunctionDefinition {
  const child = calculationFunction();
  return {
    ...child,
    id: "logic.calculation.adjusted-speed",
    outputs: [{
      id: "adjustedSpeed",
      label: "Adjusted speed",
      type: "number",
      required: true
    }],
    blocks: [
      {
        id: "execute-recommended-speed",
        kind: "execute_function",
        label: "Execute recommended speed",
        functionId: childFunctionId,
        inputBindings: Object.fromEntries(child.inputs.map((input) => [input.id, input.id])),
        outputKey: "recommendedSpeed"
      },
      {
        id: "adjust-speed",
        kind: "create_variable",
        label: "Adjust speed",
        calculationSource: "blocks.recommendedSpeed + 1",
        outputKey: "adjustedSpeed"
      }
    ]
  };
}
