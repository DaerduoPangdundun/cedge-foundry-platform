import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createOceansXVesselSnapshotMappingBlueprintKindHandler } from "./oceansx_vessel_snapshot_mapping_blueprint.js";

const BLUEPRINT_PATHS = [
  "./test-fixtures/sg-oceansx-vessel-position-observation-mapping-blueprint.json",
  "./test-fixtures/sg-oceansx-vessel-movement-event-mapping-blueprint.json",
  "./test-fixtures/sg-oceansx-vessel-particulars-1-1-mapping-blueprint.json",
  "./test-fixtures/sg-oceansx-vessel-types-mapping-blueprint.json"
];

function materializationError(message: string, status = 422): Error & { status?: number } {
  return Object.assign(new Error(message), { status });
}
function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw materializationError(`${label} must be an object`);
  return value as Record<string, unknown>;
}
function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || !value.length) throw materializationError(`${label} must be a non-empty array`);
  return value;
}
function string(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw materializationError(`${label} must be a non-empty string`);
  return value.trim();
}
function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw materializationError(`${label} must be finite`);
  return value;
}

const handler = createOceansXVesselSnapshotMappingBlueprintKindHandler({
  materializationError,
  record,
  array,
  string,
  finiteNumber,
  safeId: (value) => value.toLowerCase().replace(/[^a-z0-9]+/gu, "-")
});

const payloads = [
  [{
    dimA: "8",
    dimB: "20",
    speed: "0.0801468",
    course: "284.036",
    heading: "0",
    latitude: "0.022903565489",
    longitude: "1.81494309882",
    timeStamp: "2026-07-23 18:14:37",
    latitudeDegrees: "1.31227763832",
    longitudeDegrees: "103.988579619",
    vesselParticulars: JSON.stringify({
      vesselName: "JET FLYTE I",
      callSign: "9V5460",
      imoNumber: "9149603",
      flag: "SG",
      vesselType: "FB",
      mmsiNumber: "564297000",
      grossTonnage: 21353
    })
  }],
  [{
    locationTo: "PWBGB",
    locationFrom: "SEAE",
    movementType: "A",
    movementDraft: "149",
    movementHeight: "55",
    movementStatus: "C",
    vesselParticulars: JSON.stringify({
      vesselName: "MSC NICOLE X",
      callSign: "5LJV9",
      imoNumber: "9214898",
      flag: "LR"
    }),
    movementEndDateTime: "",
    movementStartDateTime: "2026-05-26 01:05:00"
  }],
  [{
    flag: "LR",
    callSign: "5LJV9",
    imoNumber: "9214898",
    yearBuilt: "2000",
    deadweight: "1",
    mmsiNumber: "636022661",
    netTonnage: "53625",
    vesselName: "MSC NICOLE X",
    vesselType: "CS",
    vesselDepth: "21",
    grossTonnage: "92198",
    vesselLength: "347",
    vesselBreadth: "43",
    vesselRecordId: "18"
  }],
  [
    { timeStamp: "2014-04-14 00:00:00.000", vesselTypeCode: "CCRR", vesselTypeDescription: "RORO CAR CARRIER" },
    { timeStamp: "2014-04-14 00:00:00.000", vesselTypeCode: "CS", vesselTypeDescription: "CONTAINER SHIP" }
  ]
];

