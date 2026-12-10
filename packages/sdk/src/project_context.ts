import type { PlatformClient } from "./index.js";

export interface PlatformProjectContextOptions {
  organizationId?: string;
  spaceId?: string;
  resourceId?: string;
  resourceType?: string;
}
type ScopeKey = "projectId" | "organizationId" | "spaceId" | "resourceId" | "resourceType" | "scope";
type ProjectQuery = Omit<Parameters<PlatformClient["queryObjects"]>[0], ScopeKey>;
type ProjectProposal = Omit<Parameters<PlatformClient["createWriteProposal"]>[0], ScopeKey>;

/** Independent request scope; it never changes the client's current project. */
export function createProjectContext(client: PlatformClient, projectId: string, options: PlatformProjectContextOptions = {}) {
  if (typeof projectId !== "string" || !projectId.trim() || projectId !== projectId.trim())
    throw new Error("A non-empty project identifier is required");
  const { organizationId, spaceId, resourceId, resourceType } = options;
  if (Boolean(organizationId) !== Boolean(spaceId))
    throw new Error("Tenant scope requires both organizationId and spaceId");
  if (Boolean(resourceId) !== Boolean(resourceType))
    throw new Error("Resource scope requires both resourceId and resourceType");
  for (const value of [organizationId, spaceId, resourceId, resourceType]) {
    if (value !== undefined && (typeof value !== "string" || !value.trim() || value !== value.trim()))
      throw new Error("Scope identifiers must be non-empty strings without surrounding whitespace");
  }
  const binding = Object.freeze({ projectId,
    ...(organizationId ? { organizationId, spaceId } : {}),
    ...(resourceId ? { resourceId, resourceType } : {}),
  });
  const objectScope = Object.freeze({ ...binding, scope: "project" as const });
  function assertScope(request: object) {
    const candidate = request as Record<string, unknown>;
    for (const key of ["projectId", "organizationId", "spaceId", "resourceId", "resourceType", "scope"] as const) {
      if (Object.hasOwn(candidate, key) && candidate[key] !== objectScope[key])
        throw new Error(`Request ${key} conflicts with the bound project context`);
    }
  }
  return Object.freeze({
    binding,
    objects: Object.freeze({
      query(request: ProjectQuery) {
        assertScope(request);
        return client.queryObjects({ ...request, ...objectScope });
      },
      get(objectTypeId: string, objectId: string) {
        return client.getObject(objectTypeId, objectId, objectScope);
      },
    }),
    actions: Object.freeze({
      get(actionTypeId: string) { return client.getActionType(actionTypeId, binding); },
      validate(actionTypeId: string, request: Parameters<PlatformClient["validateActionType"]>[1] = {}) {
        return client.validateActionType(actionTypeId, request, binding);
      },
      submit(request: ProjectProposal) {
        assertScope(request);
        return client.createWriteProposal({ ...request, ...binding });
      },
    }),
    proposals: Object.freeze({
      get(proposalId: string) { return client.getWriteProposal(proposalId, binding); },
      list(limit = 20, query?: Parameters<PlatformClient["listWriteProposals"]>[2]) {
        return client.listWriteProposals(limit, binding, query);
      },
    }),
  });
}
export type PlatformProjectContext = ReturnType<typeof createProjectContext>;
