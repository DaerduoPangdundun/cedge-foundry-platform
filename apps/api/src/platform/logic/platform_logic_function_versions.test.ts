import assert from "node:assert/strict";
import test from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  effectiveLogicFunctionVersion,
  getPersistedLogicFunctionVersion,
  immutableFunctionVersionWriteOperation,
  listPersistedLogicFunctionVersions,
  persistLogicFunctionVersionRuntimeConfiguration
} from "./platform_logic_function_versions.js";

test("persists an immutable Function version and resolves it exactly", async () => {
  const persistence = createMemoryPlatformPersistence();
  const definition = functionDefinition();
  const operation = await immutableFunctionVersionWriteOperation(
    persistence,
    { namespace: "test" },
    definition,
    "2026-07-25T00:00:00.000Z",
    "test-user",
    { organizationId: "org", spaceId: "space" }
  );
  await persistence.writeBatch([operation]);

  const stored = await getPersistedLogicFunctionVersion(
    persistence,
    { namespace: "test" },
    definition.id,
    "1.0.0",
    { organizationId: "org", spaceId: "space" }
  );
  assert.equal(stored?.version, "1.0.0");
  assert.deepEqual(stored?.definition, definition);

  await assert.rejects(
    immutableFunctionVersionWriteOperation(
      persistence,
      { namespace: "test" },
      { ...definition, description: "changed after publication" },
      "2026-07-25T01:00:00.000Z",
      "test-user",
      { organizationId: "org", spaceId: "space" }
    ),
    /version is immutable/
  );
});

test("preserves deterministic calculation modules in immutable Function versions", async () => {
  const persistence = createMemoryPlatformPersistence();
  const tenant = { organizationId: "org", spaceId: "space" };
  const definition: LogicFunctionDefinition = {
    ...functionDefinition(),
    outputs: [
      { id: "speed", label: "Speed", type: "number", required: true },
      { id: "summary", label: "Summary", type: "object", required: true },
      { id: "rows", label: "Rows", type: "object_set", required: true },
      { id: "mapValues", label: "Map values", type: "object", required: true },
      { id: "distinctValues", label: "Distinct values", type: "set", elementType: "integer", required: true },
      { id: "joinedRows", label: "Joined rows", type: "list", elementType: "object", required: true },
      { id: "context", label: "Context", type: "string", required: true },
      { id: "spatialItems", label: "Spatial items", type: "object_set", required: true }
    ],
    blocks: [
      {
        id: "speed",
        kind: "create_variable",
        label: "Speed",
        outputKey: "speed",
        calculationSource: "hypot(input.x, input.y)"
      },
      {
        id: "summary",
        kind: "create_variable",
        label: "Summary",
        outputKey: "summary",
        aggregation: {
          sourceRef: "items",
          definition: {
            id: "count-by-status",
            dimensions: [{ id: "status", path: "status" }],
            reducer: "count"
          }
        }
      },
      {
        id: "rows",
        kind: "create_variable",
        label: "Rows",
        outputKey: "rows",
        table: {
          sourceRef: "items",
          definition: {
            id: "rows",
            fields: [{ id: "id", expression: { kind: "input", path: "row.id" } }]
          }
        }
      },
      {
        id: "map-values",
        kind: "create_variable",
        label: "Map values",
        outputKey: "mapValues",
        batchCalculation: {
          sourceRef: "items",
          identityPath: "objectId",
          calculationSource: "item.value"
        }
      },
      {
        id: "distinct-values",
        kind: "create_variable",
        label: "Distinct values",
        outputKey: "distinctValues",
        collectionCalculation: {
          sourceRefs: ["items"],
          definition: {
            id: "distinct-values",
            operation: "distinct",
            outputType: "set",
            elementType: "integer"
          }
        }
      },
      {
        id: "joined-rows",
        kind: "create_variable",
        label: "Joined rows",
        outputKey: "joinedRows",
        joinCalculation: {
          leftSourceRef: "items",
          rightSourceRef: "weather",
          definition: {
            id: "items-weather",
            joinType: "left",
            cardinality: "many_to_one",
            leftKeyPath: "zone",
            rightKeyPath: "zone",
            leftAlias: "item",
            rightAlias: "weather"
          }
        }
      },
      {
        id: "context",
        kind: "create_variable",
        label: "Context",
        outputKey: "context",
        textProjection: {
          sourceRef: "items",
          definition: {
            id: "item-context",
            itemSourcePaths: ["$"],
            itemTextPaths: ["properties.description", "displayName"],
            maxItems: 20
          }
        }
      },
      {
        id: "spatial-items",
        kind: "query_objects",
        label: "Spatial items",
        outputKey: "spatialItems",
        objectQuery: {
          objectTypeId: "Asset",
          searchAround: {
            sourceRef: "items",
            linkTypeId: "item-asset",
            direction: "outgoing",
            sourceLimit: 25
          },
          filterExpression: {
            kind: "spatial_point",
            longitudePropertyId: "longitude",
            latitudePropertyId: "latitude",
            operator: "within_distance",
            center: [103.8, 1.3],
            distanceMeters: 5_000
          },
          orderBy: [{
            propertyPath: "properties.updatedAt",
            direction: "descending",
            nulls: "last"
          }],
          limit: 100,
          scanLimit: 1_000,
          resultMode: "records"
        }
      },
      {
        id: "aggregate-items",
        kind: "query_objects",
        label: "Aggregate items",
        outputKey: "itemCounts",
        objectQuery: {
          objectTypeId: "Asset",
          aggregation: {
            groupBy: { kind: "values", propertyId: "category", selection: "top" },
            metric: { operation: "count" }
          },
          limit: 100,
          resultMode: "aggregation"
        }
      }
    ]
  };
  await persistence.writeBatch([
    await immutableFunctionVersionWriteOperation(
      persistence,
      { namespace: "test" },
      definition,
      "2026-07-25T00:00:00.000Z",
      "test-user",
      tenant
    )
  ]);

  const stored = await getPersistedLogicFunctionVersion(
    persistence,
    { namespace: "test" },
    definition.id,
    definition.version,
    tenant
  );
  assert.deepEqual(stored?.definition.blocks, definition.blocks);
});