test("materializes four governed Vessel projection kinds without expanding their declared scope", () => {
  const rowCounts: number[] = [];
  const objectTypes: string[] = [];
  for (const [index, blueprintPath] of BLUEPRINT_PATHS.entries()) {
    const sourceJson = readFileSync(new URL(blueprintPath, import.meta.url), "utf8");
    const blueprint = JSON.parse(sourceJson) as {
      projectId: string;
      pipelineId: string;
      inputs: Array<{ sourceId: string; projectionKind: string }>;
    };
    const workspace = {
      version: 1 as const,
      projectBinding: {
        projectId: blueprint.projectId,
        resourceId: blueprint.pipelineId,
        resourceType: "data-pipeline" as const
      },
      layout: {},
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: []
    };
    const draft = {
      id: `vessel-blueprint-${index}`,
      name: `Vessel ${index}`,
      importedAt: "2026-07-23T10:30:00.000Z",
      sourceJson,
      inputSourceIds: [blueprint.inputs[0]!.sourceId],
      outputNames: [],
      targetObjectTypeId: "",
      maxObservationAgeMinutes: 1_440,
      status: "prepared" as const
    };
    const contract = handler.parse(JSON.parse(sourceJson), draft, workspace);
    const sourcePreview = preview(contract.inputs[0]!.sourceId, payloads[index]!);
    const [output] = handler.materialize(contract.inputs[0]!, {
      preview: sourcePreview,
      syncId: `sync-${index}`,
      workspace,
      maxAgeMinutes: contract.maxAgeMinutes,
      now: "2026-07-23T10:30:00.000Z",
      materialization: {
        preview: sourcePreview,
        snapshotIds: [`snapshot-${index}`],
        activeViewTransactionIds: [`transaction-${index}`]
      }
    });
    rowCounts.push(output.preview.rowCount);
    assert.ok(output.ontologyOutput?.objectTypeId);
    objectTypes.push(output.ontologyOutput.objectTypeId);
    const sampleScopeIndex = output.preview.columns.findIndex((column) => column.key === "sampleScope");
    assert.ok(output.preview.rows.every((row) =>
      row[sampleScopeIndex] === (
        index === 0
          ? "fleet_snapshot"
          : index === 3
            ? "reference_catalog"
            : "single_vessel_parameter_sample"
      )
    ));
    assert.deepEqual(output.materializationProvenance?.security?.markings, ["licensed", "oceans-x"]);
    if (index === 0) {
      const grossTonnageIndex = output.preview.columns.findIndex(
        (column) => column.key === "grossTonnageSourceValue"
      );
      assert.ok(grossTonnageIndex >= 0);
      assert.equal(output.preview.rows[0]![grossTonnageIndex], "21353");
    }
  }
  assert.deepEqual(rowCounts, [1, 1, 1, 2]);
  assert.deepEqual(objectTypes, [
    "VesselPositionObservation",
    "VesselMovementEvent",
    "Vessel",
    "VesselType"
  ]);
});

test("keeps provider movement codes and source values rather than inventing labels or units", () => {
  const sourceJson = readFileSync(new URL(BLUEPRINT_PATHS[1]!, import.meta.url), "utf8");
  const blueprint = JSON.parse(sourceJson);
  const workspace = {
    version: 1 as const,
    projectBinding: {
      projectId: blueprint.projectId,
      resourceId: blueprint.pipelineId,
      resourceType: "data-pipeline" as const
    },
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: []
  };
  const contract = handler.parse(blueprint, {
    id: "movement",
    name: "Movement",
    importedAt: "2026-07-23T10:30:00.000Z",
    sourceJson,
    inputSourceIds: [blueprint.inputs[0].sourceId],
    outputNames: [],
    targetObjectTypeId: "VesselMovementEvent",
    maxObservationAgeMinutes: 120,
    status: "prepared"
  }, workspace);
  const sourcePreview = preview(contract.inputs[0]!.sourceId, payloads[1]!);
  const [output] = handler.materialize(contract.inputs[0]!, {
    preview: sourcePreview,
    syncId: "sync-movement",
    workspace,
    maxAgeMinutes: 120,
    now: "2026-07-23T10:30:00.000Z",
    materialization: {
      preview: sourcePreview,
      snapshotIds: ["snapshot"],
      activeViewTransactionIds: ["transaction"]
    }
  });
  const value = (key: string) => output.preview.rows[0]![output.preview.columns.findIndex((column) => column.key === key)];
  assert.equal(value("movementTypeCode"), "A");
  assert.equal(value("movementStatusCode"), "C");
  assert.equal(value("draftSourceValue"), "149");
  assert.equal(value("heightSourceValue"), "55");
  assert.equal(value("endAt"), "");
});

