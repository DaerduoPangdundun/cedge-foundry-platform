import { describe, expect, it } from "vitest";
import type { ProjectWorkspaceFile } from "../model/filesProjectModel";
import { filterAndSortProjectWorkspaceFiles } from "./useProjectWorkspaceFiles";

function file(
  id: string,
  name: string,
  lastUpdated: string,
  tags: string[] = []
): ProjectWorkspaceFile {
  return {
    id,
    icon: "document",
    kind: "file",
    lastUpdated,
    name,
    tags
  };
}

describe("filterAndSortProjectWorkspaceFiles", () => {
  it("matches every search term across names, kinds, and tags", () => {
    const files = [
      file("vessel", "Vessel arrivals", "2026-07-29T00:00:00.000Z", ["maritime", "governed"]),
      file("weather", "Weather observations", "2026-07-30T00:00:00.000Z", ["maritime"]),
      file("parts", "Parts catalog", "2026-07-28T00:00:00.000Z", ["manufacturing"])
    ];

    expect(
      filterAndSortProjectWorkspaceFiles(files, "VESSEL governed", "updated-desc")
        .map((candidate) => candidate.id)
    ).toEqual(["vessel"]);
    expect(
      filterAndSortProjectWorkspaceFiles(files, "file maritime", "name-asc")
        .map((candidate) => candidate.id)
    ).toEqual(["vessel", "weather"]);
  });

  it("sorts deterministically without mutating the source array", () => {
    const files = [
      file("older", "Zulu", "2026-07-28T00:00:00.000Z"),
      file("newer-a", "Alpha", "2026-07-30T00:00:00.000Z"),
      file("newer-b", "Beta", "2026-07-30T00:00:00.000Z")
    ];

    expect(
      filterAndSortProjectWorkspaceFiles(files, "", "updated-desc")
        .map((candidate) => candidate.id)
    ).toEqual(["newer-a", "newer-b", "older"]);
    expect(
      filterAndSortProjectWorkspaceFiles(files, "", "name-desc")
        .map((candidate) => candidate.id)
    ).toEqual(["older", "newer-b", "newer-a"]);
    expect(files.map((candidate) => candidate.id)).toEqual(["older", "newer-a", "newer-b"]);
  });

  it("keeps large project searches within a bounded interactive cost", () => {
    const files = Array.from({ length: 30_000 }, (_, index) => file(
      `resource-${index}`,
      `Resource ${String(index).padStart(5, "0")}`,
      new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
      [index % 2 === 0 ? "maritime" : "manufacturing"]
    ));
    const startedAt = performance.now();

    const result = filterAndSortProjectWorkspaceFiles(
      files,
      "resource maritime",
      "updated-desc"
    );

    expect(result).toHaveLength(15_000);
    expect(result[0]?.id).toBe("resource-29998");
    expect(performance.now() - startedAt).toBeLessThan(1_500);
  });
});
