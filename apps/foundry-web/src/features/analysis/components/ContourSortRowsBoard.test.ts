import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  compareContourSortValues,
  contourDefaultSortRowsState,
  contourSortRowsTable
} from "./ContourSortRowsBoard";

const table: DatasetPreviewTable = {
  columns: [
    { id: "name", label: "name", type: "string" },
    { id: "house_code", label: "house_code", type: "integer" },
    { id: "vibe", label: "vibe", type: "string" }
  ],
  rows: [
    { name: "Gamma", house_code: "30", vibe: "warm" },
    { name: "alpha", house_code: "10", vibe: "" },
    { name: "Beta", house_code: "20", vibe: "cool" }
  ],
  totalRows: 3
};

describe("ContourSortRowsBoard model", () => {
  it("defaults to the first column", () => {
    expect(contourDefaultSortRowsState(table)).toEqual({
      columnId: "name",
      direction: "ascending",
      saved: false
    });
  });

  it("leaves the table unchanged until saved", () => {
    expect(contourSortRowsTable(table, {
      columnId: "house_code",
      direction: "ascending",
      saved: false
    })).toBe(table);
  });

  it("sorts strings case-insensitively", () => {
    const sorted = contourSortRowsTable(table, {
      columnId: "name",
      direction: "ascending",
      saved: true
    });
    expect(sorted.rows.map((row) => row.name)).toEqual(["alpha", "Beta", "Gamma"]);
  });

  it("sorts numeric-looking values descending", () => {
    const sorted = contourSortRowsTable(table, {
      columnId: "house_code",
      direction: "descending",
      saved: true
    });
    expect(sorted.rows.map((row) => row.house_code)).toEqual(["30", "20", "10"]);
  });

  it("keeps empty values last in both directions", () => {
    expect(compareContourSortValues("", "warm", "ascending")).toBe(1);
    expect(compareContourSortValues("", "warm", "descending")).toBe(1);
  });
});
