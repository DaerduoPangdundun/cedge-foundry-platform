import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformObjectHistoryResponse,
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetHistoryFrameResponse
} from "#shared/objects";
import { createStaticObjectService } from "./platform_object_service.js";
import {
  securePlatformObjectHistoryResponse,
  securePlatformObjectSetHistoryFrameResponse
} from "./platform_object_security.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createIndexedObjectService } from "./platform_object_service.js";
import type {
  PlatformObjectIndexAggregationOptions,
  PlatformObjectIndexObjectListOptions
} from "./platform_object_index_persistence.js";

describe("object service cell-security integration", () => {
  const records: PlatformObjectRecord[] = [{
    objectTypeId: "Passenger",
    objectId: "p-1",
    displayName: "Ada",
    source: { dataSourceId: "dataset:project-one:passengers-resource" },
    properties: { id: "p-1", name: "Ada", phone: "secret", score: 10 }
  }];
  const service = createStaticObjectService(records, undefined, () => registry());

  it("distinguishes an optional security layer from a configured registry with a missing object type", async () => {
    const providerGoverned = createStaticObjectService(records);
    assert.equal((await providerGoverned.query({ objectTypeId: "Passenger" }, access({}))).items.length, 1);

    const incompleteRegistry = createStaticObjectService(records, undefined, () => ({
      ...registry(),
      summary: { ...registry().summary, nodeTypes: 0 },
      objectTypes: []
    }));
    assert.equal((await incompleteRegistry.query({ objectTypeId: "Passenger" }, access({}))).items.length, 0);
  });

  it("removes denied objects from query, aggregate, and point reads", async () => {
    const denied = access({ organizationIds: ["acme"] });
    assert.equal((await service.query({ objectTypeId: "Passenger" }, denied)).items.length, 0);
    assert.equal((await service.aggregate!({
      objectTypeId: "Passenger",
      metric: { operation: "count" }
    }, denied)).totalObjects, 0);
    assert.equal(await service.get("Passenger", "p-1", denied), null);
  });

  it("nulls denied properties before filters and aggregations are evaluated", async () => {
    const vipOnly = access({ markingIds: ["VIP"], organizationIds: ["acme"] });
    const visible = await service.query({ objectTypeId: "Passenger" }, vipOnly);
    assert.equal(visible.items.length, 1);
    assert.equal(visible.items[0]?.properties.phone, null);

    const sideChannelFilter = await service.query({
      objectTypeId: "Passenger",
      filters: { phone: "secret" }
    }, vipOnly);
    assert.equal(sideChannelFilter.items.length, 0);

    const hiddenMetric = await service.aggregate!({
      objectTypeId: "Passenger",
      metric: { operation: "sum", propertyId: "score" }
    }, vipOnly);
    assert.equal(hiddenMetric.value, null);
  });

  it("returns unredacted values only to principals satisfying both policy layers", async () => {
    const authorized = access({
      markingIds: ["VIP", "PII"],
      organizationIds: ["acme"]
    });
    const response = await service.query({ objectTypeId: "Passenger" }, authorized);
    assert.equal(response.items[0]?.properties.phone, "secret");
    assert.deepEqual(response.items[0]?.security?.redactedPropertyIds, []);
  });

  it("explains allowed, redacted, and denied cells with the same decision kernel", async () => {
    const redacted = await service.explainSecurity!(
      "Passenger",
      "p-1",
      access({ markingIds: ["VIP"], organizationIds: ["acme"] })
    );
    assert.equal(redacted?.decision.ok, true);
    assert.deepEqual(redacted?.decision.redactedPropertyIds, ["phone", "score"]);
    assert.equal(redacted?.record?.properties.phone, null);

    const denied = await service.explainSecurity!(
      "Passenger",
      "p-1",
      access({ organizationIds: ["acme"] })
    );
    assert.equal(denied?.decision.ok, false);
    assert.equal(denied?.record, undefined);
    assert.match(denied?.decision.reason ?? "", /object security policy/i);
  });

  it("redacts historical versions and omits states that cannot be authorized", () => {
    const historical: PlatformObjectHistoryResponse = {
      ok: true,
      kind: "object_history",
      generatedAt: "2026-08-11T00:00:00.000Z",
      objectTypeId: "Passenger",
      objectId: "p-1",
      source: "object_index_snapshots",
      coverage: "partial",
      query: {},
      page: { limit: 20, nextCursor: null },
      items: [
        { snapshotId: "snapshot-2", indexedAt: "2026-08-11T00:00:00.000Z", state: "present", record: records[0] },
        { snapshotId: "snapshot-1", indexedAt: "2026-08-10T00:00:00.000Z", state: "absent" }
      ],
      diagnostics: []
    };
    const secured = securePlatformObjectHistoryResponse(
      historical,
      registry(),
      access({ markingIds: ["VIP"], organizationIds: ["acme"] })
    );
    assert.equal(secured?.items.length, 1);
    assert.equal(secured?.items[0]?.record?.properties.phone, null);
    assert.equal(securePlatformObjectHistoryResponse(historical, registry(), access({})), null);
  });

  it("suppresses unauthorized frame members and aggregate history counts", () => {
    const frame: PlatformObjectSetHistoryFrameResponse = {
      ok: true,
      kind: "object_set_history_frame",
      generatedAt: "2026-08-11T00:00:00.000Z",
      objectSetId: "set-1",
      objectTypeId: "Passenger",
      source: "object_index_snapshots",
      coverage: "partial",
      query: { at: "2026-08-11T00:00:00.000Z" },
      spatialDensity: { matchedObjects: 8, targetFeatures: 2, aggregationRequired: true, mode: "grid_representatives" },
      historyCoverage: {
        membershipMembers: 8,
        snapshotObjects: 7,
        spatiallyEligibleObjects: 6,
        absentObjects: 1,
        snapshotCoverageRatio: 0.875,
        spatialCoverageRatio: 0.75,
        state: "partial"
      },
      membership: { version: "v1", savedAt: "2026-08-11T00:00:00.000Z", total: 8 },
      page: { limit: 100, total: 8, nextCursor: null },
      items: [
        { objectTypeId: "Passenger", objectId: "p-1", ordinal: 0, state: "present", record: records[0] },
        { objectTypeId: "Passenger", objectId: "p-2", ordinal: 1, state: "absent" }
      ],
      diagnostics: []
    };
    const secured = securePlatformObjectSetHistoryFrameResponse(
      frame,
      registry(),
      access({ markingIds: ["VIP"], organizationIds: ["acme"] })
    );
    assert.equal(secured.items.length, 1);
    assert.equal(secured.membership.total, 1);
    assert.equal(secured.page.total, 1);
    assert.equal(secured.items[0]?.record?.properties.phone, null);
    assert.equal(secured.spatialDensity, undefined);
    assert.equal(secured.historyCoverage, undefined);
  });

  it("pushes ordinary object policies into indexed reads and fails closed for protected filters", async () => {
    const persistence = createMemoryPlatformPersistence();
    const objectIndex = persistence.objectIndex!;
    const originalQueryObjects = objectIndex.queryObjects.bind(objectIndex);
    const originalAggregateObjects = objectIndex.aggregateObjects.bind(objectIndex);
    const indexedOptions: PlatformObjectIndexObjectListOptions[] = [];
    const indexedAggregationOptions: PlatformObjectIndexAggregationOptions[] = [];
    Object.assign(objectIndex, {
      supportsObjectSecurityPushdown: true,
      queryObjects: async (namespace: string, options: PlatformObjectIndexObjectListOptions) => {
        indexedOptions.push(options);
        return originalQueryObjects(namespace, options);
      },
      aggregateObjects: async (namespace: string, options: PlatformObjectIndexAggregationOptions) => {
        indexedAggregationOptions.push(options);
        return originalAggregateObjects(namespace, options);
      }
    });
    let sourceReads = 0;
    const indexed = createIndexedObjectService(async () => {
      sourceReads += 1;
      return records;
    }, {}, persistence, undefined, {}, undefined, () => registry());
    const vipOnly = access({ markingIds: ["VIP"], organizationIds: ["acme"] });
    await indexed.rebuildIndex!(vipOnly);

    indexedOptions.length = 0;
    sourceReads = 0;
    const ordinary = await indexed.query({ objectTypeId: "Passenger" }, vipOnly);
    assert.equal(ordinary.items.length, 1);
    assert.equal(indexedOptions.length, 1);
    assert.equal(indexedOptions[0]?.security.kind, "object_security");
    if (indexedOptions[0]?.security.kind !== "object_security") assert.fail("expected object security plan");
    assert.equal(indexedOptions[0].security.objectTypes[0]?.id, "Passenger");
    assert.equal(indexedOptions[0].security.principal.id, "user-1");
    assert.equal(sourceReads, 0);

    indexedOptions.length = 0;
    sourceReads = 0;
    const piiAuthorized = await indexed.query({
      objectTypeId: "Passenger",
      filters: { phone: "secret" }
    }, access({
      markingIds: ["VIP", "PII"],
      organizationIds: ["acme"]
    }));
    assert.equal(piiAuthorized.items.length, 1);
    assert.equal(piiAuthorized.items[0]?.properties.phone, "secret");
    assert.equal(indexedOptions.length, 1);
    assert.equal(sourceReads, 0);

    indexedAggregationOptions.length = 0;
    sourceReads = 0;
    await indexed.aggregate!({
      objectTypeId: "Passenger",
      metric: { operation: "sum", propertyId: "score" }
    }, access({
      markingIds: ["VIP", "PII"],
      organizationIds: ["acme"]
    }));
    assert.equal(indexedAggregationOptions.length, 1);
    assert.equal(indexedAggregationOptions[0]?.security.kind, "object_security");
    if (indexedAggregationOptions[0]?.security.kind !== "object_security") assert.fail("expected object security plan");
    assert.equal(indexedAggregationOptions[0].security.objectTypes[0]?.id, "Passenger");
    assert.equal(sourceReads, 0);

    indexedOptions.length = 0;
    sourceReads = 0;
    await assert.rejects(() => indexed.query({
      objectTypeId: "Passenger",
      filters: { phone: "secret" }
    }, vipOnly), /requires an authoritative Object Index read/);
    assert.equal(indexedOptions.length, 0);
    assert.equal(sourceReads, 0);
  });

  it("authorizes both ends of indexed link traversal without exposing hidden target ids", async () => {
    const linkedRecords: PlatformObjectRecord[] = [
      {
        ...records[0]!,
        links: { "passenger-secret": ["secret-1"] }
      },
      {
        objectTypeId: "SecretRecord",
        objectId: "secret-1",
        displayName: "Hidden target",
        source: { dataSourceId: "dataset:project-one:passengers-resource" },
        properties: { id: "secret-1", value: "classified" }
      }
    ];
    let sourceReads = 0;
    const indexed = createIndexedObjectService(async () => {
      sourceReads += 1;
      return linkedRecords;
    }, {}, createMemoryPlatformPersistence(), undefined, {}, undefined, () => linkRegistry());
    const vipOnly = access({ markingIds: ["VIP"], organizationIds: ["acme"] });
    await indexed.rebuildIndex!(vipOnly);

    sourceReads = 0;
    const traversal = await indexed.traverse({
      objectTypeId: "Passenger",
      objectId: "p-1",
      linkTypeId: "passenger-secret",
      direction: "outgoing",
      projectId: "project-one"
    }, vipOnly);
    assert.equal(traversal.source?.objectId, "p-1");
    assert.equal(traversal.source?.properties.phone, null);
    assert.equal(traversal.source?.links, undefined);
    assert.deepEqual(traversal.objectIds, []);
    assert.deepEqual(traversal.missingObjectIds, []);
    assert.deepEqual(traversal.records, []);
    assert.equal(sourceReads, 0);
  });

  it("pushes both link-aggregation policies and fails closed before protected linked filters", async () => {
    const persistence = createMemoryPlatformPersistence();
    const objectIndex = persistence.objectIndex!;
    const aggregateOptions: Array<Parameters<NonNullable<typeof objectIndex.aggregateLinks>>[1]> = [];
    Object.assign(objectIndex, {
      supportsObjectSecurityPushdown: true,
      aggregateLinks: async (
        namespace: string,
        options: Parameters<NonNullable<typeof objectIndex.aggregateLinks>>[1]
      ) => {
        aggregateOptions.push(options);
        void namespace;
        return {
          groups: options.objectIds.map((sourceObjectId) => ({ sourceObjectId, objectCount: 1 }))
        };
      }
    });
    let sourceReads = 0;
    const linkedRecords: PlatformObjectRecord[] = [{
      ...records[0]!,
      links: { "passenger-peer": ["p-1"] }
    }];
    const indexed = createIndexedObjectService(async () => {
      sourceReads += 1;
      return linkedRecords;
    }, {}, persistence, undefined, {}, undefined, () => registry());
    const vipOnly = access({ markingIds: ["VIP"], organizationIds: ["acme"] });
    await indexed.rebuildIndex!(vipOnly);

    aggregateOptions.length = 0;
    sourceReads = 0;
    await indexed.aggregateLinks!({
      objectTypeId: "Passenger",
      objectIds: ["p-1"],
      linkedObjectTypeId: "Passenger",
      linkTypeId: "passenger-peer",
      direction: "outgoing",
      projectId: "project-one"
    }, vipOnly);
    assert.equal(aggregateOptions.length, 1);
    assert.equal(aggregateOptions[0]?.sourceSecurity.kind, "object_security");
    assert.equal(aggregateOptions[0]?.linkedSecurity.kind, "object_security");
    if (aggregateOptions[0]?.sourceSecurity.kind !== "object_security") assert.fail("expected source security plan");
    if (aggregateOptions[0]?.linkedSecurity.kind !== "object_security") assert.fail("expected linked security plan");
    assert.equal(aggregateOptions[0].sourceSecurity.objectTypes[0]?.id, "Passenger");
    assert.equal(aggregateOptions[0].linkedSecurity.objectTypes[0]?.id, "Passenger");
    assert.equal(sourceReads, 0);

    aggregateOptions.length = 0;
    sourceReads = 0;
    await assert.rejects(() => indexed.aggregateLinks!({
      objectTypeId: "Passenger",
      objectIds: ["p-1"],
      linkedObjectTypeId: "Passenger",
      linkTypeId: "passenger-peer",
      direction: "outgoing",
      projectId: "project-one",
      filterExpression: {
        kind: "property",
        propertyId: "phone",
        operator: "equals",
        value: "secret"
      }
    }, vipOnly), /requires an authoritative Object Index read/);
    assert.equal(aggregateOptions.length, 0);
    assert.equal(sourceReads, 0);
  });
});

