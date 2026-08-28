import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionMirroredDatasetRowRecord } from "#shared/data-connection";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import {
  dataConnectionMirroredDatasetOntologyContribution,
  dataConnectionMirroredDatasetProviderRegistry,
  dataConnectionMirroredDatasetRowObjectRecord,
  scanDataConnectionMirroredDatasetObjectRecordPages
} from "./mirror_dataset_object_projection.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";

describe("Data Connection mirrored dataset object projection", () => {
  it("carries dataset kernel active-view and lineage metadata into object records", () => {
    const record = dataConnectionMirroredDatasetRowObjectRecord(mirroredDatasetRow());
    const kernel = record.properties.kernel as {
      contractVersion?: string;
      adapters?: Array<{ provider?: string }>;
      activeView?: {
        dataset?: {
          datasetId?: string;
          projectId?: string;
          resourceId?: string;
          objectTypeId?: string;
        };
        transactionId?: string;
        rowCount?: number;
      };
      lineage?: {
        upstream?: Array<{ provider?: string; sourceId?: string; mirrorId?: string; runId?: string }>;
        downstream?: Array<{ datasetId?: string }>;
        evidence?: string[];
      };
      schemaGovernance?: {
        schemaDigest?: string;
        schemaVersion?: string;
        fieldFingerprint?: string;
        reviewState?: string;
        changeStatus?: string;
        evidence?: string[];
      };
    };

    assert.equal(record.objectTypeId, "SupportRequest");
    assert.equal(record.objectId, "support_requests/SR-100");
    assert.equal(kernel.contractVersion, "2026-06-22");
    assert.equal(kernel.adapters?.[0]?.provider, "data_connection_mirror");
    assert.equal(kernel.activeView?.dataset?.datasetId, "dataset:support-requests");
    assert.equal(kernel.activeView?.dataset?.projectId, "demo-project");
    assert.equal(kernel.activeView?.dataset?.resourceId, "source-resource");
    assert.equal(kernel.activeView?.dataset?.objectTypeId, "SupportRequest");
    assert.equal(kernel.activeView?.transactionId, "mirror-run-demo");
    assert.equal(kernel.activeView?.rowCount, 1);
    assert.deepEqual(kernel.lineage?.upstream?.map((ref) => ref.provider), ["data_connection_mirror"]);
    assert.deepEqual(kernel.lineage?.upstream?.map((ref) => ref.sourceId), ["source-postgres-demo"]);
    assert.deepEqual(kernel.lineage?.downstream?.map((ref) => ref.datasetId), ["dataset:support-requests"]);
    assert.equal(kernel.lineage?.evidence?.length, 1);
    assert.match(kernel.lineage?.evidence?.[0] ?? "", /^data-connection-active-view:fnv1a128:[a-f0-9]{32}$/u);
    assert.equal(kernel.schemaGovernance?.schemaDigest, "sha256:schema");
    assert.equal(kernel.schemaGovernance?.schemaVersion, "v1");
    assert.equal(kernel.schemaGovernance?.fieldFingerprint, "fields-v1");
    assert.equal(kernel.schemaGovernance?.reviewState, "schema_changed_review_recommended");
    assert.equal(kernel.schemaGovernance?.changeStatus, "changed");
    assert.deepEqual(kernel.schemaGovernance?.evidence, ["schema review recommended"]);
  });

  it("keeps mirrored rows in the physical datasource plane instead of the semantic ontology", () => {
    const ontology = dataConnectionMirroredDatasetOntologyContribution();
    const dataSourceKernel = ontology.dataSources[0]?.kernel;

    assert.equal(dataSourceKernel?.contractVersion, "2026-06-22");
    assert.equal(dataSourceKernel?.adapters?.[0]?.provider, "ontology_projection");
    assert.deepEqual(dataSourceKernel?.lineage?.upstream.map((ref) => ref.provider), ["ontology_projection"]);
    assert.deepEqual(dataSourceKernel?.lineage?.downstream.map((ref) => ref.datasetId), [
      "data-connection:mirror"
    ]);
    assert.deepEqual(dataSourceKernel?.lineage?.evidence, [
      "ontology-data-source:data-connection:mirror",
      "data-connection-mirror-active-generation",
      "data-connection-mirror-generation-events"
    ]);
    assert.deepEqual(ontology.objectTypes, []);
    assert.deepEqual(ontology.queryPatterns, []);
  });

  it("publishes providers only for semantic target object types", () => {
    const physicalOnly = dataConnectionMirroredDatasetProviderRegistry();
    const semantic = dataConnectionMirroredDatasetProviderRegistry(["SupportRequest", "SupportRequest", "  "]);

    assert.deepEqual(physicalOnly.providers, []);
    assert.deepEqual(semantic.providers.map((provider) => ({
      id: provider.id,
      objectTypeId: provider.objectTypeId,
      dataSourceId: provider.dataSourceId
    })), [{
      id: "data-connection.mirror.SupportRequest",
      objectTypeId: "SupportRequest",
      dataSourceId: "data-connection:mirror:SupportRequest"
    }]);
  });

  it("projects source fields into canonical Ontology properties and carries published spatial bindings", () => {
    const objectType = spatialSchoolObjectType();
    const record = dataConnectionMirroredDatasetRowObjectRecord({
      ...mirroredDatasetRow(),
      projectId: "demo-project",
      targetObjectTypeId: objectType.id,
      payload: {
        "SCHOOL NAME": "Harbour School",
        LONGITUDE: "114.173225",
        LATITUDE: "22.314650",
        ACTIVE: "yes"
      }
    }, objectType);

    assert.equal(record.displayName, "Harbour School");
    assert.equal(record.properties.schoolName, "Harbour School");
    assert.equal(record.properties.longitude, 114.173225);
    assert.equal(record.properties.latitude, 22.31465);
    assert.equal(record.properties.activeSchool, true);
    assert.deepEqual(record.spatial, objectType.spatial);

    const registry = dataConnectionMirroredDatasetProviderRegistry([objectType]);
    assert.deepEqual(registry.providers[0]?.spatial, objectType.spatial);
  });

  it("uses the scoped published Ontology while scanning mirrored rows", async () => {
    const persistence = createMemoryPlatformPersistence().dataConnectionMirrorDataset;
    assert.ok(persistence);
    const row = {
      ...mirroredDatasetRow(),
      targetObjectTypeId: "HongKongSchool",
      payload: {
        "SCHOOL NAME": "Harbour School",
        LONGITUDE: "114.173225",
        LATITUDE: "22.314650",
        ACTIVE: "yes"
      }
    };
    persistence.listRowsPage = async () => ({ rows: [row], limit: 1000 });

    const scan = scanDataConnectionMirroredDatasetObjectRecordPages(
      persistence,
      "runtime-one",
      { ontology: { objectTypes: [spatialSchoolObjectType()] } }
    );
    const records = (await scan.next()).value ?? [];

    assert.equal(records[0]?.properties.longitude, 114.173225);
    assert.equal(records[0]?.properties.latitude, 22.31465);
    assert.equal(records[0]?.spatial?.pointBindings[0]?.bindingId, "school-position");
  });

  it("projects governed source-grid coordinates before exposing a spatial object", () => {
    const objectType = projectedSchoolAccommodationObjectType();
    const record = dataConnectionMirroredDatasetRowObjectRecord({
      ...mirroredDatasetRow(),
      targetObjectTypeId: objectType.id,
      payload: { EASTING: "835892", NORTHING: "819518" }
    }, objectType);

    assert.ok(Math.abs(Number(record.properties.longitude) - 114.17322503824217) < 1e-9);
    assert.ok(Math.abs(Number(record.properties.latitude) - 22.31464996348084) < 1e-9);
    assert.equal(record.spatial?.pointBindings[0]?.bindingId, "accommodation-position");
  });

  it("rejects physical mirror rows without semantic promotion metadata", () => {
    const { targetObjectTypeId: _targetObjectTypeId, ...physicalRow } = mirroredDatasetRow();

    assert.throws(
      () => dataConnectionMirroredDatasetRowObjectRecord(physicalRow),
      /require targetObjectTypeId before entering the semantic object plane/
    );
  });

  it("fails closed when the object materialization cursor does not advance", async () => {
    const persistence = createMemoryPlatformPersistence().dataConnectionMirrorDataset;
    assert.ok(persistence);
    const repeatedCursor = {
      updatedAt: "2026-07-22T00:00:00.000Z",
      rowId: "row-stalled"
    };
    persistence.listRowsPage = async () => ({
      rows: [],
      limit: 1000,
      nextCursor: repeatedCursor
    });

    await assert.rejects(async () => {
      for await (const _page of scanDataConnectionMirroredDatasetObjectRecordPages(persistence, "runtime-one")) {
        // Drain the bounded iterator to exercise cursor progress validation.
      }
    }, /mirrored dataset object pagination cursor did not advance/);
  });
});

