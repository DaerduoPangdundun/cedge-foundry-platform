import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourDefaultReorderColumnsState,
  contourReorderChanged,
  contourReorderColumnsTable
} from "./ContourReorderColumnsBoard";

describe("ContourReorderColumnsBoard", () => {
  it("reorders columns without changing row values after save", () => {
    const reordered = contourReorderColumnsTable(sourceTable, {
      columnOrder: ["location", "name", "house_code"],
      saved: true
    });

    expect(reordered.columns.map((column) => column.id)).toEqual(["location", "name", "house_code"]);
    expect(reordered.rows).toEqual([
      {
        location: "Transylvania",
        name: "Blood Manor",
        house_code: "H-001"
      }
    ]);
    expect(reordered.totalRows).toBe(1);
  });

  it("keeps missing new columns at the end of the projected order", () => {
    const reordered = contourReorderColumnsTable(sourceTable, {
      columnOrder: ["name"],
      saved: true
    });

    expect(reordered.columns.map((column) => column.id)).toEqual(["name", "house_code", "location"]);
  });

  it("detects whether the current order differs from the source table", () => {
    expect(contourReorderChanged(sourceTable, contourDefaultReorderColumnsState(sourceTable))).toBe(false);
    expect(contourReorderChanged(sourceTable, { columnOrder: ["name", "house_code", "location"], saved: false })).toBe(true);
  });
});

const sourceTable: DatasetPreviewTable = {
  columns: [
    { id: "house_code", label: "house_code", type: "string" },
    { id: "name", label: "name", type: "string" },
    { id: "location", label: "location", type: "string" }
  ],
  rows: [
    {
      house_code: "H-001",
      name: "Blood Manor",
      location: "Transylvania"
    }
  ],
  totalRows: 1
};
