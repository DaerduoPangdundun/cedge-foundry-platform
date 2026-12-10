import {createHash} from "node:crypto";
import type {DataConnectionSource} from "#shared/data-connection";
import type {PlatformProjectResourceRecord} from "#shared/projects";
import type {PlatformProjectAccessOptions, PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import type {DataConnectionProjectScope} from "./project_scope.js";
import {dataConnectionSourceAccessAllowed} from "./scope.js";
import {dataConnectionSourceSecurityPolicyFromResource} from "../resources/project_source_resources.js";
import {dataConnectionSourceRuntimeAuthority} from "./source_runtime_authority.js";

export interface DataConnectionSourceResourceAuthority {
  source: DataConnectionSource;
  resources: PlatformProjectResourceRecord[];
  revision: string;
}
const digest = (value: unknown): string => {
  const canonical = (item: unknown): unknown => Array.isArray(item) ? item.map(canonical) : item && typeof item === "object"
    ? Object.fromEntries(Object.entries(item).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, entry]) => [key, canonical(entry)])) : item;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
};
/** Domain source proof shared by native applications, Pipeline and public operations. The caller supplies freshly resolved identity/project access. */
export async function resolveDataConnectionSourceResourceAuthority({source, scope, projects, projectAccess}: {
  source: DataConnectionSource;
  scope: DataConnectionProjectScope;
  projects: Pick<PlatformProjectService, "getResource">;
  projectAccess: PlatformProjectAccessOptions;
}): Promise<DataConnectionSourceResourceAuthority | undefined> {
  if (!scope.projectId || !scope.actor || !scope.organizationId || !scope.spaceId || projectAccess.actor !== scope.actor
    || projectAccess.organizationId !== scope.organizationId || projectAccess.spaceId !== scope.spaceId) return undefined;
  // Scheduler/service elevation can authorize a Project lookup; it never substitutes for the original actor's source policy.
  const policyScope: DataConnectionProjectScope = {projectId: scope.projectId, actor: scope.actor, actorGroups: scope.actorGroups, sourceAccessMode: scope.sourceAccessMode};
  const bindings = source.projectBindings?.filter(binding => binding.projectId === scope.projectId && binding.resourceId
    && (!scope.resourceId || binding.resourceId === scope.resourceId)) ?? [];
  if (!bindings.length || !dataConnectionSourceAccessAllowed(source.security, policyScope)) return undefined;
  if (!projects.getResource) throw Object.assign(new Error("Current physical Source resource authority is unavailable."), {status: 503});
  const resources: PlatformProjectResourceRecord[] = [];
  for (const binding of bindings) {
    try {
      const resource: PlatformProjectResourceRecord = (await projects.getResource(scope.projectId, binding.resourceId!, projectAccess)).resource;
      if (resource.projectId !== scope.projectId || resource.resourceId !== binding.resourceId || resource.status !== "active"
        || binding.resourceType && resource.resourceType !== binding.resourceType
        || !dataConnectionSourceAccessAllowed(dataConnectionSourceSecurityPolicyFromResource(resource) ?? undefined, policyScope)) return undefined;
      resources.push(resource);
    } catch (error) {if ([403, 404].includes((error as {status?: number}).status ?? 0)) return undefined; throw error;}
  }
  return {source, resources, revision: digest({source: {...source, status: undefined, health: undefined}, resources, runtime: dataConnectionSourceRuntimeAuthority(source)})};
}
