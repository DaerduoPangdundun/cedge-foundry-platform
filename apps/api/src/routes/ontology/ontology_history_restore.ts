import type { z } from "zod";
import { sendJson } from "../../http/http.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import { ontologyVersionProjectId, ontologyVersionResourceChanges } from "../../ontology/lifecycle/ontology_version_resources.js";
import { projectScopeFields } from "../../ontology/promotion/platform_ontology_promotion_validation_payload.js";
import { ontologyRegistryForScopeAt } from "../../ontology/storage/platform_ontology_history.js";
import {
  foundryConfigDraftChangesObjectSecurity,
  validateFoundryConfigObjectSecurityReferences
} from "../../platform/foundry-config/access/foundry_config_object_security_references.js";
import { projectPrincipalOntologyResourceCapabilities } from "../../platform/projects/model/platform_project_model.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import { requireRouteOntologyProjectAccess, type OntologyProjectResourceTarget } from "./ontology_project_access.js";
import { ontologyRegistryWithProjectAccess } from "./ontology_registry_read_model.js";
import type { ontologyHistoryRestoreObjectTypeRequestBodySchema } from "./ontology_request_schemas.js";
import { currentOntologyRegistry, type OntologyRouteRequestContext } from "./ontology_route_context.js";
import type { requiredOntologyWorkingStateScope } from "./ontology_route_scope.js";

type RestoreScope = ReturnType<typeof requiredOntologyWorkingStateScope>;
type RestoreRequestBody = z.infer<typeof ontologyHistoryRestoreObjectTypeRequestBodySchema>;
type RestoreRouteContext = OntologyRouteRequestContext & {
  foundryConfig: NonNullable<OntologyRouteRequestContext["foundryConfig"]>;
};

export async function restoreOntologyHistoryObjectType(
  requestContext: RestoreRouteContext,
  scope: RestoreScope,
  body: RestoreRequestBody
): Promise<void> {
  const { request, response, context, user, foundryConfig } = requestContext;
  if (body.projectId !== scope.projectId) throw new HttpRouteError("request projectId must match route projectId", 400);
  const resource = { resourceKind: "object_type" as const, resourceId: body.objectTypeId };
  const access = await requireRouteOntologyProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    capability: "edit",
    area: "ontology history restore",
    resource
  });
  if (!access.project || !access.actor || !projectPrincipalOntologyResourceCapabilities(access.project, {
    actor: access.actor,
    groups: access.actorGroups ?? []
  }, resource).has("view")) {
    throw new HttpRouteError("published object type was not found", 404);
  }

  const source = "versionId" in body
    ? await exactRestoreSource(requestContext, scope, body.objectTypeId, body.versionId, body.resourceBinding)
    : await timestampRestoreSource(requestContext, scope, body.objectTypeId, body.at);
  await requireRestoreSecurityAccess(requestContext, scope, resource, source.objectType);
  const created = await foundryConfig.createObjectTypeDraft({
    projectId: scope.projectId,
    ...(scope.branchId ? { branchId: scope.branchId } : {}),
    title: `Restore ${body.objectTypeId} from ${source.label}`,
    createdBy: user.userId,
    notes: source.notes,
    objectType: source.objectType
  });
  sendJson(response, {
    ok: true,
    kind: "ontology_history_restore",
    historicalAt: source.historicalAt,
    coverage: source.coverage,
    ...("version" in source && source.version ? { sourceVersion: source.version } : {}),
    draft: created.draft
  }, 201);
}

async function requireRestoreSecurityAccess(
  { request, context, tenant, user }: OntologyRouteRequestContext,
  scope: RestoreScope,
  resource: OntologyProjectResourceTarget,
  objectType: Record<string, unknown>
): Promise<void> {
  const binding = projectScopeFields(objectType, scope);
  const draft = { objectType };
  if (!foundryConfigDraftChangesObjectSecurity(draft)) {
    const active = await currentOntologyRegistry(context.ontology, scope.projectId);
    // A full definition replacement can remove a policy even when its older payload omits security.
    const protectedDefinition = active.objectTypes.find((candidate) =>
      candidate.id === resource.resourceId
      && (candidate.projectId ?? candidate.projectBinding?.projectId) === scope.projectId
      && (candidate.resourceId ?? candidate.projectBinding?.resourceId) === binding.resourceId
      && Boolean(candidate.security)
    );
    if (!protectedDefinition) return;
  }
  await requireRouteOntologyProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: { ...scope, ...binding },
    capability: "manageObjectSecurity",
    area: "ontology history restore of object security",
    resource
  });
  const auth = context.auth;
  const errors = await validateFoundryConfigObjectSecurityReferences(draft, {
    validateObjectSecurityReferences: auth?.validateObjectSecurityReferences
      ? (references) => auth.validateObjectSecurityReferences!(references, user)
      : undefined
  }, tenant);
  if (errors.length) throw new HttpRouteError(errors.join(" | "), 409);
}

