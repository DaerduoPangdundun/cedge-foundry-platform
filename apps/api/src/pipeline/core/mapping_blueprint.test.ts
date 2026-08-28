import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import { materializePipelineMappingBlueprint } from "./mapping_blueprint.js";

const TEST_PROJECT_ID = "project-singapore-maritime-operations-english-86949451";
const TEST_PIPELINE_ID = `${TEST_PROJECT_ID}-data-pipeline-a51be4dc`;
const sourceJson = scopedBlueprintFixture("sg-nea-weather-observation-mapping-blueprint.json");
const licensedWeatherSourceJson = scopedBlueprintFixture("sg-oceansx-weather-observation-mapping-blueprint.json");
const monthlySourceJson = scopedBlueprintFixture("sg-mpa-monthly-port-statistics-mapping-blueprint.json");
const arrivalsSourceJson = scopedBlueprintFixture("sg-oceansx-vessel-arrivals-mapping-blueprint.json");
const portReferenceV2SourceJson = scopedBlueprintFixture("sg-oceansx-port-reference-mapping-blueprint.json");
const contracts = [
  ["data-connection-project-singapore-maritime-operations-english-86949451-source-sg-nea-wind-speed-realtime", "Wind Speed AVG(S)10M M1M", "knots", "windSpeedKnots"],
  ["data-connection-project-singapore-maritime-operations-english-86949451-source-sg-nea-wind-direction-realtime", "Wind Dir AVG (S) 10M M1M", "degrees", "windDirectionDegrees"],
  ["data-connection-project-singapore-maritime-operations-english-86949451-source-sg-nea-rainfall-realtime", "TB1 Rainfall 5 Minute Total F", "mm", "rainfallMm"],
  ["data-connection-project-singapore-maritime-operations-english-86949451-source-sg-nea-air-temperature-realtime", "DBT 1M F", "deg C", "airTemperatureCelsius"]
] as const;

function workspace(): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: {
      projectId: TEST_PROJECT_ID,
      resourceId: TEST_PIPELINE_ID,
      resourceType: "data-pipeline"
    },
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [],
    mappingBlueprints: [{
      id: "weather-blueprint",
      name: "SG NEA official weather observations",
      importedAt: "2026-07-21T00:00:00.000Z",
      sourceJson,
      inputSourceIds: contracts.map(([sourceId]) => sourceId),
      outputNames: contracts.map(([sourceId]) => `${sourceId}-output`),
      targetObjectTypeId: "WeatherObservation",
      maxObservationAgeMinutes: 30,
      status: "prepared"
    }]
  };
}

function scopedBlueprintFixture(filename: string): string {
  const source = readFileSync(new URL(`./test-fixtures/${filename}`, import.meta.url), "utf8")
    .replaceAll("project-singapore-port-call-readiness-graph-fe84136c", TEST_PROJECT_ID);
  const blueprint = JSON.parse(source) as Record<string, unknown>;
  blueprint.projectId = TEST_PROJECT_ID;
  blueprint.pipelineId = TEST_PIPELINE_ID;
  return JSON.stringify(blueprint);
}

function dataConnection(options: {
  actionable?: boolean;
  duplicateSync?: boolean;
  incomplete?: boolean;
  wrongUnit?: boolean;
  wrongValue?: boolean;
} = {}): DataConnectionService {
  const actionable = options.actionable ?? true;
  return {
    registry: async () => ({
      sources: contracts.map(([id]) => ({ id })),
      syncs: contracts.flatMap(([sourceId]) => [
        { id: `sync-${sourceId}`, sourceId },
        ...(options.duplicateSync && sourceId === contracts[0][0] ? [{ id: `sync-duplicate-${sourceId}`, sourceId }] : [])
      ]),
      sourceInstances: []
    }),
    syncPreview: async (syncId: string) => {
      const sourceId = syncId.replace(/^sync-/, "");
      const contract = contracts.find(([id]) => id === sourceId)!;
      return {
        ok: true,
        kind: "data_connection_source_preview",
        generatedAt: "2026-07-21T00:05:00.000Z",
        sourceId,
        sourceName: sourceId,
        sampledAt: "2026-07-21T00:05:00.000Z",
        fields: ["stationId", "stationName", "latitude", "longitude", "observedAt", "readingType", "readingUnit", "value"]
          .map((name) => ({ name, type: "string", origin: "connector_snapshot", linked: 0 })),
        rows: [["S1", "Marina Barrage", "1.28", "103.87", "2026-07-21T00:00:00.000Z", contract[1], options.wrongUnit ? "fake" : contract[2], options.wrongValue ? "not-a-number" : "12.5"]],
        rowCount: options.incomplete ? 2 : 1,
        masked: false,
        provenance: {
          provider: actionable ? "connector_snapshot" : "registry_projection",
          actionable,
          actionability: actionable ? "actionable_snapshot" : "non_actionable_registry_projection",
          ...(actionable ? { snapshotId: `snapshot-${sourceId}` } : {}),
          syncIds: [syncId],
          ontologyDataSources: []
        }
      };
    }
  } as unknown as DataConnectionService;
}

test("materializes four WeatherObservation outputs only from governed connector snapshots", async () => {
  const result = await materializePipelineMappingBlueprint(
    dataConnection(),
    workspace(),
    "weather-blueprint",
    { projectId: "project-singapore-maritime-operations-english-86949451", sourceAccessMode: "operate" },
    "2026-07-21T00:10:00.000Z"
  );

  assert.equal(result.localOutputs.length, 4);
  assert.equal(result.mappingBlueprints?.[0]?.status, "materialized");
  assert.equal(result.mappingBlueprints?.[0]?.snapshotIds?.length, 4);
  assert.equal(result.layout.localDeploymentStatus, "dirty");
  assert.deepEqual(result.dataConnectionInputs, contracts.map(([sourceId]) => ({
    sourceId,
    syncIds: [`sync-${sourceId}`],
  })).sort((left, right) => left.sourceId.localeCompare(right.sourceId)));
  for (const output of result.localOutputs) {
    const sourceId = output.sourceNodeId.replace(/^sync:sync-/, "");
    const contract = contracts.find(([candidate]) => candidate === sourceId);
    assert.ok(contract);
    const metric = contract[3];
    const metricIndex = output.preview.columns.findIndex((column) => column.key === metric);
    const idIndex = output.preview.columns.findIndex((column) => column.key === "weatherObservationId");
    assert.equal(output.preview.columns.length, 18);
    assert.equal(output.preview.rows[0][metricIndex], "12.5");
    assert.match(output.preview.rows[0][idIndex], new RegExp(`^${contract[0]}:S1:`));
    assert.equal(output.ontologyOutput?.objectTypeId, "WeatherObservation");
    assert.equal(output.governance?.freshness?.maxAgeMinutes, 30);
    assert.equal(output.sourceNodeId, `sync:sync-${contract[0]}`);
    assert.deepEqual(output.materializationProvenance?.snapshotIds, [`snapshot-${contract[0]}`]);
  }
});