function mirroredDatasetRow(): DataConnectionMirroredDatasetRowRecord {
  return {
    rowId: "row-sr-100",
    mirrorId: "source-mirror-demo",
    projectId: "demo-project",
    resourceId: "source-resource",
    resourceType: "data-connection-source",
    sourceId: "source-postgres-demo",
    sourceInstanceId: "source-postgres-demo:instance",
    sourcePrimaryKey: "support_requests/SR-100",
    targetDatasetId: "dataset:support-requests",
    targetObjectTypeId: "SupportRequest",
    schemaVersion: "v1",
    schemaDigest: "sha256:schema",
    contentDigest: "sha256:row",
    payload: { requestId: "SR-100", title: "Pump vibration" },
    searchText: "SR-100 Pump vibration",
    latestEventId: "event-demo",
    lastRunId: "mirror-run-demo",
    active: true,
    firstSeenAt: "2026-06-21T00:00:00.000Z",
    updatedAt: "2026-06-21T00:02:00.000Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      registryVersion: "test",
      sourceSystem: "postgres",
      schemaGovernance: {
        schemaDigest: "sha256:schema",
        fieldFingerprint: "fields-v1",
        artifacts: [],
        publication: {
          mode: "auto_published_projection",
          reviewState: "schema_changed_review_recommended",
          reason: "Changed schema should be reviewed before promotion."
        },
        change: {
          status: "changed",
          changedAt: "2026-06-21T00:02:00.000Z",
          addedFields: ["priority"],
          removedFields: [],
          changedFields: ["title"]
        },
        evidence: ["schema review recommended"]
      }
    }
  };
}

