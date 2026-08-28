import { expect, test } from "vitest";
import type {
  PipelineDeploymentArtifact,
  PipelineGeotemporalSeriesSyncOutputDefinition,
  PipelineProjectBinding
} from "#shared/pipeline";
import {
  iteratePipelineGeotemporalSeriesOutputs,
  validatePipelineGeotemporalSeriesOutputs
} from "./geotemporal_series_output.js";

const binding: PipelineProjectBinding = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline"
};
const enabled = { geotemporalSeriesSync: { enabled: true as const } };

function artifact(positionType = "GeoPoint"): PipelineDeploymentArtifact {
  return {
    targetId: "positions",
    nodeKind: "output",
    datasetResourceId: "dataset-positions",
    datasetName: "positions",
    materializedAt: "2026-08-01T00:00:00.000Z",
    rowCount: 1,
    columns: [
      { key: "series", label: "Series", type: "String" },
      { key: "observed_at", label: "Observed at", type: "Timestamp" },
      { key: "position", label: "Position", type: positionType },
      { key: "altitude", label: "Altitude", type: "Double" },
      { key: "speed", label: "Speed", type: "Double" }
    ],
    rows: [["vessel-1", "2026-08-01T00:00:00Z", '{"type":"Point","coordinates":[103.85,1.29]}', "12.5", "8"]],
    provenance: { provider: "pipeline", sourceIds: [], syncIds: [], security: { markings: [] }, diagnostics: [] }
  };
}

function definition(): PipelineGeotemporalSeriesSyncOutputDefinition {
  return {
    syncId: "vessel-position-sync",
    title: "Vessel positions",
    sourceOutputId: "positions",
    seriesIdColumnKey: "series",
    timestampColumnKey: "observed_at",
    positionColumnKey: "position",
    altitudeColumnKey: "altitude",
    livePropertyColumnKeys: ["speed"],
    ttlSeconds: 3600
  };
}

test("validates the enrolled official geotemporal primary contract", () => {
  expect(() => validatePipelineGeotemporalSeriesOutputs(
    binding, [definition()], [artifact()], enabled
  )).not.toThrow();
});

test("fails closed without runtime enrollment", () => {
  expect(() => validatePipelineGeotemporalSeriesOutputs(
    binding,
    [definition()],
    [artifact()],
    { geotemporalSeriesSync: { enabled: false, reason: "project_not_enrolled" } }
  )).toThrow(/not enrolled/);
});

test("rejects non-GeoPoint schemas and overlapping property modes", () => {
  expect(() => validatePipelineGeotemporalSeriesOutputs(
    binding, [definition()], [artifact("String")], enabled
  )).toThrow(/must be GeoPoint/);
  expect(() => validatePipelineGeotemporalSeriesOutputs(
    binding,
    [{ ...definition(), staticPropertyColumnKeys: ["speed"] }],
    [artifact()],
    enabled
  )).toThrow(/cannot be both live and static/);
});

test("materializes multiple geotemporal outputs lazily in definition order", () => {
  const secondArtifact = { ...artifact(), targetId: "positions-2", datasetResourceId: "dataset-positions-2" };
  const secondRows = secondArtifact.rows;
  let secondRowsRead = 0;
  Object.defineProperty(secondArtifact, "rows", {
    get() {
      secondRowsRead += 1;
      return secondRows;
    }
  });
  const outputs = iteratePipelineGeotemporalSeriesOutputs(
    binding,
    [definition(), { ...definition(), syncId: "vessel-position-sync-2", sourceOutputId: "positions-2" }],
    [artifact(), secondArtifact],
    enabled
  );

  expect(outputs.next().value?.definition.syncId).toBe("vessel-position-sync");
  expect(secondRowsRead).toBe(0);
  expect(outputs.next().value?.definition.syncId).toBe("vessel-position-sync-2");
  expect(secondRowsRead).toBeGreaterThan(0);
});
