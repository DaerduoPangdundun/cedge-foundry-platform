import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourDefaultSplitColumnState,
  contourSplitColumnTable
} from "./ContourSplitColumnBoard";

describe("ContourSplitColumnBoard model helpers", () => {
  it("keeps the source table unchanged until the board is saved", () => {
    const state = contourDefaultSplitColumnState(sampleTable);

    expect(contourSplitColumnTable(sampleTable, state)).toBe(sampleTable);
  });

  it("appends string columns split from the selected source column after save", () => {
    const result = contourSplitColumnTable(sampleTable, {
      sourceColumnId: "house_label",
      separator: " - ",
      outputColumnPrefix: "house_label_part",
      outputColumnCount: 2,
      saved: true
    });

    expect(result.columns.slice(-2)).toEqual([
      { id: "house_label_part_1", label: "house_label_part_1", type: "string" },
      { id: "house_label_part_2", label: "house_label_part_2", type: "string" }
    ]);
    expect(result.rows).toMatchObject([
      { house_label: "H1 - Blood Manor", house_label_part_1: "H1", house_label_part_2: "Blood Manor" },
      { house_label: "H2 - Ash Library", house_label_part_1: "H2", house_label_part_2: "Ash Library" }
    ]);
  });
});

const sampleTable: DatasetPreviewTable = {
  columns: [
    { id: "house_label", label: "house_label", type: "string" },
    { id: "capacity", label: "capacity", type: "integer" }
  ],
  rows: [
    { house_label: "H1 - Blood Manor", capacity: "4" },
    { house_label: "H2 - Ash Library", capacity: "6" }
  ],
  totalRows: 2
};
