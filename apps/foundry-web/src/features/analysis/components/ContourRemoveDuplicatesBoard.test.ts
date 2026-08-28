import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourDefaultRemoveDuplicatesState,
  contourRemoveDuplicatesRemovedCount,
  contourRemoveDuplicatesTable
} from "./ContourRemoveDuplicatesBoard";

const table: DatasetPreviewTable = {
  columns: [
    { id: "house_code", label: "house_code", type: "string" },
    { id: "name", label: "name", type: "string" },
    { id: "capacity", label: "capacity", type: "integer" }
  ],
  rows: [
    { house_code: "H-001", name: "Blood Manor", capacity: "10" },
    { house_code: "H-001", name: "Blood Manor", capacity: "10" },
    { house_code: "H-002", name: "Blood Manor", capacity: "12" },
    { house_code: "H-003", name: "Whispering Estate", capacity: "3" }
  ],
  totalRows: 4
};

describe("ContourRemoveDuplicatesBoard model", () => {
  it("defaults to comparing all columns", () => {
    expect(contourDefaultRemoveDuplicatesState(table)).toEqual({
      columnIds: ["house_code", "name", "capacity"],
      useAllColumns: true,
      saved: false
    });
  });

  it("leaves rows unchanged until saved", () => {
    expect(contourRemoveDuplicatesTable(table, {
      columnIds: ["name"],
      useAllColumns: false,
      saved: false
    })).toBe(table);
  });

  it("removes exact duplicate rows when comparing all columns", () => {
    const deduped = contourRemoveDuplicatesTable(table, {
      columnIds: [],
      useAllColumns: true,
      saved: true
    });
    expect(deduped.rows).toHaveLength(3);
    expect(deduped.totalRows).toBe(3);
    expect(contourRemoveDuplicatesRemovedCount(table, {
      columnIds: [],
      useAllColumns: true,
      saved: true
    })).toBe(1);
  });

  it("can compare a selected subset of columns", () => {
    const deduped = contourRemoveDuplicatesTable(table, {
      columnIds: ["name"],
      useAllColumns: false,
      saved: true
    });
    expect(deduped.rows.map((row) => row.name)).toEqual(["Blood Manor", "Whispering Estate"]);
  });
});
