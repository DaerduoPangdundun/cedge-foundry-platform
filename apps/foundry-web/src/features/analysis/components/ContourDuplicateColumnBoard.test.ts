import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourDefaultDuplicateColumnState,
  contourDuplicateColumnTable
} from "./ContourDuplicateColumnBoard";

describe("ContourDuplicateColumnBoard model helpers", () => {
  it("keeps the source table unchanged until the board is saved", () => {
    const state = contourDefaultDuplicateColumnState(sampleTable);

    expect(contourDuplicateColumnTable(sampleTable, state)).toBe(sampleTable);
  });

  it("appends a duplicate column with the same type and values after save", () => {
    const result = contourDuplicateColumnTable(sampleTable, {
      sourceColumnId: "capacity",
      outputColumnId: "capacity_copy",
      saved: true
    });

    expect(result.columns.at(-1)).toEqual({
      id: "capacity_copy",
      label: "capacity_copy",
      type: "integer"
    });
    expect(result.rows).toMatchObject([
      { house_id: "H1", capacity: "4", capacity_copy: "4" },
      { house_id: "H2", capacity: "6", capacity_copy: "6" }
    ]);
  });
});

const sampleTable: DatasetPreviewTable = {
  columns: [
    { id: "house_id", label: "house_id", type: "string" },
    { id: "name", label: "name", type: "string" },
    { id: "capacity", label: "capacity", type: "integer" }
  ],
  rows: [
    { house_id: "H1", name: "Blood Manor", capacity: "4" },
    { house_id: "H2", name: "Ash Library", capacity: "6" }
  ],
  totalRows: 2
};
