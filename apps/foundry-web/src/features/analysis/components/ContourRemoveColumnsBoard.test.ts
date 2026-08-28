import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourDefaultRemoveColumnsState,
  contourRemoveColumnsTable
} from "./ContourRemoveColumnsBoard";

describe("ContourRemoveColumnsBoard model helpers", () => {
  it("keeps the source table unchanged until the board is saved", () => {
    const state = contourDefaultRemoveColumnsState(sampleTable);

    expect(contourRemoveColumnsTable(sampleTable, state)).toBe(sampleTable);
  });

  it("removes selected columns after save", () => {
    const result = contourRemoveColumnsTable(sampleTable, {
      removedColumnIds: ["capacity"],
      saved: true
    });

    expect(result.columns).toEqual([
      { id: "house_id", label: "house_id", type: "string" },
      { id: "name", label: "name", type: "string" }
    ]);
    expect(result.rows).toEqual([
      { house_id: "H1", name: "Blood Manor" },
      { house_id: "H2", name: "Ash Library" }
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