async function exactRestoreSource(
  { context, namespace, request, tenant }: OntologyRouteRequestContext,
  scope: RestoreScope,
  objectTypeId: string,
  versionId: string,
  resourceBinding?: { resourceId?: string; resourceType?: string }
) {
  const store = context.persistence?.ontologyDefinitions;
  if (!store?.listVersions) throw new HttpRouteError("ontology version persistence is unavailable", 503);
  const [version] = await store.listVersions(namespace, 1, tenant, { projectId: scope.projectId, versionId });
  if (!version || version.versionId !== versionId || ontologyVersionProjectId(version.changeSet) !== scope.projectId) {
    throw new HttpRouteError("published object type version was not found", 404);
  }
  const changes = ontologyVersionResourceChanges(version).filter(({ resource }) =>
    resource.kind === "object_type" && resource.id === objectTypeId
    && (!scope.resourceId || resource.resourceId === scope.resourceId)
    && (!scope.resourceType || resource.resourceType === scope.resourceType)
    && (!resourceBinding || (resource.resourceId === resourceBinding.resourceId && resource.resourceType === resourceBinding.resourceType))
  );
  if (changes.length > 1) throw new HttpRouteError("choose the exact resource binding for this object type version", 409);
  const [change] = changes;
  if (!change) throw new HttpRouteError("published object type version was not found", 404);
  if (change.resource.deleted) throw new HttpRouteError("choose an object type version that defines the object type", 409);
  if (typeof change.definition?.id !== "string" || change.definition.id.trim() !== objectTypeId) {
    throw new HttpRouteError("the immutable object type definition for this version is unavailable", 409);
  }

  const binding = projectScopeFields(change.definition, { projectId: scope.projectId });
  if (binding.projectId !== scope.projectId
    || (scope.resourceId && scope.resourceId !== binding.resourceId)
    || (scope.resourceType && scope.resourceType !== binding.resourceType)) {
    throw new HttpRouteError("published object type version was not found", 404);
  }
  if (binding.resourceId && !scope.resourceId) {
    await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope: { projectId: scope.projectId, resourceId: binding.resourceId, resourceType: binding.resourceType },
      mode: "write",
      area: "ontology history restore"
    });
  }
  const { branchId: _publishedBranch, ...definition } = change.definition;
  return {
    objectType: { ...definition, id: objectTypeId, ...binding },
    label: version.versionId,
    historicalAt: version.publishedAt,
    coverage: "available",
    notes: [`Restored from immutable Ontology version ${version.versionId} published at ${version.publishedAt} (content hash ${version.contentHash}).`],
    version: { versionId: version.versionId, contentHash: version.contentHash }
  };
}

async function timestampRestoreSource(
  { context, foundryConfig, tenant, url, user }: OntologyRouteRequestContext,
  scope: RestoreScope,
  objectTypeId: string,
  at: string
) {
  const historical = await ontologyRegistryForScopeAt(foundryConfig, { ...scope, ...tenant }, at);
  if (historical.coverage === "unavailable" || !historical.registry) {
    throw new HttpRouteError(historical.diagnostics.join(" | ") || "historical ontology is unavailable", 409);
  }
  const visible = await ontologyRegistryWithProjectAccess(historical.registry, url, user, context.persistence, tenant, context.projects);
  const candidates = visible.objectTypes.filter((candidate) => {
    if (candidate.id !== objectTypeId) return false;
    return (!scope.resourceId || (candidate.resourceId ?? candidate.projectBinding?.resourceId) === scope.resourceId)
      && (!scope.resourceType || (candidate.resourceType ?? candidate.projectBinding?.resourceType) === scope.resourceType);
  });
  if (candidates.length > 1) throw new HttpRouteError("choose the exact resource binding for this historical object type", 409);
  const [objectType] = candidates;
  if (!objectType) throw new HttpRouteError("object type did not exist at the requested time", 404);
  return {
    objectType: {
      ...objectType,
      projectBinding: {
        projectId: scope.projectId,
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
        ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
      }
    },
    label: historical.requestedAt,
    historicalAt: historical.requestedAt,
    coverage: historical.coverage,
    notes: [`Restored from immutable Ontology history at ${historical.requestedAt}.`, ...historical.diagnostics]
  };
}
