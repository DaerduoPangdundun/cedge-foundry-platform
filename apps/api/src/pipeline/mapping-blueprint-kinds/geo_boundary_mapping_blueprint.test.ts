import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import {
  createGeoBoundaryMappingBlueprintKindHandler
} from "./geo_boundary_mapping_blueprint.js";

const handler = createGeoBoundaryMappingBlueprintKindHandler({
  materializationError(message: string, status = 422) {
    return Object.assign(new Error(message), { status });
  },
  record(value: unknown, label: string) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object`);
    return value as Record<string, unknown>;
  },
  array(value: unknown, label: string) {
    if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
    return value;
  },
  string(value: unknown, label: string) {
    if (typeof value !== "string" || !value.trim()) throw new Error(`${label} must be a string`);
    return value.trim();
  },
  finiteNumber(value: unknown, label: string) {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} must be finite`);
    return value;
  },
  safeId(value: string) {
    return value.replace(/[^A-Za-z0-9_.:-]/g, "-");
  }
});

const workspace = {
  projectBinding: {
    projectId: "project-map",
    resourceId: "pipeline-boundaries",
    resourceType: "data-pipeline"
  }
} as PipelineWorkspaceState;

function blueprint(maxGeometryPositions = 100) {
  return {
    schemaVersion: 1,
    mappingKind: "geo_boundary",
    projectId: "project-map",
    pipelineId: "pipeline-boundaries",
    dataClass: "public",
    freshnessPolicy: {
      maxSourceAgeMinutes: 10_080,
      timestampField: "sourceUpdatedAt",
      onStale: "block_production_publish"
    },
    inputs: [{
      sourceId: "source-boundaries",
      fieldMappings: {
        sourceType: "osm_type",
        sourceId: "osm_id",
        name: "display_name",
        category: "category",
        boundaryType: "type",
        boundingBox: "boundingbox",
        geometry: "geojson"
      }
    }],
    outputs: [{
      sourceId: "source-boundaries",
      outputName: "governed_regions",
      objectTypeId: "GovernedRegion",
      objectTypeName: "Governed region",
      objectTypePluralName: "Governed regions",
      primaryKeyColumnKey: "regionId",
      deploymentStatus: "prepared_not_deployed",
      operationalContract: {
        sourceAttribution: "OpenStreetMap contributors",
        requiredSourceMarkings: ["public", "openstreetmap"],
        maxGeometryPositions
      }
    }]
  };
}

function context(geometry: unknown) {
  const payload = {
    osm_type: "relation",
    osm_id: 536780,
    display_name: "Singapore",
    category: "boundary",
    type: "administrative",
    boundingbox: ["1.1496", "1.4784", "103.594", "104.094"],
    geojson: geometry
  };
  const fields = Object.keys(payload).map((name) => ({
    name,
    type: name === "geojson" || name === "boundingbox" ? "JSON" : "STRING",
    origin: "connector_snapshot",
    linked: 0
  }));
  return {
    preview: {
      ok: true as const,
      kind: "data_connection_source_preview" as const,
      generatedAt: "2026-07-27T00:00:00.000Z",
      sourceId: "source-boundaries",
      sourceName: "Nominatim boundaries",
      sampledAt: "2026-07-27T00:00:00.000Z",
      fields,
      rows: [fields.map((field) => {
        const value = payload[field.name as keyof typeof payload];
        return typeof value === "string" ? value : JSON.stringify(value);
      })],
      rowCount: 1,
      masked: false,
      provenance: {
        provider: "connector_snapshot" as const,
        actionable: true,
        actionability: "actionable_snapshot" as const,
        snapshotId: "snapshot-boundaries",
        syncIds: ["sync-boundaries"],
        ontologyDataSources: [],
        security: { markings: ["public", "openstreetmap"] }
      }
    },
    syncId: "sync-boundaries",
    workspace,
    maxAgeMinutes: 10_080,
    now: "2026-07-27T00:00:00.000Z",
    materialization: {
      preview: undefined as never,
      snapshotIds: ["snapshot-boundaries"],
      activeViewTransactionIds: ["run-boundaries"]
    }
  };
}

describe("geo boundary mapping blueprint", () => {
  it("materializes validated WGS84 polygon geometry and system-derived area", () => {
    const contract = handler.parse(
      blueprint(),
      {
        id: "boundary-blueprint",
        name: "Boundaries",
        importedAt: "2026-07-27T00:00:00.000Z",
        sourceJson: "{}",
        inputSourceIds: ["source-boundaries"],
        outputNames: ["governed_regions"],
        targetObjectTypeId: "GovernedRegion",
        maxObservationAgeMinutes: 10_080,
        status: "prepared"
      },
      workspace
    );
    const output = handler.materialize(contract.inputs[0]!, context({
      type: "Polygon",
      coordinates: [[[103, 1], [104, 1], [104, 2], [103, 2], [103, 1]]]
    }))[0]!;
    const columns = new Map(output.preview.columns.map((column, index) => [column.key, index]));
    assert.equal(output.preview.rows[0]![columns.get("regionId")!], "relation:536780");
    assert.equal(output.preview.rows[0]![columns.get("geometryType")!], "Polygon");
    assert.equal(output.preview.rows[0]![columns.get("geometryPositionCount")!], "5");
    assert.ok(Number(output.preview.rows[0]![columns.get("areaSquareKm")!]) > 12_000);
    assert.deepEqual(output.materializationProvenance?.activeViewTransactionIds, ["run-boundaries"]);
  });

  it("fails closed for non-polygon and oversized boundary geometry", () => {
    const contract = handler.parse(
      blueprint(4),
      {
        id: "boundary-blueprint",
        name: "Boundaries",
        importedAt: "2026-07-27T00:00:00.000Z",
        sourceJson: "{}",
        inputSourceIds: ["source-boundaries"],
        outputNames: ["governed_regions"],
        targetObjectTypeId: "GovernedRegion",
        maxObservationAgeMinutes: 10_080,
        status: "prepared"
      },
      workspace
    );
    assert.throws(() => handler.materialize(contract.inputs[0]!, context({
      type: "Point",
      coordinates: [103.8, 1.3]
    })), /Polygon or MultiPolygon/);
    assert.throws(() => handler.materialize(contract.inputs[0]!, context({
      type: "Polygon",
      coordinates: [[[103, 1], [104, 1], [104, 2], [103, 2], [103, 1]]]
    })), /exceeds 4 geometry positions/);
  });
});
