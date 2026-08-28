import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";
import { logicDefinitionProblems, logicRunInputProblems } from "./platform_logic_validation_model.js";

describe("platform Logic collection calculations", () => {
  it("publishes and executes collection algebra through Create variable", async () => {
    const definition = collectionFunction();
    assert.deepEqual(logicDefinitionProblems(definition), []);
    const logic = createStaticLogicService({
      version: "logic-collection-test",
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
        primarySpeeds: [14, 12, 12, 10],
        permittedSpeeds: [10, 12]
      },
      actor: "collection-test"
    });

    assert.equal(response.run.status, "completed");
    assert.deepEqual(response.run.outputs.sharedSpeeds, [12, 10]);
    assert.deepEqual(response.run.outputs.orderedSpeeds, [10, 12]);
    assert.equal(response.run.blocks[0]?.summary, "Create variable evaluated collection set_intersect.");
    assert.equal(response.run.audit.llmBlocks, 0);
    assert.equal(response.run.audit.toolCalls, 0);
  });

  it("fails invalid typed collection input before block execution", () => {
    assert.deepEqual(logicRunInputProblems(collectionFunction(), {
      primarySpeeds: [12, "fast"],
      permittedSpeeds: [10, 12]
    }).map((problem) => problem.code), ["logic_input_type_mismatch"]);
  });

  it("rejects unknown references and incompatible output declarations", () => {
    const definition = collectionFunction();
    definition.blocks[0]!.collectionCalculation!.sourceRefs = ["missing"];
    definition.outputs[0]!.type = "object";
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code).sort(),
      [
        "logic_collection_calculation_output_type_mismatch",
        "logic_collection_calculation_source_type_mismatch",
        "logic_collection_calculation_source_unknown"
      ]
    );
  });
});

function collectionFunction(): LogicFunctionDefinition {
  return {
    id: "logic.collection.speed-policy",
    title: "Speed policy collection",
    description: "Deterministic collection operations.",
    version: "1.0.0",
    status: "stable",
    inputs: [
      {
        id: "primarySpeeds",
        label: "Primary speeds",
        type: "list",
        elementType: "integer",
        required: true
      },
      {
        id: "permittedSpeeds",
        label: "Permitted speeds",
        type: "set",
        elementType: "integer",
        required: true
      }
    ],
    outputs: [
      {
        id: "sharedSpeeds",
        label: "Shared speeds",
        type: "set",
        elementType: "integer",
        required: true
      },
      {
        id: "orderedSpeeds",
        label: "Ordered speeds",
        type: "list",
        elementType: "integer",
        required: true
      }
    ],
    blocks: [
      {
        id: "shared",
        kind: "create_variable",
        label: "Shared speeds",
        outputKey: "sharedSpeeds",
        collectionCalculation: {
          sourceRefs: ["primarySpeeds", "permittedSpeeds"],
          definition: {
            id: "shared-speeds",
            operation: "set_intersect",
            outputType: "set",
            elementType: "integer"
          }
        }
      },
      {
        id: "ordered",
        kind: "create_variable",
        label: "Ordered speeds",
        outputKey: "orderedSpeeds",
        collectionCalculation: {
          sourceRefs: ["sharedSpeeds"],
          definition: {
            id: "ordered-speeds",
            operation: "sort",
            direction: "ascending",
            outputType: "list",
            elementType: "integer"
          }
        }
      }
    ],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "block"
    },
    evalSuiteIds: [],
    tags: ["collection"],
    updatedAt: "2026-07-27T00:00:00.000Z"
  };
}
