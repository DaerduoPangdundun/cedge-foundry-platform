import type {
  ActionCreatedObjectReference,
  ActionFunctionOntologyEdit,
  ActionFunctionOntologyEditPlan
} from "#shared/actions";
import type {
  DataConnectionRegistryResponse,
  DataConnectionWriteBackRequest
} from "#shared/data-connection";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type {
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse,
  OntologySourceMappingDefinition
} from "#shared/ontology";
import type {
  PlatformObjectRecord,
  PlatformObjectService,
  PlatformOntologyService,
  PlatformWriteExecutionOptions
} from "../../core/runtime/platform_runtime_services.js";
import { authorizePlatformObjectRecord } from "../../platform/objects/access/platform_object_security.js";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import type {
  LogicFunctionOntologyEditExecutionContext,
  LogicFunctionOntologyEditPlanApplication,
  LogicFunctionOntologyEditPlanApplier,
  LogicFunctionOntologyEditPlanValidation
} from "./logic_function_action_executor.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";

export const DATA_CONNECTION_FUNCTION_EDIT_RESOLUTION_CONCURRENCY = 8;

interface ResolvedWriteBatch {
  sourceId: string;
  sourceTypeId: string;
  objectRef: string;
  action: "create" | "update" | "delete";
  records: DataConnectionWriteBackRequest["records"];
  edits: ActionFunctionOntologyEdit[];
}

interface Resolution {
  batch?: ResolvedWriteBatch;
  blockers: string[];
  warnings: string[];
}

interface ExecutionAuthorization {
  access?: PlatformObjectSetAccessRequest;
  blockers: string[];
}

export function createDataConnectionFunctionEditPlanApplier(options: {
  ontology: Pick<PlatformOntologyService, "registry">;
  objects?: Pick<PlatformObjectService, "query"> & Partial<Pick<PlatformObjectService, "get">>;
  dataConnection: Pick<DataConnectionService, "registry" | "writeBackRecords">;
}): LogicFunctionOntologyEditPlanApplier {
  return {
    name: "data_connection_function_edit_plan",
    validate: async (context) => {
      const resolution = await resolveWriteBatch(context, options);
      return {
        ok: Boolean(resolution.batch) && resolution.blockers.length === 0,
        blockers: resolution.blockers,
        warnings: resolution.warnings
      };
    },
    apply: async (context, executionOptions) => applyWriteBatch(context, options, executionOptions)
  };
}

