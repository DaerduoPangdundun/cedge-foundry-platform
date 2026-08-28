import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourCombineColumnsTable,
  contourDefaultCombineColumnsState
} from "./ContourCombineColumnsBoard";

describe("ContourCombineColumnsBoard model helpers", () => {
  it("keeps the source table unchanged until the board is saved", () => {
    const state = contourDefaultCombineColumnsState(sampleTable);

    expect(contourCombineColumnsTable(sampleTable, state)).toBe(sampleTable);
  });

  it("appends a combined string column after save", () => {
    const result = contourCombineColumnsTable(sampleTable, {
      leftColumnId: "house_id",
      rightColumnId: "name",
      separator: " - ",
      outputColumnId: "house_label",
      saved: true
    });

    expect(result.columns.at(-1)).toEqual({
      id: "house_label",
      label: "house_label",
      type: "string"
    });
    expect(result.rows).toMatchObject([
      { house_id: "H1", name: "Blood Manor", house_label: "H1 - Blood Manor" },
      { house_id: "H2", name: "Ash Library", house_label: "H2 - Ash Library" }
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
