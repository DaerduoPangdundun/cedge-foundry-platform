import type { FoundryConfigObjectTypeDeleteBinding } from "#shared/foundry-config";
import { ontologyScopedResourceKey, type OntologyRegistryResponse } from "#shared/ontology";
import type { OntologyProjectScopeFields } from "../../../ontology/promotion/platform_ontology_promotion_contract.js";
import { nowIso, objectTypeDeletionImpact, affectedOntologyLinkTypeIds, objectTypeLabelFromOntology, deletionPolicyFromImpact, stringValue, uniqueStrings, validateDraft } from "../drafts/foundry_config_draft_model.js";
import { FoundryConfigError, type FoundryConfigDraftCreateRequest, type FoundryConfigObjectTypeDeletePreflightResponse, type FoundryConfigObjectTypesDeleteRequest, type FoundryConfigObjectTypesDeletePreflightResponse, type FoundryConfigOntologyResourcesDeletePreflightResponse, type FoundryConfigOntologyResourcesDeleteRequest, type FoundryConfigValidationContext } from "../contracts/foundry_config_types.js";
import { foundryConfigAuthoringContext } from "../access/foundry_config_tenant.js";
import { projectScopeFields, projectScopeMatches, projectScopesSame } from "../../../ontology/promotion/platform_ontology_promotion_validation_payload.js";

function resolveObjectTypeDeleteTarget(
  ontology: OntologyRegistryResponse | undefined,
  id: string,
  requestedScope: OntologyProjectScopeFields,
  mode: "single" | "unique" | "explicit"
) {
  if (!ontology) throw new FoundryConfigError("the active ontology is unavailable", 503);
  const matches = ontology.objectTypes.filter((item) =>
    item.id === id && projectScopeMatches(item, requestedScope)
      && (mode !== "explicit" || requestedScope.resourceId || projectScopesSame(item, requestedScope))
  );
  const target = matches.length === 1 ? matches[0]
    : mode === "single" ? matches.find((item) => projectScopesSame(item, requestedScope)) : undefined;
  if (!target) {
    throw matches.length
      ? new FoundryConfigError(`multiple definitions match object type ${id}; specify the resource binding`, 409)
      : new FoundryConfigError(`object type ${id} was not found in the requested scope`, 404);
  }
  return target;
}

export async function prepareObjectTypeDeleteDraft(
  objectTypeId: string,
  request: FoundryConfigDraftCreateRequest,
  context: FoundryConfigValidationContext,
) {
  const id = stringValue(objectTypeId);
  if (!id || !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(id)) {
    throw new FoundryConfigError(
      "object type id must start with a letter and contain only letters, numbers, dot, underscore, or dash",
      400,
    );
  }
  context = await foundryConfigAuthoringContext(context, { projectId: request.projectId });
  const activeOntology = context.ontology?.();
  const requestedScope = projectScopeFields({ ...request });
  const target = resolveObjectTypeDeleteTarget(activeOntology, id, requestedScope, "single");
  const scope = projectScopeFields({ ...target }, requestedScope);
  const authoritativeObjectCount = await objectTypeDeletionObjectCount(
    id,
    scope,
    context,
  );
  const deletionImpact = objectTypeDeletionImpact(
    id,
    activeOntology,
    request.deletionImpact ?? request.impact,
    context,
    authoritativeObjectCount,
    scope,
  );
  const objectTypeLabel = objectTypeLabelFromOntology(target, id);
  const payload = {
    operation: "delete",
    ...scope,
    deletedObjectTypes: [id],
    deletionImpact,
    objectTypes: [
      {
        id,
        ...scope,
        ...(scope.projectId ? { exactScope: true } : {}),
        operation: "delete",
        deleted: true,
        label: target.label,
        ...(target.description ? { description: target.description } : {}),
      },
    ],
  };
  return { context, id, scope, objectTypeLabel, payload };
}