test("preserves licensed station-observation classification and required Source markings", async () => {
  const blueprint = JSON.parse(licensedWeatherSourceJson) as {
    pipelineId: string;
    inputs: Array<{
      sourceId: string;
      metric: string;
      expectedReadingType: string;
      expectedUnit: string;
    }>;
  };
  const licensedWorkspace = workspace();
  licensedWorkspace.projectBinding.resourceId = blueprint.pipelineId;
  licensedWorkspace.mappingBlueprints = [{
    id: "licensed-weather-blueprint",
    name: "OCEANS-X governed weather station observations",
    importedAt: "2026-07-23T00:00:00.000Z",
    sourceJson: licensedWeatherSourceJson,
    inputSourceIds: blueprint.inputs.map((input) => input.sourceId),
    outputNames: blueprint.inputs.map((input) => `${input.sourceId}-output`),
    targetObjectTypeId: "WeatherObservation",
    maxObservationAgeMinutes: 30,
    status: "prepared"
  }];
  const service = (markings: string[]) => ({
    registry: async () => ({
      sources: blueprint.inputs.map(({ sourceId: id }) => ({ id })),
      syncs: blueprint.inputs.map(({ sourceId }) => ({ id: `sync-${sourceId}`, sourceId })),
      sourceInstances: []
    }),
    syncPreview: async (syncId: string) => {
      const sourceId = syncId.replace(/^sync-/, "");
      const input = blueprint.inputs.find((candidate) => candidate.sourceId === sourceId)!;
      return {
        ok: true,
        kind: "data_connection_source_preview",
        generatedAt: "2026-07-23T00:05:00.000Z",
        sourceId,
        sourceName: sourceId,
        sampledAt: "2026-07-23T00:05:00.000Z",
        fields: ["stationId", "stationName", "latitude", "longitude", "observedAt", "readingType", "readingUnit", "value"]
          .map((name) => ({ name, type: "string", origin: "connector_snapshot", linked: 0 })),
        rows: [["S1", "Marina Gardens Drive", "1.28", "103.87", "2026-07-23T00:00:00.000Z",
          input.expectedReadingType, input.expectedUnit, "12.5"]],
        rowCount: 1,
        masked: false,
        provenance: {
          provider: "connector_snapshot",
          actionable: true,
          actionability: "actionable_snapshot",
          snapshotId: `snapshot-${sourceId}`,
          syncIds: [syncId],
          ontologyDataSources: [],
          security: { policyId: "oceans-x-licensed-source", markings }
        }
      };
    },
    listSourceMirrors: async (_limit: number, scope: { sourceId?: string }) => ({
    ok: true,
    kind: "data_connection_source_mirrors",
    generatedAt: "2026-07-23T00:05:00.000Z",
    items: [{
            mirrorId: `mirror-${scope.sourceId}`,
            sourceId: scope.sourceId!,
            sourceName: scope.sourceId!,
            mode: "snapshot",
            status: "healthy",
            targetDatasetId: `dataset-${scope.sourceId}`,
            targetObjectTypeId: "rest:records",
            lastSuccessfulRunId: `run-${scope.sourceId}`,
            rowsMirrored: 1,
            createdAt: "2026-07-23T00:05:00.000Z",
            updatedAt: "2026-07-23T00:05:00.000Z",
            security: { policyId: "oceans-x-licensed-source", markings },
            diagnostics: [],
            provenance: { provider: "source_mirror", sourceSystem: "test" }
        }],
    page: { limit: 1000, nextCursor: null },
    summary: { total: 1, healthy: 1, running: 0, lagging: 0, failed: 0, paused: 0 }
}),
    queryGovernedDataset: async (_limit: number, filters: { sourceId?: string }) => {
      const sourceId = filters.sourceId!;
      const input = blueprint.inputs.find((candidate) => candidate.sourceId === sourceId)!;
      return {
    ok: true,
    kind: "data_connection_governed_dataset_query",
    generatedAt: "2026-07-23T00:05:00.000Z",
    items: [{
            rowId: `row-${sourceId}`,
            mirrorId: `mirror-${sourceId}`,
            sourceId,
            sourcePrimaryKey: "S1",
            targetDatasetId: `dataset-${sourceId}`,
            targetObjectTypeId: "rest:records",
            schemaDigest: "weather-schema",
            contentDigest: `weather-digest-${sourceId}`,
            payload: {
                stationId: "S1",
                stationName: "Marina Gardens Drive",
                latitude: 1.28,
                longitude: 103.87,
                observedAt: "2026-07-23T00:00:00.000Z",
                readingType: input.expectedReadingType,
                readingUnit: input.expectedUnit,
                value: 12.5
            },
            latestEventId: `event-${sourceId}`,
            lastRunId: `run-${sourceId}`,
            active: true,
            firstSeenAt: "2026-07-23T00:05:00.000Z",
            updatedAt: "2026-07-23T00:05:00.000Z",
            security: { policyId: "oceans-x-licensed-source", markings },
            diagnostics: [],
            provenance: { provider: "source_mirror", sourceSystem: "test" }
        }],
    page: { limit: 1000, nextCursor: null },
    governance: { health: { status: "healthy", staleAfterSeconds: 3600, reasons: [] }, summary: {} },
    kernel: {},
    storage: {
        activeView: {
            dataset: { datasetId: `dataset-${sourceId}` },
            viewId: `active-view-${sourceId}`,
            transactionId: `run-${sourceId}`,
            rowCount: 1,
            generatedAt: "2026-07-23T00:05:00.000Z"
        },
        kernelRead: { status: "ready", recommendedAction: "serve_current_view" }
    },
    summary: {
        total: 1, active: 1, deleted: 0, mirrors: 1, staleMirrors: 0, pendingSchemaReviews: 0,
        changedSchemaReviews: 0, changedSchemaSnapshots: 0, artifactCount: 1, fieldCount: 8
    }
};
    }
  }) as unknown as DataConnectionService;

  const result = await materializePipelineMappingBlueprint(
    service(["licensed", "oceans-x"]),
    licensedWorkspace,
    "licensed-weather-blueprint",
    { projectId: "project-singapore-maritime-operations-english-86949451", sourceAccessMode: "operate" },
    "2026-07-23T00:10:00.000Z"
  );
  assert.equal(result.localOutputs.length, 3);
  for (const output of result.localOutputs) {
    const dataClassIndex = output.preview.columns.findIndex((column) => column.key === "dataClass");
    assert.equal(output.preview.rows[0][dataClassIndex], "licensed");
    assert.equal(output.governance?.dataClass, "licensed");
    assert.deepEqual(output.materializationProvenance?.security?.markings, ["licensed", "oceans-x"]);
  }

  await assert.rejects(
    () => materializePipelineMappingBlueprint(
      service(["licensed"]),
      licensedWorkspace,
      "licensed-weather-blueprint",
      { projectId: "project-singapore-maritime-operations-english-86949451", sourceAccessMode: "operate" }
    ),
    /missing required security markings: oceans-x/
  );
});

