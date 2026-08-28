import { describe, expect, it } from "vitest";
import type { SqlStudioWorksheet } from "#shared/sql-studio";
import {
  sqlStudioActiveWorksheetForSession,
  sqlStudioPrivateWorksheetName,
  sqlStudioVisibleWorksheets,
  sqlStudioWorksheetEditorState,
  sqlStudioWorksheetSharingMode,
  shouldRestoreSqlStudioWorkspaceSession
} from "./sqlStudioSession";

const worksheet: SqlStudioWorksheet = {
  id: "worksheet-one",
  name: "Worksheet one",
  scope: "project",
  location: "analytics_tables",
  sql: "SELECT 1",
  version: 1,
  savedAt: "2026-04-29T14:29:00.000Z",
  versions: [{ version: 1, sql: "SELECT 1", savedAt: "2026-04-29T14:29:00.000Z" }]
};

describe("SQL Studio in-memory drafts", () => {
  it("restores a staged draft as dirty editor state", () => {
    expect(sqlStudioWorksheetEditorState(worksheet, {
      "worksheet-one": "SELECT 2"
    })).toEqual({
      dirty: true,
      sql: "SELECT 2"
    });
  });

  it("uses saved SQL when no draft is staged", () => {
    expect(sqlStudioWorksheetEditorState(worksheet, {})).toEqual({
      dirty: false,
      sql: "SELECT 1"
    });
  });

  it("restores a server-staged draft after a new browser session", () => {
    expect(sqlStudioWorksheetEditorState({
      ...worksheet,
      staged: {
        sql: "SELECT 3",
        stagedAt: "2026-07-29T10:00:00.000Z",
        baseVersion: worksheet.version
      }
    }, {})).toEqual({
      dirty: true,
      sql: "SELECT 3"
    });
  });
});

describe("sqlStudio session helpers", () => {
  it("restores workspace view state only on first load or project change", () => {
    expect(shouldRestoreSqlStudioWorkspaceSession(null, "project-a")).toBe(true);
    expect(shouldRestoreSqlStudioWorkspaceSession("project-a", "project-a")).toBe(false);
    expect(shouldRestoreSqlStudioWorkspaceSession("project-a", "project-b")).toBe(true);
  });

  it("uses the first worksheet only when the session has no explicit worksheet choice", () => {
    expect(sqlStudioActiveWorksheetForSession(null, worksheets())?.id).toBe("worksheet-monthly");
    expect(sqlStudioActiveWorksheetForSession({}, worksheets())?.id).toBe("worksheet-monthly");
  });

  it("keeps the editor on the scratchpad when active worksheet is explicitly null", () => {
    expect(sqlStudioActiveWorksheetForSession({ activeWorksheetId: null }, worksheets())).toBeNull();
  });

  it("restores a saved worksheet by id", () => {
    expect(sqlStudioActiveWorksheetForSession({ activeWorksheetId: "worksheet-windchill" }, worksheets())?.name)
      .toBe("Windchill Parts Query");
  });

  it("keeps every private worksheet reopenable after its editor tab is closed", () => {
    expect(sqlStudioVisibleWorksheets(worksheets(), "private", new Set()).map((item) => item.id))
      .toEqual(["worksheet-windchill"]);
  });

  it("uses recent visibility only for project worksheets", () => {
    expect(sqlStudioVisibleWorksheets(worksheets(), "project", new Set())).toEqual([]);
    expect(sqlStudioVisibleWorksheets(worksheets(), "project", new Set(["worksheet-monthly"])).map((item) => item.id))
      .toEqual(["worksheet-monthly"]);
  });

  it("builds private worksheet names from the current date instead of demo time", () => {
    const name = sqlStudioPrivateWorksheetName("en-US", "Dataset query", new Date(2026, 6, 10, 14, 29));
    expect(name).toMatch(/^Dataset query - /);
    expect(name).toContain("2026");
    expect(name).not.toContain("Apr 29");
  });

  it("distinguishes scratchpad, private, and project sharing semantics", () => {
    expect(sqlStudioWorksheetSharingMode(null)).toBe("scratchpad");
    expect(sqlStudioWorksheetSharingMode({ scope: "private" })).toBe("private");
    expect(sqlStudioWorksheetSharingMode({ scope: "project" })).toBe("project");
  });
});

function worksheets(): SqlStudioWorksheet[] {
  return [
    {
      id: "worksheet-monthly",
      name: "Monthly Visits",
      location: "analytics_tables",
      scope: "project",
      sql: "SELECT * FROM monthly_visits",
      savedAt: "2026-07-06T08:00:00.000Z",
      version: 1,
      versions: [{ version: 1, sql: "SELECT * FROM monthly_visits", savedAt: "2026-07-06T08:00:00.000Z" }]
    },
    {
      id: "worksheet-windchill",
      name: "Windchill Parts Query",
      location: "raw_data",
      scope: "private",
      sql: "SELECT * FROM windchill_parts",
      savedAt: "2026-07-06T09:00:00.000Z",
      version: 1,
      versions: [{ version: 1, sql: "SELECT * FROM windchill_parts", savedAt: "2026-07-06T09:00:00.000Z" }]
    }
  ];
}
