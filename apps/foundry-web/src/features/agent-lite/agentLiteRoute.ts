export type AgentLiteRouteParams = {
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: "runtime-agent";
  organizationId?: string;
  spaceId?: string;
  accessToken?: string;
};

export function isAgentLiteRoute(
  search = typeof window === "undefined" ? "" : window.location.search
): boolean {
  const params = new URLSearchParams(search);
  if (params.get("agentLite") === "1") return true;
  return params.get("section") === "agentStudio" && params.get("agentView") === "run";
}

export function buildAgentLiteRunUrl(route: AgentLiteRouteParams): string {
  const params = new URLSearchParams({
    section: "agentStudio",
    agentView: "run",
    agentId: route.agentId,
    projectId: route.projectId,
    resourceId: route.resourceId,
    resourceType: route.resourceType
  });
  if (route.organizationId) params.set("organizationId", route.organizationId);
  if (route.spaceId) params.set("spaceId", route.spaceId);
  const fragment = route.accessToken
    ? `#${new URLSearchParams({ accessToken: route.accessToken }).toString()}`
    : "";
  return `/foundry/?${params.toString()}${fragment}`;
}

export function agentLiteRouteParams(
  search = typeof window === "undefined" ? "" : window.location.search,
  hash?: string
): AgentLiteRouteParams | null {
  const params = new URLSearchParams(search);
  const resolvedHash = hash ?? (typeof window === "undefined" ? "" : window.location.hash);
  const fragmentParams = new URLSearchParams(resolvedHash.startsWith("#") ? resolvedHash.slice(1) : resolvedHash);
  const agentId = params.get("agentId")?.trim();
  const projectId = params.get("projectId")?.trim();
  const resourceId = params.get("resourceId")?.trim();
  const resourceType = params.get("resourceType")?.trim() || "runtime-agent";
  const organizationId = params.get("organizationId")?.trim();
  const spaceId = params.get("spaceId")?.trim();
  const accessToken = fragmentParams.get("accessToken")?.trim() || params.get("accessToken")?.trim();
  if (!agentId || !projectId || !resourceId || resourceType !== "runtime-agent") return null;
  return {
    agentId,
    projectId,
    resourceId,
    resourceType,
    ...(organizationId ? { organizationId } : {}),
    ...(spaceId ? { spaceId } : {}),
    ...(accessToken ? { accessToken } : {})
  };
}
