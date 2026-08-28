import { describe, expect, it } from "vitest";
import type { SqlStudioTable, SqlStudioWorkspaceResponse } from "#shared/sql-studio";
import {
  filterSqlStudioTableRows,
  hydrateSqlStudioWorkspaceTable,
  resultCsv,
  sqlStudioDisplayValue,
  sqlStudioResultCanOpenDatasetPreview
} from "./sqlStudioResultData";

describe("hydrateSqlStudioWorkspaceTable", () => {
  it("replaces only the requested summary table with its hydrated rows", () => {
    const summaryTable = table("target", []);
    const untouchedTable = table("other", []);
    const workspace = {
      ok: true,
      kind: "sql_studio_workspace",
      generatedAt: "2026-07-22T00:00:00.000Z",
      project: { id: "project-one", name: "Project One", path: "/Project One", owner: "owner" },
      folders: [{ id: "raw_data", name: "raw_data", path: "/Project One/raw_data", tables: [summaryTable, untouchedTable] }],
      worksheets: [],
      history: [],
      builds: [],
      lineage: { nodes: [], edges: [] }
    } satisfies SqlStudioWorkspaceResponse;
    const hydrated = table("target", [{ id: "row-one" }]);

    const result = hydrateSqlStudioWorkspaceTable(workspace, hydrated);

    expect(result.folders[0]?.tables[0]?.rows).toEqual([{ id: "row-one" }]);
    expect(result.folders[0]?.tables[1]).toBe(untouchedTable);
    expect(workspace.folders[0]?.tables[0]?.rows).toEqual([]);
  });
});

describe("sqlStudioResultCanOpenDatasetPreview", () => {
  it("keeps persisted datasets navigable", () => {
    expect(sqlStudioResultCanOpenDatasetPreview(table("target", []))).toBe(true);
  });

  it("does not expose a dead dataset-preview action for temporary CTE results", () => {
    expect(sqlStudioResultCanOpenDatasetPreview({
      ...table("summary", []),
      path: "sql-studio://cte/summary",
      rid: "ri.foundry.sql-studio.cte.summary",
      updatedVia: "SQL Studio CTE"
    })).toBe(false);
  });

  it("does not expose a dataset action for the system function catalog", () => {
    expect(sqlStudioResultCanOpenDatasetPreview({
      ...table("__sql_studio_functions", []),
      name: "SQL functions",
      path: "/system/sql/functions",
      rid: "ri.foundry.main.sql-function-catalog",
      updatedVia: "SQL Studio function catalog"
    })).toBe(false);
  });
});

describe("SQL complex result values", () => {
  it("renders and exports arrays and maps as unambiguous JSON", () => {
    const complex = {
      ...table("complex", [{
        values: [1, null, "a"],
        attributes: { color: "blue", count: 2 }
      }]),
      columns: [
        { id: "values", label: "values", type: "array" as const },
        { id: "attributes", label: "attributes", type: "map" as const }
      ]
    };

    expect(sqlStudioDisplayValue(complex.rows[0]?.values)).toBe("[1,null,\"a\"]");
    expect(sqlStudioDisplayValue(complex.rows[0]?.attributes)).toBe("{\"color\":\"blue\",\"count\":2}");
    expect(resultCsv(complex)).toBe(
      "values,attributes\r\n\"[1,null,\"\"a\"\"]\",\"{\"\"color\"\":\"\"blue\"\",\"\"count\"\":2}\""
    );
  });

  it("filters complex cells using their JSON representation", () => {
    const complex = {
      ...table("complex", [{ values: ["ready", "review"] }]),
      columns: [{ id: "values", label: "values", type: "array" as const }]
    };

    expect(filterSqlStudioTableRows(complex, "review")).toHaveLength(1);
    expect(filterSqlStudioTableRows(complex, "missing")).toHaveLength(0);
  });
});

function table(id: string, rows: SqlStudioTable["rows"]): SqlStudioTable {
  return {
    id,
    name: id,
    path: `/Project One/raw_data/${id}`,
    folder: "raw_data",
    rid: `ri.foundry.main.dataset.${id}`,
    columns: [{ id: "id", label: "id", type: "string" }],
    rows,
    createdAt: "2026-07-22T00:00:00.000Z",
    updatedAt: "2026-07-22T00:00:00.000Z",
    rowCount: rows.length || 1,
    sizeLabel: "1 KB"
  };
}