function access(
  principal: NonNullable<PlatformObjectSetAccessRequest["principal"]>
): PlatformObjectSetAccessRequest {
  return {
    mode: "read",
    projectId: "project-one",
    principal: { id: "user-1", ...principal }
  };
}

function registry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-08-11T00:00:00.000Z",
    version: "security-v1",
    summary: {
      nodeTypes: 1,
      linkTypes: 0,
      dataSources: 1,
      queryPatterns: 0,
      implementedLinks: 0,
      sharedProperties: 0,
      groups: 0,
      interfaces: 0,
      valueTypes: 0,
      ontologyCodeRepositories: 0,
      sampleNodes: 0
    },
    objectTypes: [{
      id: "Passenger",
      label: "Passenger",
      description: "Passenger",
      category: "transportation",
      primaryKey: "id",
      displayField: "name",
      projectId: "project-one",
      dataSources: ["passengers"],
      properties: [
        { id: "id", label: "ID", type: "string", required: true },
        { id: "name", label: "Name", type: "string" },
        { id: "phone", label: "Phone", type: "string" },
        { id: "score", label: "Score", type: "double" }
      ],
      tools: [],
      security: {
        inheritance: "override",
        objectPolicies: [{
          id: "object-vip",
          label: "VIP access",
          status: "ready",
          markingIds: ["VIP"],
          organizationIds: ["acme"]
        }],
        propertyPolicies: [{
          id: "property-pii",
          label: "PII properties",
          status: "ready",
          propertyIds: ["phone", "score"],
          markingIds: ["PII"]
        }]
      }
    }],
    links: [],
    dataSources: [],
    queryPatterns: [],
    sourceMappings: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function linkRegistry(): OntologyRegistryResponse {
  const base = registry();
  return {
    ...base,
    summary: { ...base.summary, nodeTypes: 2 },
    objectTypes: [
      ...base.objectTypes,
      {
        id: "SecretRecord",
        label: "Secret record",
        description: "Secret record",
        category: "entity",
        primaryKey: "id",
        displayField: "id",
        projectId: "project-one",
        dataSources: ["passengers"],
        properties: [
          { id: "id", label: "ID", type: "string", required: true },
          { id: "value", label: "Value", type: "string" }
        ],
        tools: [],
        security: {
          inheritance: "override",
          objectPolicies: [{
            id: "secret-only",
            label: "Secret only",
            status: "ready",
            markingIds: ["SECRET"]
          }],
          propertyPolicies: []
        }
      }
    ]
  };
}
