import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourUngroupRowsTable,
  type ContourUngroupRowsState
} from "./ContourUngroupRowsBoard";

describe("contourUngroupRowsTable", () => {
  it("expands separated cell values into individual rows", () => {
    const table: DatasetPreviewTable = {
      columns: [
        { id: "house_code", label: "house_code", type: "string" },
        { id: "tags", label: "tags", type: "string" }
      ],
      rows: [
        { house_code: "H-001", tags: "gothic, manor" },
        { house_code: "H-002", tags: "crypt" }
      ],
      totalRows: 2
    };
    const state: ContourUngroupRowsState = {
      sourceColumnId: "tags",
      separator: ",",
      keepEmptyValues: false,
      saved: true
    };

    expect(contourUngroupRowsTable(table, state)).toEqual({
      columns: table.columns,
      rows: [
        { house_code: "H-001", tags: "gothic" },
        { house_code: "H-001", tags: "manor" },
        { house_code: "H-002", tags: "crypt" }
      ],
      totalRows: 3
    });
  });
});
