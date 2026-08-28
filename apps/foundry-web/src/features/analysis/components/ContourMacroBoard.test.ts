import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourDefaultMacroState,
  contourMacroResultColumns,
  contourMacroTable
} from "./ContourMacroBoard";

describe("ContourMacroBoard model", () => {
  it("adds row quality columns with the default macro", () => {
    const state = { ...contourDefaultMacroState(), saved: true };
    const result = contourMacroTable(table, state);

    expect(result.columns.map((column) => column.id)).toEqual([
      "house_code",
      "name",
      "lat",
      "lng",
      "row_number",
      "filled_cells"
    ]);
    expect(result.rows[0]).toMatchObject({ row_number: "1", filled_cells: "4" });
    expect(contourMacroResultColumns(table, state).map((column) => column.id)).toEqual(["row_number", "filled_cells"]);
  });

  it("masks identifier-like values for safe sharing", () => {
    const result = contourMacroTable(table, {
      templateId: "safeSharing",
      saved: true
    });

    expect(result.rows[0].house_code).toBe("sh********b2");
    expect(result.rows[0].name).toBe("Bl*******or");
    expect(result.rows[0].lat).toBe("46.2711");
  });

  it("creates a coordinate pair when latitude and longitude columns exist", () => {
    const result = contourMacroTable(table, {
      templateId: "geoCoordinatePair",
      saved: true
    });

    expect(result.columns.map((column) => column.id)).toContain("coordinate_pair");
    expect(result.rows[0].coordinate_pair).toBe("46.2711, -94.2873");
  });

  it("does not change the table until saved", () => {
    const result = contourMacroTable(table, {
      templateId: "rowQualitySnapshot",
      saved: false
    });

    expect(result).toBe(table);
  });
});

const table: DatasetPreviewTable = {
  columns: [
    { id: "house_code", label: "house_code", type: "string" },
    { id: "name", label: "name", type: "string" },
    { id: "lat", label: "lat", type: "double" },
    { id: "lng", label: "lng", type: "double" }
  ],
  rows: [
    { house_code: "sha256:8feb83b2", name: "Blood Manor", lat: "46.2711", lng: "-94.2873" },
    { house_code: "sha256:8eeb821f", name: "The Wicker Hollow", lat: "48.2773", lng: "8.2150" }
  ],
  totalRows: 2
};
