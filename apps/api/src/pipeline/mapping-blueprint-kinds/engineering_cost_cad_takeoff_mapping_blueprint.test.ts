import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import { createEngineeringCostCadTakeoffMappingBlueprintKindHandler } from "./engineering_cost_cad_takeoff_mapping_blueprint.js";

const handler = createEngineeringCostCadTakeoffMappingBlueprintKindHandler({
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
  },
  finiteNumber(value: unknown, label: string) {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} must be finite`);
    return value;
  },
  safeId(value: string) { return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
});

const workspace = {
  projectBinding: { projectId: "project-cost", resourceId: "pipeline-fire", resourceType: "data-pipeline" }
} as PipelineWorkspaceState;

function blueprint(layerPattern = "^AI_独立灭火器_计入$") {
  return {
    schemaVersion: 1,
    mappingKind: "engineering_cost_cad_takeoff",
    projectId: "project-cost",
    pipelineId: "pipeline-fire",
    dataClass: "engineering",
    freshnessPolicy: {
      maxSourceAgeMinutes: 43_200,
      timestampField: "sourceUpdatedAt",
      onStale: "block_production_publish"
    },
    inputs: [{
      sourceId: "source-cad",
      syncId: "sync-cad-takeoff-summary",
      targetObjectTypeId: "CadTakeoffSummary",
      rules: [{
        ruleId: "W17-independent-extinguisher",
        layerPattern,
        entityType: "CIRCLE",
        metricKind: "count",
        specialty: "fire_protection",
        componentCategory: "portable_fire_extinguisher",
        componentName: "Independent portable fire extinguisher",
        decision: "include",
        unitsPerPosition: 2,
        outputUnit: "具",
        ruleReference: "W17",
        ruleDescription: "Independent marker positions are counted at two extinguishers per position.",
        confidence: 0.95,
        reviewRequired: true
      }, {
        ruleId: "W17-cabinet-contained-extinguisher",
        layerPattern: "^AI_箱自带_不计$",
        entityType: "CIRCLE",
        metricKind: "count",
        specialty: "fire_protection",
        componentCategory: "portable_fire_extinguisher",
        componentName: "Hydrant cabinet contained extinguisher",
        decision: "exclude",
        unitsPerPosition: 2,
        outputUnit: "具",
        ruleReference: "W17",
        ruleDescription: "Extinguishers supplied with hydrant cabinets are excluded from the independent takeoff.",
        confidence: 0.95,
        reviewRequired: true
      }]
    }],
    outputs: [{
      sourceId: "source-cad",
      outputName: "engineering_quantity_candidates",
      objectTypeId: "EngineeringQuantityCandidate",
      objectTypeName: "Engineering quantity candidate",
      objectTypePluralName: "Engineering quantity candidates",
      primaryKeyColumnKey: "candidateId",
      deploymentStatus: "prepared_not_deployed"
    }]
  };
}

function draft() {
  return {
    id: "cost-blueprint",
    name: "Fire extinguisher takeoff",
    importedAt: "2026-08-12T00:00:00.000Z",
    sourceJson: "{}",
    inputSourceIds: ["source-cad"],
    outputNames: ["engineering_quantity_candidates"],
    targetObjectTypeId: "EngineeringQuantityCandidate",
    maxObservationAgeMinutes: 43_200,
    status: "prepared" as const
  };
}

function context() {
  const fields = [
    "summaryId", "drawingId", "drawingSourceSha256", "layer", "entityType", "metricKind",
    "itemCount", "evidenceCount", "evidenceEntityIdsJson", "normalizedValue", "normalizedUnit"
  ].map((name) => ({ name, type: name.endsWith("Count") || name === "normalizedValue" ? "DOUBLE" : "CHAR", origin: "connector_snapshot", linked: 0 }));
  const payloads = [
    ["summary-independent", "drawing-1", "a".repeat(64), "AI_独立灭火器_计入", "CIRCLE", "count", "39", "39", "[\"entity-1\"]", "", ""],
    ["summary-cabinet", "drawing-1", "a".repeat(64), "AI_箱自带_不计", "CIRCLE", "count", "30", "30", "[\"entity-2\"]", "", ""],
    ["summary-unclassified", "drawing-1", "a".repeat(64), "UNCLASSIFIED", "SOLID", "count", "1", "1", "[\"entity-3\"]", "", ""],
    ["summary-wall-length", "drawing-1", "a".repeat(64), "AI_内墙线", "LINE", "length", "6", "6", "[\"entity-9\"]", "25.5", "m"],
    ["summary-room-area", "drawing-1", "a".repeat(64), "AI_房间面", "HATCH", "area", "2", "2", "[\"entity-11\"]", "48.25", "m2"]
  ];
  const preview = {
    ok: true as const,
    kind: "data_connection_source_preview" as const,
    generatedAt: "2026-08-12T00:00:00.000Z",
    sourceId: "source-cad",
    sourceName: "CAD takeoff summary",
    sampledAt: "2026-08-12T00:00:00.000Z",
    fields,
    rows: payloads,
    rowCount: payloads.length,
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

describe("engineering cost CAD takeoff mapping blueprint", () => {
  it("keeps CAD mechanics in the connector and applies only governed project takeoff rules", () => {
    const contract = handler.parse(blueprint(), draft(), workspace);
    assert.equal(contract.inputs[0]?.syncId, "sync-cad-takeoff-summary");
    assert.equal(contract.inputs[0]?.targetObjectTypeId, "CadTakeoffSummary");
    const output = handler.materialize(contract.inputs[0]!, context())[0]!;
    const columns = new Map(output.preview.columns.map((column, index) => [column.key, index]));
    const byLayer = new Map(output.preview.rows.map((row) => [row[columns.get("sourceLayer")!], row]));
    assert.equal(byLayer.get("AI_独立灭火器_计入")?.[columns.get("positionCount")!], "39");
    assert.equal(byLayer.get("AI_独立灭火器_计入")?.[columns.get("quantity")!], "78");
    assert.equal(byLayer.get("AI_箱自带_不计")?.[columns.get("decision")!], "exclude");
    assert.equal(byLayer.get("AI_箱自带_不计")?.[columns.get("quantity")!], "0");
    assert.equal(byLayer.get("UNCLASSIFIED")?.[columns.get("decision")!], "review");
    assert.equal(byLayer.get("UNCLASSIFIED")?.[columns.get("reviewStatus")!], "review_required");
    assert.equal(byLayer.has("AI_内墙线"), false);
    assert.equal(byLayer.has("AI_房间面"), false);
    assert.equal(output.preview.rows.every((row) => row[columns.get("boqMappingStatus")!] === "candidate_required"), true);
    assert.deepEqual(output.materializationProvenance?.activeViewTransactionIds, ["run-summary"]);
  });

  it("rejects unbounded layer classifiers before materialization", () => {
    assert.throws(() => handler.parse(blueprint("AI_.*"), draft(), workspace), /bounded anchored regexes/);
  });

  it("supports scale-calibrated length and area primitives when rules declare them", () => {
    const contractBlueprint = blueprint();
    contractBlueprint.inputs[0]!.rules.push({
      ruleId: "W-interior-wall-length",
      layerPattern: "^AI_内墙线$",
      entityType: "LINE",
      metricKind: "length",
      specialty: "architecture",
      componentCategory: "wall",
      componentName: "Interior wall centerline",
      decision: "include",
      unitsPerPosition: 1,
      outputUnit: "m",
      ruleReference: "GB50500-A.1",
      ruleDescription: "Interior wall centerline lengths are measured as connector-calibrated meters.",
      confidence: 0.9,
      reviewRequired: true
    }, {
      ruleId: "W-room-floor-area",
      layerPattern: "^AI_房间面$",
      entityType: "HATCH",
      metricKind: "area",
      specialty: "architecture",
      componentCategory: "floor_finish",
      componentName: "Room floor finish",
      decision: "include",
      unitsPerPosition: 1,
      outputUnit: "m2",
      ruleReference: "GB50500-A.2",
      ruleDescription: "Room floor finishes are measured as connector-calibrated square meters.",
      confidence: 0.9,
      reviewRequired: true
    });
    const contract = handler.parse(contractBlueprint, draft(), workspace);
    const output = handler.materialize(contract.inputs[0]!, context())[0]!;
    const columns = new Map(output.preview.columns.map((column, index) => [column.key, index]));
    const byLayer = new Map(output.preview.rows.map((row) => [row[columns.get("sourceLayer")!], row]));
    const wall = byLayer.get("AI_内墙线");
    const room = byLayer.get("AI_房间面");
    assert.equal(wall?.[columns.get("metricKind")!], "length");
    assert.equal(wall?.[columns.get("measurementValue")!], "25.5");
    assert.equal(wall?.[columns.get("quantity")!], "25.5");
    assert.equal(wall?.[columns.get("unit")!], "m");
    assert.equal(room?.[columns.get("metricKind")!], "area");
    assert.equal(room?.[columns.get("quantity")!], "48.25");
    assert.equal(room?.[columns.get("unit")!], "m2");
    assert.equal(new Set(output.preview.rows.map((row) => row[0])).size, output.preview.rows.length);
  });

  it("rejects unsupported metric primitives before materialization", () => {
    const contractBlueprint = blueprint();
    contractBlueprint.inputs[0]!.rules[0]!.metricKind = "volume";
    assert.throws(() => handler.parse(contractBlueprint, draft(), workspace), /accept count, length, and area/);
  });

  it("refuses length or area rows that lack a scale-calibrated measurement", () => {
    const contractBlueprint = blueprint();
    contractBlueprint.inputs[0]!.rules.push({
      ruleId: "W-interior-wall-length",
      layerPattern: "^AI_内墙线$",
      entityType: "LINE",
      metricKind: "length",
      specialty: "architecture",
      componentCategory: "wall",
      componentName: "Interior wall centerline",
      decision: "include",
      unitsPerPosition: 1,
      outputUnit: "m",
      ruleReference: "GB50500-A.1",
      ruleDescription: "Interior wall centerline lengths are measured as connector-calibrated meters.",
      confidence: 0.9,
      reviewRequired: true
    });
    const contract = handler.parse(contractBlueprint, draft(), workspace);
    const broken = context();
    const wallIndex = broken.preview.fields.findIndex((field) => field.name === "normalizedValue");
    const unitIndex = broken.preview.fields.findIndex((field) => field.name === "normalizedUnit");
    for (const row of broken.preview.rows) {
      if (row[broken.preview.fields.findIndex((field) => field.name === "layer")] === "AI_内墙线") {
        row[wallIndex] = "";
        row[unitIndex] = "";
      }
    }
    assert.throws(() => handler.materialize(contract.inputs[0]!, broken)[0], /scale-calibrated length measurement/);
  });
});
