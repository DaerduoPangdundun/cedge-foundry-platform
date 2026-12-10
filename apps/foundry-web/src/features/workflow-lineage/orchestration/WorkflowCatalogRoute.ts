export function workflowDraftRouteTarget(projectId: string, href = window.location.href): { id: string | null; stale: boolean } {
  const params = new URL(href).searchParams;
  const id = params.get("workflowDraft"), owner = params.get("workflowDraftProject");
  const stale = Boolean(id && owner && owner !== projectId);
  return { id: stale ? null : id, stale };
}

export function routeWorkflowDraft(projectId: string, id: string | null): void {
  if (!/^https?:$/.test(window.location.protocol)) return;
  const url = new URL(window.location.href);
  url.searchParams.set("workflowCatalog", "1");
  if (id) { url.searchParams.set("workflowDraft", id); url.searchParams.set("workflowDraftProject", projectId); }
  else { url.searchParams.delete("workflowDraft"); url.searchParams.delete("workflowDraftProject"); }
  window.history.replaceState(window.history.state, "", url);
}
