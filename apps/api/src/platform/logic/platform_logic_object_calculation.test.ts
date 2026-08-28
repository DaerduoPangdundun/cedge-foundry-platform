import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";

describe("platform Logic governed object calculations", () => {
  it("projects an ObjectSet into a deterministic Function list output", async () => {
    const definition = tableFunction();
    const logic = service(definition);
    const response = await logic.previewFunction({
      functionId: definition.id,
      input: {
        minimumSize: 10,
        items: [
          { itemId: "a", size: 8, value: 13 },
          { itemId: "b", size: 15, value: 14 },
          { itemId: "c", size: 12, value: 11 }
        ]
      },
      organizationId: "org-one",
      spaceId: "space-one"
    });

    assert.equal(response.run.status, "completed");
    assert.deepEqual(response.run.outputs.projectedItems, [
      { itemId: "b", value: 14 },
      { itemId: "c", value: 11 }
    ]);
  });

  it("publishes a batch-independent object map for Map Function styling", async () => {
    const definition = batchCalculationFunction();
    const logic = service(definition);
    const response = await logic.previewFunction({
      functionId: definition.id,
      input: {
        items: [
          { objectId: "item-1", properties: { baseValue: 14, adjustment: 2 } },
          { objectId: "item-2", properties: { baseValue: 11, adjustment: 1 } }
        ]
      },
      organizationId: "org-one",
      spaceId: "space-one"
    });

    assert.equal(response.run.status, "completed");
    assert.deepEqual({ ...(response.run.outputs.valueByItem as object) }, {
      "item-1": 12,
      "item-2": 10
    });
    assert.deepEqual(response.run.blocks[0]?.inputPreview, {
      sourceRef: "items",
      identityPath: "objectId",
      itemCount: 2,
      bindings: {}
    });
  });

  it("reads the latest governed Ontology object before evaluating a Map Function", async () => {
    const definition = objectBackedBatchCalculationFunction();
    const observed: Array<{ request: Record<string, unknown>; access: Record<string, unknown> }> = [];
    const objects = objectService(observed);
    const logic = createStaticLogicService({
      version: "logic-object-calculation-test",
      projects: readableProjectService(),
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      objects
    });

    const response = await logic.previewFunction({
      functionId: definition.id,
      input: {
        items: [{
          objectTypeId: "Asset",
          objectId: "asset-1",
          properties: { baseValue: 14 }
        }]
      },
      actor: "ontology-function-test",
      organizationId: "org-one",
      spaceId: "space-one"
    }, verifiedObjectPreviewOptions());

    assert.equal(response.run.status, "completed");
    assert.deepEqual({ ...(response.run.outputs.valueByItem as object) }, { "asset-1": 12 });
    assert.equal(
      (response.run.blocks[0]?.outputPreview as { objectId?: string })?.objectId,
      "observation-latest"
    );
    assert.deepEqual(observed[0], {
      request: {
        objectTypeId: "ContextObservation",
        filterExpression: {
          kind: "group",
          operator: "and",
          clauses: [
            {
              kind: "spatial_point",
              longitudePropertyId: "longitude",
              latitudePropertyId: "latitude",
              operator: "within_bounds",
              bounds: { west: 103, south: 1, east: 104, north: 2 }
            },
            {
              kind: "property",
              propertyId: "summary",
              operator: "phrase_prefix",
              value: "ready for dep"
            }
          ]
        },
        limit: 101,
        projectId: "project-one",
        scope: "project"
      },
      access: {
        mode: "read",
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        scope: "project",
        principal: verifiedObjectPrincipal()
      }
    });
    assert.equal(observed[1]?.request.cursor, "observation-page-two");
  });

  it("performs bounded Search Around through governed Ontology links", async () => {
    const definition = searchAroundFunction();
    const traversals: Array<{ request: Record<string, unknown>; access: Record<string, unknown> }> = [];
    const logic = createStaticLogicService({
      version: "logic-object-search-around-test",
      projects: readableProjectService(),
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      objects: searchAroundObjectService(traversals)
    });

    const response = await logic.previewFunction({
      functionId: definition.id,
      input: {
        sources: [
          { objectTypeId: "SourceObject", objectId: "source-1", properties: {} },
          { objectTypeId: "SourceObject", objectId: "source-2", properties: {} }
        ]
      },
      actor: "ontology-function-test",
      organizationId: "org-one",
      spaceId: "space-one"
    }, verifiedObjectPreviewOptions());

    assert.equal(response.run.status, "completed");
    assert.deepEqual(
      (response.run.outputs.linkedObjects as Array<{ objectId: string }>).map((record) => record.objectId),
      ["target-high", "target-low"]
    );
    assert.equal(traversals.length, 2);
    assert.deepEqual(traversals[0], {
      request: {
        objectTypeId: "SourceObject",
        objectId: "source-1",
        linkTypeId: "source-target",
        direction: "outgoing",
        limit: 100,
        projectId: "project-one"
      },
      access: {
        mode: "read",
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        scope: "project",
        principal: verifiedObjectPrincipal()
      }
    });
    assert.equal(response.run.audit.llmBlocks, 0);
    assert.equal(response.run.audit.toolCalls, 0);
  });

  it("pushes grouped counts into the indexed Object service", async () => {
    const definition = objectAggregationFunction();
    const observed: Array<{ request: Record<string, unknown>; access: Record<string, unknown> }> = [];
    const logic = createStaticLogicService({
      version: "logic-object-aggregation-test",
      projects: readableProjectService(),
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      objects: objectAggregationService(observed)
    });

    const response = await logic.previewFunction({
      functionId: definition.id,
      input: {},
      actor: "ontology-function-test",
      organizationId: "org-one",
      spaceId: "space-one"
    }, verifiedObjectPreviewOptions());

    assert.equal(response.run.status, "completed");
    assert.deepEqual(response.run.outputs.groupedCounts, {
      objectTypeId: "Event",
      groupBy: { kind: "values", propertyId: "category", selection: "top" },
      segmentBy: { kind: "values", propertyId: "region", selection: "exact" },
      metric: { operation: "count" },
      totalObjects: 7,
      buckets: [
        {
          key: "open",
          objectCount: 5,
          metricValue: null,
          segments: [{ key: "north", objectCount: 5, metricValue: 5 }]
        },
        {
          key: "closed",
          objectCount: 2,
          metricValue: null,
          segments: [{ key: "south", objectCount: 2, metricValue: 2 }]
        }
      ]
    });
    assert.deepEqual(observed[0], {
      request: {
        objectTypeId: "Event",
        groupBy: { kind: "values", propertyId: "category", selection: "top" },
        segmentBy: { kind: "values", propertyId: "region", selection: "exact" },
        metric: { operation: "count" },
        filterExpression: {
          kind: "property",
          propertyId: "included",
          operator: "equals",
          value: true
        },
        limit: 20,
        projectId: "project-one",
        scope: "project"
      },
      access: {
        mode: "read",
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        scope: "project",
        principal: verifiedObjectPrincipal()
      }
    });
  });

  it("returns an ungrouped ObjectSet metric as a scalar Function output", async () => {
    const definition = objectScalarAggregationFunction();
    const observed: Array<{ request: Record<string, unknown>; access: Record<string, unknown> }> = [];
    const logic = createStaticLogicService({
      version: "logic-object-scalar-aggregation-test",
      projects: readableProjectService(),
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      objects: objectAggregationService(observed)
    });

    const response = await logic.previewFunction({
      functionId: definition.id,
      input: {},
      actor: "ontology-function-test",
      organizationId: "org-one",
      spaceId: "space-one"
    }, verifiedObjectPreviewOptions());

    assert.equal(response.run.status, "completed");
    assert.equal(response.run.outputs.eventCount, 7);
    assert.equal(response.run.blocks[0]?.outputPreview, 7);
    assert.deepEqual(observed[0]?.request, {
      objectTypeId: "Event",
      metric: { operation: "count" },
      limit: 20,
      projectId: "project-one",
      scope: "project"
    });
  });

  it("returns a typed timestamp ObjectSet metric as a scalar Function output", async () => {
    const definition = objectScalarAggregationFunction();
    definition.id = "logic.calculation.object-scalar-timestamp-aggregation";
    definition.outputs[0]!.type = "timestamp";
    definition.outputs[0]!.id = "averageObservedAt";
    definition.blocks[0]!.outputKey = "averageObservedAt";
    definition.blocks[0]!.objectQuery!.aggregation = {
      metric: {
        operation: "average",
        propertyId: "observedAt",
        valueType: "timestamp"
      }
    };
    const observed: Array<{ request: Record<string, unknown>; access: Record<string, unknown> }> = [];
    const logic = createStaticLogicService({
      version: "logic-object-scalar-timestamp-aggregation-test",
      projects: readableProjectService(),
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      objects: objectAggregationService(observed)
    });

    const response = await logic.previewFunction({
      functionId: definition.id,
      input: {},
      actor: "ontology-function-test",
      organizationId: "org-one",
      spaceId: "space-one"
    }, verifiedObjectPreviewOptions());

    assert.equal(response.run.status, "completed");
    assert.equal(response.run.outputs.averageObservedAt, "2026-07-27T12:00:00.000Z");
    assert.equal(response.run.blocks[0]?.outputPreview, "2026-07-27T12:00:00.000Z");
    assert.deepEqual(observed[0]?.request, {
      objectTypeId: "Event",
      metric: {
        operation: "average",
        propertyId: "observedAt",
        valueType: "timestamp"
      },
      limit: 20,
      projectId: "project-one",
      scope: "project"
    });
  });
});