export async function previewObjectTypeDeleteDraft(
  objectTypeId: string,
  request: FoundryConfigDraftCreateRequest = {},
  context: FoundryConfigValidationContext = {},
): Promise<FoundryConfigObjectTypeDeletePreflightResponse> {
  const deletion = await prepareObjectTypeDeleteDraft(objectTypeId, request, context);
  const validation = validateDraft("ontology", deletion.payload, deletion.context);
  return {
    ok: true,
    kind: "foundry_config_object_type_delete_preflight",
    generatedAt: nowIso(),
    objectTypeId: deletion.id,
    objectTypeLabel: deletion.objectTypeLabel,
    canCreateDraft: validation.ok,
    deletionImpact: deletion.payload.deletionImpact,
    validation,
  };
}

export async function previewObjectTypesDeleteDraft(
  request: FoundryConfigObjectTypesDeleteRequest,
  context: FoundryConfigValidationContext = {},
): Promise<FoundryConfigObjectTypesDeletePreflightResponse> {
  const objectTypeIds = normalizeBulkObjectTypeIds(request.objectTypeIds);
  context = await foundryConfigAuthoringContext(context, { projectId: request.projectId });
  const payload = await bulkObjectTypeDeletePayload(
    objectTypeIds,
    "preflight",
    request,
    context,
  );
  const validation = validateDraft("ontology", payload, context);
  const deletionImpact =
    payload.deletionImpact as FoundryConfigObjectTypesDeletePreflightResponse["deletionImpact"];
  const objectTypes =
    payload.deletionImpacts as FoundryConfigObjectTypesDeletePreflightResponse["objectTypes"];
  return {
    ok: true,
    kind: "foundry_config_object_types_delete_preflight",
    generatedAt: nowIso(),
    objectTypes,
    canCreateDraft: validation.ok,
    deletionImpact,
    validation,
  };
}

export async function previewOntologyResourcesDeleteDraft(
  request: FoundryConfigOntologyResourcesDeleteRequest,
  context: FoundryConfigValidationContext = {},
): Promise<FoundryConfigOntologyResourcesDeletePreflightResponse> {
  const selection = normalizeOntologyResourceDeleteSelection(request);
  const authoring = await foundryConfigAuthoringContext(context, { projectId: request.projectId });
  const { preflight } = await prepareOntologyResourcesDeleteDraft(selection, "preflight", request, authoring);
  return preflight;
}

export async function objectTypeDeletionObjectCount(
  objectTypeId: string,
  request: { projectId?: string; resourceId?: string },
  context: FoundryConfigValidationContext,
): Promise<number> {
  if (!context.objectIndex) {
    throw new FoundryConfigError(
      "object type deletion requires the authoritative Object Index count service",
      503,
      { objectTypeId, objectCountStatus: "unavailable" },
    );
  }
  const result = await context.objectIndex.read({
    ...(context.tenant ?? {}),
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    scope: request.projectId ? "project" : "global",
  });
  if (result.state.status !== "ready") {
    throw new FoundryConfigError(
      `object type deletion is blocked while the active Object Index is ${result.state.status}`,
      409,
      {
        objectTypeId,
        objectCountStatus: result.state.status,
        ...(result.state.activeOntologyVersionId
          ? { activeOntologyVersionId: result.state.activeOntologyVersionId }
          : {}),
        ...(result.state.snapshotId
          ? { snapshotId: result.state.snapshotId }
          : {}),
      },
    );
  }
  return result.objectTypes?.[objectTypeId] ?? 0;
}

