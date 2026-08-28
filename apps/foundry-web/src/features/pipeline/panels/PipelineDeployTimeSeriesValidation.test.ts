import { describe, expect, it } from "vitest";
import type { PipelineLocalOutputRecord, PipelineTimeSeriesSyncOutputDefinition } from "#shared/pipeline";
import { pipelineDeployInvalidTimeSeriesSyncOutputs } from "./PipelineDeployPanel";

const output: PipelineLocalOutputRecord = {
  id: "measurements",
  sourceNodeId: "source",
  targetName: "Measurements",
  createdAt: "2026-08-01T00:00:00.000Z",
  preview: {
    kind: "tabular", fileName: "m.csv", sizeBytes: 1, datasetName: "Measurements", rowCount: 1,
    columns: [
      { key: "series", label: "Series", type: "String" },
      { key: "time", label: "Time", type: "Timestamp" },
      { key: "value", label: "Value", type: "Double" }
    ],
    rows: [["A", "2026-08-01T00:00:00Z", "1"]]
  }
};

const definition: PipelineTimeSeriesSyncOutputDefinition = {
  syncId: "measurement-sync",
  title: "Measurements",
  sourceOutputId: "measurements",
  seriesIdColumnKey: "series",
  timestampColumnKey: "time",
  valueColumnKey: "value"
};

describe("Pipeline deploy time series validation", () => {
  it("blocks invalid selected syncs and ignores unselected source outputs", () => {
    const invalid = { ...definition, valueColumnKey: "missing" };
    expect(pipelineDeployInvalidTimeSeriesSyncOutputs([invalid], [output], new Set(["measurements"]))).toEqual([invalid]);
    expect(pipelineDeployInvalidTimeSeriesSyncOutputs([invalid], [output], new Set())).toEqual([]);
  });

  it("blocks duplicate sync IDs", () => {
    expect(pipelineDeployInvalidTimeSeriesSyncOutputs([definition, { ...definition }], [output], new Set(["measurements"]))).toHaveLength(2);
  });
});
