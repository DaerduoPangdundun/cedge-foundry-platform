import { projectIdFromWorkspaceRoute } from "../../../shared/workspace-route-state";

export type DataConnectionSourceRouteTab = "overview" | "connectionSettings" | "exploreSource" | "editSyncs";

export function dataConnectionHrefFromPipelineUrl(currentHref: string, state?: unknown): string {
  const url = new URL(currentHref);
  const projectId = projectIdFromWorkspaceRoute(currentHref, state);
  url.searchParams.set("section", "dataConnection");
  if (projectId) url.searchParams.set("projectId", projectId);
  url.searchParams.delete("sourceId");
  url.searchParams.delete("sourceTab");
  url.searchParams.delete("syncId");
  url.searchParams.delete("resourceId");
  url.searchParams.delete("resourceName");
  url.searchParams.delete("resourceType");
  return `${url.pathname}${url.search}${url.hash}`;
}

export function dataConnectionSourceHrefFromPipelineUrl(
  currentHref: string,
  sourceId: string,
  sourceTab?: DataConnectionSourceRouteTab,
  syncId?: string,
  state?: unknown
): string {
  const url = new URL(currentHref);
  const projectId = projectIdFromWorkspaceRoute(currentHref, state);
  url.searchParams.set("section", "dataConnection");
  if (projectId) url.searchParams.set("projectId", projectId);
  url.searchParams.set("sourceId", sourceId);
  if (sourceTab) url.searchParams.set("sourceTab", sourceTab);
  else url.searchParams.delete("sourceTab");
  if (syncId) url.searchParams.set("syncId", syncId);
  else url.searchParams.delete("syncId");
  url.searchParams.delete("resourceId");
  url.searchParams.delete("resourceName");
  url.searchParams.delete("resourceType");
  return `${url.pathname}${url.search}${url.hash}`;
}

export function currentDataConnectionHref(): string {
  if (typeof window === "undefined") return "/foundry/?section=dataConnection";
  return dataConnectionHrefFromPipelineUrl(window.location.href, window.history.state);
}

export function currentDataConnectionSourceHref(
  sourceId: string,
  sourceTab?: DataConnectionSourceRouteTab,
  syncId?: string
): string {
  if (typeof window === "undefined") return `/foundry/?section=dataConnection&sourceId=${encodeURIComponent(sourceId)}`;
  return dataConnectionSourceHrefFromPipelineUrl(window.location.href, sourceId, sourceTab, syncId, window.history.state);
}