export function normalizeOntologyResourceDeleteSelection(
  request: FoundryConfigOntologyResourcesDeleteRequest,
): {
  objectTypeIds: string[];
  actionTypeIds: string[];
  linkTypeIds: string[];
} {
  if (!Array.isArray(request.objectTypeIds))
    throw new FoundryConfigError("objectTypeIds must be an array", 400);
  if (!Array.isArray(request.actionTypeIds))
    throw new FoundryConfigError("actionTypeIds must be an array", 400);
  if (request.linkTypeIds !== undefined && !Array.isArray(request.linkTypeIds))
    throw new FoundryConfigError("linkTypeIds must be an array", 400);
  const objectTypeIds = uniqueStrings(
    request.objectTypeIds.map((item) => stringValue(item)),
  );
  const actionTypeIds = uniqueStrings(
    request.actionTypeIds.map((item) => stringValue(item)),
  );
  const linkTypeIds = uniqueStrings(
    (request.linkTypeIds ?? []).map((item) => stringValue(item)),
  );
  const boundIds = new Set(request.objectTypeBindings?.map(binding => binding.objectTypeId));
  const objectTypeCount = (request.objectTypeBindings?.length ?? 0) + objectTypeIds.filter(id => !boundIds.has(id)).length;
  const resourceCount = objectTypeCount + actionTypeIds.length + linkTypeIds.length;
  if (resourceCount < 1)
    throw new FoundryConfigError(
      "ontology resource deletion requires at least 1 resource",
      400,
    );
  if (resourceCount > 100)
    throw new FoundryConfigError(
      "bulk deletion supports at most 100 ontology resources",
      400,
    );
  if ([...objectTypeIds, ...linkTypeIds].some((id) => !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(id))) {
    throw new FoundryConfigError(
      "object and link type ids must start with a letter and contain only letters, numbers, dot, underscore, or dash", 400);
  }
  if (actionTypeIds.some((id) => !/^[A-Za-z][A-Za-z0-9_.:-]*$/.test(id))) {
    throw new FoundryConfigError(
      "action type ids must start with a letter and contain only letters, numbers, colon, dot, underscore, or dash", 400);
  }
  return { objectTypeIds, actionTypeIds, linkTypeIds };
}

export async function prepareOntologyResourcesDeleteDraft(
  selection: {
    objectTypeIds: string[];
    actionTypeIds: string[];
    linkTypeIds: string[];
  },
  actor: string,
  request: FoundryConfigOntologyResourcesDeleteRequest,
  context: FoundryConfigValidationContext,
): Promise<{ payload: Record<string, unknown>; preflight: FoundryConfigOntologyResourcesDeletePreflightResponse }> {
  const payload = await ontologyResourcesDeletePayload(
    selection,
    actor,
    request,
    context,
  );
  const validation = validateDraft("ontology", payload, context);
  const actionTypes =
    payload.actionDeletionImpacts as FoundryConfigOntologyResourcesDeletePreflightResponse["actionTypes"];
  const knownActionTypeIds = new Set(
    actionTypes.map((item) => item.actionTypeId),
  );
  const missingActionTypeIds = selection.actionTypeIds.filter(
    (id) => !knownActionTypeIds.has(id),
  );
  if (missingActionTypeIds.length) {
    validation.errors.push(
      `action types do not exist in the current registry: ${missingActionTypeIds.join(", ")}`,
    );
    validation.ok = false;
  }
  const activeLinkIds = new Set(
    context.ontology?.()?.links.map((link) => link.id) ?? [],
  );
  const missingLinkTypeIds = selection.linkTypeIds.filter(
    (id) => !activeLinkIds.has(id),
  );
  if (missingLinkTypeIds.length) {
    validation.errors.push(
      `link types do not exist in the current registry: ${missingLinkTypeIds.join(", ")}`,
    );
    validation.ok = false;
  }
  const preflight: FoundryConfigOntologyResourcesDeletePreflightResponse = {
    ok: true,
    kind: "foundry_config_ontology_resources_delete_preflight",
    generatedAt: nowIso(),
    objectTypes:
      payload.deletionImpacts as FoundryConfigOntologyResourcesDeletePreflightResponse["objectTypes"],
    actionTypes,
    canCreateDraft: validation.ok,
    deletionImpact:
      payload.deletionImpact as FoundryConfigOntologyResourcesDeletePreflightResponse["deletionImpact"],
    validation,
  };
  return { payload, preflight };
}