test("rejects registry projections and reading unit drift", async () => {
  await assert.rejects(
    () => materializePipelineMappingBlueprint(dataConnection({ actionable: false }), workspace(), "weather-blueprint", {}),
    /no actionable governed snapshot/
  );
  await assert.rejects(
    () => materializePipelineMappingBlueprint(dataConnection({ wrongUnit: true }), workspace(), "weather-blueprint", {}),
    /contract mismatch/
  );
  await assert.rejects(
    () => materializePipelineMappingBlueprint(dataConnection({ wrongValue: true }), workspace(), "weather-blueprint", {}),
    /non-numeric coordinate or reading/
  );
  await assert.rejects(
    () => materializePipelineMappingBlueprint(dataConnection({ duplicateSync: true }), workspace(), "weather-blueprint", {}),
    /exactly one scoped sync; found 2/
  );
  await assert.rejects(
    () => materializePipelineMappingBlueprint(dataConnection({ incomplete: true }), workspace(), "weather-blueprint", {}),
    /snapshot preview is incomplete/
  );
});

test("rejects an unregistered mapping kind before reading the Source registry", async () => {
  const unknownWorkspace = workspace();
  const unknownBlueprint = JSON.parse(sourceJson) as Record<string, unknown>;
  unknownBlueprint.mappingKind = "project_specific_unregistered_kind";
  unknownWorkspace.mappingBlueprints![0]!.sourceJson = JSON.stringify(unknownBlueprint);
  let registryReads = 0;
  const service = {
    registry: async () => {
      registryReads += 1;
      return { sources: [], syncs: [], sourceInstances: [] };
    }
  } as unknown as DataConnectionService;

  await assert.rejects(
    () => materializePipelineMappingBlueprint(service, unknownWorkspace, "weather-blueprint", {}),
    /unsupported schema or mapping kind/
  );
  assert.equal(registryReads, 0);
});

test("materializes complete official monthly snapshots without rescaling source values", async () => {
  const monthlyIds = [
    "data-connection-project-singapore-maritime-operations-english-86949451-source-sg-data-gov-registered-vessels-monthly",
    "data-connection-project-singapore-maritime-operations-english-86949451-source-sg-data-gov-container-throughput-monthly",
    "data-connection-project-singapore-maritime-operations-english-86949451-source-sg-data-gov-bunker-sales-monthly"
  ];
  const monthlyWorkspace = workspace();
  monthlyWorkspace.mappingBlueprints = [{
    id: "monthly-blueprint", name: "SG MPA official monthly port statistics", importedAt: "2026-07-21T00:00:00.000Z",
    sourceJson: monthlySourceJson, inputSourceIds: monthlyIds, outputNames: ["registered", "container", "bunker"],
    targetObjectTypeId: "PortTrafficStatistic", maxObservationAgeMinutes: 129600, status: "prepared"
  }];
  const monthlyDataConnection = {
    registry: async () => ({
      sources: monthlyIds.map((id) => ({ id })),
      syncs: monthlyIds.map((sourceId) => ({ id: `sync-${sourceId}`, sourceId })),
      sourceInstances: []
    }),
    syncPreview: async (syncId: string) => {
      const sourceId = syncId.replace(/^sync-/, "");
      const registered = sourceId.includes("registered-vessels");
      const container = sourceId.includes("container-throughput");
      const fields = registered ? ["_id", "month", "number_of_vessels", "gross_tonnage"]
        : container ? ["_id", "month", "container_throughput"] : ["_id", "month", "bunker_sales"];
      const row = registered ? ["377", "2026-05", "4621", "141220"]
        : container ? ["377", "2026-05", "3456.78"] : ["377", "2026-05", "5123.4"];
      return {
        ok: true, kind: "data_connection_source_preview", generatedAt: "2026-07-21T00:05:00.000Z",
        sourceId, sourceName: sourceId, sampledAt: "2026-07-21T00:05:00.000Z",
        fields: fields.map((name) => ({ name, type: "string", origin: "connector_snapshot", linked: 0 })),
        rows: [row], rowCount: 1, masked: false,
        provenance: { provider: "connector_snapshot", actionable: true, actionability: "actionable_snapshot", snapshotId: `snapshot-${sourceId}`, syncIds: [syncId], ontologyDataSources: [] }
      };
    }
  } as unknown as DataConnectionService;
  const result = await materializePipelineMappingBlueprint(monthlyDataConnection, monthlyWorkspace, "monthly-blueprint", {});
  assert.equal(result.localOutputs.length, 3);
  assert.equal(result.localOutputs[0].preview.rows[0][6], "4621");
  assert.equal(result.localOutputs[0].preview.rows[0][8], "141220");
  assert.equal(result.localOutputs[1].preview.rows[0][9], "3456.78");
  assert.equal(result.localOutputs[2].preview.rows[0][10], "5123.4");
  assert.equal(result.localOutputs[1].governance?.freshness?.timestampColumnKey, "sourceUpdatedAt");
});

