// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import type { SqlStudioTable } from "#shared/sql-studio";
import {
  clearSqlStudioTableRouteTarget,
  consumeSqlStudioTableRouteTarget,
  setSqlStudioTableRouteTarget,
  sqlStudioStarterQueryForTable,
  sqlStudioTableForRouteTarget,
  sqlStudioTableRouteTargetFromHref,
  sqlStudioUrlWithoutTableRouteTarget,
  sqlStudioUrlWithTableRouteTarget
} from "./sqlStudioRoute";

describe("sqlStudio route helpers", () => {
  it("reads the table route target as a one-shot SQL Studio command", () => {
    const href = "http://127.0.0.1:5174/foundry/?section=sqlStudio&sqlTable=windchill_wrs_core_entityset_docmgmt_documents";

    expect(sqlStudioTableRouteTargetFromHref(href)).toBe("windchill_wrs_core_entityset_docmgmt_documents");
  });

  it("can clear a one-shot table target while keeping the SQL Studio route", () => {
    const href = "http://127.0.0.1:5174/foundry/?section=sqlStudio&sqlTable=windchill_wrs_core_entityset_docmgmt_documents";

    expect(sqlStudioUrlWithoutTableRouteTarget(href)).toBe("/foundry/?section=sqlStudio");
  });

  it("can set a table target while keeping the active project route", () => {
    const href = "http://127.0.0.1:5174/foundry/?section=sqlStudio&projectId=project-demo-3149a44b";

    expect(sqlStudioUrlWithTableRouteTarget(href, "windchill_wrs_core_entityset_prodmgmt_parts"))
      .toBe("/foundry/?section=sqlStudio&projectId=project-demo-3149a44b&sqlTable=windchill_wrs_core_entityset_prodmgmt_parts");
  });

  it("clears only the one-shot table target and keeps project scope", () => {
    const href = "http://127.0.0.1:5174/foundry/?section=sqlStudio&projectId=project-demo-3149a44b&sqlTable=windchill_wrs_core_entityset_dataadmin_containers";

    expect(sqlStudioUrlWithoutTableRouteTarget(href))
      .toBe("/foundry/?section=sqlStudio&projectId=project-demo-3149a44b");
  });

  it("sets a one-shot table target without dropping project scope", () => {
    window.history.replaceState(null, "", "/foundry/?section=sqlStudio&projectId=project-demo-3149a44b");

    setSqlStudioTableRouteTarget("windchill_wrs_core_entityset_prodmgmt_parts");

    expect(window.location.search)
      .toBe("?section=sqlStudio&projectId=project-demo-3149a44b&sqlTable=windchill_wrs_core_entityset_prodmgmt_parts");
  });

  it("consumes the one-shot table route target without dropping project scope", () => {
    window.history.replaceState(null, "", "/foundry/?section=sqlStudio&projectId=project-demo-3149a44b&sqlTable=windchill_wrs_core_entityset_dataadmin_containers");

    clearSqlStudioTableRouteTarget();

    expect(window.location.search).toBe("?section=sqlStudio&projectId=project-demo-3149a44b");
  });

  it("resolves and consumes an available routed table", () => {
    window.history.replaceState(null, "", "/foundry/?section=sqlStudio&projectId=project-demo-3149a44b&sqlTable=windchill_wrs_core_entityset_docmgmt_documents");

    const resolution = consumeSqlStudioTableRouteTarget({
      folders: [{
        id: "raw_data",
        name: "raw_data",
        path: "/Official Demo/official demo project/raw_data",
        tables: [windchillDocumentsTable()]
      }]
    });

    expect(resolution?.table?.id).toBe("windchill_wrs_core_entityset_docmgmt_documents");
    expect(resolution?.tableTarget).toBe("windchill_wrs_core_entityset_docmgmt_documents");
    expect(window.location.search).toBe("?section=sqlStudio&projectId=project-demo-3149a44b");
  });

  it("consumes an unavailable routed table instead of retrying it on every workspace refresh", () => {
    window.history.replaceState(null, "", "/foundry/?section=sqlStudio&projectId=project-demo-3149a44b&sqlTable=missing_table");

    const resolution = consumeSqlStudioTableRouteTarget({ folders: [] });

    expect(resolution).toEqual({ table: null, tableTarget: "missing_table" });
    expect(window.location.search).toBe("?section=sqlStudio&projectId=project-demo-3149a44b");
  });

  it("resolves a routed mirror table and builds a starter query", () => {
    const table = sqlStudioTableForRouteTarget({
      folders: [{
        id: "raw_data",
        name: "raw_data",
        path: "/Official Demo/official demo project/raw_data",
        tables: [windchillDocumentsTable()]
      }]
    }, "windchill_wrs_core_entityset_docmgmt_documents");

    expect(table?.rid).toBe("ri.foundry.main.dataset.windchill_wrs_core_entityset_docmgmt_documents");
    expect(sqlStudioStarterQueryForTable(table!)).toBe([
      "SELECT *",
      "FROM `ri.foundry.main.dataset.windchill_wrs_core_entityset_docmgmt_documents`",
      "LIMIT 100;"
    ].join("\n"));
  });
});

function windchillDocumentsTable(): SqlStudioTable {
  return {
    id: "windchill_wrs_core_entityset_docmgmt_documents",
    name: "Windchill Documents",
    path: "/Official Demo/official demo project/raw_data/windchill_wrs_core_entityset_docmgmt_documents",
    folder: "raw_data",
    rid: "ri.foundry.main.dataset.windchill_wrs_core_entityset_docmgmt_documents",
    rowCount: 25,
    sizeLabel: "25 rows",
    createdAt: "2026-07-05T16:53:51.695Z",
    updatedAt: "2026-07-05T16:53:51.695Z",
    columns: [
      { id: "number", label: "number", type: "string" },
      { id: "name", label: "name", type: "string" }
    ],
    rows: []
  };
}