export async function ontologyResourcesDeletePayload(
  selection: {
    objectTypeIds: string[];
    actionTypeIds: string[];
    linkTypeIds: string[];
  },
  actor: string,
  request: FoundryConfigOntologyResourcesDeleteRequest,
  context: FoundryConfigValidationContext,
): Promise<Record<string, unknown>> {
  const objectPayload = await bulkObjectTypeDeletePayload(
    selection.objectTypeIds,
    actor,
    request,
    context,
    selection.actionTypeIds,
  );
  const activeActions = context.actions?.()?.actionTypes ?? [];
  const actionDeletionImpacts = selection.actionTypeIds.flatMap(
    (actionTypeId) => {
      const action = activeActions.find(
        (candidate) => candidate.id === actionTypeId,
      );
      return action
        ? [
            {
              actionTypeId,
              actionTypeLabel: action.title || actionTypeId,
              objectTypeIds: uniqueStrings([
                ...action.objectTypes,
                action.ontology.primaryObjectType,
                ...action.ontology.affectedObjectTypes,
                ...action.ontology.effectObjectTypes,
              ]),
            },
          ]
        : [];
    },
  );
  const baseImpact = objectPayload.deletionImpact as Record<string, unknown>; const affectedLinkTypeIds = affectedOntologyLinkTypeIds(baseImpact, selection.linkTypeIds);
  const deletedAt = nowIso();
  return {
    ...objectPayload,
    deletedActionTypes: selection.actionTypeIds,
    actionDeletionImpacts,
    actionTypes: actionDeletionImpacts.map((item) => ({
      id: item.actionTypeId,
      operation: "delete",
      deleted: true,
      deletedAt,
      deletedBy: actor,
      label: item.actionTypeLabel,
    })),
    deletedLinkIds: selection.linkTypeIds,
    links: selection.linkTypeIds.map((id) => ({
      id,
      operation: "delete",
      deleted: true,
      deletedAt,
      deletedBy: actor,
    })),
    deletionImpact: {
      ...baseImpact,
      actionTypeIds: selection.actionTypeIds,
      actionTypeCount: selection.actionTypeIds.length,
      linkTypeIds: affectedLinkTypeIds,
      linkTypeCount: affectedLinkTypeIds.length,
      resourceCount:
        Number(baseImpact.objectTypeCount) +
        selection.actionTypeIds.length +
        selection.linkTypeIds.length,
    },
  };
}

export function normalizeBulkObjectTypeIds(value: unknown): string[] {
  if (!Array.isArray(value))
    throw new FoundryConfigError("objectTypeIds must be an array", 400);
  const objectTypeIds = uniqueStrings(value.map((item) => stringValue(item)));
  if (objectTypeIds.length < 2)
    throw new FoundryConfigError(
      "bulk deletion requires at least 2 object type ids",
      400,
    );
  if (objectTypeIds.length > 100)
    throw new FoundryConfigError(
      "bulk deletion supports at most 100 object types",
      400,
    );
  for (const id of objectTypeIds) {
    if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(id)) {
      throw new FoundryConfigError(
        "object type ids must start with a letter and contain only letters, numbers, dot, underscore, or dash",
        400,
      );
    }
  }
  return objectTypeIds;
}