async function applyWriteBatch(
  context: LogicFunctionOntologyEditExecutionContext,
  options: {
    ontology: Pick<PlatformOntologyService, "registry">;
    objects?: Pick<PlatformObjectService, "query"> & Partial<Pick<PlatformObjectService, "get">>;
    dataConnection: Pick<DataConnectionService, "registry" | "writeBackRecords">;
  },
  executionOptions?: PlatformWriteExecutionOptions
): Promise<LogicFunctionOntologyEditPlanApplication> {
  if (!executionOptions?.resolvePrincipal) {
    return {
      ok: false,
      mutationSubmitted: false,
      retryable: false,
      blockers: ["Function Ontology mutation requires a current principal resolver at execution time."],
      warnings: []
    };
  }
  const resolution = await resolveWriteBatch(context, options, executionOptions);
  if (!resolution.batch || resolution.blockers.length) {
    return {
      ok: false,
      mutationSubmitted: false,
      retryable: false,
      blockers: resolution.blockers,
      warnings: resolution.warnings
    };
  }
  if (!options.dataConnection.writeBackRecords) {
    return {
      ok: false,
      mutationSubmitted: false,
      retryable: false,
      blockers: ["Data Connection service does not expose governed writeBackRecords."],
      warnings: resolution.warnings
    };
  }
  if (executionOptions?.signal?.aborted) {
    return {
      ok: false,
      mutationSubmitted: false,
      retryable: true,
      blockers: ["Function Ontology edit plan was cancelled before Data Connection submission."],
      warnings: resolution.warnings
    };
  }

  const batch = resolution.batch;
  try {
    const response = await options.dataConnection.writeBackRecords({
      sourceTypeId: batch.sourceTypeId,
      idempotencyKey: context.idempotencyKey,
      objectRef: batch.objectRef,
      action: batch.action,
      records: batch.records,
      dryRun: false,
      justification: `Function Action ${context.actionTypeId}@${context.actionTypeVersion}; plan ${context.editPlanDigest}`,
      requestedBy: context.actor,
      projectId: context.projectId,
      resourceId: context.resourceId,
      resourceType: context.resourceType,
      organizationId: context.organizationId,
      spaceId: context.spaceId
    });
    const blockers = response.connector.writes.flatMap((write) => write.blockers).filter(Boolean);
    const ok = response.ok
      && response.summary.dryRun === false
      && response.summary.completed === response.summary.requested
      && response.summary.blocked === 0;
    const createdObjects = ok && batch.action === "create"
      ? authoritativeCreatedObjects(batch, response.connector.writes)
      : [];
    const expectedCreatedObjectIds = batch.edits.filter((edit) =>
      edit.kind === "create_object"
    ).length;
    const missingAuthoritativeIds = ok
      && batch.action === "create"
      && createdObjects.length !== expectedCreatedObjectIds;
    const completed = ok && !missingAuthoritativeIds;
    return {
      ok: completed,
      mutationSubmitted: true,
      retryable: missingAuthoritativeIds,
      blockers: completed
        ? []
        : missingAuthoritativeIds
          ? [
              "Data Connection completed a create write without returning every authoritative created object ID."
            ]
          : blockers.length ? blockers : [
              "Data Connection did not complete every Function Ontology edit."
            ],
      warnings: resolution.warnings,
      ...(completed && createdObjects.length ? { createdObjects } : {}),
      responsePreview: {
        sourceId: batch.sourceId,
        sourceTypeId: batch.sourceTypeId,
        objectRef: batch.objectRef,
        proposalId: response.proposal.proposalId,
        operationId: response.operation.operationId,
        summary: response.summary,
        ...(createdObjects.length ? { createdObjects } : {})
      }
    };
  } catch (error) {
    return {
      ok: false,
      mutationSubmitted: true,
      retryable: true,
      blockers: [error instanceof Error ? error.message : String(error)],
      warnings: [
        ...resolution.warnings,
        "Retry must reuse the Function Action outbox idempotency identity."
      ]
    };
  }
}

