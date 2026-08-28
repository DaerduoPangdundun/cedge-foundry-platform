import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const FILES_PRODUCTION_SOURCE_MAX_LINES = 700;

describe("Files architecture", () => {
  it("keeps production TypeScript modules within the Files domain limit", () => {
    const filesRoot = new URL("./", import.meta.url);
    const oversized = productionTypeScriptFiles(filesRoot)
      .map((file) => ({
        file: file.pathname.replace(filesRoot.pathname, ""),
        lines: readFileSync(file, "utf8").trimEnd().split(/\r?\n/u).length
      }))
      .filter(({ lines }) => lines > FILES_PRODUCTION_SOURCE_MAX_LINES);

    expect(oversized).toEqual([]);
  });

  it("keeps workspace tree algorithms outside the resource registry facade", () => {
    const facade = readFileSync(new URL("./model/filesProjectModel.ts", import.meta.url), "utf8");
    const workspaceModel = readFileSync(new URL("./model/projectWorkspaceFileModel.ts", import.meta.url), "utf8");

    expect(facade).toContain('from "./projectWorkspaceFileModel"');
    expect(workspaceModel).toContain("projectMoveDestinationFolders");
    expect(workspaceModel).toContain("projectFolderPath");
    expect(workspaceModel).not.toContain("newResourceItems");
  });

  it("shares file-table presentation instead of duplicating it across workspace views", () => {
    const content = readFileSync(new URL("./project/ProjectWorkspaceContent.tsx", import.meta.url), "utf8");
    const shared = readFileSync(new URL("./project/ProjectWorkspaceFileTableShared.tsx", import.meta.url), "utf8");

    expect(content).toContain('from "./ProjectWorkspaceFileTableShared"');
    expect(shared).toContain("ProjectFilesFilterToolbar");
    expect(shared).toContain("ProjectWorkspaceFileIcon");
  });

  it("keeps updated-at values on one line when the file table is narrow", () => {
    const styles = readFileSync(new URL("./project/ProjectFilesTable.css", import.meta.url), "utf8");

    expect(styles).toMatch(
      /\.project-files-table \.project-file-updated-cell\s*\{[^}]*min-width:\s*132px;[^}]*white-space:\s*nowrap;/su
    );
  });
});

function productionTypeScriptFiles(directory: URL): URL[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const child = new URL(entry.name + (entry.isDirectory() ? "/" : ""), directory);
    if (entry.isDirectory()) return productionTypeScriptFiles(child);
    if (!entry.isFile() || !/\.(?:ts|tsx)$/u.test(entry.name)) return [];
    return /\.(?:test|spec)\.(?:ts|tsx)$/u.test(entry.name) ? [] : [child];
  });
}