export async function bulkObjectTypeDeletePayload(
  objectTypeIds: string[],
  actor: string,
  request: FoundryConfigObjectTypesDeleteRequest,
  context: FoundryConfigValidationContext,
  ignoredActionTypeIds: string[] = [],
): Promise<Record<string, unknown>> {
  const activeOntology = context.ontology?.();
  const requestedScope = projectScopeFields({ ...request });
  const deletedAt = nowIso();
  const ignoredActionTypeIdSet = new Set(ignoredActionTypeIds);
  const bindings = new Map<string, FoundryConfigObjectTypeDeleteBinding[]>();
  for (const binding of request.objectTypeBindings ?? []) {
    if (!requestedScope.projectId || !objectTypeIds.includes(binding.objectTypeId)) {
      throw new FoundryConfigError("each object type binding must identify one selected object type in the project", 400);
    }
    if ((binding.resourceType && !binding.resourceId)
      || (requestedScope.resourceId && binding.resourceId !== requestedScope.resourceId)
      || (requestedScope.resourceType && binding.resourceType && binding.resourceType !== requestedScope.resourceType)) {
      throw new FoundryConfigError("object type binding does not match the requested resource scope", 400);
    }
    const list = bindings.get(binding.objectTypeId);
    if (list) list.push(binding);
    else bindings.set(binding.objectTypeId, [binding]);
  }
  const targets = objectTypeIds.flatMap(objectTypeId => (bindings.get(objectTypeId) ?? [undefined]).map(binding => {
    const selectedScope = binding ? projectScopeFields({ projectId: requestedScope.projectId, ...binding }) : requestedScope;
    const activeObjectType = resolveObjectTypeDeleteTarget(activeOntology, objectTypeId, selectedScope, binding ? "explicit" : "unique");
    const scope = projectScopeFields({ ...activeObjectType }, selectedScope);
    return { objectTypeId, activeObjectType, scope };
  }));
  if (targets.length > 100) throw new FoundryConfigError("bulk deletion supports at most 100 object types", 400);
  if (new Set(targets.map(({ objectTypeId, scope }) => ontologyScopedResourceKey({ id: objectTypeId, ...scope }))).size !== targets.length) {
    throw new FoundryConfigError("an object type resource binding can only be selected once", 400);
  }
  const deletions = await Promise.all(
    targets.map(async ({ objectTypeId, activeObjectType, scope }) => {
      const authoritativeObjectCount = await objectTypeDeletionObjectCount(
        objectTypeId,
        scope,
        context,
      );
      const rawDeletionImpact = objectTypeDeletionImpact(
        objectTypeId,
        activeOntology,
        undefined,
        context,
        authoritativeObjectCount,
        scope,
      );
      const remainingActions = Array.isArray(rawDeletionImpact.actions)
        ? rawDeletionImpact.actions.filter(
            (item) =>
              !item ||
              typeof item !== "object" ||
              Array.isArray(item) ||
              !ignoredActionTypeIdSet.has(
                stringValue((item as Record<string, unknown>).id),
              ),
          )
        : [];
      const adjustedImpact: Record<string, unknown> = {
        ...rawDeletionImpact,
        actions: remainingActions,
      };
      const deletionImpact: Record<string, unknown> = {
        ...adjustedImpact,
        deletionPolicy: deletionPolicyFromImpact(adjustedImpact),
      };
      return {
        scope,
        objectTypeId,
        objectTypeLabel: objectTypeLabelFromOntology(
          activeObjectType,
          objectTypeId,
        ),
        deletionImpact,
      };
    }),
  );
  const deletionImpacts = deletions.map(({ scope, ...item }) => ({
    ...item,
    ...(scope.projectBinding ? { projectBinding: scope.projectBinding } : {})
  }));
  const recordsFor = (field: string) =>
    uniqueImpactRecords(
      deletionImpacts.flatMap((item) => {
        const value = item.deletionImpact[field];
        return Array.isArray(value) ? value : [];
      }),
    );
  const policyRecordsFor = (
    field: "blockingDependencies" | "transitionTasks",
  ) =>
    uniqueImpactRecords(
      deletionImpacts.flatMap((item) => {
        const policy = item.deletionImpact.deletionPolicy;
        if (!policy || typeof policy !== "object") return [];
        const value = (policy as Record<string, unknown>)[field];
        return Array.isArray(value) ? value : [];
      }),
    );
  const links = recordsFor("links");
  const queryPatterns = recordsFor("queryPatterns");
  const blockingDependencies = policyRecordsFor("blockingDependencies");
  const transitionTasks = policyRecordsFor("transitionTasks");
  const deletionImpact = {
    objectTypeIds,
    objectTypeCount: deletions.length,
    objectCount: deletionImpacts.reduce(
      (sum, item) => sum + (Number(item.deletionImpact.objectCount) || 0),
      0,
    ),
    objectCountStatus: "ready",
    links,
    linkTypeCount: links.length,
    queryPatterns,
    queryPatternCount: queryPatterns.length,
    actions: recordsFor("actions"),
    deletionPolicy: {
      canPublish: blockingDependencies.length === 0,
      blockingDependencies,
      transitionTasks,
    },
  };
  return {
    operation: "delete",
    ...requestedScope,
    deletedObjectTypes: objectTypeIds,
    deletionImpact,
    deletionImpacts,
    objectTypes: deletions.map((item) => ({
      id: item.objectTypeId,
      ...item.scope,
      ...(item.scope.projectId ? { exactScope: true } : {}),
      operation: "delete",
      deleted: true,
      deletedAt,
      deletedBy: actor,
      label: item.objectTypeLabel,
    })),
  };
}

function uniqueImpactRecords(value: unknown[]): Record<string, unknown>[] {
  const result: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  value.forEach((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return;
    const record = item as Record<string, unknown>;
    const identity = stringValue(record.id) || stringValue(record.label) || `item-${index}`;
    const key = `${stringValue(record.kind)}:${identity}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push(record);
  });
  return result;
}
