import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {NativeOperationCredentialAuthority, NativeOperationCredentialBinding} from "../../operations/platform_operation_native_credential.js";
import {bindPlatformModelAccessContext, capturePlatformModelAuthorityCredential, readPlatformModelAccessContext, platformModelAccessHasAdditionalAuthority} from "../../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import {taskHash, type PlatformMcpTaskMapping} from "./platform_mcp_tasks_model.js";
import {mcpTasksInvalidParams} from "./platform_mcp_tasks_protocol.js";

export function taskAccessScope(access: PlatformObjectSetAccessRequest) {
  if (!access.organizationId || !access.spaceId || !access.projectId || !access.principal?.id || !["verified_session","api_key","mcp_oauth"].includes(access.principal.source??"")
    || access.scope === "all" || platformModelAccessHasAdditionalAuthority(access)
    || Boolean(access.resourceId) !== Boolean(access.resourceType)) return mcpTasksInvalidParams();
  return {organizationId: access.organizationId, spaceId: access.spaceId, actor: access.principal.id, projectId: access.projectId,
    ...(access.resourceId ? {resourceId: access.resourceId, resourceType: access.resourceType!} : {})};
}
/** Every immutable ledger field, including the original wire schema, is bound by a server signature. */
export function taskCredentialBinding(mapping: Omit<PlatformMcpTaskMapping, "admission" | "terminal">): NativeOperationCredentialBinding {
  return {domain: "mcp-tasks", operation: mapping.operation.apiName, projectId: mapping.projectId, request: {
    version: mapping.version, taskId: mapping.taskId, organizationId: mapping.organizationId, spaceId: mapping.spaceId, actor: mapping.actor,
    projectId: mapping.projectId, ...(mapping.resourceId ? {resourceId: mapping.resourceId, resourceType: mapping.resourceType} : {}),
    operation: mapping.operation, requestSha256: mapping.requestSha256, bindingSha256: taskHash(mapping.binding),
    outputSchemaSha256: taskHash(mapping.outputSchema), retention: mapping.retention, createdAt: mapping.createdAt, expiresAt: mapping.expiresAt}};
}
export async function authorizeTaskMapping(authority: NativeOperationCredentialAuthority, mapping: PlatformMcpTaskMapping,
  access: PlatformObjectSetAccessRequest, now: () => number): Promise<PlatformObjectSetAccessRequest> {
  const scope = taskAccessScope(access);
  if (mapping.organizationId !== scope.organizationId || mapping.spaceId !== scope.spaceId || mapping.actor !== scope.actor
    || mapping.projectId !== scope.projectId || mapping.resourceId !== scope.resourceId || mapping.resourceType !== scope.resourceType
    || Date.parse(mapping.expiresAt) <= now() || Date.parse(mapping.createdAt) > now()) return mcpTasksInvalidParams();
  const binding = taskCredentialBinding(mapping), current = readPlatformModelAccessContext(access);
  if (!current || current.actorId !== scope.actor) return mcpTasksInvalidParams();
  const original = await authority.resolve(mapping.admission, binding);
  const presented = await capturePlatformModelAuthorityCredential(access);
  if (!presented || taskHash(presented.reference) !== taskHash(mapping.admission.credential)) return mcpTasksInvalidParams();
  const resolvePrincipal = async (actor: string, tenant: {organizationId: string; spaceId: string}) => {
    if (Date.parse(mapping.expiresAt) <= now() || actor !== scope.actor || tenant.organizationId !== scope.organizationId || tenant.spaceId !== scope.spaceId) return mcpTasksInvalidParams();
    const persisted = await original.resolvePrincipal(actor, tenant), transport = await current.resolvePrincipal(actor, tenant);
    if (Date.parse(mapping.expiresAt) <= now() || !persisted || !transport || persisted.id !== scope.actor || transport.id !== scope.actor) return mcpTasksInvalidParams();
    return intersectPlatformPrincipal(intersectPlatformPrincipal(persisted, transport), access.principal!);
  };
  const principal = await resolvePrincipal(scope.actor, scope);
  return bindPlatformModelAccessContext({...access, principal}, {...original, principal, resolvePrincipal},
    async () => {
      await resolvePrincipal(scope.actor, scope);
      const snapshot = await capturePlatformModelAuthorityCredential(access);
      if (!snapshot || taskHash(snapshot.reference) !== taskHash(mapping.admission.credential)) return mcpTasksInvalidParams();
      const current = await resolvePrincipal(scope.actor, scope);
      return {...snapshot, principal: intersectPlatformPrincipal(snapshot.principal, current)};
    });
}
