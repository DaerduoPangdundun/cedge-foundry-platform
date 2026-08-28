import { describe, expect, it } from "vitest";
import type { PipelineGeotemporalSeriesSyncOutputDefinition, PipelineLocalOutputRecord } from "#shared/pipeline";
import {
  newPipelineGeotemporalSeriesOutput,
  pipelineGeotemporalSeriesOutputIssues,
  pipelineGeotemporalSeriesOutputsAreValid
} from "./pipelineGeotemporalSeriesOutputModel";
import { pipelineDeployInvalidGeotemporalSeriesSyncOutputs } from "../panels/PipelineDeployPanel";

const output: PipelineLocalOutputRecord = {
  id: "positions",
  sourceNodeId: "source",
  targetName: "Positions",
  createdAt: "2026-08-01T00:00:00Z",
  preview: {
    kind: "tabular",
    fileName: "positions.csv",
    sizeBytes: 10,
    datasetName: "Positions",
    rowCount: 1,
    columns: [
      { key: "series", label: "Series", type: "String" },
      { key: "observed_at", label: "Observed", type: "Timestamp" },
      { key: "position", label: "Position", type: "GeoPoint" },
      { key: "altitude", label: "Altitude", type: "Double" },
      { key: "speed", label: "Speed", type: "Double" }
    ],
    rows: [["vessel-1", "2026-08-01T00:00:00Z", '{"type":"Point","coordinates":[103.85,1.29]}', "12", "8"]]
  }
};
const valid: PipelineGeotemporalSeriesSyncOutputDefinition = {
  syncId: "vessel-positions",
  title: "Vessel positions",
  sourceOutputId: "positions",
  seriesIdColumnKey: "series",
  timestampColumnKey: "observed_at",
  positionColumnKey: "position",
  altitudeColumnKey: "altitude",
  livePropertyColumnKeys: ["speed"]
};

describe("Pipeline geotemporal output model", () => {
  it("starts without inventing mappings and accepts the official primary contract", () => {
    expect(newPipelineGeotemporalSeriesOutput([output])).toMatchObject({
      syncId: "",
      sourceOutputId: "positions",
      seriesIdColumnKey: "",
      timestampColumnKey: "",
      positionColumnKey: ""
    });
    expect(pipelineGeotemporalSeriesOutputIssues(valid, [output])).toEqual([]);
    expect(pipelineGeotemporalSeriesOutputsAreValid([valid], [output])).toBe(true);
  });

  it("requires a GeoPoint and keeps live/static properties disjoint", () => {
    const wrongPosition = structuredClone(output);
    wrongPosition.preview.columns[2]!.type = "String";
    expect(pipelineGeotemporalSeriesOutputIssues(valid, [wrongPosition])).toContain("positionColumn");
    expect(pipelineGeotemporalSeriesOutputIssues({ ...valid, staticPropertyColumnKeys: ["speed"] }, [output]))
      .toContain("propertyModeOverlap");
  });

  it("blocks invalid selected contracts and duplicate IDs at deploy", () => {
    const invalid = { ...valid, positionColumnKey: "missing" };
    expect(pipelineDeployInvalidGeotemporalSeriesSyncOutputs([invalid], [output], new Set(["positions"]))).toEqual([invalid]);
    expect(pipelineDeployInvalidGeotemporalSeriesSyncOutputs([valid, { ...valid }], [output], new Set(["positions"]))).toHaveLength(2);
    expect(pipelineDeployInvalidGeotemporalSeriesSyncOutputs([invalid], [output], new Set())).toEqual([]);
  });
});
