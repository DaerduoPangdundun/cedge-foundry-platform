export function cadWorkspacePath(projectId?: string | null): string {
  const query = new URLSearchParams({ section: "cad" });
  if (projectId?.trim()) query.set("projectId", projectId.trim());
  return `/foundry/?${query}`;
}

/** Published application and result shares retain their original access route. */
export function legacyCadWorkspaceRedirectPath(href: string): string | null {
  const url = new URL(href, "http://localhost");
  if (url.searchParams.has("applicationShare") || url.searchParams.has("resultShare")) return null;
  const path = url.pathname.replace(/\/+$/u, "");
  const section = url.searchParams.get("section") ?? url.searchParams.get("app");
  const workshopCad = path === "/foundry" && ["workshop", "workshop-builder", "workshopbuilder"].includes(section ?? "")
    && url.searchParams.get("freeApp") === "cad-cost";
  if (path !== "/apps/cad-cost" && !workshopCad) return null;
  return cadWorkspacePath(url.searchParams.get("projectId"));
}
