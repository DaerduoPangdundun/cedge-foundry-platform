import { describe, expect, it } from "vitest";
import type { DatasetPreviewTable } from "../dataset-preview/domain/datasetPreviewModel";
import { buildContourJoinedTable } from "./ContourJoinTableModel";
import type { ContourJoinSaveConfig } from "./components/ContourJoinPanels";

describe("buildContourJoinedTable", () => {
  it("treats Add columns as a left join", () => {
    const table = buildContourJoinedTable(sourceTable, "equipment", ["equipment_name"], joinConfig, "addColumns");

    expect(table.rows).toHaveLength(3);
    expect(table.rows[0].equipment_name).toBe("CNC Mill 01");
    expect(table.rows[1].equipment_name).toBe("Inspection Cell 03");
    expect(table.rows[2].equipment_name).toBe("");
  });

  it("treats Intersection as an inner join", () => {
    const table = buildContourJoinedTable(sourceTable, "equipment", ["equipment_name"], joinConfig, "intersection");

    expect(table.rows).toHaveLength(2);
    expect(table.rows.map((row) => row.part_id)).toEqual(["P-1", "P-2"]);
  });

  it("treats Switch to dataset as a right join", () => {
    const table = buildContourJoinedTable(sourceTable, "equipment", ["equipment_id", "equipment_name"], joinConfig, "switchToDataset");

    expect(table.rows).toHaveLength(6);
    expect(table.rows[0].part_id).toBe("P-1");
    expect(table.rows[2].part_id).toBe("");
    expect(table.rows[2].equipment_id).toBe("EQUIP002");
  });

  it("treats Incorporate all data as a full join", () => {
    const table = buildContourJoinedTable(sourceTable, "equipment", ["equipment_id", "equipment_name"], joinConfig, "fullJoin");

    expect(table.rows).toHaveLength(7);
    expect(table.rows[2].part_id).toBe("P-3");
    expect(table.rows[2].equipment_id).toBe("");
    expect(table.rows[3].part_id).toBe("");
    expect(table.rows[3].equipment_id).toBe("EQUIP002");
  });

  it("removes duplicate incoming rows by the configured join key", () => {
    const withDuplicates = buildContourJoinedTable(
      sourceTable,
      "equipment duplicates",
      ["equipment_id", "equipment_name", "equipment_inspection_id"],
      joinConfig,
      "intersection"
    );
    const deduped = buildContourJoinedTable(
      sourceTable,
      "equipment duplicates",
      ["equipment_id", "equipment_name", "equipment_inspection_id"],
      { ...joinConfig, removeDuplicateIncomingRows: true },
      "intersection"
    );

    expect(withDuplicates.rows).toHaveLength(3);
    expect(withDuplicates.rows.filter((row) => row.part_id === "P-2").map((row) => row.equipment_inspection_id)).toEqual([
      "INSP-0103",
      "INSP-0103-B"
    ]);
    expect(deduped.rows).toHaveLength(2);
    expect(deduped.rows.filter((row) => row.part_id === "P-2").map((row) => row.equipment_inspection_id)).toEqual([
      "INSP-0103"
    ]);
  });
});

const joinConfig: ContourJoinSaveConfig = {
  incomingColumns: ["equipment_id", "equipment_name"],
  matchMode: "all",
  matchConditions: [{
    id: "match-1",
    currentColumn: "eq_id",
    incomingColumn: "equipment_id"
  }],
  incomingPrefixEnabled: false,
  incomingPrefix: "",
  removeDuplicateIncomingRows: false
};

const sourceTable: DatasetPreviewTable = {
  columns: [
    { id: "part_id", label: "part_id", type: "string" },
    { id: "eq_id", label: "eq_id", type: "string" }
  ],
  rows: [
    { part_id: "P-1", eq_id: "EQUIP001" },
    { part_id: "P-2", eq_id: "EQUIP003" },
    { part_id: "P-3", eq_id: "EQUIP999" }
  ],
  totalRows: 3
};