test("pages through the governed mirror and records Dataset Kernel proof when the source snapshot exceeds 1000 rows", async () => {
  const sourceId = "licensed-reference-source";
  const targetDatasetId = "dataset:licensed-reference-source";
  const rowPayloads = Array.from({ length: 1_501 }, (_, index) => ({
    _id: String(index + 1),
    month: `2026-${String((index % 12) + 1).padStart(2, "0")}`,
    number_of_vessels: String(index + 100)
  }));
  const governedWorkspace = workspace();
  governedWorkspace.mappingBlueprints = [{
    id: "governed-large-blueprint",
    name: "Governed large source",
    importedAt: "2026-07-21T00:00:00.000Z",
    sourceJson: JSON.stringify({
      schemaVersion: 1,
      mappingKind: "monthly_port_statistic",
      projectId: governedWorkspace.projectBinding.projectId,
      pipelineId: governedWorkspace.projectBinding.resourceId,
      dataClass: "public",
      freshnessPolicy: {
        maxSourceAgeMinutes: 129_600,
        timestampField: "sourceUpdatedAt",
        onStale: "block_production_publish"
      },
      inputs: [{
        sourceId,
        metricType: "registered_vessels",
        scopeDescription: "Singapore registry",
        sourceUrl: "https://example.test/reference",
        licence: "public",
        valueMappings: { numberOfVessels: "number_of_vessels" }
      }],
      outputs: [{ sourceId, outputName: "large-reference", deploymentStatus: "prepared_not_deployed" }]
    }),
    inputSourceIds: [sourceId],
    outputNames: ["large-reference"],
    targetObjectTypeId: "PortTrafficStatistic",
    maxObservationAgeMinutes: 129_600,
    status: "prepared"
  }];
  const service = {
    registry: async () => ({ sources: [{ id: sourceId }], syncs: [{ id: `sync-${sourceId}`, sourceId }], sourceInstances: [] }),
    syncPreview: async (syncId: string) => ({
      ok: true,
      kind: "data_connection_source_preview",
      generatedAt: "2026-07-21T00:05:00.000Z",
      sourceId,
      sourceName: sourceId,
      sampledAt: "2026-07-21T00:05:00.000Z",
      fields: ["_id", "month", "number_of_vessels"].map((name) => ({ name, type: "string", origin: "connector_snapshot", linked: 0 })),
      rows: rowPayloads.slice(0, 1_000).map((row) => [row._id, row.month, row.number_of_vessels]),
      rowCount: rowPayloads.length,
      masked: false,
      provenance: {
        provider: "connector_snapshot",
        actionable: true,
        actionability: "actionable_snapshot",
        snapshotId: "snapshot-large",
        syncIds: [syncId],
        ontologyDataSources: [],
        security: { policyId: "licensed-source", markings: ["source:confirmed"] }
      }
    }),
    listSourceMirrors: async () => ({
    ok: true,
    kind: "data_connection_source_mirrors",
    generatedAt: "2026-07-21T00:05:00.000Z",
    items: [{
            mirrorId: "mirror-large",
            sourceId,
            sourceName: sourceId,
            mode: "snapshot",
            status: "healthy",
            targetDatasetId,
            lastSuccessfulRunId: "mirror-run-large",
            rowsMirrored: rowPayloads.length,
            createdAt: "2026-07-21T00:00:00.000Z",
            updatedAt: "2026-07-21T00:05:00.000Z",
            security: { policyId: "licensed-source", markings: ["mirror:confirmed"] },
            diagnostics: [],
            provenance: { provider: "source_mirror", sourceSystem: "test" }
        }],
    page: { limit: 1000, nextCursor: null },
    summary: { total: 1, healthy: 1, running: 0, lagging: 0, failed: 0, paused: 0 }
}),
    queryGovernedDataset: async (_limit: number, filters: { cursor?: { rowId: string } }) => {
      const start = filters.cursor ? 1_000 : 0;
      const payloads = rowPayloads.slice(start, start + 1_000);
      const rows = payloads.map((payload, offset) => ({
        rowId: `row-${start + offset + 1}`,
        mirrorId: "mirror-large",
        sourceId,
        sourcePrimaryKey: payload._id,
        targetDatasetId,
        schemaDigest: "schema-large",
        contentDigest: `digest-${payload._id}`,
        payload,
        latestEventId: `event-${payload._id}`,
        lastRunId: "mirror-run-large",
        active: true,
        firstSeenAt: "2026-07-21T00:05:00.000Z",
        updatedAt: "2026-07-21T00:05:00.000Z",
        security: { policyId: "licensed-source", markings: ["row:confirmed"] },
        diagnostics: [],
        provenance: { provider: "source_mirror", sourceSystem: "test" }
      }));
      return {
    ok: true,
    kind: "data_connection_governed_dataset_query",
    generatedAt: "2026-07-21T00:05:00.000Z",
    items: rows,
    page: {
      limit: 1000,
      nextCursor: start + rows.length < rowPayloads.length ? { rowId: rows.at(-1)!.rowId } : null
    },
    governance: { health: { status: "healthy", staleAfterSeconds: 3600, reasons: [] }, summary: {} },
    kernel: {},
    storage: {
        activeView: {
            dataset: { datasetId: targetDatasetId },
            viewId: "active-view-large",
            transactionId: "mirror-run-large",
            rowCount: rowPayloads.length,
            generatedAt: "2026-07-21T00:05:00.000Z"
        },
        kernelRead: {
            status: "ready",
            recommendedAction: "serve_current_view"
        }
    },
    summary: {
        total: rows.length,
        active: rows.length,
        deleted: 0,
        mirrors: 1,
        staleMirrors: 0,
        pendingSchemaReviews: 0,
        changedSchemaReviews: 0,
        changedSchemaSnapshots: 0,
        artifactCount: 1,
        fieldCount: 3
    }
};
    }
  } as unknown as DataConnectionService;

  const result = await materializePipelineMappingBlueprint(service, governedWorkspace, "governed-large-blueprint", {});
  const output = result.localOutputs[0]!;
  assert.equal(output.preview.rowCount, 1_501);
  assert.equal(output.preview.rows.length, 1_501);
  assert.deepEqual(output.materializationProvenance?.snapshotIds, ["snapshot-large"]);
  assert.deepEqual(output.materializationProvenance?.activeViewTransactionIds, ["mirror-run-large"]);
  assert.deepEqual(output.materializationProvenance?.security, {
    policyId: "licensed-source",
    markings: ["source:confirmed", "mirror:confirmed", "row:confirmed"]
  });

  const referenceBackedService = {
    ...service,
    syncPreview: async () => null
  } as unknown as DataConnectionService;
  const recovered = await materializePipelineMappingBlueprint(
    referenceBackedService,
    governedWorkspace,
    "governed-large-blueprint",
    {}
  );
  assert.equal(recovered.localOutputs[0]?.preview.rowCount, 1_501);
  assert.equal(recovered.localOutputs[0]?.preview.rows.length, 1_501);
  assert.deepEqual(
    recovered.localOutputs[0]?.materializationProvenance?.snapshotIds,
    ["mirror-run-large"]
  );
  assert.deepEqual(
    recovered.localOutputs[0]?.materializationProvenance?.activeViewTransactionIds,
    ["mirror-run-large"]
  );
});