test("inherits overrides from the prior stable version for stable publications", async () => {
  const persistence = createMemoryPlatformPersistence();
  const storage = { namespace: "test" };
  const tenant = { organizationId: "org", spaceId: "space" };
  const stable = functionDefinition("1.0.0", {
    timeoutMs: 90_000,
    memoryMb: 1024,
    source: "version_override"
  });
  await persistence.writeBatch([
    await immutableFunctionVersionWriteOperation(
      persistence,
      storage,
      stable,
      "2026-07-25T00:00:00.000Z",
      "publisher",
      tenant
    )
  ]);
  const prerelease = functionDefinition("1.1.0-beta.1");
  await persistence.writeBatch([
    await immutableFunctionVersionWriteOperation(
      persistence,
      storage,
      prerelease,
      "2026-07-25T01:00:00.000Z",
      "publisher",
      tenant
    )
  ]);
  await persistLogicFunctionVersionRuntimeConfiguration(
    persistence,
    storage,
    prerelease.id,
    prerelease.version,
    {
      timeoutMs: 120_000,
      memoryMb: 2048,
      source: "version_override",
      updatedAt: "2026-07-25T01:30:00.000Z",
      updatedBy: "manager"
    },
    tenant
  );
  const nextStable = functionDefinition("1.1.0");
  await persistence.writeBatch([
    await immutableFunctionVersionWriteOperation(
      persistence,
      storage,
      nextStable,
      "2026-07-25T02:00:00.000Z",
      "publisher",
      tenant
    )
  ]);

  const stored = await getPersistedLogicFunctionVersion(
    persistence,
    storage,
    nextStable.id,
    nextStable.version,
    tenant
  );
  assert.deepEqual(stored?.runtimeConfiguration, {
    timeoutMs: 90_000,
    memoryMb: 1024,
    source: "inherited",
    inheritedFromVersion: "1.0.0",
    updatedAt: "2026-07-25T02:00:00.000Z",
    updatedBy: "publisher"
  });
});