async function resolveWriteBatch(
  context: LogicFunctionOntologyEditExecutionContext,
  options: {
    ontology: Pick<PlatformOntologyService, "registry">;
    objects?: Pick<PlatformObjectService, "query"> & Partial<Pick<PlatformObjectService, "get">>;
    dataConnection: Pick<DataConnectionService, "registry" | "writeBackRecords">;
  },
  executionOptions?: PlatformWriteExecutionOptions
): Promise<Resolution> {
  const blockers: string[] = [];
  const warnings: string[] = [];
  if (!options.dataConnection.writeBackRecords) {
    blockers.push("Data Connection service does not expose governed writeBackRecords.");
  }
  const unsupported = context.editPlan.edits.filter((edit) =>
    edit.kind !== "create_object"
    && edit.kind !== "update_object"
    && edit.kind !== "delete_object"
    && edit.kind !== "create_link"
    && edit.kind !== "delete_link"
  );
  if (unsupported.length) {
    blockers.push(
      `Function Ontology edit plan contains unsupported production edit kinds: ${
        [...new Set(unsupported.map((edit) => edit.kind))].join(", ")
      }.`
    );
  }
  const writableEdits = context.editPlan.edits.filter(isWritableEdit);
  if (!writableEdits.length) return { blockers, warnings };

  const ontology = options.ontology.registry({
    scope: "project",
    projectId: context.projectId,
    resourceId: context.resourceId,
    resourceType: context.resourceType
  });
  let executionAccess: PlatformObjectSetAccessRequest | undefined;
  if (executionOptions) {
    const authorization = await executionAuthorization(
      context,
      ontology,
      options.objects,
      executionOptions
    );
    blockers.push(...authorization.blockers);
    executionAccess = authorization.access;
    if (blockers.length) return { blockers, warnings };
  } else if (writableEdits.some((edit) => editTouchesOverridePolicy(edit, ontology))) {
    warnings.push("Current principal object and property authorization will be re-evaluated immediately before mutation submission.");
  }
  if (!executionAccess && writableEdits.some((edit) => edit.kind === "delete_link")) {
    warnings.push("Link deletion target resolution is deferred until current-principal authorization is available at execution time.");
  }
  const dataConnection = await options.dataConnection.registry({
    projectId: context.projectId,
    resourceId: context.resourceId,
    resourceType: context.resourceType,
    actor: context.actor,
    organizationId: context.organizationId,
    spaceId: context.spaceId,
    sourceAccessMode: "operate"
  });
  const resolved = await mapWithConcurrency(
    writableEdits,
    DATA_CONNECTION_FUNCTION_EDIT_RESOLUTION_CONCURRENCY,
    async (edit) => "linkTypeId" in edit
      ? resolveLinkEdit(edit, context, ontology, dataConnection, options.objects, executionAccess)
      : resolveObjectEdit(edit, context.editPlan, ontology, dataConnection)
  );
  blockers.push(...resolved.flatMap((item) => item.blockers));
  if (blockers.length) return { blockers, warnings };

  const bindings = resolved.flatMap((item) => item.binding ? [item.binding] : []);
  const bindingKeys = new Set(bindings.map((binding) =>
    `${binding.sourceId}\0${binding.sourceTypeId}\0${binding.objectRef}\0${binding.action}`
  ));
  if (bindingKeys.size !== 1) {
    blockers.push(
      "A Function Ontology edit plan must resolve to one Data Connection source, object ref, and create/update operation for atomic submission."
    );
    return { blockers, warnings };
  }
  const first = bindings[0]!;
  return {
    batch: {
      sourceId: first.sourceId,
      sourceTypeId: first.sourceTypeId,
      objectRef: first.objectRef,
      action: first.action,
      records: bindings.map((binding) => binding.record),
      edits: writableEdits
    },
    blockers,
    warnings
  };
}

async function executionAuthorization(
  context: LogicFunctionOntologyEditExecutionContext,
  ontology: OntologyRegistryResponse,
  objects: (Pick<PlatformObjectService, "query"> & Partial<Pick<PlatformObjectService, "get">>) | undefined,
  options: PlatformWriteExecutionOptions
): Promise<ExecutionAuthorization> {
  const protectedEdits = context.editPlan.edits.filter((edit) => editTouchesOverridePolicy(edit, ontology));
  if (!context.actor || !options.resolvePrincipal) {
    return { blockers: ["Function Ontology mutation requires a current principal resolver at execution time."] };
  }
  const principal = options.currentPrincipal ?? await options.resolvePrincipal(context.actor, {
    organizationId: context.organizationId,
    spaceId: context.spaceId
  });
  if (!principal) {
    return { blockers: ["Function Action actor '" + context.actor + "' is disabled, deleted, or unavailable in the current tenant."] };
  }
  if (!principal.id || principal.id.trim().toLowerCase() !== context.actor.trim().toLowerCase()) {
    return { blockers: ["Function Action execution principal does not match actor '" + context.actor + "'."] };
  }
  const access: PlatformObjectSetAccessRequest = {
    mode: "write" as const,
    principal,
    projectId: context.projectId,
    resourceId: context.resourceId,
    resourceType: context.resourceType,
    organizationId: context.organizationId,
    spaceId: context.spaceId,
    scope: "project" as const
  };
  if (!protectedEdits.length) return { access, blockers: [] };
  const blockers: string[] = [];
  for (const edit of protectedEdits) {
    if (edit.kind === "create_object") {
      const objectType = ontology.objectTypes.find((candidate) => candidate.id === edit.objectTypeId);
      const candidate: PlatformObjectRecord = {
        objectTypeId: edit.objectTypeId,
        objectId: edit.objectId,
        properties: {
          ...edit.properties,
          ...(objectType ? { [objectType.primaryKey]: edit.objectId } : {})
        }
      };
      const authorization = authorizePlatformObjectRecord(candidate, objectType, access);
      if (!authorization.record) {
        blockers.push("Function create edit '" + edit.id + "' is denied by current object-security policy.");
        continue;
      }
      const redacted = new Set(authorization.decision.redactedPropertyIds);
      const deniedProperty = Object.keys(candidate.properties).find((propertyId) => redacted.has(propertyId));
      if (deniedProperty) {
        blockers.push("Function create edit '" + edit.id + "' cannot write protected property '" + deniedProperty + "'.");
      }
      continue;
    }
    if (edit.kind === "update_object" || edit.kind === "delete_object") {
      if (!objects?.get) {
        blockers.push("Function edit '" + edit.id + "' requires authoritative Object Service lookup at execution time.");
        continue;
      }
      const record = await objects.get(edit.objectTypeId, edit.objectId, access, { scope: "project" });
      if (!record) {
        blockers.push("Function edit '" + edit.id + "' targets an object not visible to the current principal.");
        continue;
      }
      if (edit.kind === "update_object") {
        const redacted = new Set(record.security?.redactedPropertyIds ?? []);
        const deniedProperty = Object.keys(edit.properties).find((propertyId) => redacted.has(propertyId));
        if (deniedProperty) {
          blockers.push("Function update edit '" + edit.id + "' cannot write protected property '" + deniedProperty + "'.");
        }
      }
      continue;
    }
    if (edit.kind === "create_link" || edit.kind === "delete_link") {
      if (!objects?.get) {
        blockers.push("Function link edit '" + edit.id + "' requires authoritative endpoint lookups at execution time.");
        continue;
      }
      const [source, target] = await Promise.all([
        objects.get(edit.source.objectTypeId, edit.source.objectId, access, { scope: "project" }),
        objects.get(edit.target.objectTypeId, edit.target.objectId, access, { scope: "project" })
      ]);
      if (!source || !target) {
        blockers.push("Function link edit '" + edit.id + "' has an endpoint not visible to the current principal.");
      }
    }
  }
  return { access, blockers };
}

