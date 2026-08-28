import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import { materializePipelineMappingBlueprint } from "./mapping_blueprint.js";

const projectId = "project-machinery-input-binding-test";
const pipelineId = "pipeline-machinery-input-binding-test";
const sourceId = "source-machinery-input-binding-test";
const syncId = `${sourceId}:sync-rest-records`;

function workspace(): PipelineWorkspaceState {
  const sourceJson = JSON.stringify({
    schemaVersion: 1,
    mappingKind: "station_observation",
    projectId,
    pipelineId,
    dataClass: "public",
    freshnessPolicy: {
      maxObservationAgeMinutes: 30,
      timestampField: "observedAt",
      onStale: "block_production_publish",
    },
    inputs: [{
      sourceId,
      metric: "windSpeedKnots",
      expectedReadingType: "Wind speed",
      expectedUnit: "knots",
    }],
    outputs: [{
      sourceId,
      outputName: "machinery-input-binding-output",
      deploymentStatus: "prepared_not_deployed",
      ontologyOutput: {
        objectTypeId: "WeatherObservation",
        objectTypeName: "Weather observation",
        objectTypePluralName: "Weather observations",
        primaryKeyColumnKey: "weatherObservationId",
      },
    }],
    outputContract: {
      ontologyOutput: { primaryKeyColumnKey: "weatherObservationId" },
    },
    normalization: { metricMappings: { [sourceId]: { windSpeedKnots: "value" } } },
  });
  return {
    version: 1,
    projectBinding: { projectId, resourceId: pipelineId, resourceType: "data-pipeline" },
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [],
    dataConnectionInputs: [{ sourceId, syncIds: ["legacy-sync"] }],
    mappingBlueprints: [{
      id: "machinery-input-binding-draft",
      name: "Machinery input binding test",
      importedAt: "2026-08-13T00:00:00.000Z",
      sourceJson,
      inputSourceIds: [sourceId],
      outputNames: ["machinery-input-binding-output"],
      targetObjectTypeId: "WeatherObservation",
      maxObservationAgeMinutes: 30,
      status: "prepared",
    }],
  };
}

function dataConnection(): DataConnectionService {
  return {
    registry: async () => ({
      sources: [{ id: sourceId }],
      syncs: [{ id: syncId, sourceId }],
      sourceInstances: [],
    }),
    syncPreview: async () => ({
      ok: true,
      kind: "data_connection_source_preview",
      generatedAt: "2026-08-13T00:00:00.000Z",
      sourceId,
      sourceName: "Machinery input binding test",
      sampledAt: "2026-08-13T00:00:00.000Z",
      fields: [
        "stationId", "stationName", "latitude", "longitude", "observedAt",
        "readingType", "readingUnit", "value",
      ].map((name) => ({ name, type: "string", origin: "connector_snapshot", linked: 0 })),
      rows: [["station-1", "Marina Barrage", "1.28", "103.87", "2026-08-13T00:00:00.000Z", "Wind speed", "knots", "12.5"]],
      rowCount: 1,
      masked: false,
      provenance: {
        provider: "connector_snapshot",
        actionable: true,
        actionability: "actionable_snapshot",
        snapshotId: "snapshot-machinery-input-binding-test",
        syncIds: [syncId],
        ontologyDataSources: [],
      },
    }),
  } as unknown as DataConnectionService;
}

test("materialization persists the governed source-to-sync binding for scheduling", async () => {
  const result = await materializePipelineMappingBlueprint(
    dataConnection(),
    workspace(),
    "machinery-input-binding-draft",
    { projectId, sourceAccessMode: "operate" },
    "2026-08-13T00:01:00.000Z",
  );

  assert.deepEqual(result.dataConnectionInputs, [{
    sourceId,
    syncIds: ["legacy-sync", syncId],
  }]);
  assert.equal(result.localOutputs[0]?.sourceNodeId, `sync:${syncId}`);
});
