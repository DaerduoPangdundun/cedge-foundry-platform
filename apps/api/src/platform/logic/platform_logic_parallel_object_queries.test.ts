import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";

describe("platform Logic parallel object queries", () => {
  it("executes consecutive independent governed reads concurrently before dependents", async () => {
    let active = 0;
    let maxActive = 0;
    let started = 0;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const objects = {
      query: async (request: {
        filterExpression?: { value?: unknown };
      }) => {
        active += 1;
        started += 1;
        maxActive = Math.max(maxActive, active);
        await gate;
        active -= 1;
        const key = String(request.filterExpression?.value ?? "unknown");
        const adjustment = key === "first" ? 2 : 3;
        return {
          ok: true as const,
          kind: "object_query" as const,
          generatedAt: "2026-07-29T00:00:00.000Z",
          objectTypeId: "Observation",
          total: 1,
          totalMode: "exact" as const,
          hasMore: false,
          items: [{
            objectTypeId: "Observation",
            objectId: `${key}-observation`,
            properties: { adjustment }
          }], page: { limit: 100, nextCursor: null }
        };
      },
      objectSet: async () => {
        throw new Error("ObjectSet materialization was not expected");
      }
    } as unknown as PlatformObjectService;
    const definition = parallelQueryFunction();
    const logic = createStaticLogicService({
      version: "logic-parallel-object-query-test",
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      projects: readableProjectService(),
      objects
    });

    const principal = { id: "parallel-query-test", source: "verified_session" as const };
    const pending = logic.previewFunction({
      functionId: definition.id,
      actor: "parallel-query-test",
      organizationId: "org-one",
      spaceId: "space-one",
      input: {
        items: [{
          objectTypeId: "Asset",
          objectId: "asset-one",
          properties: { baseValue: 20 }
        }]
      }
    }, {
      principal,
      objectAccess: {
        mode: "read",
        principal,
        projectId: "project-one",
        organizationId: "org-one",
        spaceId: "space-one"
      }
    });
    try {
      const deadline = Date.now() + 1_000;
      while (started < 2 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      assert.equal(started, 2);
      assert.equal(maxActive, 2);
    } finally {
      release?.();
    }
    const response = await pending;

    assert.equal(response.run.status, "completed");
    assert.deepEqual(
      { ...(response.run.outputs.resultByItem as object) },
      { "asset-one": 15 }
    );
    assert.deepEqual(
      response.run.blocks.map((block) => block.blockId),
      ["first-context", "second-context", "calculate-result"]
    );
  });
});

function readableProjectService(): PlatformProjectService {
  return {
    getResource: async (projectId: string, resourceId: string) => ({
      resource: { projectId, resourceId, resourceType: "runtime-logic", status: "active" }
    })
  } as unknown as PlatformProjectService;
}

function parallelQueryFunction(): LogicFunctionDefinition {
  return {
    id: "logic.calculation.parallel-object-queries",
    title: { default: "Parallel object queries" },
    description: { default: "Reads independent governed context before calculation." },
    version: "1.0.0",
    status: "beta",
    inputs: [{ id: "items", label: "Items", type: "object_set", required: true }],
    outputs: [{
      id: "resultByItem",
      label: "Result by item",
      type: "object",
      required: true
    }],
    blocks: [
      contextQuery("first-context", "firstContext", "first"),
      contextQuery("second-context", "secondContext", "second"),
      {
        id: "calculate-result",
        kind: "create_variable",
        label: "Calculate result",
        outputKey: "resultByItem",
        inputBindings: {
          first: "firstContext",
          second: "secondContext"
        },
        batchCalculation: {
          sourceRef: "items",
          identityPath: "objectId",
          calculationSource: "item.properties.baseValue - bindings.first.properties.adjustment - bindings.second.properties.adjustment"
        }
      }
    ],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: ["Asset", "Observation"],
      readPolicy: "current_user"
    },
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one"
    },
    publication: {
      ontologySpaceId: "ontology-main",
      objectTypeIds: ["Asset", "Observation"],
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
    updatedAt: "2026-07-29T00:00:00.000Z"
  };
}

function contextQuery(
  id: string,
  outputKey: string,
  value: string
): LogicFunctionDefinition["blocks"][number] {
  return {
    id,
    kind: "query_objects",
    label: id,
    outputKey,
    objectQuery: {
      objectTypeId: "Observation",
      filterExpression: {
        kind: "property",
        propertyId: "kind",
        operator: "equals",
        value
      },
      limit: 1,
      scanLimit: 100,
      resultMode: "first"
    }
  };
}