test("materializes licensed OCEANS-X arrivals into independent Vessel and PortCall outputs", async () => {
  const sourceId = "data-connection-project-singapore-maritime-operations-english-86949451-source-sg-oceansx-vessel-arrivals";
  const arrivalsWorkspace = workspace();
  const configuredBlueprint = JSON.parse(arrivalsSourceJson) as Record<string, unknown>;
  configuredBlueprint.schemaVersion = 2;
  configuredBlueprint.resourceType = arrivalsWorkspace.projectBinding.resourceType;
  configuredBlueprint.projectionDefaults = {
    portId: "NLRTM",
    sourceTimeZoneOffset: "+01:00",
    status: "berthed",
    readinessStatus: "pending",
    nonLinkableLocationValues: ["OTH"]
  };
  const configuredOutputs = configuredBlueprint.outputs as Array<Record<string, unknown>>;
  configuredOutputs.find((output) => output.objectTypeId === "Vessel")!.role = "vessel_identity";
  const configuredPortCall = configuredOutputs.find((output) => output.objectTypeId === "PortCall")!;
  configuredPortCall.role = "port_call_facts";
  configuredPortCall.operationalContract = {
    requireMirrorRowParity: true,
    requiredColumns: [
      "portCallId", "vesselId", "vesselName", "portId", "originLocationId", "destinationLocationId",
      "ata", "status", "readinessStatus", "lastUpdatedAt", "dataClass", "sourceId"
    ],
    projectionAssertions: [
      { propertyId: "portId", kind: "projection_default", defaultKey: "portId" },
      { propertyId: "originLocationId", kind: "source_property", sourcePropertyId: "locationFrom" },
      { propertyId: "destinationLocationId", kind: "source_property", sourcePropertyId: "locationTo" },
      { propertyId: "status", kind: "projection_default", defaultKey: "status" },
      { propertyId: "readinessStatus", kind: "projection_default", defaultKey: "readinessStatus" }
    ]
  };
  arrivalsWorkspace.mappingBlueprints = [{
    id: "arrivals-blueprint", name: "OCEANS-X governed vessel arrivals", importedAt: "2026-07-21T05:36:00.000Z",
    sourceJson: JSON.stringify(configuredBlueprint), inputSourceIds: [sourceId], outputNames: ["vessels", "port-calls"],
    targetObjectTypeId: "Vessel + PortCall", maxObservationAgeMinutes: 480, status: "prepared"
  }];
  const arrivalPayloads = [
    {
      vesselParticulars: JSON.stringify({ vesselName: "MERLION STAR", callSign: "9VMS", imoNumber: "9876543", flag: "SG" }),
      arrivedTime: "2026-07-21 12:45:00", locationFrom: "MYTPP", locationTo: "AEW"
    },
    {
      vesselParticulars: JSON.stringify({ vesselName: "NO IMO CALLSIGN", callSign: "9VNI", imoNumber: "0", flag: "SG" }),
      arrivedTime: "2026-07-21 13:00:00", locationFrom: "IDJKT", locationTo: "PSAE"
    },
    {
      vesselParticulars: JSON.stringify({ vesselName: "NO IMO OR CALLSIGN", callSign: "0", imoNumber: 0, flag: "PA" }),
      arrivedTime: "2026-07-21 13:15:00", locationFrom: "MYPKG", locationTo: "OTH"
    }
  ];
  const arrivalTargetDatasetId = "dataset:oceansx-arrivals";
  const arrivalsDataConnection = {
    registry: async () => ({ sources: [{ id: sourceId }], syncs: [{ id: `sync-${sourceId}`, sourceId }], sourceInstances: [] }),
    syncPreview: async (syncId: string) => ({
      ok: true, kind: "data_connection_source_preview", generatedAt: "2026-07-21T05:40:00.000Z",
      sourceId, sourceName: "sg-oceansx-vessel-arrivals", sampledAt: "2026-07-21T05:40:00.000Z",
      fields: ["vesselParticulars", "arrivedTime", "locationFrom", "locationTo"]
        .map((name) => ({ name, type: name === "vesselParticulars" ? "JSON" : "STRING", origin: "connector_snapshot", linked: 0 })),
      rows: arrivalPayloads.map((payload) => [payload.vesselParticulars, payload.arrivedTime, payload.locationFrom, payload.locationTo]),
      rowCount: 3, masked: false,
      provenance: {
        provider: "connector_snapshot", actionable: true, actionability: "actionable_snapshot",
        snapshotId: "snapshot-oceansx-arrivals", syncIds: [syncId], ontologyDataSources: [],
        security: { markings: ["provider:confirmed"] }
      }
    }),
    listSourceMirrors: async () => ({
    ok: true, kind: "data_connection_source_mirrors", generatedAt: "2026-07-21T05:40:00.000Z",
    items: [{
            mirrorId: "mirror-oceansx-arrivals", sourceId, sourceName: sourceId, mode: "snapshot", status: "healthy",
            targetDatasetId: arrivalTargetDatasetId, targetObjectTypeId: "rest:records", lastSuccessfulRunId: "run-oceansx-arrivals",
            rowsMirrored: 3, createdAt: "2026-07-21T05:40:00.000Z", updatedAt: "2026-07-21T05:40:00.000Z",
            security: { markings: ["licensed", "oceans-x"] }, diagnostics: [],
            provenance: { provider: "source_mirror", sourceSystem: "test" }
        }],
    page: { limit: 1000, nextCursor: null },
    summary: { total: 1, healthy: 1, running: 0, lagging: 0, failed: 0, paused: 0 }
}),
    queryGovernedDataset: async () => ({
    ok: true, kind: "data_connection_governed_dataset_query", generatedAt: "2026-07-21T05:40:00.000Z",
    items: arrivalPayloads.map((payload, index) => ({
        rowId: `arrival-row-${index + 1}`, mirrorId: "mirror-oceansx-arrivals", sourceId,
        sourcePrimaryKey: `arrival-${index + 1}`, targetDatasetId: arrivalTargetDatasetId, targetObjectTypeId: "rest:records",
        schemaDigest: "arrivals-schema", contentDigest: `arrival-digest-${index + 1}`, payload,
        latestEventId: `arrival-event-${index + 1}`, lastRunId: "run-oceansx-arrivals", active: true,
        firstSeenAt: "2026-07-21T05:40:00.000Z", updatedAt: "2026-07-21T05:40:00.000Z",
        security: { markings: ["licensed", "oceans-x"] }, diagnostics: [],
        provenance: { provider: "source_mirror", sourceSystem: "test" }
    })),
    page: { limit: 1000, nextCursor: null },
    governance: { health: { status: "healthy", staleAfterSeconds: 3600, reasons: [] }, summary: {} },
    kernel: {},
    storage: {
        activeView: {
            dataset: { datasetId: arrivalTargetDatasetId }, viewId: "active-view-oceansx-arrivals",
            transactionId: "run-oceansx-arrivals", rowCount: 3, generatedAt: "2026-07-21T05:40:00.000Z"
        },
        kernelRead: { status: "ready", recommendedAction: "serve_current_view" }
    },
    summary: {
        total: 3, active: 3, deleted: 0, mirrors: 1, staleMirrors: 0, pendingSchemaReviews: 0,
        changedSchemaReviews: 0, changedSchemaSnapshots: 0, artifactCount: 1, fieldCount: 4
    }
})
  } as unknown as DataConnectionService;

  const result = await materializePipelineMappingBlueprint(arrivalsDataConnection, arrivalsWorkspace, "arrivals-blueprint", {});
  assert.equal(result.localOutputs.length, 2);
  const vessel = result.localOutputs.find((output) => output.ontologyOutput?.objectTypeId === "Vessel")!;
  const portCall = result.localOutputs.find((output) => output.ontologyOutput?.objectTypeId === "PortCall")!;
  assert.equal(vessel.preview.rows[0][0], "imo:9876543");
  assert.equal(vessel.preview.rows[0][2], "9VMS");
  assert.equal(vessel.preview.rowCount, 3);
  assert.equal(vessel.preview.rows[1][0], "callsign:9VNI");
  assert.equal(vessel.preview.rows[1][1], "");
  assert.equal(vessel.preview.rows[2][0], "name:no-imo-or-callsign:pa");
  assert.equal(vessel.preview.rows[2][1], "");
  assert.equal(vessel.preview.rows[2][2], "");
  assert.equal(portCall.preview.rows[0][1], "imo:9876543");
  assert.equal(portCall.preview.rowCount, 3);
  const portCallColumns = new Map(portCall.preview.columns.map((column, index) => [column.key, index]));
  assert.equal(portCall.preview.rows[0][portCallColumns.get("portId")!], "NLRTM");
  assert.equal(portCall.preview.rows[0][portCallColumns.get("originLocationId")!], "MYTPP");
  assert.equal(portCall.preview.rows[0][portCallColumns.get("destinationLocationId")!], "AEW");
  assert.equal(portCall.preview.rows[0][portCallColumns.get("ata")!], "2026-07-21T12:45:00+01:00");
  assert.equal(portCall.preview.rows[0][portCallColumns.get("status")!], "berthed");
  assert.equal(portCall.preview.rows[0][portCallColumns.get("readinessStatus")!], "pending");
  assert.equal(portCall.preview.rows[2][portCallColumns.get("destinationLocationId")!], "");
  assert.equal(portCall.preview.rows[2][portCallColumns.get("locationTo")!], "OTH");
  assert.equal(portCall.governance?.dataClass, "licensed");
  assert.deepEqual(portCall.materializationProvenance?.activeViewTransactionIds, ["run-oceansx-arrivals"]);
  assert.deepEqual(portCall.materializationProvenance?.security.markings, ["provider:confirmed", "licensed", "oceans-x"]);

  const invalidBlueprint = structuredClone(configuredBlueprint);
  const invalidPortCall = (invalidBlueprint.outputs as Array<Record<string, unknown>>)
    .find((output) => output.role === "port_call_facts")!;
  const invalidContract = invalidPortCall.operationalContract as Record<string, unknown>;
  invalidContract.requiredColumns = [...(invalidContract.requiredColumns as string[]), "inventedBusinessField"];
  const invalidWorkspace = structuredClone(arrivalsWorkspace);
  invalidWorkspace.mappingBlueprints![0]!.sourceJson = JSON.stringify(invalidBlueprint);
  await assert.rejects(
    () => materializePipelineMappingBlueprint(arrivalsDataConnection, invalidWorkspace, "arrivals-blueprint", {}),
    /invalid required operational columns/
  );
});

