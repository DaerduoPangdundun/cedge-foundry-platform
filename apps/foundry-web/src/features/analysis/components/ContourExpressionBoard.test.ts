import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  DEFAULT_CONTOUR_INSPECTION_EXPRESSION_STATE,
  DEFAULT_CONTOUR_EXPRESSION_STATE,
  contourExpressionTable,
  contourParameterExpression
} from "./ContourExpressionBoard";

describe("contourExpressionTable", () => {
  it("adds an average purity derived column after the expression board is saved", () => {
    const projected = contourExpressionTable(partsEquipmentTable, {
      ...DEFAULT_CONTOUR_EXPRESSION_STATE,
      saved: true
    });

    expect(projected.columns.map((column) => column.id)).toContain("average_purity");
    expect(projected.rows[0]).toMatchObject({
      part_id: "PART-001",
      average_purity: "89.0"
    });
  });

  it("adds a conditional text flag column after the expression board is saved", () => {
    const projected = contourExpressionTable(partsEquipmentTable, {
      columnName: "strength_flag",
      expression: "if(part_strength >= 92, \"high\", \"review\")",
      saved: true
    });

    expect(projected.columns.find((column) => column.id === "strength_flag")).toMatchObject({
      type: "string"
    });
    expect(projected.rows.map((row) => row.strength_flag)).toEqual(["review", "high"]);
  });

  it("adds a CASE-based inspection alert column that depends on prior derived values", () => {
    const projected = contourExpressionTable(inspectionTable, {
      ...DEFAULT_CONTOUR_INSPECTION_EXPRESSION_STATE,
      saved: true
    });

    expect(projected.columns.find((column) => column.id === "inspection_alert")).toMatchObject({
      type: "string"
    });
    expect(projected.rows.map((row) => row.inspection_alert)).toEqual(["high", "medium", "low"]);
  });

  it("adds a parameter-backed column from a saved Plant parameter", () => {
    const projected = contourExpressionTable(partsEquipmentTable, {
      columnName: "selected_plant",
      expression: contourParameterExpression({ name: "Plant" }),
      saved: true
    }, [{
      id: "plant",
      name: "Plant",
      defaultValue: "Austin",
      type: "String",
      savedAt: "2026-06-15T00:00:00.000Z"
    }]);

    expect(projected.columns.find((column) => column.id === "selected_plant")).toMatchObject({
      type: "string"
    });
    expect(projected.rows.map((row) => row.selected_plant)).toEqual(["Austin", "Austin"]);
  });
});

const partsEquipmentTable: DatasetPreviewTable = {
  columns: [
    { id: "part_id", label: "part_id", type: "string" },
    { id: "part_purity", label: "part_purity", type: "double" },
    { id: "equipment_capacity", label: "equipment_capacity", type: "integer" },
    { id: "part_strength", label: "part_strength", type: "double" }
  ],
  rows: [
    {
      part_id: "PART-001",
      part_purity: "83",
      equipment_capacity: "95",
      part_strength: "88"
    },
    {
      part_id: "PART-002",
      part_purity: "91",
      equipment_capacity: "96",
      part_strength: "94"
    }
  ],
  totalRows: 2
};

const inspectionTable: DatasetPreviewTable = {
  columns: [
    { id: "part_id", label: "part_id", type: "string" },
    { id: "avg_purity", label: "avg_purity", type: "double" },
    { id: "equipment_inspection_date", label: "equipment_inspection_date", type: "date" }
  ],
  rows: [
    {
      part_id: "PART-001",
      avg_purity: "0.88",
      equipment_inspection_date: "2024-01-15"
    },
    {
      part_id: "PART-002",
      avg_purity: "0.93",
      equipment_inspection_date: "2024-01-15"
    },
    {
      part_id: "PART-003",
      avg_purity: "0.97",
      equipment_inspection_date: "2026-03-15"
    }
  ],
  totalRows: 3
};