function editTouchesOverridePolicy(
  edit: ActionFunctionOntologyEdit,
  ontology: OntologyRegistryResponse
): boolean {
  const objectTypeIds = "objectTypeId" in edit
    ? [edit.objectTypeId]
    : [edit.source.objectTypeId, edit.target.objectTypeId];
  if ("linkTypeId" in edit) {
    const link = ontology.links.find((candidate) => candidate.id === edit.linkTypeId);
    if (link?.backingObject?.objectTypeId) objectTypeIds.push(link.backingObject.objectTypeId);
  }
  return objectTypeIds.some((objectTypeId) =>
    ontology.objectTypes.find((candidate) => candidate.id === objectTypeId)?.security?.inheritance === "override"
  );
}

function authoritativeCreatedObjects(
  batch: ResolvedWriteBatch,
  writes: Array<{ recordId?: string }>
): ActionCreatedObjectReference[] {
  return batch.edits.flatMap((edit, index) => {
    if (edit.kind !== "create_object") return [];
    const objectId = writes[index]?.recordId?.trim();
    return objectId
      ? [{
          editId: edit.id,
          objectTypeId: edit.objectTypeId,
          objectId
        }]
      : [];
  });
}

function resolveObjectEdit(
  edit: Extract<ActionFunctionOntologyEdit, {
    kind: "create_object" | "update_object" | "delete_object"
  }>,
  plan: ActionFunctionOntologyEditPlan,
  ontology: OntologyRegistryResponse,
  dataConnection: DataConnectionRegistryResponse
): {
  binding?: {
    sourceId: string;
    sourceTypeId: string;
    objectRef: string;
    action: "create" | "update" | "delete";
    record: DataConnectionWriteBackRequest["records"][number];
  };
  blockers: string[];
} {
  const blockers: string[] = [];
  const objectType = ontology.objectTypes.find((candidate) => candidate.id === edit.objectTypeId);
  if (!objectType) return { blockers: [`Ontology object type '${edit.objectTypeId}' is unavailable in project scope.`] };
  if (objectType.sourceBlueprint?.manualEditsAllowed !== true) {
    blockers.push(`Ontology object type '${edit.objectTypeId}' does not allow governed manual edits.`);
  }
  const candidates = ontology.sourceMappings.filter((mapping) =>
    mapping.targetObjectTypeId === edit.objectTypeId
    && (mapping.status === "active" || mapping.status === "ready")
  ).flatMap((mapping) => {
    const source = dataConnection.sources.find((candidate) => candidate.id === mapping.sourceId);
    const sourceType = dataConnection.sourceTypes?.find((candidate) => candidate.id === source?.kind);
    return source
      && source.status === "ready"
      && source.objectRefs?.includes(mapping.entityId)
      && sourceType?.capabilities.includes("governed_writeback")
      && (edit.kind !== "delete_object" || sourceType.capabilities.includes("governed_delete"))
      ? [{ mapping, source, sourceType }]
      : [];
  });
  if (candidates.length !== 1) {
    blockers.push(
      `Ontology object type '${edit.objectTypeId}' must resolve to exactly one active governed_writeback source mapping; found ${candidates.length}.`
    );
    return { blockers };
  }
  const candidate = candidates[0]!;
  const fields = edit.kind === "delete_object"
    ? {}
    : sourceFields(edit, objectType, candidate.mapping, blockers);
  if (blockers.length) return { blockers };
  return {
    binding: {
      sourceId: candidate.source.id,
      sourceTypeId: candidate.sourceType.id,
      objectRef: candidate.mapping.entityId,
      action: edit.kind === "create_object"
        ? "create"
        : edit.kind === "delete_object"
          ? "delete"
          : "update",
      record: {
        ...(edit.kind === "update_object" || edit.kind === "delete_object"
          ? { recordId: edit.objectId }
          : {}),
        fields
      }
    },
    blockers
  };
}

