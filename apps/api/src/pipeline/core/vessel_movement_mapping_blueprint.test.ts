import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import { materializePipelineMappingBlueprint } from "./mapping_blueprint.js";

const projectId = "project-singapore-maritime-operations-english-86949451";
const pipelineId = `${projectId}-data-pipeline-machinery-port-call`;
const sourceId = `data-connection-${projectId}-source-en-oceans-x-vessel-movements`;
const syncId = `${sourceId}:sync-rest-records`;
const targetDatasetId = "dataset:oceansx-vessel-movements";
const payloads = [
  movement("2026-08-06 06:45:00", "2026-08-06 06:45:00", "A", "SEAW", "PWBGA"),
  movement("2026-08-06 06:45:00", "2026-08-06 08:55:00", "I", "PWBGA", "T203"),
  movement("2026-08-07 11:15:00", "2026-08-07 12:35:00", "D", "T203", "SEAE"),
];

test("materializes one current PortCall and an ordered official Machinery process log", async () => {
  const result = await materializePipelineMappingBlueprint(
    service(),
    workspace(),
    "movement-blueprint",
    {},
  );
  const vessel = output(result, "Vessel");
  const portCall = output(result, "PortCall");
  const processLog = output(result, "PortCallProcessLog");

  assert.equal(vessel.preview.rowCount, 1);
  assert.equal(portCall.preview.rowCount, 1);
  assert.equal(processLog.preview.rowCount, 3);
  const portCallColumns = indexes(portCall);
  const logColumns = indexes(processLog);
  const processId =
    portCall.preview.rows[0]![portCallColumns.get("portCallId")!];
  assert.equal(
    portCall.preview.rows[0]![portCallColumns.get("status")!],
    "departed",
  );
  assert.equal(
    portCall.preview.rows[0]![portCallColumns.get("terminalId")!],
    "T203",
  );
  assert.deepEqual(
    processLog.preview.rows.map((row) => row[logColumns.get("newState")!]),
    ["at_anchor", "berthed", "departed"],
  );
  assert.deepEqual(
    processLog.preview.rows.map((row) => row[logColumns.get("portCallId")!]),
    [processId, processId, processId],
  );
  assert.deepEqual(
    processLog.preview.rows.map((row) => row[logColumns.get("isLatest")!]),
    ["false", "false", "true"],
  );
  assert.equal(
    processLog.preview.rows[1]![logColumns.get("path")!],
    '["at_anchor","berthed"]',
  );
  assert.deepEqual(processLog.materializationProvenance?.security.markings, [
    "provider:confirmed",
    "licensed",
    "oceans-x",
  ]);
});

function movement(
  start: string,
  end: string,
  movementType: string,
  locationFrom: string,
  locationTo: string,
) {
  return {
    vesselParticulars: JSON.stringify({
      vesselName: "MSC NICOLE X",
      callSign: "5LJV9",
      imoNumber: "9214898",
      flag: "LR",
    }),
    movementStartDateTime: start,
    movementEndDateTime: end,
    movementStatus: "C",
    movementType,
    locationFrom,
    locationTo,
  };
}

function workspace(): PipelineWorkspaceState {
  const blueprint = {
    schemaVersion: 1,
    mappingKind: "vessel_movements",
    projectId,
    pipelineId,
    resourceType: "data-pipeline",
    name: "OCEANS-X Machinery port-call process",
    dataClass: "licensed",
    projectionDefaults: { portId: "SGSIN", sourceTimeZoneOffset: "+08:00" },
    freshnessPolicy: {
      timestampField: "movementStartDateTime",
      maxObservationAgeMinutes: 43_200,
      onStale: "block_production_publish",
    },
    inputs: [
      {
        sourceId,
        requiredFields: [
          "vesselParticulars",
          "movementStartDateTime",
          "movementEndDateTime",
          "movementStatus",
          "movementType",
          "locationFrom",
          "locationTo",
        ],
      },
    ],
    outputs: [
      outputContract("vessel_identity", "Vessel", "vesselId"),
      outputContract("port_call_process", "PortCall", "portCallId"),
      outputContract("process_log", "PortCallProcessLog", "logId"),
    ],
  };
  return {
    version: 1,
    projectBinding: {
      projectId,
      resourceId: pipelineId,
      resourceType: "data-pipeline",
    },
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [],
    mappingBlueprints: [
      {
        id: "movement-blueprint",
        name: blueprint.name,
        importedAt: "2026-08-13T00:00:00.000Z",
        sourceJson: JSON.stringify(blueprint),
        inputSourceIds: [sourceId],
        outputNames: blueprint.outputs.map((output) => output.outputName),
        targetObjectTypeId: "Vessel + PortCall + PortCallProcessLog",
        maxObservationAgeMinutes: 43_200,
        status: "prepared",
      },
    ],
  };
}