function verifiedObjectPreviewOptions() {
  const principal = verifiedObjectPrincipal();
  return {
    principal,
    objectAccess: {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      mode: "use" as const,
      principal
    }
  };
}

function verifiedObjectPrincipal() {
  return {
    id: "ontology-function-test",
    roles: ["operations"],
    groups: ["group-object-readers"],
    permissions: ["ontology:objects:read"],
    source: "verified_session" as const
  };
}

function service(definition: LogicFunctionDefinition) {
  return createStaticLogicService({
    version: "logic-object-calculation-test",
    functions: [definition],
    evalSuites: [],
    gaps: [],
    nextActions: [],
    appRoot: process.cwd(),
    persistence: createMemoryPlatformPersistence(),
    projects: readableProjectService()
  });
}

function readableProjectService(): PlatformProjectService {
  return {
    getResource: async (projectId: string, resourceId: string) => ({
      resource: { projectId, resourceId, resourceType: "runtime-logic", status: "active" }
    })
  } as unknown as PlatformProjectService;
}

function baseFunction(): LogicFunctionDefinition {
  return {
    id: "logic.calculation.object-base",
    title: { default: "Object calculation" },
    description: { default: "Configured calculations over governed objects." },
    version: "1.0.0",
    status: "beta",
    inputs: [],
    outputs: [],
    blocks: [],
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

function tableFunction(): LogicFunctionDefinition {
  return {
    ...baseFunction(),
    id: "logic.calculation.object-table",
    inputs: [
      { id: "items", label: "Items", type: "object_set", required: true },
      { id: "minimumSize", label: "Minimum size", type: "number", required: true }
    ],
    outputs: [{
      id: "projectedItems",
      label: "Projected items",
      type: "object_set",
      required: true
    }],
    blocks: [{
      id: "project-items",
      kind: "create_variable",
      label: "Project items",
      outputKey: "projectedItems",
      table: {
        sourceRef: "items",
        definition: {
          id: "projected-items",
          filter: {
            kind: "operator",
            operator: "greater_than_or_equal",
            args: [
              { kind: "input", path: "row.size" },
              { kind: "input", path: "parameters.minimumSize" }
            ]
          },
          fields: [
            { id: "itemId", expression: { kind: "input", path: "row.itemId" } },
            { id: "value", expression: { kind: "input", path: "row.value" } }
          ],
          sort: [{
            expression: { kind: "input", path: "row.size" },
            direction: "descending"
          }]
        }
      }
    }]
  };
}

function batchCalculationFunction(): LogicFunctionDefinition {
  return {
    ...baseFunction(),
    id: "logic.calculation.object-map",
    inputs: [{ id: "items", label: "Items", type: "object_set", required: true }],
    outputs: [{
      id: "valueByItem",
      label: "Value by item",
      type: "object",
      required: true
    }],
    blocks: [{
      id: "calculate-item-values",
      kind: "create_variable",
      label: "Calculate item values",
      outputKey: "valueByItem",
      batchCalculation: {
        sourceRef: "items",
        identityPath: "objectId",
        calculationSource: "item.properties.baseValue - item.properties.adjustment"
      }
    }]
  };
}

function objectBackedBatchCalculationFunction(): LogicFunctionDefinition {
  const definition: LogicFunctionDefinition = {
    ...batchCalculationFunction(),
    id: "logic.calculation.object-backed-map",
    ontologyBinding: {
      objectTypeIds: ["Asset", "ContextObservation"],
      readPolicy: "current_user"
    },
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one"
    },
    blocks: [{
      id: "latest-context",
      kind: "query_objects",
      label: "Latest context observation",
      outputKey: "latestContext",
      objectQuery: {
        objectTypeId: "ContextObservation",
        filterExpression: {
          kind: "group",
          operator: "and",
          clauses: [
            {
              kind: "spatial_point",
              longitudePropertyId: "longitude",
              latitudePropertyId: "latitude",
              operator: "within_bounds",
              bounds: { west: 103, south: 1, east: 104, north: 2 }
            },
            {
              kind: "property",
              propertyId: "summary",
              operator: "phrase_prefix",
              value: "ready for dep"
            }
          ]
        },
        orderBy: [{
          propertyPath: "properties.observedAt",
          direction: "descending"
        }],
        limit: 1,
        scanLimit: 101,
        resultMode: "first"
      }
    }, {
      id: "calculate-item-values",
      kind: "create_variable",
      label: "Calculate item values",
      outputKey: "valueByItem",
      inputBindings: { context: "latestContext" },
      batchCalculation: {
        sourceRef: "items",
        identityPath: "objectId",
        calculationSource: "item.properties.baseValue - bindings.context.properties.adjustment"
      }
    }]
  };
  definition.inputs[0] = { ...definition.inputs[0]!, objectTypeId: "Asset" };
  return definition;
}

function searchAroundFunction(): LogicFunctionDefinition {
  return {
    ...baseFunction(),
    id: "logic.calculation.object-search-around",
    inputs: [{ id: "sources", label: "Sources", type: "object_set", objectTypeId: "SourceObject", required: true }],
    outputs: [{
      id: "linkedObjects",
      label: "Linked objects",
      type: "object_set",
      objectTypeId: "TargetObject",
      required: true
    }],
    ontologyBinding: {
      objectTypeIds: ["SourceObject", "TargetObject"],
      linkTypeIds: ["source-target"],
      readPolicy: "current_user"
    },
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one"
    },
    blocks: [{
      id: "linked-objects",
      kind: "query_objects",
      label: "Linked objects",
      outputKey: "linkedObjects",
      objectQuery: {
        objectTypeId: "TargetObject",
        searchAround: {
          sourceRef: "sources",
          linkTypeId: "source-target",
          direction: "outgoing",
          sourceLimit: 10
        },
        filterExpression: {
          kind: "property",
          propertyId: "active",
          operator: "equals",
          value: true
        },
        orderBy: [{
          propertyPath: "properties.priority",
          direction: "descending"
        }],
        limit: 10,
        scanLimit: 100,
        resultMode: "records"
      }
    }]
  };
}

