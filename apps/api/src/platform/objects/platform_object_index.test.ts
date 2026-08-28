import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformSavedObjectSetRecord
} from "#shared/objects";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  platformDatasetKernelMetadata
} from "#shared/platform-dataset-kernel";
import { PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION } from "#shared/platform-storage-kernel";
import {
  listPlatformDatasetKernelActiveViewTestRecords,
  listPlatformDatasetKernelProjectionTestEntries
} from "../../core/persistence/platform_dataset_kernel_projection_test_support.js";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { objectIndexSignature } from "./platform_object_index_helpers.js";
import { hashObjectSetRequest } from "./platform_object_saved_sets.js";
import { createIndexedObjectService } from "./platform_object_service.js";

describe("object index large rebuild signature", () => {
  it("streams the record envelope without changing the established signature", () => {
    const records: PlatformObjectRecord[] = Array.from({ length: 25_000 }, (_, index) => ({
      objectTypeId: `Type-${index % 89}`,
      objectId: `object-${index}`,
      properties: { district: "Hong Kong", value: index },
      links: { related: [`target-${index}`] },
      source: { providerId: `provider-${index % 7}` },
      updatedAt: "2026-08-08T08:16:14.428Z"
    }));
    const providers = [{
      id: "provider-1",
      objectTypeId: "Type-1",
      dataSourceId: "dataset:project:resource",
      mode: "dataset" as const,
      primaryKey: "id",
      displayField: "name",
      links: []
    }];
    const legacy = hashObjectSetRequest({
      ontologyVersionId: "ontology-2026-08-08",
      providers,
      records: records.map((record) => ({
        objectTypeId: record.objectTypeId,
        objectId: record.objectId,
        updatedAt: record.updatedAt ?? "",
        properties: record.properties,
        links: record.links ?? {},
        source: record.source ?? {}
      }))
    });

    assert.equal(
      objectIndexSignature(records, { ok: true, kind: "object_provider_registry", generatedAt: "2026-08-08T08:16:14.428Z", summary: { providers: 1, objectTypes: 1, dataSources: 1, links: 0, modes: { dataset: 1 } }, providers }, "ontology-2026-08-08"),
      legacy
    );
  });
});

function objectKernel(objectId: string) {
  return platformDatasetKernelMetadata({
    lineage: {
      upstream: [{
        provider: "object_index",
        sourceId: "test-source"
      }],
      downstream: [{
        datasetId: "dataset:parts",
        objectTypeId: "Part"
      }],
      evidence: [`object-record:${objectId}`]
    }
  });
}