function outputContract(
  role: string,
  objectTypeId: string,
  primaryKeyColumnKey: string,
) {
  return {
    sourceId,
    outputName: `sg_oceansx_machinery_${role}`,
    role,
    objectTypeId,
    primaryKeyColumnKey,
    deploymentStatus: "prepared_not_deployed",
  };
}

function service(): DataConnectionService {
  const fields = Object.keys(payloads[0]!);
  return {
    registry: async () => ({
      sources: [{ id: sourceId }],
      syncs: [{ id: syncId, sourceId }],
      sourceInstances: [],
    }),
    syncPreview: async () => ({
      ok: true,
      kind: "data_connection_source_preview",
      generatedAt: "2026-08-12T18:51:40.743Z",
      sourceId,
      sourceName: "OCEANS-X Vessel Movements",
      sampledAt: "2026-08-12T18:51:40.743Z",
      fields: fields.map((name) => ({
        name,
        type: "STRING",
        origin: "connector_snapshot",
        linked: 1,
      })),
      rows: payloads.map((payload) =>
        fields.map((field) => payload[field as keyof typeof payload]),
      ),
      rowCount: payloads.length,
      masked: false,
      provenance: {
        provider: "connector_snapshot",
        actionable: true,
        actionability: "actionable_snapshot",
        snapshotId: "snapshot-movements",
        syncIds: [syncId],
        ontologyDataSources: [],
        security: { markings: ["provider:confirmed"] },
      },
    }),
    listSourceMirrors: async () => ({
    ok: true,
    kind: "data_connection_source_mirrors",
    generatedAt: "2026-08-12T18:51:40.743Z",
    items: [
        {
            mirrorId: "mirror-movements",
            sourceId,
            sourceName: "OCEANS-X Vessel Movements",
            mode: "snapshot",
            status: "healthy",
            targetDatasetId,
            targetObjectTypeId: "rest:records",
            lastSuccessfulRunId: "run-movements",
            rowsMirrored: payloads.length,
            createdAt: "2026-08-12T18:51:40.743Z",
            updatedAt: "2026-08-12T18:51:40.743Z",
            security: { markings: ["licensed", "oceans-x"] },
            diagnostics: [],
            provenance: { provider: "source_mirror", sourceSystem: "test" },
        },
    ],
    page: { limit: 1000, nextCursor: null },
    summary: {
        total: 1,
        healthy: 1,
        running: 0,
        lagging: 0,
        failed: 0,
        paused: 0,
    }
}),
    queryGovernedDataset: async () => ({
    ok: true,
    kind: "data_connection_governed_dataset_query",
    generatedAt: "2026-08-12T18:51:40.743Z",
    items: payloads.map((payload, index) => ({
        rowId: `movement-${index}`,
        mirrorId: "mirror-movements",
        sourceId,
        sourcePrimaryKey: `movement-${index}`,
        targetDatasetId,
        targetObjectTypeId: "rest:records",
        schemaDigest: "movement-schema",
        contentDigest: `movement-${index}`,
        payload,
        latestEventId: `event-${index}`,
        lastRunId: "run-movements",
        active: true,
        firstSeenAt: "2026-08-12T18:51:40.743Z",
        updatedAt: "2026-08-12T18:51:40.743Z",
        security: { markings: ["licensed", "oceans-x"] },
        diagnostics: [],
        provenance: { provider: "source_mirror", sourceSystem: "test" },
    })),
    page: { limit: 1000, nextCursor: null },
    governance: {
        health: { status: "healthy", staleAfterSeconds: 86400, reasons: [] },
        summary: {},
    },
    kernel: {},
    storage: {
        activeView: {
            dataset: { datasetId: targetDatasetId },
            viewId: "active-view-movements",
            transactionId: "run-movements",
            rowCount: payloads.length,
            generatedAt: "2026-08-12T18:51:40.743Z",
        },
        kernelRead: {
            status: "ready",
            recommendedAction: "serve_current_view",
        },
    },
    summary: {
        total: payloads.length,
        active: payloads.length,
        deleted: 0,
        mirrors: 1,
        staleMirrors: 0,
        pendingSchemaReviews: 0,
        changedSchemaReviews: 0,
        changedSchemaSnapshots: 0,
        artifactCount: 1,
        fieldCount: fields.length,
    }
}),
  } as unknown as DataConnectionService;
}

function output(result: PipelineWorkspaceState, objectTypeId: string) {
  return result.localOutputs.find(
    (candidate) => candidate.ontologyOutput?.objectTypeId === objectTypeId,
  )!;
}

function indexes(output: PipelineWorkspaceState["localOutputs"][number]) {
  return new Map(
    output.preview.columns.map((column, index) => [column.key, index]),
  );
}
