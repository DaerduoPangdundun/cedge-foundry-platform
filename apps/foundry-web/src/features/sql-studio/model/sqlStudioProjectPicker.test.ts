import { describe, expect, it } from "vitest";
import type { SqlStudioWorkspaceResponse } from "#shared/sql-studio";
import {
  SQL_STUDIO_PROJECT_PICKER_CURRENT_SPACE_ID,
  createSqlStudioProjectPickerItems,
  deriveSqlStudioProjectPickerView,
  selectSqlStudioProjectPickerItem,
  sqlStudioProjectPickerRootItemId
} from "./sqlStudioProjectPicker";

describe("sqlStudioProjectPicker", () => {
  it("uses stable resource identities and never treats a same-name folder as the openable workspace", () => {
    const workspace = projectPickerWorkspace();
    const items = createSqlStudioProjectPickerItems(workspace);
    const sameNameItems = items.filter((item) => item.name === "sql-studio");

    expect(sameNameItems.map((item) => item.id)).toEqual([
      "project:current-project",
      "folder:sql-studio-folder",
      "dataset:ri.foundry.main.dataset.sql-studio"
    ]);
    expect(new Set(sameNameItems.map((item) => item.id)).size).toBe(3);
    expect(selectSqlStudioProjectPickerItem(items, sqlStudioProjectPickerRootItemId(workspace))?.openable).toBe(true);
    expect(selectSqlStudioProjectPickerItem(items, "folder:sql-studio-folder")?.openable).toBe(false);
  });

  it("derives search, type, tag, and count views without using display names as identity", () => {
    const items = createSqlStudioProjectPickerItems(projectPickerWorkspace());
    const view = deriveSqlStudioProjectPickerView(items, {
      spaceId: SQL_STUDIO_PROJECT_PICKER_CURRENT_SPACE_ID,
      navId: "recent",
      query: "monthly",
      typeIds: new Set(["dataset"]),
      tags: new Set(["analytics_tables"])
    });

    expect(view.items.map((item) => item.id)).toEqual(["dataset:ri.foundry.main.dataset.monthly-visits"]);
    expect(view.typeCounts.dataset).toBe(1);
    expect(view.typeCounts.folder).toBe(0);
    expect(view.tagOptions).toEqual(["analytics_tables", "dataset"]);
  });

  it("keeps empty navigation collections explicit", () => {
    const items = createSqlStudioProjectPickerItems(projectPickerWorkspace());
    const view = deriveSqlStudioProjectPickerView(items, {
      spaceId: SQL_STUDIO_PROJECT_PICKER_CURRENT_SPACE_ID,
      navId: "shared",
      query: "",
      typeIds: new Set(),
      tags: new Set()
    });

    expect(view.items).toEqual([]);
    expect(view.tagOptions).toEqual([]);
  });
});

function projectPickerWorkspace(): Pick<SqlStudioWorkspaceResponse, "project" | "folders"> {
  return {
    project: {
      id: "current-project",
      name: "Current Project",
      path: "/Current Projects/Current Project",
      owner: "platform"
    },
    folders: [
      {
        id: "sql-studio-folder",
        name: "sql-studio",
        path: "/Current Projects/Current Project/sql-studio",
        tables: [{
          id: "sql-studio",
          name: "sql-studio",
          path: "/Current Projects/Current Project/sql-studio/sql-studio",
          folder: "raw_data",
          rid: "ri.foundry.main.dataset.sql-studio",
          columns: [],
          rows: [],
          createdAt: "2026-07-17T00:00:00.000Z",
          updatedAt: "2026-07-17T00:00:00.000Z",
          rowCount: 0,
          sizeLabel: "0 B"
        }]
      },
      {
        id: "analytics_tables",
        name: "analytics_tables",
        path: "/Current Projects/Current Project/analytics_tables",
        tables: [{
          id: "monthly-visits",
          name: "Monthly Visits",
          path: "/Current Projects/Current Project/analytics_tables/Monthly Visits",
          folder: "analytics_tables",
          rid: "ri.foundry.main.dataset.monthly-visits",
          columns: [],
          rows: [],
          createdAt: "2026-07-17T00:00:00.000Z",
          updatedAt: "2026-07-17T00:00:00.000Z",
          rowCount: 0,
          sizeLabel: "0 B"
        }]
      }
    ]
  };
}
