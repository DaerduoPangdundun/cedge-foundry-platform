import { describe, expect, it } from "vitest";
import type { PipelineLocalOutputRecord, PipelineTimeSeriesSyncOutputDefinition } from "#shared/pipeline";
import {
  newPipelineTimeSeriesSyncOutput,
  pipelineTimeSeriesSyncOutputIssues,
  pipelineTimeSeriesSyncOutputsAreValid
} from "./pipelineTimeSeriesSyncOutputModel";

const output: PipelineLocalOutputRecord = {
  id: "measurements",
  sourceNodeId: "source-measurements",
  targetName: "Measurements",
  createdAt: "2026-08-01T00:00:00.000Z",
  preview: {
    kind: "tabular",
    fileName: "measurements.csv",
    sizeBytes: 10,
    columns: [
      { key: "series", label: "Series", type: "String" },
      { key: "observed_at", label: "Observed", type: "Timestamp" },
      { key: "reading", label: "Reading", type: "Double" }
    ],
    rows: [["engine-1", "2026-08-01T00:00:00Z", "42"]],
    rowCount: 1,
    datasetName: "Measurements"
  }
};

const valid: PipelineTimeSeriesSyncOutputDefinition = {
  syncId: "engine-temperature-sync",
  title: "Engine temperature",
  sourceOutputId: "measurements",
  seriesIdColumnKey: "series",
  timestampColumnKey: "observed_at",
  valueColumnKey: "reading"
};

describe("Pipeline time series sync output model", () => {
  it("creates an honest incomplete definition without inventing mappings", () => {
    expect(newPipelineTimeSeriesSyncOutput([output])).toMatchObject({
      syncId: "",
      sourceOutputId: "measurements",
      seriesIdColumnKey: "",
      timestampColumnKey: "",
      valueColumnKey: ""
    });
    expect(newPipelineTimeSeriesSyncOutput([{ ...output, id: "other" }, output], "measurements")?.sourceOutputId)
      .toBe("measurements");
  });

  it("accepts the official Series ID, Timestamp, and Value contract", () => {
    expect(pipelineTimeSeriesSyncOutputIssues(valid, [output])).toEqual([]);
    expect(pipelineTimeSeriesSyncOutputsAreValid([valid], [output])).toBe(true);
  });

  it("requires units for long timestamps and rejects duplicate points", () => {
    const longOutput = structuredClone(output);
    longOutput.preview.columns[1]!.type = "Long";
    longOutput.preview.rows = [["engine-1", "1722470400000", "42"]];
    expect(pipelineTimeSeriesSyncOutputIssues(valid, [longOutput])).toContain("timestampUnit");
    const duplicateOutput = structuredClone(output);
    duplicateOutput.preview.rows.push([...duplicateOutput.preview.rows[0]!]);
    expect(pipelineTimeSeriesSyncOutputIssues(valid, [duplicateOutput])).toContain("duplicatePoint");
  });
});