test("materializes an explicit OCEANS-X Port reference contract without conflating ports and locations", async () => {
  const portReferenceBlueprint = JSON.parse(portReferenceV2SourceJson) as Record<string, unknown>;
  const sourceId = ((portReferenceBlueprint.inputs as Array<Record<string, unknown>>)[0]!.sourceId as string);
  const outputContract = (portReferenceBlueprint.outputs as Array<Record<string, unknown>>)[0]!;
  const referenceWorkspace = workspace();
  referenceWorkspace.projectBinding.resourceId = portReferenceBlueprint.pipelineId as string;
  referenceWorkspace.mappingBlueprints = [{
    id: "port-reference-blueprint",
    name: "OCEANS-X Port Codes",
    importedAt: "2026-07-21T00:00:00.000Z",
    sourceJson: portReferenceV2SourceJson,
    inputSourceIds: [sourceId],
    outputNames: [outputContract.outputName as string],
    targetObjectTypeId: outputContract.objectTypeId as string,
    maxObservationAgeMinutes: 1_440,
    status: "prepared"
  }];
  const service = {
    registry: async () => ({ sources: [{ id: sourceId }], syncs: [{ id: `sync-${sourceId}`, sourceId }], sourceInstances: [] }),
    syncPreview: async (syncId: string) => ({
      ok: true,
      kind: "data_connection_source_preview",
      generatedAt: "2026-07-21T05:40:00.000Z",
      sourceId,
      sourceName: "OCEANS-X Port Codes",
      sampledAt: "2026-07-21T05:40:00.000Z",
      fields: ["portCode", "portDescription", "timeStamp"]
        .map((name) => ({ name, type: "STRING", origin: "connector_snapshot", linked: 0 })),
      rows: [
        ["SGSIN", "SINGAPORE", "2026-07-21T05:00:00+08:00"],
        ["MYTPP", "TANJUNG PELEPAS", "2026-07-21T05:00:00+08:00"],
        ["R0COB", "SOURCE NON-STANDARD PORT", "2026-07-21T05:00:00+08:00"]
      ],
      rowCount: 3,
      masked: false,
      provenance: {
        provider: "connector_snapshot",
        actionable: true,
        actionability: "actionable_snapshot",
        snapshotId: "snapshot-oceansx-ports",
        syncIds: [syncId],
        ontologyDataSources: [],
        security: { markings: [] }
      }
    }),
    listSourceMirrors: async () => ({
      items: [{
        mirrorId: "mirror-oceansx-ports",
        sourceId,
        status: "healthy",
        targetDatasetId: "dataset:oceansx-ports",
        lastSuccessfulRunId: "run-oceansx-ports",
        rowsMirrored: 3,
        security: { markings: ["mirror:confirmed"] }
      }],
      page: { limit: 1000, nextCursor: null }
    }),
    queryGovernedDataset: async () => ({
      ok: true,
      items: [
        { rowId: "row-SGSIN", mirrorId: "mirror-oceansx-ports", sourceId, targetDatasetId: "dataset:oceansx-ports", active: true, payload: { portCode: "SGSIN", portDescription: "SINGAPORE", timeStamp: "2026-07-21T05:00:00+08:00" }, security: { markings: ["row:confirmed"] } },
        { rowId: "row-MYTPP", mirrorId: "mirror-oceansx-ports", sourceId, targetDatasetId: "dataset:oceansx-ports", active: true, payload: { portCode: "MYTPP", portDescription: "TANJUNG PELEPAS", timeStamp: "2026-07-21T05:00:00+08:00" }, security: { markings: ["row:confirmed"] } },
        { rowId: "row-R0COB", mirrorId: "mirror-oceansx-ports", sourceId, targetDatasetId: "dataset:oceansx-ports", active: true, payload: { portCode: "R0COB", portDescription: "SOURCE NON-STANDARD PORT", timeStamp: "2026-07-21T05:00:00+08:00" }, security: { markings: ["row:confirmed"] } }
      ],
      page: { limit: 1_000, nextCursor: null },
      governance: { health: { status: "healthy" } },
      storage: {
        activeView: { dataset: { datasetId: "dataset:oceansx-ports" }, transactionId: "run-oceansx-ports", rowCount: 3 },
        kernelRead: { status: "ready", recommendedAction: "serve_current_view" }
      },
      summary: { mirrors: 1, staleMirrors: 0, pendingSchemaReviews: 0 }
    })
  } as unknown as DataConnectionService;

  const result = await materializePipelineMappingBlueprint(service, referenceWorkspace, "port-reference-blueprint", {});
  const output = result.localOutputs[0]!;
  const columns = new Map(output.preview.columns.map((column, index) => [column.key, index]));
  assert.equal(output.ontologyOutput?.objectTypeId, "Port");
  assert.equal(output.preview.rows[0][columns.get("portId")!], "SGSIN");
  assert.equal(output.preview.rows[0][columns.get("countryCodePrefix")!], "SG");
  assert.equal(output.preview.rows[0][columns.get("codeStandard")!], "UNLOCODE_SYNTAX");
  assert.equal(output.preview.rows[0][columns.get("codeQualityStatus")!], "standard_syntax");
  assert.equal(output.preview.rows[2][columns.get("portId")!], "R0COB");
  assert.equal(output.preview.rows[2][columns.get("sourcePortCode")!], "R0COB");
  assert.equal(output.preview.rows[2][columns.get("unlocode")!], "");
  assert.equal(output.preview.rows[2][columns.get("countryCodePrefix")!], "");
  assert.equal(output.preview.rows[2][columns.get("codeStandard")!], "OCEANS-X");
  assert.equal(output.preview.rows[2][columns.get("codeQualityStatus")!], "non_standard");
  assert.equal(output.preview.rows[0][columns.get("sourceUpdatedAt")!], "2026-07-21T05:40:00.000Z");
  assert.deepEqual(output.materializationProvenance?.activeViewTransactionIds, ["run-oceansx-ports"]);
  assert.deepEqual(output.materializationProvenance?.security.markings, ["mirror:confirmed", "row:confirmed", "licensed", "oceans-x"]);

  const invalidBlueprint = structuredClone(portReferenceBlueprint);
  const invalidOutput = (invalidBlueprint.outputs as Array<Record<string, unknown>>)[0]!;
  const invalidOperational = invalidOutput.operationalContract as Record<string, unknown>;
  const invalidBindings = invalidOperational.bindings as Record<string, unknown>;
  invalidBindings.idPropertyId = "undeclaredPortIdentity";
  const invalidWorkspace = structuredClone(referenceWorkspace);
  invalidWorkspace.mappingBlueprints![0]!.sourceJson = JSON.stringify(invalidBlueprint);
  await assert.rejects(
    () => materializePipelineMappingBlueprint(service, invalidWorkspace, "port-reference-blueprint", {}),
    /binds an unknown reference output property/
  );

  const unsafePatternBlueprint = structuredClone(portReferenceBlueprint);
  const unsafePatternOutput = (unsafePatternBlueprint.outputs as Array<Record<string, unknown>>)[0]!;
  const unsafePatternOperational = unsafePatternOutput.operationalContract as Record<string, unknown>;
  unsafePatternOperational.identityPattern = "^(A+)+$";
  const unsafePatternWorkspace = structuredClone(referenceWorkspace);
  unsafePatternWorkspace.mappingBlueprints![0]!.sourceJson = JSON.stringify(unsafePatternBlueprint);
  await assert.rejects(
    () => materializePipelineMappingBlueprint(service, unsafePatternWorkspace, "port-reference-blueprint", {}),
    /unsafe reference identity pattern/
  );
});

