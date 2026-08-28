import { describe, expect, it } from "vitest";
import {
  normalizePipelineNodeFolders,
  pipelineFolderNodeIds,
  pipelineHiddenFolderNodeIds,
  pipelineNodeFoldersWithCreatedFolder,
  pipelineNodeFoldersWithMovedNode,
  pipelineNodeFoldersWithoutFolderTree,
  pipelineNodeFoldersWithoutEmptyFolder
} from "./pipelineNodeFolderModel";

describe("pipelineNodeFolderModel", () => {
  it("normalizes duplicate assignments and breaks parent cycles", () => {
    expect(normalizePipelineNodeFolders([
      { id: "a", name: "A", parentId: "b", nodeIds: ["one", "one"] },
      { id: "b", name: "B", parentId: "a", nodeIds: ["one", "two"] }
    ])).toEqual([
      { id: "a", name: "A", nodeIds: ["one"] },
      { id: "b", name: "B", parentId: "a", nodeIds: ["two"] }
    ]);
  });

  it("supports nested folders, node moves, and inherited visibility", () => {
    const root = pipelineNodeFoldersWithCreatedFolder([], { id: "root", name: "Root" });
    const nested = pipelineNodeFoldersWithCreatedFolder(root, { id: "child", name: "Child", parentId: "root" });
    const populated = pipelineNodeFoldersWithMovedNode(
      pipelineNodeFoldersWithMovedNode(nested, "one", "root"),
      "two",
      "child"
    ).map((folder) => folder.id === "root" ? { ...folder, hidden: true } : folder);

    expect(pipelineFolderNodeIds(populated, "root")).toEqual(["one", "two"]);
    expect([...pipelineHiddenFolderNodeIds(populated)]).toEqual(["one", "two"]);
  });

  it("only deletes empty leaf folders", () => {
    const folders = [
      { id: "root", name: "Root", nodeIds: [] },
      { id: "child", name: "Child", parentId: "root", nodeIds: [] }
    ];
    expect(pipelineNodeFoldersWithoutEmptyFolder(folders, "root")).toBe(folders);
    expect(pipelineNodeFoldersWithoutEmptyFolder(folders, "child")).toEqual([folders[0]]);
  });

  it("deletes a folder tree after its nodes have been removed", () => {
    const folders = [
      { id: "root", name: "Root", nodeIds: ["one"] },
      { id: "child", name: "Child", parentId: "root", nodeIds: ["two"] },
      { id: "sibling", name: "Sibling", nodeIds: ["three"] }
    ];

    expect(pipelineNodeFoldersWithoutFolderTree(folders, "root")).toEqual([folders[2]]);
    expect(pipelineNodeFoldersWithoutFolderTree(folders, "missing")).toBe(folders);
  });
});