describe("platform object index read path", () => {
  it("hydrates an ObjectSet member page with one persistence batch read", async () => {
    const records = Array.from({ length: 240 }, (_, index) => (
      objectRecord(
        "Vessel",
        `V-${String(index).padStart(4, "0")}`,
        `Vessel ${index}`
      )
    ));
    const persistence = createMemoryPlatformPersistence();
    const objectIndex = persistence.objectIndex!;
    const getObject = objectIndex.getObject.bind(objectIndex);
    const getObjects = objectIndex.getObjects.bind(objectIndex);
    let singleReads = 0;
    const batchSizes: number[] = [];
    objectIndex.getObject = async (...args) => {
      singleReads += 1;
      return getObject(...args);
    };
    objectIndex.getObjects = async (...args) => {
      batchSizes.push(args[1].length);
      return getObjects(...args);
    };
    const service = createIndexedObjectService(
      async () => records,
      { namespace: "object-set-batch-hydration-test" },
      persistence
    );

    await service.rebuildIndex?.();
    singleReads = 0;
    batchSizes.length = 0;
    const objectSet = await service.objectSet({
      objectTypeId: "Vessel",
      limit: 10,
      objectIdsLimit: 200
    });

    assert.equal(objectSet.records.length, 200);
    assert.equal(objectSet.objectIds.length, 200);
    assert.equal(singleReads, 0);
    assert.deepEqual(batchSizes, [200]);
  });

  it("derives target ObjectSets from governed links and follows active snapshots", async () => {
    let records: PlatformObjectRecord[] = [
      { ...objectRecord("PortCall", "PC-1", "Call one"), links: { "portcall-vessel": ["V-1"] } },
      { ...objectRecord("PortCall", "PC-2", "Call two"), links: { "portcall-vessel": ["V-2"] } },
      objectRecord("Vessel", "V-1", "Vessel one"),
      objectRecord("Vessel", "V-2", "Vessel two")
    ];
    const service = createIndexedObjectService(
      async () => records,
      { namespace: "derived-object-set-test" },
      createMemoryPlatformPersistence()
    );
    await service.rebuildIndex?.();
    await service.saveObjectSet?.({
      objectSetId: "saved-port-calls",
      name: "Port calls",
      securityPolicyId: "public",
      query: { objectTypeId: "PortCall", objectIdsLimit: 100 }
    });
    const saved = await service.saveObjectSet?.({
      objectSetId: "saved-vessels",
      name: "Arrival vessels",
      securityPolicyId: "public",
      query: { objectTypeId: "Vessel", objectIdsLimit: 1 },
      derivation: {
        kind: "link_targets",
        sourceObjectSetId: "saved-port-calls",
        linkTypeIds: ["portcall-vessel"],
        targetObjectTypeId: "Vessel"
      }
    });
    assert.ok(saved);
    assert.equal(saved.objectSet.total, 2);
    assert.deepEqual(saved.objectSet.objectIds, ["V-1"]);
    assert.match(saved.objectSet.membershipVersion, /^membership-v4:/);
    assert.equal(saved.objectSet.objectIdsHasMore, true);
    const firstVersion = saved.objectSet.membershipVersion;
    const next = await service.getSavedObjectSet?.("saved-vessels", undefined, {
      objectIdsLimit: 1,
      objectIdsCursor: saved.objectSet.nextObjectIdsCursor
    });
    assert.deepEqual(next?.objectSet.objectIds, ["V-2"]);
    assert.equal(next?.objectSet.membershipVersion, firstVersion);

    records = [
      ...records,
      { ...objectRecord("PortCall", "PC-3", "Call three"), links: { "portcall-vessel": ["V-3"] } },
      objectRecord("Vessel", "V-3", "Vessel three")
    ];
    await service.rebuildIndex?.();
    const refreshed = await service.getSavedObjectSet?.("saved-vessels", undefined, { objectIdsLimit: 100 });
    assert.deepEqual(refreshed?.objectSet.objectIds, ["V-1", "V-2", "V-3"]);
    assert.notEqual(refreshed?.objectSet.membershipVersion, firstVersion);
  });

  it("rejects in-process Object SQL instead of scanning authoritative provider records", async () => {
    let records: PlatformObjectRecord[] = [objectRecord("LegacyPart", "OLD-1", "Legacy part")];
    const persistence = createMemoryPlatformPersistence();
    const service = createIndexedObjectService(
      async () => records,
      { namespace: "object-index-sql-authoritative-source-test" },
      persistence
    );

    await service.rebuildIndex?.();
    records = [{
      ...objectRecord("WindchillPart", "SGMAR-TEST-NAV-ASM-001", "Navigation Sensor Assembly"),
      properties: {
        number: "SGMAR-TEST-NAV-ASM-001",
        name: "Navigation Sensor Assembly",
        version: "A.4",
        state: "In Work"
      }
    }];

    await assert.rejects(() => service.query({
      objectTypeId: "WindchillPart",
      query: "SELECT number, name, version, state FROM WindchillPart WHERE number = 'SGMAR-TEST-NAV-ASM-001'"
    }), /requires an authoritative Object Index read/);
  });

  it("reads retained object versions with cursor pagination", async () => {
    let records: PlatformObjectRecord[] = [objectRecord("Part", "P-1000", "Brake Assembly Draft")];
    const persistence = createMemoryPlatformPersistence();
    const service = createIndexedObjectService(
      async () => records,
      { namespace: "object-index-history-test" },
      persistence
    );

    await service.rebuildIndex?.();
    const saved = await service.saveObjectSet?.({
      name: "Brake history",
      owner: "viewer-one",
      query: { objectTypeId: "Part", query: "Brake" }
    }, {
      mode: "write",
      principal: { id: "viewer-one" }
    });
    assert.ok(saved);
    await new Promise((resolve) => setTimeout(resolve, 2));
    records = [{
      ...objectRecord("Part", "P-1000", "Brake Assembly Released"),
      properties: { state: "Released" },
      updatedAt: "2026-07-20T01:00:00.000Z"
    }];
    await service.rebuildIndex?.();

    const first = await service.history?.("Part", "P-1000", { limit: 1 });
    assert.ok(first);
    assert.equal(first.kind, "object_history");
    assert.equal(first.source, "object_index_snapshots");
    assert.equal(first.coverage, "partial");
    assert.equal(first.items.length, 1);
    assert.equal(first.items[0]?.record?.displayName, "Brake Assembly Released");
    assert.equal(first.page.nextCursor !== null, true);
    assert.ok(first.page.nextCursor);

    const second = await service.history?.("Part", "P-1000", {
      limit: 1,
      cursor: first.page.nextCursor
    });
    assert.ok(second);
    assert.equal(second.items.length, 1);
    assert.equal(second.items[0]?.record?.displayName, "Brake Assembly Draft");
    assert.equal(second.page.nextCursor !== null, false);
    assert.notEqual(second.items[0]?.snapshotId, first.items[0]?.snapshotId);
    const throughSavedSet = await service.history?.("Part", "P-1000", {
      limit: 2,
      objectSetId: saved.objectSet.objectSetId
    }, {
      mode: "read",
      principal: { id: "viewer-one" }
    });
    assert.equal(throughSavedSet?.items.length, 2);
    assert.equal(throughSavedSet?.query.objectSetId, saved.objectSet.objectSetId);
    assert.equal(await service.history?.("Part", "P-1000", {
      objectSetId: "missing-object-set"
    }), null);
  });

  it("reads a Saved ObjectSet as one retained multi-object history frame", async () => {
    let records: PlatformObjectRecord[] = [
      { ...objectRecord("Part", "P-1000", "Brake Assembly"), properties: { name: "Brake Assembly", lon: 103.8, lat: 1.3 } },
      { ...objectRecord("Part", "P-2000", "Brake Pad"), properties: { name: "Brake Pad", lon: 105, lat: 1.3 } }
    ];
    const persistence = createMemoryPlatformPersistence();
    const spatialCache = new Map<string, unknown>();
    const service = createIndexedObjectService(
      async () => records,
      { namespace: "object-index-history-frame-test" },
      persistence,
      undefined,
      {},
      {
        delete: async (key) => spatialCache.delete(key) ? 1 : 0,
        get: async <T>(key: string) => spatialCache.get(key) as T | undefined ?? null,
        set: async (key, value) => { spatialCache.set(key, value); }
      }
    );
    await service.rebuildIndex?.();
    const saved = await service.saveObjectSet?.({
      name: "Brake frame",
      owner: "viewer-one",
      query: { objectTypeId: "Part", query: "Brake" }
    }, {
      mode: "write",
      principal: { id: "viewer-one" }
    });
    assert.ok(saved);
    const firstHistory = await service.history?.("Part", "P-1000", { limit: 1 });
    const firstAt = firstHistory?.items[0]?.indexedAt;
    assert.ok(firstAt);

    await new Promise((resolve) => setTimeout(resolve, 2));
    records = [objectRecord("Part", "P-1000", "Brake Assembly Released")];
    await service.rebuildIndex?.();

    const earlier = await service.historyFrame?.(saved.objectSet.objectSetId, {
      at: firstAt,
      objectTypeId: "Part",
      limit: 100
    }, {
      mode: "read",
      principal: { id: "viewer-one" }
    });
    assert.ok(earlier);
    assert.equal(earlier.kind, "object_set_history_frame");
    assert.equal(earlier.coverage, "available");
    assert.equal(earlier.snapshot?.indexedAt, firstAt);
    assert.deepEqual(earlier.items.map((member) => [member.objectId, member.state]), [
      ["P-1000", "present"],
      ["P-2000", "present"]
    ]);

    const spatial = await service.historyFrame?.(saved.objectSet.objectSetId, {
      at: firstAt,
      objectTypeId: "Part",
      limit: 100,
      spatialWindow: {
        bounds: { west: 103, south: 1, east: 104, north: 2 },
        longitudePropertyId: "lon",
        latitudePropertyId: "lat"
      }
    }, {
      mode: "read",
      principal: { id: "viewer-one" }
    });
    assert.ok(spatial);
    assert.deepEqual(spatial.items.map((member) => [member.objectId, member.state]), [["P-1000", "present"]]);
    assert.deepEqual(spatial.query.spatialWindow?.bounds, { west: 103, south: 1, east: 104, north: 2 });
    assert.deepEqual(spatial.spatialDensity, {
      matchedObjects: 1,
      targetFeatures: 100,
      aggregationRequired: false,
      mode: "detail"
    });
    assert.deepEqual(spatial.historyCoverage, {
      membershipMembers: 2,
      snapshotObjects: 2,
      spatiallyEligibleObjects: 2,
      absentObjects: 0,
      snapshotCoverageRatio: 1,
      spatialCoverageRatio: 1,
      state: "available"
    });
    assert.equal(spatial.coverage, "available");
    assert.equal(spatial.spatialExecution?.cache, "miss");
    const spatialCached = await service.historyFrame?.(saved.objectSet.objectSetId, {
      at: firstAt,
      objectTypeId: "Part",
      limit: 100,
      spatialWindow: {
        bounds: { west: 103, south: 1, east: 104, north: 2 },
        longitudePropertyId: "lon",
        latitudePropertyId: "lat"
      }
    }, {
      mode: "read",
      principal: { id: "viewer-one" }
    });
    assert.equal(spatialCached?.spatialExecution?.cache, "hit");
    assert.deepEqual(spatialCached?.historyCoverage, spatial.historyCoverage);
    assert.match(spatial.diagnostics.join(" "), /filtered in the Object Index read boundary/);

    const aggregated = await service.historyFrame?.(saved.objectSet.objectSetId, {
      at: firstAt,
      objectTypeId: "Part",
      limit: 100,
      spatialWindow: {
        bounds: { west: 103, south: 1, east: 106, north: 2 },
        longitudePropertyId: "lon",
        latitudePropertyId: "lat",
        targetFeatures: 1
      }
    }, {
      mode: "read",
      principal: { id: "viewer-one" }
    });
    assert.ok(aggregated);
    assert.deepEqual(aggregated.spatialDensity, {
      matchedObjects: 2,
      targetFeatures: 1,
      aggregationRequired: true,
      mode: "grid_representatives",
      returnedFeatures: 1,
      grid: { columns: 1, rows: 1 }
    });
    assert.equal(aggregated.items.length, 1);
    assert.equal(aggregated.items[0]?.spatialCluster?.count, 2);
    assert.equal(aggregated.page.nextCursor !== null, false);
    assert.match(aggregated.diagnostics.join(" "), /grid representatives/);

    const current = await service.historyFrame?.(saved.objectSet.objectSetId, {
      at: "9999-12-31T23:59:59.999Z",
      objectTypeId: "Part",
      limit: 1
    }, {
      mode: "read",
      principal: { id: "viewer-one" }
    });
    assert.ok(current);
    assert.equal(current.items.length, 1);
    assert.equal(current.page.nextCursor !== null, true);
    assert.ok(current.page.nextCursor);
    const currentSecondPage = await service.historyFrame?.(saved.objectSet.objectSetId, {
      at: "9999-12-31T23:59:59.999Z",
      objectTypeId: "Part",
      limit: 1,
      cursor: current.page.nextCursor
    }, {
      mode: "read",
      principal: { id: "viewer-one" }
    });
    assert.equal(currentSecondPage?.items[0]?.objectId, "P-2000");
    assert.equal(currentSecondPage?.items[0]?.state, "absent");
    assert.equal(currentSecondPage?.page.nextCursor !== null, false);
    assert.equal(await service.historyFrame?.(saved.objectSet.objectSetId, {
      at: "9999-12-31T23:59:59.999Z",
      objectTypeId: "Part"
    }, {
      mode: "read",
      principal: { id: "viewer-two" }
    }), null);
  });

  it("preflights project-scoped Object Index recovery without mutating the index", async () => {
    const projectRecord = (objectId: string, displayName: string, lon: number, lat: number): PlatformObjectRecord => ({
      ...objectRecord("Part", objectId, displayName),
      properties: { lon, lat },
      source: {
        sourceSystem: "test",
        dataSourceId: "dataset:project-one:resource-one",
        recordId: objectId,
        providerId: "test-provider"
      }
    });
    let records: PlatformObjectRecord[] = [
      projectRecord("P-1000", "Brake Assembly", 103.8, 1.3),
      projectRecord("P-2000", "Brake Pad", 103.9, 1.4)
    ];
    const sourceAccesses: Array<PlatformObjectSetAccessRequest | undefined> = [];
    const persistence = createMemoryPlatformPersistence();
    const service = createIndexedObjectService(
      async (sourceAccess) => {
        sourceAccesses.push(sourceAccess);
        return records;
      },
      { namespace: "object-index-rebuild-preflight-test" },
      persistence
    );
    await service.rebuildIndex?.();
    const saved = await service.saveObjectSet?.({
      name: "Recoverable brakes",
      owner: "viewer-one",
      query: { objectTypeId: "Part", query: "Brake" }
    }, {
      mode: "write",
      principal: { id: "viewer-one" },
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-workshop"
    });
    assert.ok(saved);
    records = [];
    const emptyRebuild = await service.rebuildIndex?.();
    assert.ok(emptyRebuild);
    records = [
      projectRecord("P-1000", "Brake Assembly", 103.8, 1.3),
      projectRecord("P-2000", "Brake Pad", 103.9, 1.4),
      {
        ...projectRecord("OTHER-1", "Other project record", 104, 1.5),
        source: {
          sourceSystem: "test",
          dataSourceId: "dataset:project-two:resource-two",
          recordId: "OTHER-1",
          providerId: "test-provider"
        }
      }
    ];

    const preflight = await service.indexRebuildPreflight?.(saved.objectSet.objectSetId, {
      at: "9999-12-31T23:59:59.999Z",
      objectTypeId: "Part",
      longitudePropertyId: "lon",
      latitudePropertyId: "lat"
    }, {
      mode: "read",
      principal: { id: "viewer-one" },
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-workshop"
    });

    assert.ok(preflight);
    assert.equal(preflight.readOnly, true);
    assert.equal(preflight.current.coverage.state, "unavailable");
    assert.deepEqual(preflight.authoritativeSource, {
      matchedObjects: 2,
      spatiallyEligibleObjects: 2,
      missingObjects: 0
    });
    assert.equal(preflight.forecast.coverageAfterRebuild.state, "available");
    assert.equal(preflight.forecast.recoveredObjects, 2);
    assert.equal(preflight.recommendation.state, "ready_for_review");
    assert.equal(preflight.governance.executionExposed, false);
    assert.equal(preflight.governance.requiresDedicatedProjectProjection, false);
    assert.equal(preflight.projectionPlan?.targetKind, "project_object_index");
    assert.equal(preflight.projectionPlan?.expectedSnapshotId, emptyRebuild.snapshotId);
    assert.equal(preflight.projectionPlan?.membershipVersion, saved.objectSet.membershipVersion);
    assert.equal(preflight.projectionPlan?.approvalRequired, true);
    assert.equal(preflight.projectionPlan?.executable, false);
    assert.match(preflight.diagnostics.join(" "), /does not enqueue or execute/);

    const latest = await service.historyFrame?.(saved.objectSet.objectSetId, {
      at: "9999-12-31T23:59:59.999Z",
      objectTypeId: "Part",
      limit: 100
    }, {
      mode: "read",
      principal: { id: "viewer-one" },
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-workshop"
    });
    assert.deepEqual(latest?.items.map((member) => member.state), ["absent", "absent"]);

    const rebuilt = await service.rebuildProjectIndex?.({
      projectId: "project-one",
      expectedLatestSnapshotId: preflight.projectionPlan?.expectedSnapshotId ?? null,
      idempotencyKey: preflight.projectionPlan?.idempotencyKey ?? "",
      approvalId: "approval-test-one"
    }, {
      mode: "read",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-workshop"
    });
    assert.equal(rebuilt?.projectId, "project-one");
    assert.equal(rebuilt?.totalObjects, 2);
    const recovered = await service.historyFrame?.(saved.objectSet.objectSetId, {
      at: "9999-12-31T23:59:59.999Z",
      objectTypeId: "Part",
      limit: 100
    }, {
      mode: "read",
      principal: { id: "viewer-one" },
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-workshop"
    });
    assert.deepEqual(recovered?.items.map((member) => member.state), ["present", "present"]);

    const historicalTrigger = await service.indexRebuildPreflight?.(saved.objectSet.objectSetId, {
      at: "1970-01-01T00:00:00.000Z",
      objectTypeId: "Part",
      longitudePropertyId: "lon",
      latitudePropertyId: "lat"
    }, {
      mode: "read",
      principal: { id: "viewer-one" },
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-workshop"
    });
    assert.ok(historicalTrigger);
    assert.equal(historicalTrigger.trigger.coverage.state, "unavailable");
    assert.equal(historicalTrigger.current.coverage.state, "available");
    assert.deepEqual(historicalTrigger.historicalRecovery, {
      requestedAtState: "unavailable",
      rebuildBoundary: "current_projection_only",
      currentIndexRebuildCanBackfillRequestedAt: false,
      requiredMechanism: "governed_event_replay",
      authoritativeEventSourceValidated: false,
      executable: false
    });
    assert.equal(historicalTrigger.recommendation.state, "no_action");
    assert.equal(historicalTrigger.projectionPlan?.expectedSnapshotId, rebuilt?.snapshotId);
    assert.deepEqual(historicalTrigger.authoritativeSource, {
      matchedObjects: 2,
      spatiallyEligibleObjects: 2,
      missingObjects: 0
    });
    assert.equal(sourceAccesses.at(-1)?.projectId, "project-one");
    assert.equal(sourceAccesses.at(-1)?.resourceId, undefined);
    assert.equal(sourceAccesses.at(-1)?.resourceType, undefined);
    assert.equal(sourceAccesses.at(-1)?.scope, "project");
  });

  it("serves repeated search queries from the index and rejects in-process SQL scans", async () => {
    let sourceReads = 0;
    const records: PlatformObjectRecord[] = [{
      objectTypeId: "Part",
      objectId: "P-1000",
      displayName: "Brake Assembly",
      properties: {
        name: "Brake Assembly",
        state: "Released",
        kernel: objectKernel("P-1000")
      },
      links: {
        "part-child": ["P-2000"]
      },
      source: {
        sourceSystem: "test",
        dataSourceId: "test-source",
        recordId: "P-1000",
        providerId: "test-provider"
      },
      updatedAt: "2026-06-13T00:00:00.000Z"
    }, {
      objectTypeId: "Part",
      objectId: "P-2000",
      displayName: "Brake Pad",
      properties: {
        name: "Brake Pad",
        state: "Draft"
      },
      source: {
        sourceSystem: "test",
        dataSourceId: "test-source",
        recordId: "P-2000",
        providerId: "test-provider"
      },
      updatedAt: "2026-06-13T00:00:00.000Z"
    }];
    const persistence = createMemoryPlatformPersistence();
    const service = createIndexedObjectService(
      async () => {
        sourceReads += 1;
        return records;
      },
      { namespace: "object-index-test" },
      persistence
    );

    await assert.rejects(
      () => service.query({ objectTypeId: "Part", query: "brake", limit: 10 }),
      /requires an authoritative Object Index read/
    );
    const snapshotBeforeRebuild = await persistence.objectIndex?.getLatestSnapshot("object-index-test");
    const rebuild = await service.rebuildIndex?.();
    const second = await service.query({ objectTypeId: "Part", query: "brake", limit: 10 });
    const search = await service.query({ objectTypeId: "Part", query: "pad", limit: 10 });
    const filtered = await service.query({ objectTypeId: "Part", filters: { state: "Released" }, limit: 10 });
    const anyOfFiltered = await service.query({ objectTypeId: "Part", filters: { state: ["Draft", "Archived"] }, limit: 10 });
    const emptyAnyOfFiltered = await service.query({ objectTypeId: "Part", filters: { state: [] }, limit: 10 });
    await assert.rejects(
      () => service.query({ query: "select objectId, state from Part where state = 'Draft'", limit: 10 }),
      /requires an authoritative Object Index read/
    );
    const object = await service.get("Part", "P-1000");
    const outgoing = await service.traverse({
      objectTypeId: "Part",
      objectId: "P-1000",
      linkTypeId: "part-child",
      direction: "outgoing"
    });
    const incoming = await service.traverse({
      objectTypeId: "Part",
      objectId: "P-2000",
      linkTypeId: "part-child",
      direction: "incoming"
    });

    assert.equal(snapshotBeforeRebuild, null);
    assert.equal(rebuild?.totalObjects, 2);
    assert.equal(second.total, 2);
    assert.equal(second.storage?.readSurface.source, "object_index_projection");
    assert.match(second.storage?.readSurface.snapshotId ?? "", /^object-index:/);
    assert.equal(second.storage?.activeView?.dataset.datasetId, "object-index");
    assert.equal(second.storage?.activeView?.transactionId, second.storage?.readSurface.snapshotId);
    assert.equal(second.storage?.activeView?.rowCount, 2);
    const objectIndexKernelRead = second.storage?.kernelRead;
    assert.ok(objectIndexKernelRead);
    assert.equal(objectIndexKernelRead.kind, "object_index_dataset_kernel_read_diagnostic");
    assert.equal(objectIndexKernelRead.datasetId, "object-index");
    assert.equal(objectIndexKernelRead.status, "ready");
    assert.equal(objectIndexKernelRead.recommendedAction, "serve_current_view");
    assert.equal(objectIndexKernelRead.activeViewTransactionId, second.storage?.readSurface.snapshotId);
    assert.equal(objectIndexKernelRead.ledgerTransactionId, `dataset-kernel:object_index:${second.storage?.readSurface.snapshotId}`);
    assert.equal(search.total, 1);
    assert.equal(search.items[0]?.objectId, "P-2000");
    assert.equal(filtered.total, 1);
    assert.deepEqual(anyOfFiltered.items.map((record) => record.objectId), ["P-2000"]);
    assert.equal(emptyAnyOfFiltered.total, 0);
    assert.equal(filtered.items[0]?.objectId, "P-1000");
    assert.deepEqual(filtered.kernel?.lineage.downstream.map((ref) => ref.datasetId), ["dataset:parts"]);
    assert.equal(object?.displayName, "Brake Assembly");
    assert.deepEqual(outgoing.objectIds, ["P-2000"]);
    assert.equal(outgoing.records[0]?.displayName, "Brake Pad");
    assert.deepEqual(incoming.objectIds, ["P-1000"]);
    assert.equal(incoming.records[0]?.displayName, "Brake Assembly");
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "object-index-test",
      datasetId: "object-index",
      transactionId: second.storage?.readSurface.snapshotId,
      limit: 1
    });
    assert.equal(activeViews[0]?.payload.viewId, "object-index:active-view");
    assert.equal(sourceReads, 1);
  });

  it("deduplicates source records before publishing object index projections", async () => {
    let sourceReads = 0;
    const records: PlatformObjectRecord[] = [{
      objectTypeId: "Part",
      objectId: "P-1000",
      displayName: "Brake Assembly",
      properties: {
        name: "Brake Assembly",
        state: "Draft"
      },
      links: {
        "part-child": ["P-2000"]
      },
      source: {
        sourceSystem: "test",
        dataSourceId: "test-source",
        recordId: "P-1000",
        providerId: "test-provider"
      },
      updatedAt: "2026-06-13T00:00:00.000Z"
    }, {
      objectTypeId: "Part",
      objectId: "P-1000",
      displayName: "Brake Assembly Revised",
      properties: {
        name: "Brake Assembly Revised",
        state: "Released",
        kernel: objectKernel("P-1000")
      },
      links: {
        "part-child": ["P-2000", "P-3000"]
      },
      source: {
        sourceSystem: "test",
        dataSourceId: "test-source",
        recordId: "P-1000",
        providerId: "test-provider"
      },
      updatedAt: "2026-06-13T00:01:00.000Z"
    }];
    const persistence = createMemoryPlatformPersistence();
    const service = createIndexedObjectService(
      async () => {
        sourceReads += 1;
        return records;
      },
      { namespace: "object-index-dedupe-test" },
      persistence
    );

    await assert.rejects(
      () => service.query({ objectTypeId: "Part", query: "brake", limit: 10 }),
      /requires an authoritative Object Index read/
    );
    await service.rebuildIndex?.();
    const second = await service.query({ objectTypeId: "Part", query: "brake", limit: 10 });
    const snapshotId = second.storage?.readSurface.snapshotId;
    const ledger = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "object-index-dedupe-test"
    });
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "object-index-dedupe-test",
      datasetId: "object-index",
      transactionId: snapshotId,
      limit: 1
    });

    assert.equal(second.total, 1);
    assert.equal(second.storage?.readSurface.source, "object_index_projection");
    assert.equal(second.storage?.activeView?.rowCount, 1);
    assert.equal(activeViews[0]?.payload.rowCount, 1);
    assert.equal(ledger[0]?.payload.rowEventCount, 1);
    assert.equal(sourceReads, 1);
  });

  it("surfaces object index read-plan repair diagnostics when active view is missing", async () => {
    const records: PlatformObjectRecord[] = [
      objectRecord("Part", "P-1000", "Brake Assembly"),
      objectRecord("Part", "P-2000", "Brake Pad")
    ];
    const persistence = createMemoryPlatformPersistence();
    const writer = createIndexedObjectService(
      async () => records,
      { namespace: "object-index-missing-active-view-test" },
      persistence
    );
    await writer.rebuildIndex?.();
    const readWithoutKernelActiveView = createIndexedObjectService(
      async () => records,
      { namespace: "object-index-missing-active-view-test" },
      {
        ...persistence,
        listRecords: async () => []
      }
    );

    const result = await readWithoutKernelActiveView.query({ objectTypeId: "Part", query: "Brake", limit: 10 });

    assert.equal(result.storage?.readSurface.source, "object_index_projection");
    assert.equal(result.storage?.activeView, undefined);
    const missingActiveViewKernelRead = result.storage?.kernelRead;
    assert.ok(missingActiveViewKernelRead);
    assert.equal(missingActiveViewKernelRead.kind, "object_index_dataset_kernel_read_diagnostic");
    assert.equal(missingActiveViewKernelRead.datasetId, "object-index");
    assert.equal(missingActiveViewKernelRead.status, "missing_active_view");
    assert.equal(missingActiveViewKernelRead.recommendedAction, "refresh_materialization");
    assert.equal(missingActiveViewKernelRead.failedProofStep, "active_view");
    assert.equal("proofChain" in missingActiveViewKernelRead, false);
  });

  it("uses the immutable projection head for online reads without replaying row-event proof", async () => {
    const records = [
      objectRecord("Part", "P-1000", "Brake Assembly"),
      objectRecord("Part", "P-2000", "Brake Pad")
    ];
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "object-index-projection-head-read-test" };
    const writer = createIndexedObjectService(async () => records, storage, persistence);
    const rebuild = await writer.rebuildIndex?.();
    assert.ok(rebuild);
    const snapshotId = rebuild.snapshotId;
    assert.ok(snapshotId);
    const primitiveReads: string[] = [];
    const trackedListRecords: typeof persistence.listRecords = async <T>(query: Parameters<typeof persistence.listRecords>[0]) => {
      primitiveReads.push(query.recordType);
      return persistence.listRecords<T>(query);
    };
    const fastPersistence = {
      ...persistence,
      listRecords: trackedListRecords,
      datasetKernelProjectionHeads: {
        listLatestPage: async () => ({ items: [] }),
        getLatest: async () => ({
          dataset: { datasetId: "object-index" },
          datasetTransactionId: snapshotId,
          ledgerTransactionId: `dataset-kernel:object_index:${snapshotId}`,
          transactionSeq: 1,
          provider: "object_index" as const,
          rowEventCount: Object.keys(rebuild.objectTypes).length,
          projectionStatus: "ready" as const,
          createdAt: new Date().toISOString()
        })
      }
    };
    const reader = createIndexedObjectService(async () => records, storage, fastPersistence);

    const result = await reader.query({ objectTypeId: "Part", query: "Brake", limit: 10 });

    assert.equal(result.storage?.kernelRead?.status, "ready");
    assert.equal(result.storage?.kernelRead?.proofSource, "projection_head");
    assert.equal(result.storage?.activeView?.transactionId, snapshotId);
    assert.equal(primitiveReads.includes(PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event), false);
    assert.equal(primitiveReads.filter((type) => type === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view).length, 1);
  });

  it("exposes an explicit object index rebuild for materialization workers", async () => {
    let sourceReads = 0;
    const records: PlatformObjectRecord[] = [
      objectRecord("Part", "P-1000", "Brake Assembly"),
      objectRecord("Part", "P-2000", "Brake Pad")
    ];
    const basePersistence = createMemoryPlatformPersistence();
    const writeBatches: PlatformPersistenceWriteOperation[][] = [];
    const persistence = {
      ...basePersistence,
      writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
        writeBatches.push(operations);
        await basePersistence.writeBatch(operations);
      }
    };
    const service = createIndexedObjectService(
      async () => {
        sourceReads += 1;
        return records;
      },
      { namespace: "object-index-worker-rebuild-test" },
      persistence
    );

    const result = await service.rebuildIndex?.();
    assert.ok(result);
    const writeProjection = result.writeProjection;
    assert.ok(writeProjection);
    const ledger = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "object-index-worker-rebuild-test"
    });
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "object-index-worker-rebuild-test",
      datasetId: "object-index",
      transactionId: result.snapshotId,
      limit: 1
    });

    assert.equal(result.kind, "platform_object_index_rebuild");
    assert.equal(writeBatches.length, 1);
    assert.deepEqual(writeBatches[0]?.map((operation) => operation.kind), [
      "object-index.replace",
      "event.append",
      "transaction.append",
      "record.upsert",
      "record.upsert",
      "record.upsert",
      "record.upsert",
      "record.upsert"
    ]);
    assert.equal(result.totalObjects, 2);
    assert.equal(result.objectTypes.Part, 2);
    assert.equal(typeof result.snapshotId, "string");
    const publishReceipt = result.publishReceipt;
    assert.ok(publishReceipt);
    assert.equal(writeProjection.projectionPlan.status, "ready");
    assert.equal(writeProjection.transactions[0]?.transactionId, result.snapshotId);
    assert.equal(writeProjection.transactions[0]?.operation, "snapshot");
    assert.equal(publishReceipt.kind, "platform_dataset_kernel_projection_publish_receipt");
    assert.equal(publishReceipt.provider, "object_index");
    assert.equal(publishReceipt.transactionId, result.snapshotId);
    assert.equal(publishReceipt.ledgerTransactionId, `dataset-kernel:object_index:${result.snapshotId}`);
    assert.equal(publishReceipt.rowEventCount, 1);
    const receiptActiveView = publishReceipt.activeView;
    assert.ok(receiptActiveView);
    assert.equal(receiptActiveView.transactionId, result.snapshotId);
    assert.equal(writeProjection.activeView.transactionId, result.snapshotId);
    assert.equal(writeProjection.activeView.rowCount, 2);
    assert.match(
      writeProjection.schemaGovernance?.fieldFingerprint ?? "",
      /^object-index-schema-fields:fnv1a128:[0-9a-f]{32}$/
    );
    assert.equal(writeProjection.transactions[0]?.schemaGovernance?.schemaDigest, writeProjection.schemaGovernance?.schemaDigest);
    assert.equal(
      writeProjection.rowEvents[0]?.schemaGovernanceReference?.schemaDigest,
      writeProjection.schemaGovernance?.schemaDigest
    );
    assert.equal(writeProjection.activeView.schemaDigest, writeProjection.schemaGovernance?.schemaDigest);
    assert.deepEqual(result.activeView, activeViews[0]?.payload);
    assert.equal(writeProjection.rowEvents.length, 1);
    assert.deepEqual(writeProjection.rowEvents.map((event) => event.transactionId), [
      result.snapshotId
    ]);
    assert.deepEqual(writeProjection.lineage.downstream.map((ref) => ref.datasetId), ["object-index"]);
    assert.deepEqual(ledger.map((entry) => entry.transactionId), [
      `dataset-kernel:object_index:${result.snapshotId}`
    ]);
    assert.equal(ledger[0]?.payload.provider, "object_index");
    assert.equal(ledger[0]?.payload.rowEventCount, 1);
    assert.equal(sourceReads, 1);
  });

  it("publishes empty object index rebuilds as DatasetKernel active views", async () => {
    let sourceReads = 0;
    const basePersistence = createMemoryPlatformPersistence();
    const writeBatches: PlatformPersistenceWriteOperation[][] = [];
    const persistence = {
      ...basePersistence,
      writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
        writeBatches.push(operations);
        await basePersistence.writeBatch(operations);
      }
    };
    const service = createIndexedObjectService(
      async () => {
        sourceReads += 1;
        return [];
      },
      { namespace: "object-index-empty-rebuild-test" },
      persistence
    );

    const result = await service.rebuildIndex?.();
    assert.ok(result);
    const writeProjection = result.writeProjection;
    assert.ok(writeProjection);
    const ledger = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "object-index-empty-rebuild-test"
    });
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "object-index-empty-rebuild-test",
      datasetId: "object-index",
      transactionId: result.snapshotId,
      limit: 1
    });

    assert.equal(result.kind, "platform_object_index_rebuild");
    assert.equal(writeBatches.length, 1);
    assert.deepEqual(writeBatches[0]?.map((operation) => operation.kind), [
      "object-index.replace",
      "event.append",
      "transaction.append",
      "record.upsert",
      "record.upsert",
      "record.upsert",
      "record.upsert"
    ]);
    assert.equal(result.totalObjects, 0);
    assert.equal(result.totalLinks, 0);
    assert.deepEqual(result.objectTypes, {});
    assert.equal(writeProjection.projectionPlan.status, "ready");
    assert.equal(writeProjection.activeView.rowCount, 0);
    assert.equal(writeProjection.rowEvents.length, 0);
    assert.equal(writeProjection.schemaGovernance?.fieldFingerprint, "object-index:empty");
    const publishReceipt = result.publishReceipt;
    assert.ok(publishReceipt);
    assert.equal(publishReceipt.provider, "object_index");
    assert.equal(publishReceipt.rowEventCount, 0);
    assert.deepEqual(result.activeView, activeViews[0]?.payload);
    assert.deepEqual(ledger.map((entry) => entry.transactionId), [
      `dataset-kernel:object_index:${result.snapshotId}`
    ]);
    assert.equal(sourceReads, 1);
  });

  it("scopes persisted object index projections and DatasetKernel active views by tenant", async () => {
    const namespace = "object-index-tenant-test";
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };
    const persistence = createMemoryPlatformPersistence();
    const serviceA = createIndexedObjectService(
      async () => [objectRecord("Part", "TENANT-A", "Tenant A part")],
      { namespace },
      persistence,
      undefined,
      tenantA
    );
    const serviceB = createIndexedObjectService(
      async () => [objectRecord("Part", "TENANT-B", "Tenant B part")],
      { namespace },
      persistence,
      undefined,
      tenantB
    );

    await serviceA.rebuildIndex?.();
    await serviceB.rebuildIndex?.();
    const queryA = await serviceA.query({ objectTypeId: "Part", query: "Tenant", limit: 10 });
    const queryB = await serviceB.query({ objectTypeId: "Part", query: "Tenant", limit: 10 });
    const ledgerA = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace,
      ...tenantA
    });
    const ledgerB = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace,
      ...tenantB
    });
    const activeViewsA = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace,
      ...tenantA,
      datasetId: "object-index",
      limit: 1
    });
    const activeViewsB = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace,
      ...tenantB,
      datasetId: "object-index",
      limit: 1
    });

    assert.deepEqual(queryA.items.map((record) => record.objectId), ["TENANT-A"]);
    assert.deepEqual(queryB.items.map((record) => record.objectId), ["TENANT-B"]);
    assert.equal(queryA.storage?.activeView?.transactionId, activeViewsA[0]?.payload.transactionId);
    assert.equal(queryB.storage?.activeView?.transactionId, activeViewsB[0]?.payload.transactionId);
    assert.equal(activeViewsA[0]?.organizationId, "org-a");
    assert.equal(activeViewsB[0]?.organizationId, "org-b");
    assert.deepEqual(ledgerA.map((entry) => entry.transactionId), [
      `dataset-kernel:object_index:${activeViewsA[0]?.payload.transactionId}`
    ]);
    assert.deepEqual(ledgerB.map((entry) => entry.transactionId), [
      `dataset-kernel:object_index:${activeViewsB[0]?.payload.transactionId}`
    ]);
  });

  it("returns lower-bound indexed query totals without exact count scans", async () => {
    let sourceReads = 0;
    const records: PlatformObjectRecord[] = Array.from({ length: 150 }, (_, index) => ({
      objectTypeId: "Part",
      objectId: `BULK-${String(index).padStart(3, "0")}`,
      displayName: `Bulk Part ${index}`,
      properties: {
        name: `Bulk Part ${index}`,
        state: index % 2 === 0 ? "Released" : "Draft",
        family: "bulk"
      },
      source: {
        sourceSystem: "test",
        dataSourceId: "test-source",
        recordId: `BULK-${String(index).padStart(3, "0")}`,
        providerId: "test-provider"
      },
      updatedAt: "2026-06-13T00:00:00.000Z"
    }));
    const service = createIndexedObjectService(
      async () => {
        sourceReads += 1;
        return records;
      },
      { namespace: "object-index-total-test" },
      createMemoryPlatformPersistence()
    );

    await service.rebuildIndex?.();
    const indexed = await service.query({ objectTypeId: "Part", query: "bulk", limit: 10 });
    const filtered = await service.query({ objectTypeId: "Part", filters: { state: "Released" }, limit: 10 });
    const objectSet = await service.objectSet({ objectTypeId: "Part", query: "bulk", limit: 10 });
    const completedObjectSet = await service.objectSet({ objectTypeId: "Part", filters: { state: "Released" }, limit: 10 });
    const cursorPage = objectSet.nextObjectIdsCursor
      ? await service.objectSet({ objectTypeId: "Part", query: "bulk", limit: 10, objectIdsLimit: 40, objectIdsCursor: objectSet.nextObjectIdsCursor })
      : null;
    const emptyQuery = await service.query({ objectTypeId: "Part", query: "missing-token", limit: 10 });
    const emptyObjectSet = await service.objectSet({ objectTypeId: "Part", query: "missing-token", limit: 10 });
    const saved = await service.saveObjectSet?.({
      name: "Released bulk parts",
      securityPolicyId: "public",
      query: { objectTypeId: "Part", filters: { state: "Released" }, limit: 10 }
    });
    const emptySaved = await service.saveObjectSet?.({
      name: "Missing bulk parts",
      securityPolicyId: "public",
      query: { objectTypeId: "Part", query: "missing-token", limit: 10 }
    });
    const savedDetail = saved
      ? await service.getSavedObjectSet?.(saved.objectSet.objectSetId)
      : null;

    assert.equal(indexed.total, 11);
    assert.equal(indexed.totalMode, "lower_bound");
    assert.equal(indexed.page.nextCursor !== null, true);
    assert.equal(indexed.items.length, 10);
    assert.equal(filtered.total, 11);
    assert.equal(filtered.totalMode, "lower_bound");
    assert.equal(filtered.page.nextCursor !== null, true);
    assert.equal(filtered.items.length, 10);
    assert.equal(objectSet.total, 101);
    assert.equal(objectSet.objectIds.length, 100);
    assert.equal(objectSet.objectIdsTotal, 101);
    assert.equal(objectSet.objectIdsTotalMode, "lower_bound");
    assert.equal(objectSet.objectIdsHasMore, true);
    assert.equal(typeof objectSet.nextObjectIdsCursor, "string");
    assert.equal(cursorPage?.total, 41);
    assert.equal(cursorPage?.objectIds.length, 40);
    assert.equal(cursorPage?.objectIdsTotal, 41);
    assert.equal(cursorPage?.objectIdsTotalMode, "lower_bound");
    assert.equal(cursorPage?.objectIdsHasMore, true);
    assert.equal(cursorPage?.objectIdsCursor, objectSet.nextObjectIdsCursor);
    assert.equal(typeof cursorPage?.nextObjectIdsCursor, "string");
    assert.equal(cursorPage?.objectIds.some((objectId) => objectSet.objectIds.includes(objectId)), false);
    assert.equal(
      cursorPage?.records.every((record) => cursorPage.objectIds.includes(record.objectId)),
      true
    );
    assert.equal(
      cursorPage?.records.some((record) => objectSet.records.some(
        (firstPageRecord) => firstPageRecord.objectId === record.objectId
      )),
      false
    );
    assert.equal(emptyQuery.total, 0);
    assert.equal(emptyQuery.totalMode, "exact");
    assert.deepEqual(emptyQuery.items, []);
    assert.equal(emptyQuery.storage?.readSurface.source, "object_index_projection");
    assert.equal(emptyObjectSet.total, 0);
    assert.deepEqual(emptyObjectSet.objectIds, []);
    assert.equal(emptyObjectSet.objectIdsTotal, 0);
    assert.equal(emptyObjectSet.objectIdsTotalMode, "exact");
    assert.equal(emptyObjectSet.objectIdsHasMore, false);
    assert.equal(completedObjectSet.total, 75);
    assert.equal(completedObjectSet.objectIdsTotalMode, "exact");
    assert.equal(completedObjectSet.objectIdsHasMore, false);
    assert.equal(saved?.objectSet.total, 75);
    assert.equal(saved?.objectSet.objectIds.length, 75);
    assert.equal(saved?.objectSet.objectIdsTotal, 75);
    assert.equal(saved?.objectSet.objectIdsTotalMode, "exact");
    assert.equal(saved?.objectSet.objectIdsHasMore, false);
    assert.equal(saved?.records.length, 10);
    assert.equal(emptySaved?.objectSet.total, 0);
    assert.deepEqual(emptySaved?.objectSet.objectIds, []);
    assert.equal(emptySaved?.objectSet.objectIdsTotal, 0);
    assert.equal(emptySaved?.records.length, 0);
    assert.equal(savedDetail?.records.length, 75);
    assert.equal(sourceReads, 1);
  });

  it("lists ObjectSet policy registry entries beyond the first persistence page", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "object-set-policy-page-test";
    await persistence.writeBatch([
      ...Array.from({ length: 620 }, (_, index): PlatformPersistenceWriteOperation => ({
        kind: "saved-object-set.upsert",
        namespace,
        objectSet: savedObjectSetRecord(index)
      })),
      ...Array.from({ length: 620 }, (_, index): PlatformPersistenceWriteOperation => ({
        kind: "object-set-policy.upsert",
        namespace,
        policy: {
          policyId: `custom-policy-${index.toString().padStart(4, "0")}`,
          label: `Custom policy ${index}`,
          status: "active",
          modes: ["read"],
          source: "custom",
          updatedAt: new Date(Date.UTC(2026, 5, 13, 1, 0, index)).toISOString()
        }
      }))
    ]);
    const service = createIndexedObjectService(
      async () => [],
      { namespace },
      persistence
    );

    const registry = await service.listObjectSetPolicies?.();

    assert.ok(registry);
    assert.equal(registry.total, 1246);
    assert.equal(registry.policies.some((policy) => policy.policyId === "saved-policy-0000"), true);
    assert.equal(registry.policies.some((policy) => policy.policyId === "saved-policy-0619"), true);
    assert.equal(registry.policies.some((policy) => policy.policyId === "custom-policy-0000"), true);
    assert.equal(registry.policies.some((policy) => policy.policyId === "custom-policy-0619"), true);
  });

  it("audits saved ObjectSet policy grant changes with before and after evidence", async () => {
    const basePersistence = createMemoryPlatformPersistence();
    const writeBatches: PlatformPersistenceWriteOperation[][] = [];
    const persistence = {
      ...basePersistence,
      writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
        writeBatches.push(operations);
        await basePersistence.writeBatch(operations);
      }
    };
    const service = createIndexedObjectService(
      async () => [],
      { namespace: "object-set-policy-audit-test" },
      persistence
    );
    const access: PlatformObjectSetAccessRequest = {
      organizationId: "org-audit",
      spaceId: "space-audit"
    };

    const createdPolicy = await service.saveObjectSetPolicy?.({
      policyId: "risk-review",
      status: "active",
      modes: ["read"],
      groupIds: ["risk-reviewers"],
      expectedUpdatedAt: null,
      actor: "security-admin"
    }, access);
    assert.ok(createdPolicy?.policy.updatedAt);
    await service.saveObjectSetPolicy?.({
      policyId: "risk-review",
      status: "active",
      modes: ["read", "use"],
      groupIds: ["risk-reviewers", "risk-auditors"],
      expectedUpdatedAt: createdPolicy.policy.updatedAt ?? null,
      actor: "security-admin"
    }, access);

    const events = writeBatches.flat().filter((operation) => operation.kind === "event.append");
    assert.equal(events.length, 2);
    assert.equal(typeof events[0]?.event.payload.at, "string");
    assert.deepEqual(events[0]?.event.payload, {
      at: events[0]?.event.payload.at,
      policyId: "risk-review",
      change: "created",
      status: "active",
      modes: ["read"],
      public: false,
      groupIds: ["risk-reviewers"],
      permissions: [],
      updatedBy: "security-admin"
    });
    assert.equal(typeof events[1]?.event.payload.at, "string");
    assert.deepEqual(events[1]?.event.payload, {
      at: events[1]?.event.payload.at,
      policyId: "risk-review",
      change: "updated",
      status: "active",
      modes: ["read", "use"],
      public: false,
      groupIds: ["risk-reviewers", "risk-auditors"],
      permissions: [],
      previous: {
        status: "active",
        modes: ["read"],
        public: false,
        groupIds: ["risk-reviewers"],
        permissions: [],
        updatedBy: "security-admin"
      },
      updatedBy: "security-admin"
    });
  });

  it("rejects stale ObjectSet policy permission replacements", async () => {
    const service = createIndexedObjectService(
      async () => [],
      { namespace: "object-set-policy-concurrency-test" },
      createMemoryPlatformPersistence()
    );
    const access: PlatformObjectSetAccessRequest = {
      organizationId: "org-concurrency",
      spaceId: "space-concurrency"
    };
    const created = await service.saveObjectSetPolicy?.({
      policyId: "concurrent-risk-review",
      modes: ["read"],
      groupIds: ["risk-reviewers"],
      expectedUpdatedAt: null,
      actor: "security-admin"
    }, access);
    assert.ok(created?.policy.updatedAt);

    await assert.rejects(
      () => service.saveObjectSetPolicy!({
        policyId: "concurrent-risk-review",
        modes: ["read", "use"],
        groupIds: ["risk-auditors"],
        expectedUpdatedAt: null,
        actor: "security-admin"
      }, access),
      (error) => error instanceof Error
        && "status" in error
        && error.status === 409
    );

    const updated = await service.saveObjectSetPolicy?.({
      policyId: "concurrent-risk-review",
      modes: ["read", "use"],
      groupIds: ["risk-reviewers", "risk-auditors"],
      expectedUpdatedAt: created.policy.updatedAt ?? null,
      actor: "security-admin"
    }, access);
    assert.ok(updated?.policy.updatedAt);
    assert.notEqual(updated.policy.updatedAt, created.policy.updatedAt);
    await assert.rejects(
      () => service.saveObjectSetPolicy!({
        policyId: "concurrent-risk-review",
        modes: ["read"],
        groupIds: [],
        expectedUpdatedAt: created.policy.updatedAt ?? null,
        actor: "security-admin"
      }, access),
      (error) => error instanceof Error
        && "status" in error
        && error.status === 409
    );
  });

  it("pages saved ObjectSet records from materialized membership cursors", async () => {
    const records: PlatformObjectRecord[] = Array.from({ length: 130 }, (_, index) => ({
      objectTypeId: "Part",
      objectId: `P-${String(index).padStart(4, "0")}`,
      displayName: `Bulk part ${index}`,
      properties: {
        family: "bulk"
      },
      updatedAt: "2026-06-13T00:00:00.000Z"
    }));
    const service = createIndexedObjectService(
      async () => records,
      { namespace: "object-set-member-cursor-test" },
      createMemoryPlatformPersistence()
    );

    await service.rebuildIndex?.();
    const saved = await service.saveObjectSet?.({
      name: "Bulk parts",
      securityPolicyId: "public",
      query: { objectTypeId: "Part", query: "bulk", limit: 10 }
    });
    assert.ok(saved);

    const first = await service.getSavedObjectSet?.(saved.objectSet.objectSetId, undefined, {
      objectIdsLimit: 25
    });
    assert.equal(first?.records.length, 25);
    assert.equal(first?.objectSet.objectIds.length, 25);
    assert.equal(first?.objectSet.objectIdsTotal, 26);
    assert.equal(first?.objectSet.objectIdsTotalMode, "lower_bound");
    assert.equal(first?.objectSet.objectIdsHasMore, true);
    assert.equal(first?.objectSet.objectIdsLimit, 25);
    assert.equal(typeof first?.objectSet.nextObjectIdsCursor, "string");

    const second = await service.getSavedObjectSet?.(saved.objectSet.objectSetId, undefined, {
      objectIdsLimit: 25,
      objectIdsCursor: first?.objectSet.nextObjectIdsCursor
    });
    assert.equal(second?.records.length, 25);
    assert.equal(second?.objectSet.objectIdsCursor, first?.objectSet.nextObjectIdsCursor);
    assert.equal(second?.objectSet.objectIds.some((objectId) => first?.objectSet.objectIds.includes(objectId)), false);
    assert.equal(second?.objectSet.objectIdsTotal, 26);
    assert.equal(second?.objectSet.objectIdsTotalMode, "lower_bound");
  });

  it("hydrates a public saved ObjectSet from its own resource after same-project cross-resource access", async () => {
    const records: PlatformObjectRecord[] = ["east", "west"].map((point) => ({
      objectTypeId: "ReportingPoint",
      objectId: `point-${point}`,
      displayName: `${point} reporting point`,
      properties: { point },
      source: {
        dataSourceId: "dataset:project-one:pipeline-one",
        providerId: "ontology.dataset.ReportingPoint.project-one.pipeline-one"
      },
      updatedAt: "2026-06-13T00:00:00.000Z"
    }));
    const service = createIndexedObjectService(
      async () => records,
      { namespace: "object-set-cross-resource-read-test" },
      createMemoryPlatformPersistence()
    );
    const pipelineAccess = {
      mode: "write" as const,
      principal: { id: "pipeline-owner" },
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline"
    };
    await service.rebuildIndex?.(pipelineAccess);
    const saved = await service.saveObjectSet?.({
      name: "Reporting points",
      securityPolicyId: "public",
      query: { objectTypeId: "ReportingPoint", limit: 100 }
    }, pipelineAccess);
    assert.ok(saved);

    const loaded = await service.getSavedObjectSet?.(saved.objectSet.objectSetId, {
      mode: "read",
      principal: { id: "workshop-user" },
      projectId: "project-one",
      resourceId: "workshop-one",
      resourceType: "runtime-workshop"
    }, { objectIdsLimit: 100 });

    assert.equal(loaded?.access?.ok, true);
    assert.deepEqual(loaded?.records.map((record) => record.objectId).sort(), ["point-east", "point-west"]);
    assert.equal(loaded?.objectSet.objectIdsTotalMode, "exact");
    assert.equal(loaded?.objectSet.objectIdsHasMore, false);
  });

  it("keeps empty indexed reads on the persisted snapshot until an explicit rebuild refreshes it", async () => {
    let sourceReads = 0;
    let records: PlatformObjectRecord[] = [objectRecord("Part", "P-1000", "Brake Assembly")];
    const service = createIndexedObjectService(
      async () => {
        sourceReads += 1;
        return records;
      },
      { namespace: "object-index-refresh-empty-test" },
      createMemoryPlatformPersistence()
    );

    await assert.rejects(
      () => service.query({ objectTypeId: "Part", query: "brake", limit: 10 }),
      /requires an authoritative Object Index read/
    );
    const initialRebuild = await service.rebuildIndex?.();
    records = [
      ...records,
      objectRecord("WindchillDocument", "0000000086", "CREO document", {
        number: "0000000086",
        version: "A.1"
      })
    ];
    const staleEmpty = await service.query({ objectTypeId: "WindchillDocument", query: "0000000086", limit: 10 });
    const staleSaved = await service.saveObjectSet?.({
      name: "Stale Windchill document target",
      securityPolicyId: "public",
      query: { objectTypeId: "WindchillDocument", query: "0000000086", limit: 1 }
    });
    const rebuild = await service.rebuildIndex?.();
    const refreshed = await service.query({ objectTypeId: "WindchillDocument", query: "0000000086", limit: 10 });
    const saved = await service.saveObjectSet?.({
      name: "Saved Windchill document target",
      securityPolicyId: "public",
      query: { objectTypeId: "WindchillDocument", query: "0000000086", limit: 1 }
    });

    assert.equal(initialRebuild?.totalObjects, 1);
    assert.equal(staleEmpty.total, 0);
    assert.deepEqual(staleEmpty.items, []);
    assert.equal(staleSaved?.objectSet.total, 0);
    assert.deepEqual(staleSaved?.objectSet.objectIds, []);
    assert.equal(rebuild?.totalObjects, 2);
    assert.equal(refreshed.total, 1);
    assert.equal(refreshed.items[0]?.objectId, "0000000086");
    assert.equal(saved?.objectSet.total, 1);
    assert.deepEqual(saved?.objectSet.objectIds, ["0000000086"]);
    assert.equal(sourceReads, 2);
  });

  it("applies project scope to indexed object lookup", async () => {
    let sourceReads = 0;
    const records: PlatformObjectRecord[] = [{
      objectTypeId: "Part",
      objectId: "PROJECT-1",
      displayName: "Project Part",
      properties: { name: "Project Part" },
      source: {
        sourceSystem: "test",
        dataSourceId: "dataset:project-a:resource-a",
        recordId: "PROJECT-1",
        providerId: "test-provider"
      },
      updatedAt: "2026-06-13T00:00:00.000Z"
    }];
    const service = createIndexedObjectService(
      async () => {
        sourceReads += 1;
        return records;
      },
      { namespace: "object-index-project-get-test" },
      createMemoryPlatformPersistence()
    );

    await service.rebuildIndex?.();
    const unscoped = await service.get("Part", "PROJECT-1");
    const scoped = await service.get("Part", "PROJECT-1", { projectId: "project-a", resourceId: "resource-a" });

    assert.equal(unscoped, null);
    assert.equal(scoped?.objectId, "PROJECT-1");
    assert.equal(sourceReads, 1);
  });
});

