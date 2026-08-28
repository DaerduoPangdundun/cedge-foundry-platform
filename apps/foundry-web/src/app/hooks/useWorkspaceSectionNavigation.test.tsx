// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { useWorkspaceSectionNavigation } from "./useWorkspaceSectionNavigation";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

const mountedHooks: Array<{ unmount: () => void }> = [];

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  window.history.replaceState(null, "", "/foundry/");
});

describe("useWorkspaceSectionNavigation", () => {
  it("does not revive the removed AIP control route", () => {
    window.history.replaceState(
      null,
      "",
      "/foundry/?section=aipControl&controlPanelView=authentication"
    );

    const hook = renderHook(() => useWorkspaceSectionNavigation());
    const url = new URL(window.location.href);

    expect(hook.current.section).toBe("overview");
    expect(url.searchParams.get("section")).toBe("overview");
    expect(url.searchParams.has("controlPanelView")).toBe(false);
  });

  it("keeps the active project in the URL when switching sections", () => {
    window.history.replaceState(
      null,
      "",
      "/foundry/?section=dataConnection&projectId=project-demo-3149a44b&sourceId=source-windchill-wrs-core"
    );
    const hook = renderHook(() => useWorkspaceSectionNavigation());

    act(() => {
      hook.current.navigateToSection("sqlStudio");
    });

    expect(new URL(window.location.href).searchParams.get("section")).toBe("sqlStudio");
    expect(new URL(window.location.href).searchParams.get("projectId")).toBe("project-demo-3149a44b");
  });

  it("clears stale Data Connection source routing when entering Files", () => {
    window.history.replaceState(
      null,
      "",
      "/foundry/?section=files&projectId=project-demo-3149a44b&sourceId=source-singapore&sourceTab=exploreSource&syncId=sync-singapore"
    );
    const hook = renderHook(() => useWorkspaceSectionNavigation());

    const url = new URL(window.location.href);
    expect(hook.current.section).toBe("files");
    expect(url.searchParams.get("projectId")).toBe("project-demo-3149a44b");
    expect(url.searchParams.has("sourceId")).toBe(false);
    expect(url.searchParams.has("sourceTab")).toBe(false);
    expect(url.searchParams.has("syncId")).toBe(false);
  });

  it("leaves the canonical Ontology resource path when opening Pipeline Builder", () => {
    window.history.replaceState(
      { foundryProjectId: "project-demo-3149a44b" },
      "",
      "/workspace/ontology/projects/project-demo-3149a44b/object-types/WeatherObservation/properties?review=draft-one"
    );
    const hook = renderHook(() => useWorkspaceSectionNavigation());

    act(() => {
      hook.current.navigateToSection("pipeline");
    });

    const url = new URL(window.location.href);
    expect(url.pathname).toBe("/foundry/");
    expect(url.searchParams.get("section")).toBe("pipeline");
    expect(url.searchParams.get("projectId")).toBe("project-demo-3149a44b");
    expect(url.searchParams.has("review")).toBe(false);
  });

  it("opens Ontology only on the canonical workspace route", () => {
    window.history.replaceState(
      { foundryProjectId: "project-demo-3149a44b" },
      "",
      "/foundry/?section=files&projectId=project-demo-3149a44b"
    );
    const hook = renderHook(() => useWorkspaceSectionNavigation());

    act(() => hook.current.navigateToSection("ontology"));

    expect(window.location.pathname).toBe(
      "/workspace/ontology/projects/project-demo-3149a44b"
    );
    expect(window.location.search).toBe("");
  });

  it("does not revive the removed query-string Ontology route", () => {
    window.history.replaceState(
      null,
      "",
      "/foundry/?section=ontology&projectId=project-demo&functionId=logic.published.logic-draft-old"
    );

    const hook = renderHook(() => useWorkspaceSectionNavigation());

    expect(hook.current.section).toBe("overview");
    expect(window.location.pathname).toBe("/foundry/");
    const url = new URL(window.location.href);
    expect(url.searchParams.get("section")).toBe("overview");
    expect(url.searchParams.has("functionId")).toBe(false);
    expect(url.searchParams.has("functionTab")).toBe(false);
  });

  it("keeps a routed SQL table target when opening Dataset Preview", () => {
    window.history.replaceState(
      null,
      "",
      "/foundry/?section=sqlStudio&projectId=project-demo-3149a44b&sqlTable=windchill_wrs_core_entityset_prodmgmt_parts"
    );
    const hook = renderHook(() => useWorkspaceSectionNavigation());

    act(() => {
      hook.current.navigateToSection("datasetPreview");
    });

    const url = new URL(window.location.href);
    expect(url.searchParams.get("section")).toBe("datasetPreview");
    expect(url.searchParams.get("projectId")).toBe("project-demo-3149a44b");
    expect(url.searchParams.get("sqlTable")).toBe("windchill_wrs_core_entityset_prodmgmt_parts");
  });

  it("clears Dataset Preview tab state when opening SQL Studio", () => {
    window.history.replaceState(
      null,
      "",
      "/foundry/?section=datasetPreview&projectId=project-demo-3149a44b&sqlTable=windchill_wrs_core_entityset_prodmgmt_parts&datasetTab=compare&datasetCompare=documents"
    );
    const hook = renderHook(() => useWorkspaceSectionNavigation());

    act(() => {
      hook.current.navigateToSection("sqlStudio");
    });

    const url = new URL(window.location.href);
    expect(url.searchParams.get("section")).toBe("sqlStudio");
    expect(url.searchParams.get("sqlTable")).toBe("windchill_wrs_core_entityset_prodmgmt_parts");
    expect(url.searchParams.has("datasetTab")).toBe(false);
    expect(url.searchParams.has("datasetCompare")).toBe(false);
  });

  it("clears Workflow Lineage entry intent when returning to another application", () => {
    window.history.replaceState(
      null,
      "",
      "/foundry/?section=workflowLineage&projectId=project-one&workflowLineageView=graph&workflowLineageWorkshopDraftId=workshop-one&workflowLineageFocusResourceId=workshop-one&workflowLineageEntrySource=workshop&openSavedGraph=1&resumeDraft=1"
    );
    const hook = renderHook(() => useWorkspaceSectionNavigation());

    act(() => {
      hook.current.navigateToSection("workshop");
    });

    const url = new URL(window.location.href);
    expect(url.searchParams.get("section")).toBe("workshop");
    expect(url.searchParams.get("projectId")).toBe("project-one");
    [
      "workflowLineageView",
      "workflowLineageWorkshopDraftId",
      "workflowLineageFocusResourceId",
      "workflowLineageEntrySource",
      "openSavedGraph",
      "resumeDraft"
    ].forEach((param) => expect(url.searchParams.has(param)).toBe(false));
  });

  it("keeps the active project from history state when the URL is compact", () => {
    window.history.replaceState(
      { foundryProjectId: "project-from-state" },
      "",
      "/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core"
    );
    const hook = renderHook(() => useWorkspaceSectionNavigation());

    act(() => {
      hook.current.navigateToSection("sqlStudio");
    });

    const url = new URL(window.location.href);
    expect(url.searchParams.get("section")).toBe("sqlStudio");
    expect(url.searchParams.get("projectId")).toBe("project-from-state");
    expect(window.history.state?.foundryProjectId).toBe("project-from-state");
  });

  it("leaves the AIP Logic resource path when navigating to Workflow Lineage", () => {
    window.history.replaceState(
      { foundryProjectId: "project-one" },
      "",
      "/project-one/AIP%20Logic/logic-resource-one"
    );
    const hook = renderHook(() => useWorkspaceSectionNavigation());

    act(() => {
      hook.current.navigateToSection("workflowLineage");
    });

    const url = new URL(window.location.href);
    expect(url.pathname).toBe("/foundry/");
    expect(url.searchParams.get("section")).toBe("workflowLineage");
    expect(url.searchParams.get("projectId")).toBe("project-one");
  });

  it("clears Map resource routing when leaving Map", () => {
    window.history.replaceState(
      null,
      "",
      "/foundry/?section=map&projectId=project-one&resourceId=map-one&resourceType=runtime-map&resourceName=Port+map"
    );
    const hook = renderHook(() => useWorkspaceSectionNavigation());

    act(() => {
      hook.current.navigateToSection("files");
    });

    const url = new URL(window.location.href);
    expect(url.searchParams.get("projectId")).toBe("project-one");
    expect(url.searchParams.has("resourceId")).toBe(false);
    expect(url.searchParams.has("resourceType")).toBe(false);
    expect(url.searchParams.has("resourceName")).toBe(false);
  });

  it("clears an incompatible resource target when opening Map", () => {
    window.history.replaceState(
      null,
      "",
      "/foundry/?section=pipeline&projectId=project-one&resourceId=pipeline-one&resourceType=data-pipeline"
    );
    const hook = renderHook(() => useWorkspaceSectionNavigation());

    act(() => {
      hook.current.navigateToSection("map");
    });

    const url = new URL(window.location.href);
    expect(url.searchParams.get("section")).toBe("map");
    expect(url.searchParams.get("projectId")).toBe("project-one");
    expect(url.searchParams.has("resourceId")).toBe(false);
    expect(url.searchParams.has("resourceType")).toBe(false);
  });
});

function renderHook<T>(render: () => T): HookResult<T> {
  const host = document.createElement("div");
  document.body.append(host);
  const root: Root = createRoot(host);
  const result: { current?: T } = {};
  act(() => {
    root.render(<HookHarness render={render} result={result} />);
  });
  const unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  const hook = {
    get current() {
      if (result.current === undefined) throw new Error("Hook did not render.");
      return result.current;
    },
    unmount
  };
  mountedHooks.push(hook);
  return hook;
}

function HookHarness<T>({
  render,
  result
}: {
  render: () => T;
  result: { current?: T };
}) {
  result.current = render();
  return null;
}