function objectAggregationFunction(): LogicFunctionDefinition {
  return {
    ...baseFunction(),
    id: "logic.calculation.object-aggregation",
    outputs: [{
      id: "groupedCounts",
      label: "Grouped counts",
      type: "object",
      required: true
    }],
    ontologyBinding: {
      objectTypeIds: ["Event"],
      readPolicy: "current_user"
    },
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one"
    },
    blocks: [{
      id: "aggregate-events",
      kind: "query_objects",
      label: "Aggregate events",
      outputKey: "groupedCounts",
      objectQuery: {
        objectTypeId: "Event",
        aggregation: {
          groupBy: { kind: "values", propertyId: "category", selection: "top" },
          segmentBy: { kind: "values", propertyId: "region", selection: "exact" },
          metric: { operation: "count" }
        },
        filterExpression: {
          kind: "property",
          propertyId: "included",
          operator: "equals",
          value: true
        },
        limit: 20,
        resultMode: "aggregation"
      }
    }]
  };
}

function objectScalarAggregationFunction(): LogicFunctionDefinition {
  return {
    ...baseFunction(),
    id: "logic.calculation.object-scalar-aggregation",
    outputs: [{
      id: "eventCount",
      label: "Event count",
      type: "number",
      required: true
    }],
    ontologyBinding: {
      objectTypeIds: ["Event"],
      readPolicy: "current_user"
    },
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one"
    },
    blocks: [{
      id: "count-events",
      kind: "query_objects",
      label: "Count events",
      outputKey: "eventCount",
      objectQuery: {
        objectTypeId: "Event",
        aggregation: {
          metric: { operation: "count" }
        },
        limit: 20,
        resultMode: "aggregation"
      }
    }]
  };
}