test("preserves a Country with missing source nationality as explicit quality state", async () => {
  const sourceId = "oceansx-country-codes";
  const referenceWorkspace = workspace();
  referenceWorkspace.mappingBlueprints = [{
    id: "country-reference-blueprint",
    name: "OCEANS-X Country Codes",
    importedAt: "2026-07-21T00:00:00.000Z",
    sourceJson: JSON.stringify({
      schemaVersion: 1,
      mappingKind: "maritime_reference",
      projectId: referenceWorkspace.projectBinding.projectId,
      pipelineId: referenceWorkspace.projectBinding.resourceId,
      name: "OCEANS-X Country Codes",
      dataClass: "licensed",
      freshnessPolicy: { maxSourceAgeMinutes: 1_440, timestampField: "sourceUpdatedAt", onStale: "block_production_publish" },
      inputs: [{
        sourceId,
        referenceKind: "country",
        fieldMappings: { id: "countryCode", name: "countryDescription", nationality: "nationality", sourceRecordUpdatedAt: "timeStamp" }
      }],
      outputs: [{
        sourceId,
        outputName: "oceansx_countries",
        objectTypeId: "Country",
        primaryKeyColumnKey: "countryId",
        deploymentStatus: "prepared_not_deployed"
      }]
    }),
    inputSourceIds: [sourceId],
    outputNames: ["oceansx_countries"],
    targetObjectTypeId: "Country",
    maxObservationAgeMinutes: 1_440,
    status: "prepared"
  }];
  const payloads = [
    { countryCode: "SG", countryDescription: "SINGAPORE", nationality: "SINGAPOREAN", timeStamp: "2026-07-21T05:00:00+08:00" },
    { countryCode: "AQ", countryDescription: "ANTARCTICA", nationality: "", timeStamp: "2026-07-21T05:00:00+08:00" }
  ];
  const service = {
    registry: async () => ({ sources: [{ id: sourceId }], syncs: [{ id: `sync-${sourceId}`, sourceId }], sourceInstances: [] }),
    syncPreview: async (syncId: string) => ({
      ok: true,
      kind: "data_connection_source_preview",
      generatedAt: "2026-07-21T05:40:00.000Z",
      sourceId,
      sourceName: "OCEANS-X Country Codes",
      sampledAt: "2026-07-21T05:40:00.000Z",
      fields: ["countryCode", "countryDescription", "nationality", "timeStamp"]
        .map((name) => ({ name, type: "STRING", origin: "connector_snapshot", linked: 0 })),
      rows: payloads.map((payload) => [payload.countryCode, payload.countryDescription, payload.nationality, payload.timeStamp]),
      rowCount: payloads.length,
      masked: false,
      provenance: {
        provider: "connector_snapshot",
        actionable: true,
        actionability: "actionable_snapshot",
        snapshotId: "snapshot-oceansx-countries",
        syncIds: [syncId],
        ontologyDataSources: [],
        security: { markings: ["licensed", "oceans-x"] }
      }
    }),
    listSourceMirrors: async () => ({
      items: [{
        mirrorId: "mirror-oceansx-countries",
        sourceId,
        status: "healthy",
        targetDatasetId: "dataset:oceansx-countries",
        lastSuccessfulRunId: "run-oceansx-countries",
        rowsMirrored: payloads.length,
        security: { markings: ["licensed", "oceans-x"] }
      }],
      page: { limit: 1000, nextCursor: null }
    }),
    queryGovernedDataset: async () => ({
      ok: true,
      items: payloads.map((payload) => ({
        rowId: `row-${payload.countryCode}`,
        mirrorId: "mirror-oceansx-countries",
        sourceId,
        targetDatasetId: "dataset:oceansx-countries",
        active: true,
        payload,
        security: { markings: ["licensed", "oceans-x"] }
      })),
      page: { limit: 1_000, nextCursor: null },
      governance: { health: { status: "healthy" } },
      storage: {
        activeView: { dataset: { datasetId: "dataset:oceansx-countries" }, transactionId: "run-oceansx-countries", rowCount: payloads.length },
        kernelRead: { status: "ready", recommendedAction: "serve_current_view" }
      },
      summary: { mirrors: 1, staleMirrors: 0, pendingSchemaReviews: 0 }
    })
  } as unknown as DataConnectionService;

  const result = await materializePipelineMappingBlueprint(service, referenceWorkspace, "country-reference-blueprint", {});
  const output = result.localOutputs[0]!;
  const columns = new Map(output.preview.columns.map((column, index) => [column.key, index]));
  assert.equal(output.preview.rows[1][columns.get("countryId")!], "AQ");
  assert.equal(output.preview.rows[1][columns.get("nationality")!], "");
  assert.equal(output.preview.rows[1][columns.get("nationalityQualityStatus")!], "missing_at_source");
  assert.equal(output.preview.datasetReference?.schema?.find((field) => field.id === "nationality")?.required, false);
  assert.equal(output.preview.datasetReference?.schema?.find((field) => field.id === "nationalityQualityStatus")?.required, true);
});
