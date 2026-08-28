import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";
import { activeLogicProjectService, governedLogicObjectInputService } from "./platform_logic_object_input_test_support.js";
import { logicDefinitionProblems } from "./platform_logic_validation_model.js";

describe("platform Logic statistical aggregations", () => {
  it("publishes and executes scalar and grouped custom statistics", async () => {
    const definition = statisticsFunction();
    assert.deepEqual(logicDefinitionProblems(definition), []);
    const logic = createStaticLogicService({
      version: "logic-statistics-test",
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      projects: activeLogicProjectService(),
      objects: governedLogicObjectInputService([
        { objectTypeId: "WeatherObservation", objectId: "east-8", properties: { zone: "east", wind: 8 } },
        { objectTypeId: "WeatherObservation", objectId: "west-20", properties: { zone: "west", wind: 20 } },
        { objectTypeId: "WeatherObservation", objectId: "east-12", properties: { zone: "east", wind: 12 } },
        { objectTypeId: "WeatherObservation", objectId: "west-10", properties: { zone: "west", wind: 10 } }
      ])
    });
    const response = await logic.previewFunction({
      functionId: definition.id,
      input: {
        observations: [
          { objectTypeId: "WeatherObservation", objectId: "east-8" },
          { objectTypeId: "WeatherObservation", objectId: "west-20" },
          { objectTypeId: "WeatherObservation", objectId: "east-12" },
          { objectTypeId: "WeatherObservation", objectId: "west-10" }
        ]
      },
      actor: "statistics-test"
    }, { principal: { id: "statistics-test", source: "verified_session" } });

    assert.equal(response.run.status, "completed");
    assert.equal(response.run.outputs.p75Wind, 14);
    assert.deepEqual(response.run.outputs.medianByZone, {
      buckets: [
        { key: "east", value: 10 },
        { key: "west", value: 15 }
      ]
    });
    assert.equal(response.run.audit.llmBlocks, 0);
    assert.equal(response.run.audit.toolCalls, 0);
  });

  it("rejects invalid percentile definitions before execution", () => {
    const definition = statisticsFunction();
    definition.blocks[0]!.aggregation!.definition.percentile = -1;
    assert.equal(
      logicDefinitionProblems(definition).find((problem) =>
        problem.id.includes("aggregation.definition"))?.code,
      "calculation_invalid_definition"
    );
  });
});

function statisticsFunction(): LogicFunctionDefinition {
  return {
    id: "logic.statistics.weather",
    projectBinding: { projectId: "project-statistics", resourceId: "logic-weather-statistics" },
    title: "Weather statistics",
    description: "Deterministic custom statistics.",
    version: "1.0.0",
    status: "stable",
    inputs: [{
      id: "observations",
      label: "Observations",
      type: "object_set",
      objectTypeId: "WeatherObservation",
      required: true
    }],
    outputs: [
      { id: "p75Wind", label: "P75 wind", type: "number", required: true },
      { id: "medianByZone", label: "Median by zone", type: "object", required: true }
    ],
    blocks: [
      {
        id: "p75",
        kind: "create_variable",
        label: "P75",
        outputKey: "p75Wind",
        aggregation: {
          sourceRef: "observations",
          definition: {
            id: "p75-wind",
            dimensions: [],
            reducer: "percentile",
            percentile: 75,
            valuePath: "wind"
          }
        }
      },
      {
        id: "median-by-zone",
        kind: "create_variable",
        label: "Median by zone",
        outputKey: "medianByZone",
        aggregation: {
          sourceRef: "observations",
          definition: {
            id: "median-wind-by-zone",
            dimensions: [{ id: "zone", path: "zone" }],
            reducer: "median",
            valuePath: "wind"
          }
        }
      }
    ],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: ["WeatherObservation"],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "block"
    },
    evalSuiteIds: [],
    tags: ["statistics"],
    updatedAt: "2026-07-27T00:00:00.000Z"
  };
}
