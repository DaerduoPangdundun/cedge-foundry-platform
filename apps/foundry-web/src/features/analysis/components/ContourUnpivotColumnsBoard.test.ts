import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourDefaultUnpivotColumnsState,
  contourUnpivotColumnsTable,
  contourUnpivotValueColumns
} from "./ContourUnpivotColumnsBoard";

describe("ContourUnpivotColumnsBoard model", () => {
  it("defaults to numeric columns when available", () => {
    const state = contourDefaultUnpivotColumnsState(table);

    expect(state.valueColumnIds).toEqual(["capacity", "average_purity"]);
    expect(state.nameColumnId).toBe("column_name");
    expect(state.valueColumnId).toBe("column_value");
  });

  it("turns selected columns into name and value rows", () => {
    const result = contourUnpivotColumnsTable(table, {
      valueColumnIds: ["capacity", "average_purity"],
      nameColumnId: "metric",
      valueColumnId: "metric_value",
      saved: true
    });

    expect(result.columns.map((column) => column.id)).toEqual(["house_code", "name", "metric", "metric_value"]);
    expect(result.rows).toEqual([
      { house_code: "10", name: "House A", metric: "capacity", metric_value: "120" },
      { house_code: "10", name: "House A", metric: "average_purity", metric_value: "91.5" },
      { house_code: "20", name: "House B", metric: "capacity", metric_value: "80" },
      { house_code: "20", name: "House B", metric: "average_purity", metric_value: "88.25" }
    ]);
    expect(result.totalRows).toBe(4);
  });

  it("does not change the table until saved", () => {
    const result = contourUnpivotColumnsTable(table, {
      valueColumnIds: ["capacity"],
      nameColumnId: "metric",
      valueColumnId: "metric_value",
      saved: false
    });

    expect(result).toBe(table);
  });

  it("ignores column ids that are not in the current table", () => {
    const state = {
      valueColumnIds: ["missing_column", "capacity"],
      nameColumnId: "metric",
      valueColumnId: "metric_value",
      saved: true
    };

    expect(contourUnpivotValueColumns(table, state).map((column) => column.id)).toEqual(["capacity"]);
    expect(contourUnpivotColumnsTable(table, state).rows).toHaveLength(2);
  });

  it("falls back to default columns when a restored state has no matching columns", () => {
    const state = {
      valueColumnIds: ["missing_a", "missing_b"],
      nameColumnId: "metric",
      valueColumnId: "metric_value",
      saved: true
    };

    expect(contourUnpivotValueColumns(table, state).map((column) => column.id)).toEqual(["capacity", "average_purity"]);
    expect(contourUnpivotColumnsTable(table, state).rows).toHaveLength(4);
  });
});

const table: DatasetPreviewTable = {
  columns: [
    { id: "house_code", label: "house_code", type: "string" },
    { id: "name", label: "name", type: "string" },
    { id: "capacity", label: "capacity", type: "integer" },
    { id: "average_purity", label: "average_purity", type: "double" }
  ],
  rows: [
    { house_code: "10", name: "House A", capacity: "120", average_purity: "91.5" },
    { house_code: "20", name: "House B", capacity: "80", average_purity: "88.25" }
  ],
  totalRows: 2
};
