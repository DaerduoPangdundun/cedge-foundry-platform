export function vertexGraphIdFromLocation(): string {
  if (typeof window === "undefined") return "";
  return new URL(window.location.href).searchParams.get("vertexGraphId")?.trim() ?? "";
}

export function replaceVertexGraphRoute(resourceId?: string): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (resourceId) url.searchParams.set("vertexGraphId", resourceId);
  else url.searchParams.delete("vertexGraphId");
  window.history.replaceState(window.history.state, "", url);
}
