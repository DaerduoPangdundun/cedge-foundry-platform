import { parseAipLogicRouteTarget } from "./aip-logic-route";
import { parseOntologyCanonicalRoute } from "./ontology-route";

export const WORKSPACE_ROUTE_PROJECT_ID_STATE_KEY = "foundryProjectId";
export const WORKSPACE_DATA_CONNECTION_RETURN_ROUTE_STATE_KEY = "foundryDataConnectionReturnRoute";

export type WorkspaceDataConnectionReturnRoute = {
  sourceId: string;
  sourceTab?: string;
  syncId?: string;
};

function recordFromState(state: unknown): Record<string, unknown> {
  return state && typeof state === "object" && !Array.isArray(state)
    ? { ...state as Record<string, unknown> }
    : {};
}

export function projectIdFromWorkspaceHistoryState(state: unknown): string | null {
  const value = recordFromState(state)[WORKSPACE_ROUTE_PROJECT_ID_STATE_KEY];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function projectIdFromWorkspaceUrl(href: string, base = "http://localhost"): string | null {
  const projectId = new URL(href, base).searchParams.get("projectId")?.trim();
  return projectId || null;
}

export function projectIdFromWorkspaceRoute(
  href: string,
  state: unknown,
  base = "http://localhost"
): string | null {
  const url = new URL(href, base);
  return parseAipLogicRouteTarget(url)?.projectId ??
    parseOntologyCanonicalRoute(url)?.projectId ??
    projectIdFromWorkspaceUrl(href, base) ??
    projectIdFromWorkspaceHistoryState(state);
}

export function workspaceHistoryStateWithProjectId(
  state: unknown,
  projectId: string | null | undefined
): Record<string, unknown> | null {
  const nextState = recordFromState(state);
  const normalizedProjectId = projectId?.trim();
  if (normalizedProjectId) {
    nextState[WORKSPACE_ROUTE_PROJECT_ID_STATE_KEY] = normalizedProjectId;
  } else {
    delete nextState[WORKSPACE_ROUTE_PROJECT_ID_STATE_KEY];
  }
  return Object.keys(nextState).length ? nextState : null;
}

export function dataConnectionReturnRouteFromWorkspaceHistoryState(
  state: unknown
): WorkspaceDataConnectionReturnRoute | null {
  const value = recordFromState(state)[WORKSPACE_DATA_CONNECTION_RETURN_ROUTE_STATE_KEY];
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const route = value as Record<string, unknown>;
  const sourceId = typeof route.sourceId === "string" ? route.sourceId.trim() : "";
  if (!sourceId) return null;
  const sourceTab = typeof route.sourceTab === "string" ? route.sourceTab.trim() : "";
  const syncId = typeof route.syncId === "string" ? route.syncId.trim() : "";
  return {
    sourceId,
    ...(sourceTab ? { sourceTab } : {}),
    ...(syncId ? { syncId } : {})
  };
}

export function workspaceHistoryStateWithDataConnectionReturnRoute(
  state: unknown,
  href: string,
  base = "http://localhost"
): Record<string, unknown> | null {
  const nextState = recordFromState(state);
  const url = new URL(href, base);
  const sourceId = url.searchParams.get("sourceId")?.trim();
  if (!sourceId) {
    delete nextState[WORKSPACE_DATA_CONNECTION_RETURN_ROUTE_STATE_KEY];
    return Object.keys(nextState).length ? nextState : null;
  }
  const sourceTab = url.searchParams.get("sourceTab")?.trim();
  const syncId = url.searchParams.get("syncId")?.trim();
  nextState[WORKSPACE_DATA_CONNECTION_RETURN_ROUTE_STATE_KEY] = {
    sourceId,
    ...(sourceTab ? { sourceTab } : {}),
    ...(syncId ? { syncId } : {})
  } satisfies WorkspaceDataConnectionReturnRoute;
  return nextState;
}

export function workspaceDataConnectionReturnPath(
  href: string,
  state: unknown,
  base = "http://localhost"
): string | null {
  const route = dataConnectionReturnRouteFromWorkspaceHistoryState(state);
  if (!route) return null;
  const url = new URL(href, base);
  url.searchParams.set("section", "dataConnection");
  url.searchParams.set("sourceId", route.sourceId);
  if (route.sourceTab) url.searchParams.set("sourceTab", route.sourceTab);
  else url.searchParams.delete("sourceTab");
  if (route.syncId) url.searchParams.set("syncId", route.syncId);
  else url.searchParams.delete("syncId");
  url.searchParams.delete("sqlTable");
  url.searchParams.delete("worksheetId");
  return `${url.pathname}${url.search}${url.hash}`;
}

export function workspacePathWithoutProjectId(href: string, base = "http://localhost"): string {
  const url = new URL(href, base);
  url.searchParams.delete("projectId");
  url.searchParams.delete("modelingSessionId");
  url.searchParams.delete("cadDrawingResourceId");
  url.searchParams.delete("cadDrawingSha256");
  return `${url.pathname}${url.search}${url.hash}`;
}

export function workspaceProjectFilesPath(
  href: string,
  projectId: string,
  resourceId?: string | null,
  base = "http://localhost"
): string {
  const url = new URL(href, base);
  url.pathname = "/foundry/";
  url.search = "";
  url.hash = "";
  url.searchParams.set("section", "files");
  url.searchParams.set("projectId", projectId.trim());
  const normalizedResourceId = resourceId?.trim();
  if (normalizedResourceId) url.searchParams.set("resourceId", normalizedResourceId);
  return `${url.pathname}${url.search}`;
}

export function workspaceProjectFileFocusId(
  href: string,
  activeProjectId: string,
  base = "http://localhost"
): string | null {
  const url = new URL(href, base);
  if (url.searchParams.get("section") !== "files") return null;
  const routeProjectId = url.searchParams.get("projectId")?.trim();
  if (routeProjectId && routeProjectId !== activeProjectId.trim()) return null;
  return url.searchParams.get("resourceId")?.trim() || null;
}

export function workspaceApplicationHomeRoute(
  href: string,
  state: unknown,
  section: string,
  projectId: string | null | undefined,
  base = "http://localhost"
): {
  historyState: Record<string, unknown> | null;
  path: string;
  projectId: string | null;
} {
  const applicationProjectId = section === "files" ? null : projectId?.trim() || null;
  const homeSection = section === "datasetPreview" ? "files" : section;
  const url = new URL(href, base);
  url.pathname = "/foundry/";
  url.search = "";
  url.hash = "";
  url.searchParams.set("section", homeSection);
  if (applicationProjectId) url.searchParams.set("projectId", applicationProjectId);
  return {
    historyState: workspaceHistoryStateWithProjectId(state, applicationProjectId),
    path: `${url.pathname}${url.search}`,
    projectId: applicationProjectId
  };
}