function sourceFields(
  edit: Extract<ActionFunctionOntologyEdit, { kind: "create_object" | "update_object" }>,
  objectType: OntologyObjectTypeDefinition,
  mapping: OntologySourceMappingDefinition,
  blockers: string[]
): Record<string, unknown> {
  if (edit.kind === "update_object" && Object.hasOwn(edit.properties, objectType.primaryKey)) {
    blockers.push(`Function edit '${edit.id}' cannot modify primary key '${objectType.primaryKey}'.`);
  }
  const fields: Record<string, unknown> = {};
  for (const [propertyId, value] of Object.entries(edit.properties)) {
    if (!objectType.properties.some((property) => property.id === propertyId)) {
      blockers.push(`Function edit '${edit.id}' references unknown property '${propertyId}'.`);
      continue;
    }
    const field = mapping.fields.find((candidate) => candidate.targetPropertyId === propertyId);
    if (!field) {
      blockers.push(`Function edit '${edit.id}' property '${propertyId}' has no active source field mapping.`);
      continue;
    }
    fields[field.sourceField] = structuredClone(value);
  }
  if (edit.kind === "create_object") {
    const primaryKey = mapping.fields.find((candidate) =>
      candidate.targetPropertyId === objectType.primaryKey
    );
    if (!primaryKey) {
      blockers.push(`Function create edit '${edit.id}' primary key '${objectType.primaryKey}' has no active source field mapping.`);
    } else {
      fields[primaryKey.sourceField] = edit.objectId;
    }
  }
  return fields;
}

