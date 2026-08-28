import { describe, expect, it } from "vitest";
import { workspaceApplicationHomeRoute } from "./workspace-route-state";

describe("workspace application home route", () => {
  it("returns the Projects application to its catalog instead of reopening the current project", () => {
    expect(workspaceApplicationHomeRoute(
      "http://127.0.0.1:5174/foundry/?section=files&projectId=project-one&resourceId=resource-one",
      { foundryProjectId: "project-one", scroll: 20 },
      "files",
      "project-one"
    )).toEqual({
      historyState: { scroll: 20 },
      path: "/foundry/?section=files",
      projectId: null
    });
  });

  it("keeps project scope when returning to another application's home", () => {
    expect(workspaceApplicationHomeRoute(
      "http://127.0.0.1:5174/foundry/?section=map&projectId=project-one&resourceId=map-one",
      { foundryProjectId: "project-one" },
      "map",
      "project-one"
    )).toEqual({
      historyState: { foundryProjectId: "project-one" },
      path: "/foundry/?section=map&projectId=project-one",
      projectId: "project-one"
    });
  });
});
