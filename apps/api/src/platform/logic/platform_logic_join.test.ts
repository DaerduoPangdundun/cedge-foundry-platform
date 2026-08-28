import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";
import { activeLogicProjectService, governedLogicObjectInputService } from "./platform_logic_object_input_test_support.js";
import { logicDefinitionProblems } from "./platform_logic_validation_model.js";

describe("platform Logic join calculations", () => {
  it("joins two object collections and feeds the result into a Map-compatible batch calculation", async () => {
    const definition = joinFunction();
    assert.deepEqual(logicDefinitionProblems(definition), []);
    const logic = createStaticLogicService({
      version: "logic-join-test",
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      projects: activeLogicProjectService(),
      objects: governedLogicObjectInputService([
        { objectTypeId: "Vessel", objectId: "v-1", properties: { zone: "east" } },
        { objectTypeId: "Vessel", objectId: "v-2", properties: { zone: "west" } }
      ])
    });

    const response = await logic.previewFunction({
      functionId: definition.id,
      input: {
        vessels: [
          { objectTypeId: "Vessel", objectId: "v-1" },
          { objectTypeId: "Vessel", objectId: "v-2" }
        ],
        weather: [
          { zone: "west", wind: 8 },
          { zone: "east", wind: 12 }
        ]
      },
      actor: "join-test"
    }, { principal: { id: "join-test", source: "verified_session" } });

    assert.equal(response.run.status, "completed");
    assert.deepEqual(response.run.outputs.joined, [
      {
        vessel: { zone: "east", objectTypeId: "Vessel", objectId: "v-1", properties: { zone: "east" } },
        weather: { zone: "east", wind: 12 }
      },
      {
        vessel: { zone: "west", objectTypeId: "Vessel", objectId: "v-2", properties: { zone: "west" } },
        weather: { zone: "west", wind: 8 }
      }
    ]);
    assert.deepEqual({ ...(response.run.outputs.windByVessel as Record<string, unknown>) }, {
      "v-1": 12,
      "v-2": 8
    });
    assert.equal(response.run.blocks[0]?.summary, "Create variable evaluated inner join.");
    assert.equal(response.run.audit.llmBlocks, 0);
    assert.equal(response.run.audit.toolCalls, 0);
  });

  it("fails closed when declared many-to-one cardinality is violated", async () => {
    const definition = joinFunction();
    const logic = createStaticLogicService({
      version: "logic-join-test",
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      projects: activeLogicProjectService(),
      objects: governedLogicObjectInputService([
        { objectTypeId: "Vessel", objectId: "v-1", properties: { zone: "east" } }
      ])
    });

    const response = await logic.previewFunction({
      functionId: definition.id,
      input: {
        vessels: [{ objectTypeId: "Vessel", objectId: "v-1" }],
        weather: [
          { zone: "east", wind: 12 },
          { zone: "east", wind: 13 }
        ]
      },
      actor: "join-test"
    }, { principal: { id: "join-test", source: "verified_session" } });

    assert.equal(response.run.status, "failed");
    assert.equal(response.run.problems[0]?.code, "calculation_duplicate_identity");
  });

  it("rejects scalar sources and non-list outputs at publication validation", () => {
    const definition = joinFunction();
    definition.inputs[1] = {
      id: "weather",
      label: "Weather",
      type: "number",
      required: true
    };
    definition.outputs[0] = {
      id: "joined",
      label: "Joined",
      type: "object_set",
      required: true
    };
    assert.deepEqual(
      logicDefinitionProblems(definition)
        .map((problem) => problem.code)
        .filter((code) => code.startsWith("logic_join"))
        .sort(),
      [
        "logic_join_calculation_output_must_be_object_list",
        "logic_join_calculation_source_must_be_object_collection"
      ]
    );
  });
});

function joinFunction(): LogicFunctionDefinition {
  return {
    id: "logic.join.vessel-weather",
    projectBinding: { projectId: "project-join", resourceId: "logic-vessel-weather" },
    title: "Join vessel and weather objects",
    description: "Deterministic Function-level object collection join.",
    version: "1.0.0",
    status: "stable",
    inputs: [
      {
        id: "vessels",
        label: "Vessels",
        type: "object_set",
        objectTypeId: "Vessel",
        required: true
      },
      {
        id: "weather",
        label: "Weather",
        type: "list",
        elementType: "object",
        objectTypeId: "WeatherObservation",
        required: true
      }
    ],
    outputs: [
      {
        id: "joined",
        label: "Joined",
        type: "list",
        elementType: "object",
        required: true
      },
      {
        id: "windByVessel",
        label: "Wind by vessel",
        type: "object",
        required: true
      }
    ],
    blocks: [
      {
        id: "join",
        kind: "create_variable",
        label: "Join",
        outputKey: "joined",
        joinCalculation: {
          leftSourceRef: "vessels",
          rightSourceRef: "weather",
          definition: {
            id: "vessel-weather",
            joinType: "inner",
            cardinality: "many_to_one",
            leftKeyPath: "zone",
            rightKeyPath: "zone",
            leftAlias: "vessel",
            rightAlias: "weather"
          }
        }
      },
      {
        id: "wind-map",
        kind: "create_variable",
        label: "Wind map",
        outputKey: "windByVessel",
        batchCalculation: {
          sourceRef: "joined",
          identityPath: "vessel.objectId",
          calculationSource: "item.weather.wind"
        }
      }
    ],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: ["Vessel", "WeatherObservation"],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "block"
    },
    evalSuiteIds: [],
    tags: ["join"],
    updatedAt: "2026-07-27T00:00:00.000Z"
  };
}
