import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourDefaultRenameColumnsState,
  contourRenameColumnsTable
} from "./ContourRenameColumnsBoard";

describe("ContourRenameColumnsBoard model helpers", () => {
  it("keeps the source table unchanged until the board is saved", () => {
    const state = contourDefaultRenameColumnsState(sampleTable);

    expect(contourRenameColumnsTable(sampleTable, state)).toBe(sampleTable);
  });

  it("renames selected columns after save", () => {
    const result = contourRenameColumnsTable(sampleTable, {
      renames: { house_id: "house_key", capacity: "room_count" },
      saved: true
    });

    expect(result.columns).toEqual([
      { id: "house_key", label: "house_key", type: "string" },
      { id: "name", label: "name", type: "string" },
      { id: "room_count", label: "room_count", type: "integer" }
    ]);
    expect(result.rows).toEqual([
      { house_key: "H1", name: "Blood Manor", room_count: "4" },
      { house_key: "H2", name: "Ash Library", room_count: "6" }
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
