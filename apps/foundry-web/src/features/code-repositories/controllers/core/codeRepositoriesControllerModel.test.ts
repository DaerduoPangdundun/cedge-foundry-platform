import { describe, expect, it } from "vitest";
import { createCodeRepositoriesControllerModel } from "./codeRepositoriesControllerModel";

describe("createCodeRepositoriesControllerModel", () => {
  it("exposes surface-owned models instead of the flat orchestration state", () => {
    const source = new Proxy<Record<string, unknown>>({}, {
      get: (_target, property) => String(property)
    });

    const model = createCodeRepositoriesControllerModel(source);

    expect(Object.keys(model)).toEqual(["home", "workspace"]);
    expect(Object.keys(model.workspace)).toEqual(["shell", "chrome", "dialogs", "ide", "modes"]);
    expect(Object.keys(model.workspace.ide)).toEqual([
      "navigation", "explorer", "libraries", "search", "sourceControl",
      "externalSystems", "resourceImports", "editor", "checks"
    ]);
    expect(Object.keys(model.workspace.modes)).toEqual([
      "active", "branches", "checks", "pullRequests", "settings", "lineage", "activity"
    ]);
    expect("repo" in model).toBe(false);
    expect("handleBuild" in model.workspace).toBe(false);
    expect(model.workspace.ide.explorer.openFile).toBe("openFile");
    expect(model.workspace.modes.branches.handleCreateBranch).toBe("handleCreateBranch");
  });
});