async function resolveLinkEdit(
  edit: Extract<ActionFunctionOntologyEdit, { kind: "create_link" | "delete_link" }>,
  context: LogicFunctionOntologyEditExecutionContext,
  ontology: OntologyRegistryResponse,
  dataConnection: DataConnectionRegistryResponse,
  objects?: Pick<PlatformObjectService, "query">,
  executionAccess?: PlatformObjectSetAccessRequest
): Promise<{
  binding?: {
    sourceId: string;
    sourceTypeId: string;
    objectRef: string;
    action: "create" | "delete";
    record: DataConnectionWriteBackRequest["records"][number];
  };
  blockers: string[];
}> {
  const blockers: string[] = [];
  const link = ontology.links.find((candidate) =>
    candidate.id === edit.linkTypeId
    && candidate.implemented
    && candidate.from === edit.source.objectTypeId
    && candidate.to === edit.target.objectTypeId
  );
  if (!link?.backingObject) {
    return {
      blockers: [`Function link edit '${edit.id}' requires one implemented backing-object mapping.`]
    };
  }
  const backingType = ontology.objectTypes.find((candidate) =>
    candidate.id === link.backingObject?.objectTypeId
  );
  if (!backingType || backingType.sourceBlueprint?.manualEditsAllowed !== true) {
    return {
      blockers: [`Function link edit '${edit.id}' backing object does not allow governed manual edits.`]
    };
  }
  const candidates = ontology.sourceMappings.filter((mapping) =>
    mapping.targetObjectTypeId === backingType.id
    && (mapping.status === "active" || mapping.status === "ready")
  ).flatMap((mapping) => {
    const source = dataConnection.sources.find((candidate) => candidate.id === mapping.sourceId);
    const sourceType = dataConnection.sourceTypes?.find((candidate) => candidate.id === source?.kind);
    return source
      && source.status === "ready"
      && source.objectRefs?.includes(mapping.entityId)
      && sourceType?.capabilities.includes("governed_writeback")
      && sourceType.capabilities.includes("governed_link_writeback")
      && (edit.kind !== "delete_link" || sourceType.capabilities.includes("governed_delete"))
      ? [{ mapping, sourceId: source.id, sourceTypeId: sourceType.id }]
      : [];
  });
  if (candidates.length !== 1) {
    return {
      blockers: [
        `Function link edit '${edit.id}' must resolve to exactly one governed_link_writeback backing source; found ${candidates.length}.`
      ]
    };
  }
  const candidate = candidates[0]!;
  const sourceField = candidate.mapping.fields.find((field) =>
    field.targetPropertyId === link.backingObject?.fromProperty
  )?.sourceField;
  const targetField = candidate.mapping.fields.find((field) =>
    field.targetPropertyId === link.backingObject?.toProperty
  )?.sourceField;
  if (!sourceField || !targetField) {
    blockers.push(`Function link edit '${edit.id}' has incomplete backing endpoint field mappings.`);
    return { blockers };
  }
  if (edit.kind === "delete_link") {
    if (!executionAccess) {
      return {
        binding: {
          sourceId: candidate.sourceId,
          sourceTypeId: candidate.sourceTypeId,
          objectRef: candidate.mapping.entityId,
          action: "delete",
          record: {
            recordId: "__deferred_until_authorized_execution__",
            fields: {}
          }
        },
        blockers
      };
    }
    if (!objects) {
      return {
        blockers: [`Function link edit '${edit.id}' cannot resolve its authoritative backing object because Object Service query is unavailable.`]
      };
    }
    const response = await objects.query({
      objectTypeId: backingType.id,
      filters: {
        [link.backingObject.fromProperty]: edit.source.objectId,
        [link.backingObject.toProperty]: edit.target.objectId
      },
      limit: 2,
      projectId: context.projectId,
      resourceId: context.resourceId,
      resourceType: context.resourceType,
      scope: "project"
    }, { ...executionAccess, mode: "read" });
    if (response.items.length !== 1 || response.total !== 1) {
      return {
        blockers: [
          `Function link edit '${edit.id}' must resolve exactly one authorized backing object for '${edit.linkTypeId}'; found ${response.total}.`
        ]
      };
    }
    return {
      binding: {
        sourceId: candidate.sourceId,
        sourceTypeId: candidate.sourceTypeId,
        objectRef: candidate.mapping.entityId,
        action: "delete",
        record: {
          recordId: response.items[0]!.objectId,
          fields: {}
        }
      },
      blockers
    };
  }
  return {
    binding: {
      sourceId: candidate.sourceId,
      sourceTypeId: candidate.sourceTypeId,
      objectRef: candidate.mapping.entityId,
      action: "create",
      record: {
        fields: {
          [sourceField]: edit.source.objectId,
          [targetField]: edit.target.objectId
        }
      }
    },
    blockers
  };
}

function isWritableEdit(
  edit: ActionFunctionOntologyEdit
): edit is Extract<ActionFunctionOntologyEdit, {
  kind: "create_object" | "update_object" | "delete_object" | "create_link" | "delete_link"
}> {
  return edit.kind === "create_object"
    || edit.kind === "update_object"
    || edit.kind === "delete_object"
    || edit.kind === "create_link"
    || edit.kind === "delete_link";
}
