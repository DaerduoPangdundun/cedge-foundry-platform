import { describe, expect, it } from "vitest";
import type { PlatformProjectRecord, PlatformProjectResourceRecord } from "../../shared/types";
import {
  buildResourceInventoryCsv,
  buildResourceInventoryMetrics,
  buildResourceInventoryRows,
  filterResourceInventoryRows,
  listResourceTypes,
  resourceFileCount,
  summarizeResourceInventory
} from "./ResourceManagementModel";

function project(projectId: string, name: string): PlatformProjectRecord {
  return {
    projectId,
    name,
    portfolio: "Operations",
    role: "owner",
    status: "active",
    icon: "folder-open",
    createdAt: "2026-01-01T00:00:00.000Z",
    createdBy: "test",
    updatedAt: "2026-01-01T00:00:00.000Z",
    updatedBy: "test",
    tags: [],
    members: []
  };
}

function resource(
  resourceId: string,
  projectId: string,
  name: string,
  status: PlatformProjectResourceRecord["status"],
  updatedAt: string,
  overrides: Partial<PlatformProjectResourceRecord> = {}
): PlatformProjectResourceRecord {
  return {
    resourceId,
    projectId,
    name,
    kind: "file",
    resourceType: "upload-files",
    status,
    icon: "document",
    createdAt: "2026-01-01T00:00:00.000Z",
    createdBy: "test",
    updatedAt,
    updatedBy: "test",
    tags: [],
    ...overrides
  };
}

describe("ResourceManagementModel", () => {
  it("builds sorted project resource rows and inventory totals", () => {
    const projects = [project("project-a", "Alpha"), project("project-b", "Beta")];
    const rows = buildResourceInventoryRows(projects, {
      "project-a": [
        resource("res-1", "project-a", "Active data", "active", "2026-01-02T00:00:00.000Z", { fileCount: 3 }),
        resource("res-2", "project-a", "Archived data", "archived", "2026-01-01T00:00:00.000Z")
      ],
      "project-b": [resource("res-3", "project-b", "Draft data", "draft", "2026-01-03T00:00:00.000Z", { fileNames: ["draft.csv"] })]
    });

    expect(rows.map(({ resource: item }) => item.resourceId)).toEqual(["res-3", "res-1", "res-2"]);
    expect(summarizeResourceInventory(projects, rows)).toEqual({
      projects: 2,
      resources: 3,
      active: 1,
      draft: 1,
      archived: 1,
      files: 4
    });
  });

  it("builds summary metrics from exact inventory totals without display floors", () => {
    expect(buildResourceInventoryMetrics({
      projects: 1,
      resources: 2,
      active: 1,
      draft: 0,
      archived: 1,
      files: 3
    })).toEqual([
      { id: "projects", value: 1 },
      { id: "resources", value: 2 },
      { id: "active", value: 1 },
      { id: "draft", value: 0 },
      { id: "archived", value: 1 },
      { id: "files", value: 3 }
    ]);
  });

  it("filters by project, status, type, and query", () => {
    const projects = [project("project-a", "Alpha"), project("project-b", "Beta")];
    const rows = buildResourceInventoryRows(projects, {
      "project-a": [
        resource("res-1", "project-a", "Quality upload", "active", "2026-01-02T00:00:00.000Z", {
          fileNames: ["inspection.csv"]
        }),
        resource("res-2", "project-a", "Model repo", "archived", "2026-01-01T00:00:00.000Z", {
          kind: "repository",
          resourceType: "code-repository"
        })
      ],
      "project-b": [resource("res-3", "project-b", "Draft workbook", "draft", "2026-01-03T00:00:00.000Z")]
    });

    expect(filterResourceInventoryRows(rows, { projectId: "project-a", query: "inspection", resourceType: "all", status: "current" }))
      .toHaveLength(1);
    expect(filterResourceInventoryRows(rows, { projectId: "all", query: "", resourceType: "code-repository", status: "all" }))
      .toHaveLength(1);
    expect(filterResourceInventoryRows(rows, { projectId: "all", query: "", resourceType: "all", status: "current" })
      .map(({ resource: item }) => item.resourceId))
      .toEqual(["res-3", "res-1"]);
    expect(listResourceTypes(rows)).toEqual(["code-repository", "upload-files"]);
    expect(resourceFileCount(rows[0].resource)).toBe(0);
  });

  it("exports filtered resource inventory rows as csv", () => {
    const rows = buildResourceInventoryRows([project("project-a", "Alpha")], {
      "project-a": [
        resource("res-1", "project-a", "Quality, upload", "active", "2026-01-02T00:00:00.000Z", {
          fileNames: ["inspection.csv"],
          tags: ["quality", "line-1"]
        })
      ]
    });

    expect(buildResourceInventoryCsv(rows)).toContain('"Quality, upload",res-1,Alpha,project-a,Operations,upload-files,file,active,2026-01-02T00:00:00.000Z,1,quality;line-1');
  });
});
