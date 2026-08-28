import { describe, expect, it } from "vitest";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import {
  lengthBuckets,
  previewColumnIndex,
  profileRows,
  sortRows,
  valueFrequencies
} from "./pipelinePreviewTableUtils";

const columns: PipelinePreviewColumn[] = [
  { key: "name", label: "Name", type: "String" },
  { key: "segment", label: "Segment", type: "String" },
  { key: "score", label: "Score", type: "Double" }
];

const rows = [
  ["Ana", "enterprise", "20"],
  ["Ben", "midmarket", "5"],
  ["Cal", "enterprise", "12"],
  ["Dia", "null", ""]
];

describe("pipelinePreviewTableUtils", () => {
  it("filters and sorts preview rows by column keys", () => {
    const filtered = profileRows(rows, [{ columnKey: "segment", mode: "include", values: ["enterprise"] }], columns);
    const sorted = sortRows(filtered, { columnKey: "score", direction: "desc" }, columns);

    expect(sorted.map((row) => row[0])).toEqual(["Ana", "Cal"]);
  });

  it("excludes selected profile values from preview rows", () => {
    const filtered = profileRows(rows, [{ columnKey: "segment", mode: "exclude", values: ["enterprise"] }], columns);

    expect(filtered.map((row) => row[0])).toEqual(["Ben", "Dia"]);
  });

  it("profiles values and lengths while ignoring blank/null cells", () => {
    const segmentIndex = previewColumnIndex(columns, "segment");

    expect(valueFrequencies(rows, segmentIndex)).toEqual([
      { value: "enterprise", count: 2 },
      { value: "midmarket", count: 1 }
    ]);
    expect(lengthBuckets(rows, segmentIndex)).toEqual([
      { value: "9", count: 1 },
      { value: "10", count: 2 }
    ]);
  });
});