function spatialSchoolObjectType(): OntologyObjectTypeDefinition {
  return {
    id: "HongKongSchool",
    projectId: "demo-project",
    label: { default: "Hong Kong School" },
    pluralName: { default: "Hong Kong Schools" },
    description: { default: "Published school object." },
    category: "entity",
    primaryKey: "schoolName",
    displayField: "schoolName",
    dataSources: ["data-connection:mirror"],
    properties: [
      { id: "schoolName", label: { default: "School name" }, type: "string", sourceField: "SCHOOL NAME" },
      { id: "longitude", label: { default: "Longitude" }, type: "double", sourceField: "LONGITUDE", renderHints: ["searchable"] },
      { id: "latitude", label: { default: "Latitude" }, type: "double", sourceField: "LATITUDE", renderHints: ["searchable"] },
      { id: "activeSchool", label: { default: "Active" }, type: "boolean", sourceField: "ACTIVE" }
    ],
    spatial: {
      pointBindings: [{
        bindingId: "school-position",
        longitudePropertyId: "longitude",
        latitudePropertyId: "latitude",
        spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
      }]
    },
    tools: []
  };
}

function projectedSchoolAccommodationObjectType(): OntologyObjectTypeDefinition {
  return {
    id: "HongKongRegisteredSchoolAccommodation",
    projectId: "demo-project",
    label: { default: "Hong Kong registered school accommodation" },
    pluralName: { default: "Hong Kong registered school accommodations" },
    description: { default: "Published accommodation object." },
    category: "entity",
    primaryKey: "easting",
    displayField: "easting",
    dataSources: ["data-connection:mirror"],
    properties: [
      { id: "easting", label: { default: "Easting" }, type: "double", sourceField: "EASTING" },
      { id: "northing", label: { default: "Northing" }, type: "double", sourceField: "NORTHING" },
      { id: "longitude", label: { default: "Longitude" }, type: "double" },
      { id: "latitude", label: { default: "Latitude" }, type: "double" }
    ],
    coordinateTransforms: [{
      id: "hk1980-grid-to-wgs84",
      kind: "projected_point",
      source: {
        srid: 2326,
        proj4Definition: "+proj=tmerc +lat_0=22.31213333333334 +lon_0=114.1785555555556 +k=1 +x_0=836694.05 +y_0=819069.8 +ellps=intl +towgs84=-162.619,-276.959,-161.764,0.067753,-2.243649,-1.158827,-1.094246 +units=m +no_defs",
        eastingPropertyId: "easting",
        northingPropertyId: "northing",
        axisOrder: "easting_northing"
      },
      target: {
        srid: 4326,
        longitudePropertyId: "longitude",
        latitudePropertyId: "latitude",
        axisOrder: "longitude_latitude"
      }
    }],
    spatial: {
      pointBindings: [{
        bindingId: "accommodation-position",
        longitudePropertyId: "longitude",
        latitudePropertyId: "latitude",
        spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
      }]
    },
    tools: []
  };
}
