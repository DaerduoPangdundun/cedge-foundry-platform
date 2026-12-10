import type { WorkflowLineageGraphState } from "#shared/workflow-lineage";

export type WorkflowLineageRouteView = "home" | "graph" | "history";
export type WorkflowLineageGraphEntryMode = "blank" | "saved" | "draft";
export type WorkflowLineageEntrySource = "aipLogic" | "ontologyManager" | "pipelineBuilder" | "workshop" | "codeRepository" | "workflowLineage";

const viewParam = "workflowLineageView";
const workshopLandingParam = "workflowLineageWorkshopDraftId";
const artifactParam = "workflowLineageArtifactId";
const draftSessionPrefix = "foundry.workflow-lineage.draft.v1";

export type WorkflowLineageDraftSession = {
  graph: WorkflowLineageGraphState;
  graphRevision?: string;
  updatedAt: string;
};

export function workflowLineageArtifactIdFromHref(href: string, base = "http://localhost"): string {
  return new URL(href, base).searchParams.get(artifactParam)?.trim() ?? "";
}

export function workflowLineageArtifactHref(
  projectId: string,
  datasetResourceId: string,
  entrySource: "datasetPreview" | "workflowLineage" = "datasetPreview"
): string {
  const params = new URLSearchParams({
    section: "workflowLineage",
    projectId,
    [viewParam]: "graph",
    [artifactParam]: datasetResourceId,
    workflowLineageFocusResourceId: datasetResourceId,
    workflowLineageEntrySource: entrySource
  });
  return `/foundry/?${params}`;
}

export function workflowLineageRouteViewFromHref(
  href: string,
  base = "http://localhost"
): WorkflowLineageRouteView {
  const url = new URL(href, base);
  if (url.searchParams.get("section") !== "workflowLineage") return "home";
  const view = url.searchParams.get(viewParam);
  return view === "graph" || view === "history" ? view : "home";
}

export function workflowLineageGraphEntryModeFromHref(
  href: string,
  base = "http://localhost"
): WorkflowLineageGraphEntryMode {
  const url = new URL(href, base);
  if (url.searchParams.get("openSavedGraph") === "1") return "saved";
  if (url.searchParams.get("resumeDraft") === "1") return "draft";
  return "blank";
}

export function replaceWorkflowLineageRouteView(
  view: WorkflowLineageRouteView,
  entryMode: WorkflowLineageGraphEntryMode = "blank"
): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.delete(workshopLandingParam);
  url.searchParams.delete(artifactParam);
  url.searchParams.delete("workflowLineageFocusResourceId");
  url.searchParams.delete("workflowLineageEntrySource");
  if (view === "home") {
    url.searchParams.delete(viewParam);
    url.searchParams.delete("openSavedGraph");
    url.searchParams.delete("resumeDraft");
  } else {
    url.searchParams.set(viewParam, view);
    if (view === "graph" && entryMode === "saved") {
      url.searchParams.set("openSavedGraph", "1");
      url.searchParams.delete("resumeDraft");
    } else if (view === "graph" && entryMode === "draft") {
      url.searchParams.set("resumeDraft", "1");
      url.searchParams.delete("openSavedGraph");
    } else {
      url.searchParams.delete("openSavedGraph");
      url.searchParams.delete("resumeDraft");
    }
  }
  window.history.replaceState(
    window.history.state,
    "",
    `${url.pathname}${url.search}${url.hash}`
  );
}

export function workflowLineageWorkshopLandingDraftIdFromHref(
  href: string,
  base = "http://localhost"
): string {
  return new URL(href, base).searchParams.get(workshopLandingParam)?.trim() ?? "";
}

export function replaceWorkflowLineageWorkshopLandingRoute(draftId: string): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.set(viewParam, "graph");
  url.searchParams.set(workshopLandingParam, draftId.trim());
  url.searchParams.delete(artifactParam);
  url.searchParams.delete("workflowLineageFocusResourceId");
  url.searchParams.delete("workflowLineageEntrySource");
  url.searchParams.delete("openSavedGraph");
  url.searchParams.delete("resumeDraft");
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

export function replaceWorkflowLineageResourceEntryRoute(
  resourceId: string,
  entrySource: WorkflowLineageEntrySource
): void {
  if (typeof window === "undefined") return;
  const normalizedResourceId = resourceId.trim();
  const url = new URL(window.location.href);
  url.searchParams.delete(artifactParam);
  url.searchParams.set(viewParam, "graph");
  if (normalizedResourceId) url.searchParams.set("workflowLineageFocusResourceId", normalizedResourceId);
  else url.searchParams.delete("workflowLineageFocusResourceId");
  url.searchParams.set("workflowLineageEntrySource", entrySource);
  if (entrySource === "workshop" && normalizedResourceId) {
    url.searchParams.set(workshopLandingParam, normalizedResourceId);
  } else {
    url.searchParams.delete(workshopLandingParam);
  }
  url.searchParams.delete("openSavedGraph");
  url.searchParams.delete("resumeDraft");
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

export function workflowLineageDraftSessionKey(projectId: string | null): string {
  return `${draftSessionPrefix}:${projectId?.trim() || "global"}`;
}

export function readWorkflowLineageDraftSession(
  projectId: string | null
): WorkflowLineageDraftSession | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(workflowLineageDraftSessionKey(projectId)) ?? "null") as Partial<WorkflowLineageDraftSession> | null;
    if (!parsed?.graph || (parsed.graph.version !== 3 && parsed.graph.version !== 4) || typeof parsed.updatedAt !== "string") return null;
    return parsed as WorkflowLineageDraftSession;
  } catch {
    return null;
  }
}

export function writeWorkflowLineageDraftSession(
  projectId: string | null,
  graph: WorkflowLineageGraphState,
  graphRevision?: string
): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(workflowLineageDraftSessionKey(projectId), JSON.stringify({
      graph,
      graphRevision,
      updatedAt: new Date().toISOString()
    } satisfies WorkflowLineageDraftSession));
  } catch {
    // Session recovery is progressive enhancement; graph editing remains available.
  }
}

export function clearWorkflowLineageDraftSession(projectId: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(workflowLineageDraftSessionKey(projectId));
  } catch {
    // Ignore storage failures; opening a fresh graph still resets in-memory state.
  }
}
