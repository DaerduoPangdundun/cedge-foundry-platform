import type { PlatformOperationContribution, PlatformOperationContext } from "../../operations/platform_operation_registry.js";
import { PlatformOperationError } from "../../operations/platform_operation_registry.js";
import { resolvePlatformOperationProjectAuthority, platformOperationAuthorityDigest } from "../../operations/platform_operation_project_authority.js";
import { createProjectOperationReader } from "./project_operation_reads.js";
import {projectCommandOperationContributions} from "./project_command_operations.js";
import {projectCreateOperation} from './project_create_operation.js';
import { projectOperationSdkPolicy, resolveProjectOperationSdkGrant } from "./project_operation_sdk.js";
import { PROJECT_OPERATION_OWNER, PROJECT_OPERATIONS, projectOperationInput, projectOperationOutput, projectOperationNeedsResource,
  type ProjectOperation, type ProjectOperationServices } from "./project_operation_contract.js";
export { PROJECT_OPERATION_OWNER, PROJECT_OPERATIONS } from "./project_operation_contract.js";
export type { ProjectOperationServices } from "./project_operation_contract.js";

/** Project/resource discovery is scoped business data, never an administrator-wide inventory. */
export function projectOperationContributions(services: ProjectOperationServices) {
  const reader = createProjectOperationReader(services);
  const resolve = (action: ProjectOperation, context: PlatformOperationContext) => resolvePlatformOperationProjectAuthority(services, context,
    { allowTenant: action === "catalog", requireResource: projectOperationNeedsResource(action), allowedPrincipalSources: ["verified_session", "api_key", "function_runtime", "mcp_oauth"] });
  const operations = (Object.keys(PROJECT_OPERATIONS) as ProjectOperation[]).map((action): PlatformOperationContribution => ({
    definition: { operationId: PROJECT_OPERATIONS[action].replace(/\.v1$/, ""), apiName: PROJECT_OPERATIONS[action], version: "1.0.0", owner: PROJECT_OPERATION_OWNER,
      title: `Read authorized project ${action}`, description: descriptions[action], scope: action === "catalog" ? "tenant" : "project", effect: "read", execution: "sync",
      projectAccess: "read", resultAccess: "custom", resourceRequired: projectOperationNeedsResource(action) || undefined, requiredPermissions: [], allowedPrincipalSources: ["verified_session", "api_key", "function_runtime", "mcp_oauth"],
      surfaces: ["http", "mcp", "agent", "workflow", "application"], inputSchema: projectOperationInput(action), outputSchema: projectOperationOutput(action) },
    ...(["catalog", "resources", "search", "files"].includes(action) ? { ephemeralDelivery: (_result, surface) => surface === "mcp" } : {}),
    isReady: () => Boolean(services.auth()?.resolveObjectSecurityPrincipal && services.projects()),
    authorize: (_input, context) => policy(async () => { await resolve(action, context); }),
    execute: (input, context) => policy(async () => {
      const authority = await resolve(action, context), value = await reader.read(action, input, authority);
      return { authorityFingerprint: authority.fingerprint, requestFingerprint: platformOperationAuthorityDigest({ action, input, actor: context.actor }),
        sourceFingerprint: platformOperationAuthorityDigest(stableView(value)), ...value };
    }),
    authorizeResult: (input, data, context) => policy(async () => {
      const authority = await resolve(action, context), saved = data as Record<string, unknown>, current = await reader.read(action, input, authority);
      reader.validatePageCursor(action, input, authority, saved);
      if (saved.authorityFingerprint !== authority.fingerprint || saved.requestFingerprint !== platformOperationAuthorityDigest({ action, input, actor: context.actor })
        || saved.sourceFingerprint !== platformOperationAuthorityDigest(stableView(current)) || saved.sourceFingerprint !== platformOperationAuthorityDigest(stableView(saved)))
        throw new PlatformOperationError("project_result_changed", "Project information or its current authority changed; query again.", 409);
    })
  }));
  for (const [index, action] of (Object.keys(PROJECT_OPERATIONS) as ProjectOperation[]).entries()) {
    const sdk = projectOperationSdkPolicy(action); if (!sdk) continue;
    const operation = operations[index]!; operation.definition.sdk = sdk;
    operation.authorizeTarget = async (target, context) => { await resolveProjectOperationSdkGrant(services, action, target, undefined, context); };
    operation.resolveSdkGrant = (target, requested, context) => resolveProjectOperationSdkGrant(services, action, target, requested, context);
  }
  return { owner: PROJECT_OPERATION_OWNER, operations: [...operations,projectCreateOperation(services),...projectCommandOperationContributions(services)] };
}
function stableView(value: Record<string, unknown>) {
  const { authorityFingerprint: _a, requestFingerprint: _r, sourceFingerprint: _s, page, ...data } = value;
  return { ...data, ...(page ? { page: { limit: (page as Record<string, unknown>).limit, hasNext: Boolean((page as Record<string, unknown>).nextCursor) } } : {}) };
}
async function policy<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) {
    if (error instanceof PlatformOperationError) throw error;
    const status = (error as { status?: number } | null)?.status;
    throw new PlatformOperationError("project_operation_unavailable", "Project operation data is unavailable in this scope.",
      typeof status === "number" && status >= 400 && status <= 599 ? status : 503);
  }
}
const descriptions: Record<ProjectOperation, string> = {
  catalog: "List projects visible to the current tenant and identity; an explicit project scope never expands to other projects.",
  inspect: "Read safe project metadata without member lists, security policy, provider configuration or storage locations.",
  resources: "List current resources under actual resource ACL, with authorization-bound pagination.", search: "Search authorized resources in the current project and optional fixed resource scope.",
  resource: "Read current metadata of the exact authorized resource.", files: "Read file names, sizes and SHA values from the actual resource and branch without source bytes or private storage paths.",
  branches: "List actual version branches of the selected resource without storage kernel internals.", transactions: "Read the selected resource's native immutable file transaction directory."
};