function objectService(
  observed: Array<{ request: Record<string, unknown>; access: Record<string, unknown> }>
): PlatformObjectService {
  return {
    get: async (objectTypeId: string, objectId: string) => ({
      objectTypeId,
      objectId,
      properties: { baseValue: 14 }
    }),
    query: async (request: Record<string, unknown>, access: Record<string, unknown>) => {
      observed.push({ request, access });
      const oldRecords = Array.from({ length: 100 }, (_, index) => ({
        objectTypeId: "ContextObservation",
        objectId: `observation-old-${String(index).padStart(3, "0")}`,
        properties: {
          observedAt: `2026-07-26T${String(index % 10).padStart(2, "0")}:00:00.000Z`,
          adjustment: 3,
          longitude: 103.8,
          latitude: 1.3
        }
      }));
      const records = request.cursor
        ? [{
            objectTypeId: "ContextObservation",
            objectId: "observation-latest",
            properties: {
              observedAt: "2026-07-27T10:00:00.000Z",
              adjustment: 2,
              longitude: 103.8,
              latitude: 1.3
            }
          }]
        : oldRecords;
      return {
        ok: true as const,
        kind: "object_query" as const,
        generatedAt: "2026-07-27T00:00:00.000Z",
        objectTypeId: "ContextObservation",
        total: request.cursor ? 1 : 101,
        items: records,
        page: {
          limit: 100,
          nextCursor: request.cursor ? null : "observation-page-two"
        }
      };
    }
  } as unknown as PlatformObjectService;
}

