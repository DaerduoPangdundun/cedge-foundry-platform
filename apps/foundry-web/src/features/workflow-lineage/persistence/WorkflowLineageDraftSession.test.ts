// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import type { WorkflowLineageGraphState } from "#shared/workflow-lineage";
import {
  clearWorkflowLineageDraftSession,
  readWorkflowLineageDraftSession,
  replaceWorkflowLineageResourceEntryRoute,
  replaceWorkflowLineageRouteView,
  replaceWorkflowLineageWorkshopLandingRoute,
  workflowLineageGraphEntryModeFromHref,
  workflowLineageRouteViewFromHref,
  workflowLineageWorkshopLandingDraftIdFromHref,
  writeWorkflowLineageDraftSession
} from "./WorkflowLineageDraftSession";

afterEach(() => {
  window.history.replaceState(null, "", "/foundry/?section=workflowLineage");
  window.sessionStorage.clear();
});

describe("WorkflowLineageDraftSession", () => {
  it("keeps the workspace view explicit in the route", () => {
    expect(workflowLineageRouteViewFromHref("/foundry/?section=workflowLineage")).toBe("home");
    expect(workflowLineageRouteViewFromHref("/foundry/?section=workflowLineage&workflowLineageView=graph")).toBe("graph");
    expect(workflowLineageRouteViewFromHref("/foundry/?section=workflowLineage&workflowLineageView=history")).toBe("history");
    expect(workflowLineageRouteViewFromHref("/foundry/?section=files&workflowLineageView=graph")).toBe("home");

    window.history.replaceState(null, "", "/foundry/?section=workflowLineage&projectId=project-1");
    replaceWorkflowLineageRouteView("graph", "saved");
    expect(new URL(window.location.href).searchParams.get("workflowLineageView")).toBe("graph");
    expect(new URL(window.location.href).searchParams.get("openSavedGraph")).toBe("1");
    expect(new URL(window.location.href).searchParams.has("resumeDraft")).toBe(false);
    replaceWorkflowLineageRouteView("home");
    expect(new URL(window.location.href).searchParams.has("workflowLineageView")).toBe(false);
    expect(new URL(window.location.href).searchParams.has("openSavedGraph")).toBe(false);
    expect(new URL(window.location.href).searchParams.has("resumeDraft")).toBe(false);
    expect(new URL(window.location.href).searchParams.get("projectId")).toBe("project-1");
  });

  it("encodes a blank graph entry without inheriting a saved or draft intent", () => {
    window.history.replaceState(null, "", "/foundry/?section=workflowLineage&openSavedGraph=1&resumeDraft=1");
    replaceWorkflowLineageRouteView("graph");
    const url = new URL(window.location.href);
    expect(url.searchParams.get("workflowLineageView")).toBe("graph");
    expect(url.searchParams.has("openSavedGraph")).toBe(false);
    expect(url.searchParams.has("resumeDraft")).toBe(false);
  });

  it("keeps direct entry blank unless saved or draft restoration is explicit", () => {
    expect(workflowLineageGraphEntryModeFromHref(
      "/foundry/?section=workflowLineage&workflowLineageView=graph"
    )).toBe("blank");
    expect(workflowLineageGraphEntryModeFromHref(
      "/foundry/?section=workflowLineage&workflowLineageView=graph&openSavedGraph=1"
    )).toBe("saved");
    expect(workflowLineageGraphEntryModeFromHref(
      "/foundry/?section=workflowLineage&workflowLineageView=graph&resumeDraft=1"
    )).toBe("draft");
  });

  it("carries an explicit Workshop quick-start intent and clears it on ordinary navigation", () => {
    window.history.replaceState(null, "", "/foundry/?section=workflowLineage&projectId=project-1&openSavedGraph=1");
    replaceWorkflowLineageWorkshopLandingRoute("readiness app");
    expect(workflowLineageRouteViewFromHref(window.location.href)).toBe("graph");
    expect(workflowLineageWorkshopLandingDraftIdFromHref(window.location.href)).toBe("readiness app");
    expect(new URL(window.location.href).searchParams.has("openSavedGraph")).toBe(false);

    replaceWorkflowLineageRouteView("home");
    expect(workflowLineageWorkshopLandingDraftIdFromHref(window.location.href)).toBe("");
  });

  it("writes a governed resource entry intent without carrying Workshop state", () => {
    window.history.replaceState(null, "", "/foundry/?section=ontology&workflowLineageWorkshopDraftId=stale&openSavedGraph=1");

    replaceWorkflowLineageResourceEntryRoute("PortCall", "ontologyManager");

    const url = new URL(window.location.href);
    expect(url.searchParams.get("workflowLineageView")).toBe("graph");
    expect(url.searchParams.get("workflowLineageFocusResourceId")).toBe("PortCall");
    expect(url.searchParams.get("workflowLineageEntrySource")).toBe("ontologyManager");
    expect(url.searchParams.has("workflowLineageWorkshopDraftId")).toBe(false);
    expect(url.searchParams.has("openSavedGraph")).toBe(false);

    replaceWorkflowLineageResourceEntryRoute("PortCall", "pipelineBuilder");
    expect(new URL(window.location.href).searchParams.get("workflowLineageFocusResourceId")).toBe("PortCall");
    expect(new URL(window.location.href).searchParams.get("workflowLineageEntrySource")).toBe("pipelineBuilder");

    replaceWorkflowLineageResourceEntryRoute("functions-repository", "codeRepository");
    expect(new URL(window.location.href).searchParams.get("workflowLineageEntrySource")).toBe("codeRepository");
  });

  it("restores and clears a project-scoped unsaved graph", () => {
    const graph = graphState();
    writeWorkflowLineageDraftSession("project-1", graph);

    expect(readWorkflowLineageDraftSession("project-1")?.graph).toEqual(graph);
    expect(readWorkflowLineageDraftSession("project-2")).toBeNull();

    clearWorkflowLineageDraftSession("project-1");
    expect(readWorkflowLineageDraftSession("project-1")).toBeNull();
  });

  it("fails closed for malformed session content", () => {
    window.sessionStorage.setItem("foundry.workflow-lineage.draft.v1:project-1", "{\"graph\":{\"version\":2}}");
    expect(readWorkflowLineageDraftSession("project-1")).toBeNull();
  });
});

function graphState(): WorkflowLineageGraphState {
  return {
    colorMode: "nodeType",
    dependencyScope: "all",
    filter: "all",
    hiddenNodeIds: ["hidden-node"],
    leftCollapsed: false,
    nodePositions: { "visible-node": { x: 100, y: 200 } },
    presentationFrames: [],
    previewCollapsed: true,
    rightCollapsed: true,
    selectedNodeIds: ["visible-node"],
    textNodes: [],
    version: 3,
    viewport: { x: 5, y: 10, zoom: 1.2 }
  };
}
