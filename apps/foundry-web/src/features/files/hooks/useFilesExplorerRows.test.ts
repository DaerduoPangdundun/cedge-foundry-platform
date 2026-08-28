import { describe, expect, it } from "vitest";
import type { FileExplorerRecord } from "../../../shared/types";
import { projectDatasetActionItems } from "../catalog/filesExplorerCatalog";
import { filterAndSortFileExplorerRows } from "./useFilesExplorerRows";

function record(
  id: string,
  name: string,
  updatedAt: string,
  tags: string[],
  portfolio = "Operations"
): FileExplorerRecord {
  return {
    id,
    kind: "project",
    name,
    portfolio,
    role: "owner",
    lastViewed: updatedAt,
    icon: "folder-close",
    stats: tags
  };
}

describe("filterAndSortFileExplorerRows", () => {
  const rows = [
    record("one", "Zulu", "2026-07-01T00:00:00.000Z", ["maritime"]),
    record("two", "Alpha", "2026-07-03T00:00:00.000Z", ["medical"]),
    { ...record("three", "Bravo", "2026-07-02T00:00:00.000Z", ["maritime"]), favorite: true }
  ];

  it("filters by real project tags and sorts by name", () => {
    expect(filterAndSortFileExplorerRows(rows, {
      filterFavorites: true,
      projectFilter: "recents",
      query: "",
      sortMode: "name-asc",
      spaceFilter: "all",
      tagFilter: "maritime"
    }).map((item) => item.id)).toEqual(["three", "one"]);
  });

  it("combines favorites, text search and updated order", () => {
    expect(filterAndSortFileExplorerRows(rows, {
      filterFavorites: true,
      projectFilter: "favorites",
      query: "bravo",
      sortMode: "updated-desc",
      spaceFilter: "Operations",
      tagFilter: "all"
    }).map((item) => item.id)).toEqual(["three"]);
  });

  it("filters and sorts large project catalogs without repeated timestamp parsing", () => {
    const largeRows = Array.from({ length: 30_000 }, (_, index) => record(
      `project-${index}`,
      `Project ${index}`,
      new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
      [index % 2 === 0 ? "maritime" : "medical"]
    ));
    const startedAt = performance.now();

    const result = filterAndSortFileExplorerRows(largeRows, {
      filterFavorites: false,
      projectFilter: "recents",
      query: "Project",
      sortMode: "updated-desc",
      spaceFilter: "all",
      tagFilter: "maritime"
    });

    expect(result).toHaveLength(15_000);
    expect(result[0]?.id).toBe("project-29998");
    expect(performance.now() - startedAt).toBeLessThan(500);
  });

  it("exposes only dataset actions backed by a real workflow", () => {
    expect(projectDatasetActionItems.map((item) => item.id)).toEqual(["analyzeInContour"]);
  });
});
