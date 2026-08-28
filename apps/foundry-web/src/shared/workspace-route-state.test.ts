import { describe, expect, it } from "vitest";
import {
  dataConnectionReturnRouteFromWorkspaceHistoryState,
  projectIdFromWorkspaceHistoryState,
  projectIdFromWorkspaceRoute,
  projectIdFromWorkspaceUrl,
  workspaceHistoryStateWithProjectId,
  workspaceHistoryStateWithDataConnectionReturnRoute,
  workspaceDataConnectionReturnPath,
  workspacePathWithoutProjectId,
  workspaceProjectFileFocusId,
  workspaceProjectFilesPath
} from "./workspace-route-state";

describe("workspace route state", () => {
  it("removes project ids from user-visible workspace URLs", () => {
    expect(workspacePathWithoutProjectId(
      "http://127.0.0.1:5174/foundry/?projectId=official-demo-project&section=files"
    )).toBe("/foundry/?section=files");
    expect(workspacePathWithoutProjectId(
      "http://127.0.0.1:5174/foundry/?section=files&projectId=official-demo-project#resources"
    )).toBe("/foundry/?section=files#resources");
  });

  it("keeps project context in history state instead of the address", () => {
    const state = workspaceHistoryStateWithProjectId({ scroll: 20 }, " official-demo-project ");

    expect(state).toEqual({ scroll: 20, foundryProjectId: "official-demo-project" });
    expect(projectIdFromWorkspaceHistoryState(state)).toBe("official-demo-project");
    expect(workspaceHistoryStateWithProjectId(state, null)).toEqual({ scroll: 20 });
  });

  it("builds explicit shareable project and resource links", () => {
    expect(workspaceProjectFilesPath(
      "http://127.0.0.1:5174/foundry/?section=ontology&objectTypeId=Vessel&sourceId=stale-source&sourceTab=exploreSource&syncId=stale-sync",
      " project-one "
    )).toBe("/foundry/?section=files&projectId=project-one");
    expect(workspaceProjectFilesPath(
      "http://127.0.0.1:5174/foundry/?section=files",
      "project-one",
      " resource-one "
    )).toBe("/foundry/?section=files&projectId=project-one&resourceId=resource-one");
    expect(workspaceProjectFileFocusId(
      "/foundry/?section=files&projectId=project-one&resourceId=resource-one",
      "project-one"
    )).toBe("resource-one");
    expect(workspaceProjectFileFocusId(
      "/foundry/?section=files&projectId=project-two&resourceId=resource-one",
      "project-one"
    )).toBeNull();
  });

  it("lets an explicit deep-link project override stale history state", () => {
    expect(projectIdFromWorkspaceUrl("?projectId=official-demo-project&section=files")).toBe("official-demo-project");
    expect(projectIdFromWorkspaceUrl("?section=files")).toBeNull();
    expect(projectIdFromWorkspaceRoute(
      "?projectId=link-project&section=files",
      { foundryProjectId: "state-project" }
    )).toBe("link-project");
    expect(projectIdFromWorkspaceRoute(
      "?projectId=link-project&section=files",
      null
    )).toBe("link-project");
    expect(projectIdFromWorkspaceRoute(
      "http://localhost:3000/demo-project/AIP%20Logic/logic-resource",
      { foundryProjectId: "state-project" }
    )).toBe("demo-project");
    expect(projectIdFromWorkspaceRoute(
      "http://localhost:3000/workspace/ontology/projects/ontology-project/functions/function-one",
      { foundryProjectId: "state-project" }
    )).toBe("ontology-project");
    expect(projectIdFromWorkspaceRoute(
      "?section=files",
      { foundryProjectId: "state-project" }
    )).toBe("state-project");
  });

  it("stores a clean Data Connection return route outside the SQL Studio URL", () => {
    const state = workspaceHistoryStateWithDataConnectionReturnRoute(
      { foundryProjectId: "project-one" },
      "/foundry/?section=dataConnection&projectId=project-one&sourceId=source-windchill&sourceTab=editSyncs&syncId=sync-parts"
    );

    expect(dataConnectionReturnRouteFromWorkspaceHistoryState(state)).toEqual({
      sourceId: "source-windchill",
      sourceTab: "editSyncs",
      syncId: "sync-parts"
    });
    expect(workspaceDataConnectionReturnPath(
      "/foundry/?section=sqlStudio&projectId=project-one&sqlTable=windchill_parts&worksheetId=worksheet-one",
      state
    )).toBe(
      "/foundry/?section=dataConnection&projectId=project-one&sourceId=source-windchill&sourceTab=editSyncs&syncId=sync-parts"
    );
  });
});
