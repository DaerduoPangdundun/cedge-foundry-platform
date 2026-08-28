import { describe, expect, it } from "vitest";
import type { SqlStudioHistoryItem, SqlStudioTable } from "#shared/sql-studio";
import { sqlStudioHistoryTargetsTable } from "./sqlStudioHistory";

const table = {
  id: "windchill_parts",
  name: "Windchill Parts",
  path: "/Demo/raw_data/Windchill Parts",
  folder: "raw_data",
  rid: "ri.foundry.main.dataset.windchill_parts",
  columns: [],
  rows: [],
  createdAt: "2026-07-10T00:00:00.000Z",
  updatedAt: "2026-07-10T00:00:00.000Z",
  rowCount: 0,
  sizeLabel: "0 B"
} satisfies SqlStudioTable;

function history(overrides: Partial<SqlStudioHistoryItem>): SqlStudioHistoryItem {
  return {
    id: "history-1",
    label: "Query executed",
    status: "succeeded",
    durationMs: 100,
    startedAt: "2026-07-10T00:00:00.000Z",
    ...overrides
  };
}

describe("sqlStudioHistoryTargetsTable", () => {
  it("uses persisted source and result table identifiers as the primary contract", () => {
    expect(sqlStudioHistoryTargetsTable(history({ sourceTableId: table.id }), table)).toBe(true);
    expect(sqlStudioHistoryTargetsTable(history({ resultTableId: table.id }), table)).toBe(true);
    expect(sqlStudioHistoryTargetsTable(history({ sourceTableId: "windchill_documents", sql: `SELECT * FROM \`${table.rid}\`` }), table)).toBe(false);
  });

  it("supports exact legacy SQL references without matching similar table names", () => {
    expect(sqlStudioHistoryTargetsTable(history({ sql: `SELECT * FROM \`${table.rid}\`` }), table)).toBe(true);
    expect(sqlStudioHistoryTargetsTable(history({ sql: "SELECT * FROM windchill_parts" }), table)).toBe(true);
    expect(sqlStudioHistoryTargetsTable(history({ sql: "SELECT * FROM windchill_parts_archive" }), table)).toBe(false);
  });
});