test("inherits a prerelease override from the immediately prior version", async () => {
  const persistence = createMemoryPlatformPersistence();
  const storage = { namespace: "test" };
  const tenant = { organizationId: "org", spaceId: "space" };
  const first = functionDefinition("2.0.0-beta.1", {
    timeoutMs: 150_000,
    source: "version_override"
  });
  await persistence.writeBatch([
    await immutableFunctionVersionWriteOperation(
      persistence,
      storage,
      first,
      "2026-07-25T03:00:00.000Z",
      "publisher",
      tenant
    )
  ]);
  const second = functionDefinition("2.0.0-beta.2");
  await persistence.writeBatch([
    await immutableFunctionVersionWriteOperation(
      persistence,
      storage,
      second,
      "2026-07-25T04:00:00.000Z",
      "publisher",
      tenant
    )
  ]);

  const stored = effectiveLogicFunctionVersion((await listPersistedLogicFunctionVersions(
    persistence,
    storage,
    second.id,
    tenant
  )).find((record) => record.version === second.version)!);
  assert.equal(stored.runtimeConfiguration?.inheritedFromVersion, "2.0.0-beta.1");
  assert.equal(stored.definition.runtimeConfiguration?.timeoutMs, 150_000);
});

test("updates one historical version without mutating another version snapshot", async () => {
  const persistence = createMemoryPlatformPersistence();
  const storage = { namespace: "test" };
  const tenant = { organizationId: "org", spaceId: "space" };
  for (const [index, version] of ["3.0.0", "3.1.0"].entries()) {
    await persistence.writeBatch([
      await immutableFunctionVersionWriteOperation(
        persistence,
        storage,
        functionDefinition(version),
        `2026-07-25T0${index + 5}:00:00.000Z`,
        "publisher",
        tenant
      )
    ]);
  }
  await persistLogicFunctionVersionRuntimeConfiguration(
    persistence,
    storage,
    "logic.published.search",
    "3.0.0",
    {
      timeoutMs: 180_000,
      source: "version_override",
      updatedAt: "2026-07-25T07:00:00.000Z",
      updatedBy: "manager"
    },
    tenant
  );

  const oldVersion = await getPersistedLogicFunctionVersion(
    persistence,
    storage,
    "logic.published.search",
    "3.0.0",
    tenant
  );
  const currentVersion = await getPersistedLogicFunctionVersion(
    persistence,
    storage,
    "logic.published.search",
    "3.1.0",
    tenant
  );
  assert.equal(oldVersion?.runtimeConfiguration?.timeoutMs, 180_000);
  assert.equal(currentVersion?.runtimeConfiguration, undefined);
});

test("fails closed on inheritance when a repository template is below the official minimum", async () => {
  const persistence = createMemoryPlatformPersistence();
  const storage = { namespace: "test" };
  const tenant = { organizationId: "org", spaceId: "space" };
  const pythonRuntime = {
    kind: "python" as const,
    deployment: "serverless" as const,
    language: "python" as const,
    supportsConfiguration: true,
    configurableResources: ["timeout", "memory", "snapshot"] as Array<"timeout" | "memory" | "snapshot">,
    configurationInheritance: { templateVersion: "0.422.9" },
    isolated: true
  };
  const first = {
    ...functionDefinition("4.0.0", {
      timeoutMs: 90_000,
      source: "version_override"
    }),
    runtime: pythonRuntime
  };
  await persistence.writeBatch([
    await immutableFunctionVersionWriteOperation(
      persistence,
      storage,
      first,
      "2026-07-25T08:00:00.000Z",
      "publisher",
      tenant
    )
  ]);
  const next = {
    ...functionDefinition("4.1.0"),
    runtime: pythonRuntime
  };
  await persistence.writeBatch([
    await immutableFunctionVersionWriteOperation(
      persistence,
      storage,
      next,
      "2026-07-25T09:00:00.000Z",
      "publisher",
      tenant
    )
  ]);

  const stored = await getPersistedLogicFunctionVersion(
    persistence,
    storage,
    next.id,
    next.version,
    tenant
  );
  assert.equal(stored?.runtimeConfiguration, undefined);
});

function functionDefinition(
  version = "1.0.0",
  runtimeConfiguration?: LogicFunctionDefinition["runtimeConfiguration"]
): LogicFunctionDefinition {
  return {
    id: "logic.published.search",
    familyId: "logic.published.search",
    title: "Search",
    description: "Search records",
    version,
    status: "stable",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    runtime: {
      kind: "typescript_v2",
      deployment: "serverless",
      language: "typescript",
      supportsConfiguration: true,
      configurableResources: ["timeout", "memory", "snapshot"],
      isolated: true
    },
    ...(runtimeConfiguration ? { runtimeConfiguration } : {}),
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-25T00:00:00.000Z"
  };
}
