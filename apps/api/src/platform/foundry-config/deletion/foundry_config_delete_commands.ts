import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { nowIso, requiredFoundryConfigActor, stringArray, stringValue, validateDraft } from "../drafts/foundry_config_draft_model.js";
import { FoundryConfigError, type FoundryConfigDraftCreateRequest, type FoundryConfigDraftRecord, type FoundryConfigObjectTypesDeleteRequest, type FoundryConfigOntologyResourcesDeleteRequest, type FoundryConfigValidationContext } from "../contracts/foundry_config_types.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { prepareObjectTypeDeleteDraft, normalizeBulkObjectTypeIds, bulkObjectTypeDeletePayload, normalizeOntologyResourceDeleteSelection, prepareOntologyResourcesDeleteDraft } from "./foundry_config_delete_preflight.js";
import { createFoundryConfigDraft } from "../drafts/foundry_config_draft_commands.js";
import { foundryConfigAuthoringContext } from "../access/foundry_config_tenant.js";

export async function createObjectTypeDeleteDraft(
  appRoot: string,
  objectTypeId: string,
  request: FoundryConfigDraftCreateRequest = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
): Promise<{ draft: FoundryConfigDraftRecord }> {
  const createdBy = requiredFoundryConfigActor(request.createdBy, "object type delete draft creation");
  const deletion = await prepareObjectTypeDeleteDraft(objectTypeId, request, context);
  const validation = validateDraft("ontology", deletion.payload, deletion.context);
  if (!validation.ok) {
    throw new FoundryConfigError("object type deletion preflight failed", 409, {
      objectTypeId: deletion.id,
      errors: validation.errors,
      warnings: validation.warnings,
    });
  }
  const deletedAt = nowIso();
  return createFoundryConfigDraft(
    appRoot,
    {
      ...deletion.scope,
      kind: "ontology",
      title: stringValue(request.title) || `Delete ${deletion.objectTypeLabel}`,
      createdBy,
      ...(request.branchId ? { branchId: request.branchId } : {}),
      notes: stringArray(request.notes),
      payload: {
        ...deletion.payload,
        objectTypes: deletion.payload.objectTypes.map((item) => ({ ...item, deletedAt, deletedBy: createdBy })),
      },
    },
    storage,
    persistence,
    deletion.context,
  );
}

export async function createObjectTypesDeleteDraft(
  appRoot: string,
  request: FoundryConfigObjectTypesDeleteRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
): Promise<{ draft: FoundryConfigDraftRecord }> {
  const objectTypeIds = normalizeBulkObjectTypeIds(request.objectTypeIds);
  context = await foundryConfigAuthoringContext(context, { projectId: request.projectId });
  const createdBy = requiredFoundryConfigActor(
    request.createdBy,
    "bulk object type delete draft creation",
  );
  const payload = await bulkObjectTypeDeletePayload(
    objectTypeIds,
    createdBy,
    request,
    context,
  );
  const validation = validateDraft("ontology", payload, context);
  if (!validation.ok) {
    throw new FoundryConfigError(
      "object types deletion preflight failed",
      409,
      {
        objectTypeIds,
        errors: validation.errors,
        warnings: validation.warnings,
      },
    );
  }
  return createFoundryConfigDraft(
    appRoot,
    {
      kind: "ontology",
      title:
        stringValue(request.title) ||
        `Delete ${objectTypeIds.length} object types`,
      createdBy,
      ...(request.branchId ? { branchId: request.branchId } : {}),
      ...(request.projectId ? { projectId: request.projectId } : {}),
      ...(request.resourceId ? { resourceId: request.resourceId } : {}),
      ...(request.resourceType ? { resourceType: request.resourceType } : {}),
      ...(request.resourceName ? { resourceName: request.resourceName } : {}),
      notes: stringArray(request.notes),
      payload,
    },
    storage,
    persistence,
    context,
  );
}

export async function createOntologyResourcesDeleteDraft(
  appRoot: string,
  request: FoundryConfigOntologyResourcesDeleteRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  options: { deterministicDraftId?: string } = {},
): Promise<{ draft: FoundryConfigDraftRecord }> {
  const selection = normalizeOntologyResourceDeleteSelection(request);
  context = await foundryConfigAuthoringContext(context, { projectId: request.projectId });
  const createdBy = requiredFoundryConfigActor(request.createdBy, "ontology resource delete draft creation");
  const { payload, preflight } = await prepareOntologyResourcesDeleteDraft(
    selection,
    createdBy,
    request,
    context,
  );
  if (!preflight.validation.ok) {
    throw new FoundryConfigError(
      "ontology resource deletion preflight failed",
      409,
      {
        errors: preflight.validation.errors,
      },
    );
  }
  return createFoundryConfigDraft(
    appRoot,
    {
      kind: "ontology",
      title:
        stringValue(request.title) ||
        `Delete ${selection.objectTypeIds.length + selection.actionTypeIds.length + selection.linkTypeIds.length} ontology resources`,
      createdBy,
      ...(request.branchId ? { branchId: request.branchId } : {}),
      ...(request.projectId ? { projectId: request.projectId } : {}),
      ...(request.resourceId ? { resourceId: request.resourceId } : {}),
      ...(request.resourceType ? { resourceType: request.resourceType } : {}),
      ...(request.resourceName ? { resourceName: request.resourceName } : {}),
      notes: stringArray(request.notes),
      payload,
    },
    storage,
    persistence,
    context,
    options,
  );
}
