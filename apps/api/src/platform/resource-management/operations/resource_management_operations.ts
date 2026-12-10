import type {PlatformOperationDefinition, PlatformOperationSdkAuthoritySnapshot, PlatformOperationTarget} from "#shared/platform-operations";
import {readPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import {resolvePlatformOperationProjectAuthority as projectAuthority, type PlatformOperationAuthorityServices} from "../../operations/platform_operation_project_authority.js";
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution, type PlatformOperationOwnerContribution} from "../../operations/platform_operation_registry.js";
import {createPlatformOperationCursor} from "../../operations/platform_operation_cursor.js";
import type {PlatformResourceManagementService} from "../platform_resource_management.js";
import {ResourceManagementProjectionError, resourceManagementProjectionDigest as hash} from "../resource_management_project_projection.js";
import {resourceManagementInput, resourceManagementOutput} from "./resource_management_operation_contract.js";
export const RESOURCE_MANAGEMENT_OPERATIONS = {snapshot: "platform.resource-management.snapshot.v1", usage: "platform.resource-management.usage.v1", cost: "platform.resource-management.cost.v1", budgets: "platform.resource-management.budgets.v1", queues: "platform.resource-management.queues.v1"} as const;
export type ResourceManagementOperationServices = PlatformOperationAuthorityServices & {resourceManagement(): PlatformResourceManagementService | undefined};
const fail = (status = 403): never => {throw new PlatformOperationError("resource_management_unavailable", "Current project resource-management records or authority are unavailable.", status);};
async function safe<T>(work: () => Promise<T>): Promise<T> {try {return await work();} catch (error) {
  if (error instanceof PlatformOperationError) throw error;
  if (error instanceof ResourceManagementProjectionError) return fail(error.status);
  return fail(503);
}}
export function resourceManagementOperationContributions(services: ResourceManagementOperationServices): PlatformOperationOwnerContribution {
  const owner = {kind: "platform" as const, id: "resource-management", version: "1.0.0"}, cursors = createPlatformOperationCursor();
  const authorize = (context: PlatformOperationContext) => {if (context.access.resourceId || context.access.resourceType) return fail(); return projectAuthority(services, context, {allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"]});};
  async function read(input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
    const authority = await authorize(context), consumer = readPlatformModelAccessContext(context.access), service = services.resourceManagement();
    if (!consumer || !service?.readProjectProjection || context.access.resourceId) return fail();
    const projection = await service.readProjectProjection({organizationId: context.organizationId, spaceId: context.spaceId, projectId: authority.project!.projectId,
      consumer: {...consumer, principal: intersectPlatformPrincipal(consumer.principal, authority.principal)}});
    if (input.projectionRevision && input.projectionRevision !== projection.revision) return fail(409);
    return {authority, projection};
  }
  async function grant(target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) {
    if (target.kind !== "project") return fail();
    const {projection} = await read({}, context), snapshot = {provider: "platform.resource-management.project.v1", revision: projection.revision, values: {projectionRevision: projection.revision}};
    if (requested && hash(requested) !== hash(snapshot)) return fail(409); return snapshot;
  }
  const operations: PlatformOperationContribution[] = (Object.keys(RESOURCE_MANAGEMENT_OPERATIONS) as Array<keyof typeof RESOURCE_MANAGEMENT_OPERATIONS>).map(action => {
    const sdk: NonNullable<PlatformOperationDefinition["sdk"]> = {target: "project", authority: {provider: "platform.resource-management.project.v1"}, requestPins: {projectionRevision: "projectionRevision"}};
    return {definition: {operationId: RESOURCE_MANAGEMENT_OPERATIONS[action].replace(/\.v1$/u, ""), apiName: RESOURCE_MANAGEMENT_OPERATIONS[action], version: "1.0.0", owner,
      title: `Project resource management ${action}`, description: "Read current authorized project inventory, personally attributable usage and costs, project-manager budgets and explicitly bound compute queues. Tenant-wide utilization is excluded.",
      scope: "project", effect: "read", execution: "sync", requiredPermissions: [], allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"], surfaces: ["http", "mcp", "agent", "workflow", "application"], resultAccess: "custom", sdk,
      inputSchema: resourceManagementInput(action), outputSchema: resourceManagementOutput(action)},
      isReady: () => Boolean(services.resourceManagement()?.readProjectProjection && services.auth() && services.projects()),
      authorize: (_input, context) => safe(async () => {await authorize(context);}),
      authorizeTarget: (target, context) => safe(async () => {await grant(target, undefined, context);}),
      resolveSdkGrant: (target, requested, context) => safe(() => grant(target, requested, context)),
      execute: (input, context) => safe(async () => {
        const {authority, projection} = await read(input, context);
        let value: Record<string, unknown>;
        if (action === "snapshot") value = {inventory: projection.inventory, aipRecords: projection.aipUsage.length, costRecords: projection.usage.length, budgets: projection.budgets.length, queues: projection.queues.length};
        else {
          const {cursor: _cursor, ...filters} = input, binding = hash({action, filters, revision: projection.revision, authority: authority.fingerprint}), limit = Number(input.limit ?? 25);
          const offset = input.cursor ? Number(cursors.decode(binding, String(input.cursor))) : 0;
          if (!Number.isSafeInteger(offset) || offset < 0) return fail(400);
          const rows = action === "usage" ? projection.aipUsage : action === "cost" ? projection.usage : action === "budgets" ? projection.budgets : projection.queues;
          value = {items: rows.slice(offset, offset + limit), page: {limit, nextCursor: offset + limit < rows.length ? cursors.encode(binding, String(offset + limit)) : null}};
        }
        const fresh = await read(input, context);
        if (fresh.authority.fingerprint !== authority.fingerprint || fresh.projection.revision !== projection.revision) return fail(409);
        return {authorityFingerprint: authority.fingerprint, projectionRevision: projection.revision, view: projection.view, coverage: projection.coverage, value};
      }),
      authorizeResult: (input, output, context) => safe(async () => {const current = await read(input, context), previous = output as {authorityFingerprint?: string; projectionRevision?: string};
        if (previous.authorityFingerprint !== current.authority.fingerprint || previous.projectionRevision !== current.projection.revision) return fail(409);
      })};
  });
  return {owner, operations};
}