function objectRecord(
  objectTypeId: string,
  objectId: string,
  displayName: string,
  properties: Record<string, unknown> = {}
): PlatformObjectRecord {
  return {
    objectTypeId,
    objectId,
    displayName,
    properties: {
      name: displayName,
      ...properties
    },
    source: {
      sourceSystem: "test",
      dataSourceId: "test-source",
      recordId: objectId,
      providerId: "test-provider"
    },
    updatedAt: "2026-06-13T00:00:00.000Z"
  };
}

function savedObjectSetRecord(index: number): PlatformSavedObjectSetRecord {
  const suffix = index.toString().padStart(4, "0");
  return {
    objectSetId: `saved-object-set-${suffix}`,
    sourceObjectSetId: `object-set-${suffix}`,
    name: `Saved object set ${index}`,
    projectId: "demo-manufacturing-ops",
    resourceId: "object-set-resource",
    resourceType: "object-set",
    query: {
      objectTypeId: "Part"
    },
    objectTypeId: "Part",
    total: 1,
    objectIds: [`P-${suffix}`],
    membershipVersion: `membership-${suffix}`,
    savedAt: new Date(Date.UTC(2026, 5, 13, 0, 0, index)).toISOString(),
    updatedAt: new Date(Date.UTC(2026, 5, 13, 0, 0, index)).toISOString(),
    securityPolicyId: `saved-policy-${suffix}`
  };
}