test("materializes one governed Vessel identity output per configured source", () => {
  const sourceJson = readFileSync(new URL(
    "./test-fixtures/sg-oceansx-unified-vessel-identity-mapping-blueprint.json",
    import.meta.url
  ), "utf8");
  const blueprint = JSON.parse(sourceJson);
  const workspace = {
    version: 1 as const,
    projectBinding: {
      projectId: blueprint.projectId,
      resourceId: blueprint.pipelineId,
      resourceType: "data-pipeline" as const
    },
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: []
  };
  const contract = handler.parse(blueprint, {
    id: "unified-vessel-identities",
    name: "Unified Vessel identities",
    importedAt: "2026-07-28T00:00:00.000Z",
    sourceJson,
    inputSourceIds: blueprint.inputs.map((input: { sourceId: string }) => input.sourceId),
    outputNames: blueprint.outputs.map((output: { outputName: string }) => output.outputName),
    targetObjectTypeId: "Vessel",
    maxObservationAgeMinutes: 1_440,
    status: "prepared"
  }, workspace);

  const outputs = contract.inputs.flatMap((input, index) => {
    const sourcePreview = preview(input.sourceId, [payloads[index === 2 ? 1 : 0]![0]!]);
    return handler.materialize(input, {
      preview: sourcePreview,
      syncId: `sync-${index}`,
      workspace,
      maxAgeMinutes: contract.maxAgeMinutes,
      now: "2026-07-28T00:00:00.000Z",
      materialization: {
        preview: sourcePreview,
        snapshotIds: [`snapshot-${index}`],
        activeViewTransactionIds: [`transaction-${index}`]
      }
    });
  });

  assert.equal(outputs.length, 3);
  assert.equal(new Set(outputs.map((output) => output.targetName)).size, 3);
  assert.ok(outputs.every((output) => output.ontologyOutput?.objectTypeId === "Vessel"));
  assert.ok(outputs.every((output) => output.preview.rowCount === 1));
  assert.ok(outputs.every((output) => {
    const columns = new Map(output.preview.columns.map((column, index) => [column.key, index]));
    return output.preview.rows.every((row) =>
      String(row[columns.get("vesselId")!] ?? "").length > 0
      && String(row[columns.get("name")!] ?? "").length > 0
      && row[columns.get("loaMeters")!] === ""
    );
  }));

  const arrivalInput = contract.inputs.find((input) => input.projectionKind === "arrival_identity")!;
  const arrivalPreview = preview(arrivalInput.sourceId, [
    {
      vesselParticulars: JSON.stringify({
        vesselName: "SOURCE NAMED VESSEL",
        callSign: "0",
        imoNumber: "0",
        flag: "SG"
      })
    },
    {
      vesselParticulars: JSON.stringify({
        vesselName: "SOURCE NAMED VESSEL",
        callSign: "0",
        imoNumber: "0",
        flag: "SG",
        vesselType: "80"
      })
    }
  ]);
  const [arrivalOutput] = handler.materialize(arrivalInput, {
    preview: arrivalPreview,
    syncId: "sync-arrival-fallback",
    workspace,
    maxAgeMinutes: contract.maxAgeMinutes,
    now: "2026-07-28T00:00:00.000Z",
    materialization: {
      preview: arrivalPreview,
      snapshotIds: ["snapshot-arrival-fallback"],
      activeViewTransactionIds: ["transaction-arrival-fallback"]
    }
  });
  const vesselIdIndex = arrivalOutput.preview.columns.findIndex((column) => column.key === "vesselId");
  const vesselTypeIndex = arrivalOutput.preview.columns.findIndex((column) => column.key === "vesselType");
  assert.equal(arrivalOutput.preview.rowCount, 1);
  assert.equal(arrivalOutput.preview.rows[0]![vesselIdIndex], "name:source-named-vessel:sg");
  assert.equal(arrivalOutput.preview.rows[0]![vesselTypeIndex], "80");
});

function preview(sourceId: string, payloadsForSource: Array<Record<string, unknown>>) {
  const fields = Object.keys(payloadsForSource[0]!);
  return {
    ok: true as const,
    kind: "data_connection_source_preview" as const,
    generatedAt: "2026-07-23T10:20:00.000Z",
    sourceId,
    sourceName: sourceId,
    sampledAt: "2026-07-23T10:20:00.000Z",
    fields: fields.map((name) => ({
      name,
      type: "string" as const,
      origin: "connector_snapshot" as const,
      linked: 0
    })),
    rows: payloadsForSource.map((payload) => fields.map((name) =>
      typeof payload[name] === "string" ? payload[name] as string : JSON.stringify(payload[name])
    )),
    rowCount: payloadsForSource.length,
    masked: false,
    provenance: {
      provider: "connector_snapshot" as const,
      actionable: true,
      actionability: "actionable_snapshot" as const,
      snapshotId: `snapshot-${sourceId}`,
      syncIds: [`sync-${sourceId}`],
      ontologyDataSources: [],
      security: {
        policyId: "oceans-x-licensed-source",
        markings: ["licensed", "oceans-x"]
      }
    }
  };
}