function searchAroundObjectService(
  observed: Array<{ request: Record<string, unknown>; access: Record<string, unknown> }>
): PlatformObjectService {
  return {
    get: async (objectTypeId: string, objectId: string) => ({
      objectTypeId,
      objectId,
      properties: {}
    }),
    objectSet: async () => {
      throw new Error("direct ObjectSet query was not expected");
    },
    traverse: async (request: Record<string, unknown>, access: Record<string, unknown>) => {
      observed.push({ request, access });
      const sourceId = String(request.objectId);
      const source = {
        objectTypeId: "SourceObject",
        objectId: sourceId,
        properties: {}
      };
      const records = sourceId === "source-1"
        ? [
            {
              objectTypeId: "TargetObject",
              objectId: "target-low",
              properties: { active: true, priority: 1 }
            },
            {
              objectTypeId: "TargetObject",
              objectId: "target-inactive",
              properties: { active: false, priority: 100 }
            }
          ]
        : [
            {
              objectTypeId: "TargetObject",
              objectId: "target-high",
              properties: { active: true, priority: 10 }
            },
            {
              objectTypeId: "TargetObject",
              objectId: "target-low",
              properties: { active: true, priority: 1 }
            }
          ];
      return {
        ok: true as const,
        kind: "object_link_traversal" as const,
        generatedAt: "2026-07-27T00:00:00.000Z",
        source,
        linkTypeId: "source-target",
        direction: "outgoing" as const,
        total: records.length,
        objectIds: records.map((record) => record.objectId),
        missingObjectIds: [],
        records
      };
    }
  } as unknown as PlatformObjectService;
}

function objectAggregationService(
  observed: Array<{ request: Record<string, unknown>; access: Record<string, unknown> }>
): PlatformObjectService {
  return {
    aggregate: async (request: Record<string, unknown>, access: Record<string, unknown>) => {
      observed.push({ request, access });
      if (!request.groupBy) {
        const metric = request.metric as {
          operation: "count" | "average";
          propertyId?: string;
          valueType?: "timestamp";
        };
        const timestamp = metric.valueType === "timestamp"
          ? "2026-07-27T12:00:00.000Z"
          : undefined;
        return {
          ok: true as const,
          kind: "object_aggregation" as const,
          generatedAt: "2026-07-27T00:00:00.000Z",
          objectTypeId: "Event",
          metric,
          totalObjects: 7,
          value: timestamp ?? 7,
          buckets: []
        };
      }
      return {
        ok: true as const,
        kind: "object_aggregation" as const,
        generatedAt: "2026-07-27T00:00:00.000Z",
        objectTypeId: "Event",
        groupBy: { kind: "values" as const, propertyId: "category", selection: "top" as const },
        segmentBy: { kind: "values" as const, propertyId: "region", selection: "exact" as const },
        metric: { operation: "count" as const },
        totalObjects: 7,
        buckets: [
          {
            key: "open",
            objectCount: 5,
            metricValue: null,
            segments: [{ key: "north", objectCount: 5, metricValue: 5 }]
          },
          {
            key: "closed",
            objectCount: 2,
            metricValue: null,
            segments: [{ key: "south", objectCount: 2, metricValue: 2 }]
          }
        ]
      };
    }
  } as unknown as PlatformObjectService;
}
