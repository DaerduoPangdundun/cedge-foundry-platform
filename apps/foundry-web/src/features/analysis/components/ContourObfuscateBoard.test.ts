import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { describe, expect, it } from "vitest";
import {
  contourDefaultObfuscateState,
  contourObfuscateTable,
  contourObfuscateValue
} from "./ContourObfuscateBoard";

describe("ContourObfuscateBoard model helpers", () => {
  it("defaults to the first string column", () => {
    const state = contourDefaultObfuscateState(sampleTable);

    expect(state).toEqual({
      columnId: "house_id",
      mode: "hash",
      saved: false
    });
    expect(contourObfuscateTable(sampleTable, state)).toBe(sampleTable);
  });

  it("hashes the selected column after save", () => {
    const result = contourObfuscateTable(sampleTable, {
      columnId: "resident_name",
      mode: "hash",
      saved: true
    });

    expect(result.columns).toEqual(sampleTable.columns);
    expect(result.rows[0].resident_name).toMatch(/^sha256:[0-9a-f]{8}$/);
    expect(result.rows[0].house_id).toBe("H-001");
  });

  it("masks the selected column after save", () => {
    const result = contourObfuscateTable(sampleTable, {
      columnId: "resident_name",
      mode: "mask",
      saved: true
    });

    expect(result.rows[0].resident_name).toBe("A**********e");
    expect(result.rows[1].resident_name).toBe("B*********e");
  });

  it("produces stable preview obfuscation values", () => {
    expect(contourObfuscateValue("Ariadne", "hash")).toBe(contourObfuscateValue("Ariadne", "hash"));
    expect(contourObfuscateValue("Ariadne", "mask")).toBe("A*****e");
  });
});

const sampleTable: DatasetPreviewTable = {
  columns: [
    { id: "house_id", label: "house_id", type: "string" },
    { id: "resident_name", label: "resident_name", type: "string" },
    { id: "capacity", label: "capacity", type: "integer" }
  ],
  rows: [
    { house_id: "H-001", resident_name: "Ariadne Vane", capacity: "12" },
    { house_id: "H-002", resident_name: "Basil Crane", capacity: "8" }
  ],
  totalRows: 2
};
