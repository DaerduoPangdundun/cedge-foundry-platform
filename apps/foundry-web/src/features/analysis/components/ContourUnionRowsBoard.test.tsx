import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourDefaultUnionRowsState,
  contourUnionRowsTable
} from "./ContourUnionRowsBoard";

describe("contourUnionRowsTable", () => {
  it("removes matching rows for set math subtraction", () => {
    const result = contourUnionRowsTable(sourceTable, {
      ...contourDefaultUnionRowsState("setMath"),
      mode: "removeRows",
      saved: true,
      selectedDatasetName: "blocked houses"
    });

    expect(result.rows).toHaveLength(0);
  });

  it("keeps matching rows for set math intersection", () => {
    const result = contourUnionRowsTable(sourceTable, {
      ...contourDefaultUnionRowsState("setMath"),
      mode: "intersectRows",
      saved: true,
      selectedDatasetName: "approved houses"
    });

    expect(result.rows.map((row) => row.name)).toEqual(["Blood Manor", "The Wicker Hollow"]);
  });
});

const sourceTable: DatasetPreviewTable = {
  columns: [
    { id: "house_code", label: "house_code", type: "string" },
    { id: "name", label: "name", type: "string" }
  ],
  rows: [
    { house_code: "sha256:8feb83b2", name: "Blood Manor" },
    { house_code: "sha256:8eeb821f", name: "The Wicker Hollow" }
  ],
  totalRows: 2
};
