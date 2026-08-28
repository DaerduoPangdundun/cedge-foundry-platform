import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import { createCadDrawingEvidenceMappingBlueprintKindHandler } from "./cad_drawing_evidence_mapping_blueprint.js";

const handler = createCadDrawingEvidenceMappingBlueprintKindHandler({
  materializationError(message: string, status = 422) { return Object.assign(new Error(message), { status }); },
  record(value: unknown, label: string) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object`);
    return value as Record<string, unknown>;
  },
  array(value: unknown, label: string) {
    if (!Array.isArray(value) || !value.length) throw new Error(`${label} must be a non-empty array`);
    return value;
  },
  string(value: unknown, label: string) {
    if (typeof value !== "string" || !value.trim()) throw new Error(`${label} must be a string`);
    return value.trim();
  }
});

const workspace = {
  projectBinding: { projectId: "project-cost", resourceId: "pipeline-cad-evidence", resourceType: "data-pipeline" }
} as PipelineWorkspaceState;

function blueprint() {
  return {
    schemaVersion: 1,
    mappingKind: "cad_drawing_evidence",
    projectId: "project-cost",
    pipelineId: "pipeline-cad-evidence",
    dataClass: "engineering",
    freshnessPolicy: {
      maxSourceAgeMinutes: 43_200,
      timestampField: "sourceUpdatedAt",
      onStale: "block_production_publish"
    },
    inputs: [{ sourceId: "source-cad", syncId: "sync-summary", targetObjectTypeId: "CadTakeoffSummary" }],
    outputs: [{
      sourceId: "source-cad",
      outputName: "cad_drawing_evidence",
      objectTypeId: "CadDrawingEvidence",
      objectTypeName: "CAD drawing evidence",
      objectTypePluralName: "CAD drawing evidence",
      primaryKeyColumnKey: "evidenceId",
      deploymentStatus: "prepared_not_deployed"
    }]
  };
}

function draft() {
  return {
    id: "cad-evidence-blueprint",
    name: "CAD drawing evidence",
    importedAt: "2026-08-12T00:00:00.000Z",
    sourceJson: "{}",
    inputSourceIds: ["source-cad"],
    outputNames: ["cad_drawing_evidence"],
    targetObjectTypeId: "CadDrawingEvidence",
    maxObservationAgeMinutes: 43_200,
    status: "prepared" as const
  };
}

function context() {
  const fieldNames = [
    "summaryId", "drawingId", "drawingSourceSha256", "layer", "entityType", "metricKind",
    "sourceUnitCode", "normalizedUnit", "itemCount", "sourceValue", "normalizedValue",
    "evidenceCount", "evidenceEntityIdsJson", "evidenceTruncated", "calculation"
  ];
  const fields = fieldNames.map((name) => ({ name, type: "CHAR", origin: "connector_snapshot", linked: 0 }));
  const rows = [[
    "cad-summary:one", "drawing-1", "a".repeat(64), "喷淋管", "LINE", "length",
    "4", "m", "8", "25000", "25", "8", "[\"entity-1\"]", "false", "sum(entity.length)"
  ], [
    "cad-summary:two", "drawing-1", "a".repeat(64), "喷头", "INSERT", "count",
    "4", "count", "12", "12", "12", "12", "[\"entity-2\"]", "false", "count(entity)"
  ]];
  const preview = {
    ok: true as const,
    kind: "data_connection_source_preview" as const,
    generatedAt: "2026-08-12T00:00:00.000Z",
    sourceId: "source-cad",
    sourceName: "CAD takeoff summary",
    sampledAt: "2026-08-12T00:00:00.000Z",
    fields,
    rows,
    rowCount: rows.length,
    masked: false,
    provenance: {
      provider: "connector_snapshot" as const,
      actionable: true,
      actionability: "actionable_snapshot" as const,
      snapshotId: "snapshot-summary",
      syncIds: ["sync-summary"],
      ontologyDataSources: [],
      security: { markings: ["engineering", "cad"] }
    }
  };
  return {
    preview,
    syncId: "sync-summary",
    workspace,
    maxAgeMinutes: 43_200,
    now: "2026-08-12T00:00:00.000Z",
    materialization: {
      preview,
      snapshotIds: ["snapshot-summary"],
      activeViewTransactionIds: ["run-summary"]
    }
  };
}

describe("CAD drawing evidence mapping blueprint", () => {
  it("projects connector evidence without introducing takeoff or BOQ decisions", () => {
    const contract = handler.parse(blueprint(), draft(), workspace);
    const output = handler.materialize(contract.inputs[0]!, context())[0]!;
    const columns = new Map(output.preview.columns.map((column, index) => [column.key, index]));
    assert.equal(output.preview.rowCount, 2);
    const byLayer = new Map(output.preview.rows.map((row) => [JSON.parse(row[columns.get("layersJson")!]!)[0], row]));
    assert.equal(byLayer.get("喷淋管")?.[columns.get("aggregateCount")!], "1");
    assert.deepEqual(JSON.parse(byLayer.get("喷淋管")?.[columns.get("metricKindsJson")!] ?? "[]"), ["length"]);
    assert.equal(JSON.parse(byLayer.get("喷头")?.[columns.get("evidenceRowsJson")!] ?? "[]").length, 1);
    assert.equal(output.preview.rows.every((row) => row[columns.get("interpretationStatus")!] === "evidence_only_review_required"), true);
    assert.equal(columns.has("quantity"), false);
    assert.equal(columns.has("boqMappingStatus"), false);
    assert.deepEqual(output.materializationProvenance?.activeViewTransactionIds, ["run-summary"]);
  });

  it("fails closed when the governed mirror is incomplete", () => {
    const contract = handler.parse(blueprint(), draft(), workspace);
    const incomplete = context();
    incomplete.preview.rowCount = 3;
    assert.throws(() => handler.materialize(contract.inputs[0]!, incomplete), /complete non-empty/);
  });
});
