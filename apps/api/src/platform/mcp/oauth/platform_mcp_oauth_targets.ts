import type { PlatformOperationTarget } from "#shared/platform-operations";
import type { PlatformRuntimeServices } from "../../../core/runtime/platform_runtime_services.js";
import type { McpOAuthActor } from "./platform_mcp_oauth_contract.js";
import type { PlatformOperationAuthorityServices } from "../../operations/platform_operation_project_authority.js";
import { resolvePlatformOperationProjectAuthority } from "../../operations/platform_operation_project_authority.js";
import { resolveDataConnectionSourceResourceAuthority } from "../../../data_connection/scope/source_resource_authority.js";
import { scopeDataConnectionRegistry } from "../../../data_connection/scope/scope.js";
import { ACTION_OPERATIONS } from "../../../actions/operations/action_operations.js";

interface TargetServices extends PlatformOperationAuthorityServices {
  ontology(): PlatformRuntimeServices["ontology"];
  dataConnection(): PlatformRuntimeServices["dataConnection"];
  tools(): PlatformRuntimeServices["tools"];
}
type Choice = { target: PlatformOperationTarget; targetName: string };
/** Native directory supplies actual IDs only; consent still resolves every candidate through its exact operation policy. */
export async function platformMcpOAuthConsentTargets(services: TargetServices, actor: McpOAuthActor, projectId: string): Promise<Choice[]> {
  const current = await resolvePlatformOperationProjectAuthority(services, { ...actor, access: { ...actor, projectId, principal: actor.principal, mode: "read" } });
  const choices: Choice[] = [], scope = { ...current.projectAccess, projectId, principal: current.principal, mode: "read" as const };
  const add = (target: PlatformOperationTarget, targetName: string) => {
    if (choices.length >= 500) throw Object.assign(new Error("OAuth target directory exceeds its supported size; select a narrower project."), { status: 503 });
    choices.push({ target, targetName });
  };
  const ontology = services.ontology();
  if (ontology) {
    const catalog = ontology.readRegistry ? await ontology.readRegistry(scope) : ontology.registry(scope);
    for (const type of catalog.objectTypes) add({ kind: "ontology_resource", resourceKind: "object_type", resourceId: type.id }, typeof type.label === "string" ? type.label : type.label.default);
    for (const link of catalog.links) add({ kind: "ontology_resource", resourceKind: "link_type", resourceId: link.id }, typeof link.label === "string" ? link.label : link.label.default);
    for (const item of catalog.interfaces ?? []) add({ kind: "ontology_resource", resourceKind: "interface", resourceId: item.id }, typeof item.label === "string" ? item.label : item.label.default);
  }
  const registry = services.tools()?.operations;
  if (registry?.list({ ...scope, scope: "project" }, "mcp").some(entry => entry.definition.apiName === ACTION_OPERATIONS.catalog)) {
    const result = await registry.invoke(ACTION_OPERATIONS.catalog, {}, { ...scope, scope: "project" }, { surface: "mcp" });
    const data = result.ok && result.data && typeof result.data === "object" ? result.data as Record<string, unknown> : undefined;
    if (Array.isArray(data?.items)) for (const value of data.items) {
      if (!value || typeof value !== "object" || typeof value.actionTypeId !== "string") continue;
      add({ kind: "ontology_resource", resourceKind: "action_type", resourceId: value.actionTypeId }, typeof value.name === "string" ? value.name : value.actionTypeId);
    }
  }
  const connection = services.dataConnection(), projects = services.projects();
  if (connection && projects?.getResource) {
    const sourceScope = { ...current.projectAccess, projectId, sourceAccessMode: "read" as const };
    const catalog = scopeDataConnectionRegistry(await connection.registry(sourceScope), sourceScope);
    for (const source of catalog.sources) {
      const proof = await resolveDataConnectionSourceResourceAuthority({ source, scope: sourceScope, projects, projectAccess: current.projectAccess });
      for (const resource of proof?.resources ?? []) if (resource.resourceType === "data-connection-source") {
        add({ kind: "data_connection_source", resourceId: resource.resourceId, resourceType: "data-connection-source", sourceId: source.id }, source.name);
      }
    }
  }
  return choices;
}
