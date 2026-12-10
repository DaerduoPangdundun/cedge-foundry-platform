import type {LogicDraftRecord} from "#shared/logic";
import type {PlatformProjectService, PlatformProjectAccessOptions, PlatformProjectResourceCreateRequest, PlatformProjectResourceRecord} from "../../projects/platform_project_contract.js";
import type {PlatformPersistenceWriteOperation} from "../../../core/persistence/platform_persistence_service.js";
import {platformTenantScope, type PlatformTenantScope} from "../../tenancy/platform_tenant_scope.js";
import {projectLogicResourceMetadata} from "../../projects/model/platform_project_logic_route_model.js";
import {LogicServiceError} from "../models/platform_logic_errors.js";
export interface LogicDraftResourcePreparation {readonly kind: "logic-draft-resource-preparation"}
const records = new WeakMap<LogicDraftResourcePreparation, {resource: PlatformProjectResourceRecord; operations: PlatformPersistenceWriteOperation[]; actor: string; tenant: ReturnType<typeof platformTenantScope>}>();
/** A normal Project owner prepares writes; JSON cannot manufacture this token. */
export async function prepareLogicDraftResource(projects: PlatformProjectService, projectId: string, request: PlatformProjectResourceCreateRequest & PlatformProjectAccessOptions) {
  if (!projects.getResourceCreateOperations || !request.actor) throw new LogicServiceError("Atomic Logic project resource creation is unavailable", 503);
  const prepared = await projects.getResourceCreateOperations(projectId, request);
  if (prepared.resource.projectId !== projectId || prepared.resource.resourceType !== "runtime-logic") throw new LogicServiceError("Invalid prepared Logic project resource", 409);
  const token: LogicDraftResourcePreparation = Object.freeze({kind: "logic-draft-resource-preparation"});
  records.set(token, {resource: structuredClone(prepared.resource), operations: structuredClone(prepared.operations), actor: request.actor, tenant: platformTenantScope(request)});
  return {resource: prepared.resource, preparation: token};
}
export function preparedLogicDraftResourceOperations(token: LogicDraftResourcePreparation, draft: LogicDraftRecord, actor: string, scope: PlatformTenantScope, expected: LogicDraftRecord | null | undefined): PlatformPersistenceWriteOperation[] {
  const stored = records.get(token), tenant = platformTenantScope(scope);
  if (!stored || expected !== null || stored.actor !== actor || stored.tenant.organizationId !== tenant.organizationId || stored.tenant.spaceId !== tenant.spaceId
    || stored.resource.projectId !== draft.projectId || stored.resource.resourceId !== draft.resourceId || draft.definition.projectBinding?.resourceId !== draft.resourceId
    || draft.definition.projectBinding?.projectId !== draft.projectId || draft.definition.projectBinding?.resourceType !== "runtime-logic") throw new LogicServiceError("Prepared Logic draft resource authority does not match the create request", 409);
  for (const operation of stored.operations) if (operation.kind === "project-resource.upsert") {
    const owner = platformTenantScope(operation);
    if (owner.organizationId !== tenant.organizationId || owner.spaceId !== tenant.spaceId || operation.resource.projectId !== draft.projectId || operation.resource.resourceId !== draft.resourceId)
      throw new LogicServiceError("Prepared Logic resource write scope does not match its native request", 409);
  }
  const metadata = projectLogicResourceMetadata(draft, stored.resource.metadata);
  if (stored.operations.filter(operation => operation.kind === "project-resource.upsert" && operation.resource.resourceId === draft.resourceId).length !== 1) throw new LogicServiceError("Prepared Logic resource writes are incomplete", 503);
  return stored.operations.map((operation): PlatformPersistenceWriteOperation => operation.kind === "project-resource.upsert" && operation.resource.resourceId === draft.resourceId
    ? {...operation, expectedUpdatedAt: null, resource: {...operation.resource, status: draft.status === "publish_ready" ? "active" : "draft", section: "aipLogic",
      tags: ["aip-logic", draft.status], metadata, updatedAt: draft.updatedAt}} : operation);
}
