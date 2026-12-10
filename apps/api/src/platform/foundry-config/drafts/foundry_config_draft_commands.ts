import { randomUUID } from "node:crypto";
import { foundryConfigContextTenant, foundryConfigAuthoringContext, foundryConfigTenantFromContextOrFilters } from "../access/foundry_config_tenant.js";
import type { PlatformPersistenceService, PlatformPersistenceWriteOperation } from "../../../core/persistence/platform_persistence_service.js";
import { assertDraftStatus, assertTransitionPreconditions, isRecord, isOntologyDraftKind, isOntologyWorkingStateDraftKind, nextDraftRevision, normalizeCreateRequest, nowIso, requiredFoundryConfigActor, stringArray, stringValue, validateDraft } from "./foundry_config_draft_model.js";
import { FoundryConfigError, type FoundryConfigDraftCreateRequest, type FoundryConfigDraftRecord, type FoundryConfigDraftResponse, type FoundryConfigTransitionRequest, type FoundryConfigValidationContext } from "../contracts/foundry_config_types.js";
import { foundryConfigAuditEventOperation } from "../history/foundry_config_audit.js";
import { foundryConfigDraftRecordOperation, getFoundryConfigDraftRecord } from "./foundry_config_draft_store.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { applyOntologyWorkingStateValidationGate, createOntologyWorkingStateMetadata } from "../../../ontology/working-state/ontology_working_state_model.js";
import { assertOntologyBranch, ontologyBranchDraftReferences, ONTOLOGY_MAIN_BRANCH_ID } from "../../../ontology/branching/ontology_branch_model.js";
import { configPersistenceNamespace, writeFoundryConfigBatch, withFoundryConfigMutationLock } from "../persistence/foundry_config_mutation.js";
import { pendingOntologyPromotionDrafts, getFoundryConfigDraft } from "../queries/foundry_config_queries.js";
import type { FoundryConfigAccessFilters } from "../contracts/foundry_config_access.js";

export interface FoundryConfigDraftCreatePlan {
  draft: FoundryConfigDraftRecord;
  operations: PlatformPersistenceWriteOperation[];
  reused: boolean;
}

type DraftCreationPlanOptions = {
  deterministicDraftId?: string;
  additionalPendingDrafts?: readonly FoundryConfigDraftRecord[];
};

/** A caller that owns its own cross-domain commit prepares drafts in the main branch. */
export function planFoundryConfigDraftCreation(
  appRoot: string,
  request: FoundryConfigDraftCreateRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  options: DraftCreationPlanOptions = {},
): Promise<FoundryConfigDraftCreatePlan> {
  return planDraftCreation(appRoot, request, storage, persistence, context, { ...options, mainBranchOnly: true });
}

async function planDraftCreation(
  appRoot: string,
  request: FoundryConfigDraftCreateRequest,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  context: FoundryConfigValidationContext,
  options: DraftCreationPlanOptions & { mainBranchOnly?: true },
): Promise<FoundryConfigDraftCreatePlan> {
  const kind = request.kind ?? "workspace";
  const normalized = normalizeCreateRequest(kind, request);
  const ontologyKind = isOntologyWorkingStateDraftKind(normalized.kind) ? normalized.kind : undefined;
  const tenant = foundryConfigContextTenant(context);
  if (options.mainBranchOnly && normalized.branchId && normalized.branchId !== ONTOLOGY_MAIN_BRANCH_ID) {
    throw new FoundryConfigError("Cross-domain draft creation requires the main Ontology branch", 400);
  }
  if (normalized.branchId && !normalized.projectId) {
    throw new FoundryConfigError(
      "Ontology branch drafts require projectId",
      400,
    );
  }
  if (normalized.branchId && normalized.projectId) {
    if (!persistence)
      throw new FoundryConfigError(
        "Ontology branch persistence is unavailable",
        503,
      );
    const scope = {
      persistence,
      namespace: configPersistenceNamespace(storage),
      tenant,
      projectId: normalized.projectId,
    };
    const branch = await assertOntologyBranch({
      ...scope,
      branchId: normalized.branchId,
      currentVersion:
        context.ontology?.()?.version ?? "ontology-version-unavailable",
    });
    if (normalized.branchId !== branch.branchId) {
      const references = await ontologyBranchDraftReferences({ ...scope, branchId: branch.branchId });
      if (!references.includes(normalized.branchId)) {
        normalized.branchId = branch.branchId;
        normalized.payload.branchId = branch.branchId;
      }
    }
  }
  if (ontologyKind) context = await foundryConfigAuthoringContext(context, normalized);
  const createdAt = nowIso();
  const deterministicDraftId = stringValue(options.deterministicDraftId);
  if (deterministicDraftId && !/^[a-zA-Z0-9-]+$/u.test(deterministicDraftId)) {
    throw new FoundryConfigError(
      "deterministic Foundry Config draft ID is invalid",
    );
  }
  const baseDraft: FoundryConfigDraftRecord = {
    draftId: deterministicDraftId || randomUUID(),
    kind: normalized.kind,
    title: normalized.title,
    status: "draft",
    revision: 1,
    createdAt,
    updatedAt: createdAt,
    createdBy: normalized.createdBy,
    ...(normalized.projectId ? { projectId: normalized.projectId } : {}),
    ...(normalized.branchId ? { branchId: normalized.branchId } : {}),
    ...(normalized.resourceId ? { resourceId: normalized.resourceId } : {}),
    ...(normalized.resourceType
      ? { resourceType: normalized.resourceType }
      : {}),
    ...(normalized.resourceName
      ? { resourceName: normalized.resourceName }
      : {}),
    ...(normalized.projectId
      ? {
          projectBinding: {
            projectId: normalized.projectId,
            ...(normalized.resourceId
              ? { resourceId: normalized.resourceId }
              : {}),
            ...(normalized.resourceType
              ? { resourceType: normalized.resourceType }
              : {}),
            ...(normalized.resourceName
              ? { resourceName: normalized.resourceName }
              : {}),
          },
        }
      : {}),
    payload: normalized.payload,
    notes: normalized.notes,
    ...(ontologyKind
      ? {
          ontologyWorkingState: createOntologyWorkingStateMetadata(
            ontologyKind,
            normalized.payload,
            context.ontology?.(),
            context.actions?.(),
          ),
        }
      : {}),
  };
  if (deterministicDraftId) {
    const existing = await existingFoundryConfigDraft(
      appRoot,
      deterministicDraftId,
      storage,
      persistence,
      tenant,
    );
    if (existing) {
      if (!foundryConfigDraftMatchesCreateRequest(existing, baseDraft)) {
        throw new FoundryConfigError(
          "deterministic Foundry Config draft ID is already bound to a different request",
          409,
          { draftId: deterministicDraftId },
        );
      }
      return { draft: existing, operations: [], reused: true };
    }
  }
  const workspaceDrafts = isOntologyDraftKind(normalized.kind)
    ? await pendingOntologyPromotionDrafts(
        baseDraft,
        storage,
        persistence,
        context,
        options.additionalPendingDrafts,
      )
    : [];
  const gated = applyOntologyWorkingStateValidationGate(
    baseDraft,
    validateDraft(
      normalized.kind,
      normalized.payload,
      context,
      undefined,
      workspaceDrafts,
    ),
    ontologyKind ? context.ontology?.() : undefined,
    ontologyKind ? context.actions?.() : undefined,
  );
  const draft: FoundryConfigDraftRecord = {
    ...gated.draft,
    validation: gated.validation,
  };
  const createdEvent = {
    event: "draft.created",
    draftId: draft.draftId,
    kind: draft.kind,
    status: draft.status,
    actor: draft.createdBy,
  };
  return {
    draft,
    operations: [
      foundryConfigDraftRecordOperation(draft, storage, undefined, tenant),
      foundryConfigAuditEventOperation(createdEvent, storage, tenant),
    ],
    reused: false,
  };
}

export async function createFoundryConfigDraft(
  appRoot: string,
  request: FoundryConfigDraftCreateRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  options: {
    deterministicDraftId?: string;
  } = {},
): Promise<FoundryConfigDraftResponse> {
  const tenant = foundryConfigContextTenant(context);
  return withFoundryConfigMutationLock(storage, persistence, tenant, async () => {
    const plan = await planDraftCreation(appRoot, request, storage, persistence, context, options);
    if (plan.operations.length) await writeFoundryConfigBatch(plan.operations, persistence);
    return { draft: plan.draft };
  });
}

export async function createFoundryConfigDrafts(
  appRoot: string,
  requests: readonly FoundryConfigDraftCreateRequest[],
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
): Promise<{ drafts: FoundryConfigDraftRecord[] }> {
  if (!requests.length || requests.length > 100) {
    throw new FoundryConfigError("Foundry Config batch draft creation requires between 1 and 100 drafts", 400);
  }
  const tenant = foundryConfigContextTenant(context);
  return withFoundryConfigMutationLock(storage, persistence, tenant, async () => {
    const drafts: FoundryConfigDraftRecord[] = [];
    const operations: PlatformPersistenceWriteOperation[] = [];
    for (const request of requests) {
      const plan = await planDraftCreation(
        appRoot,
        request,
        storage,
        persistence,
        context,
        { additionalPendingDrafts: drafts },
      );
      drafts.push(plan.draft);
      operations.push(...plan.operations);
    }
    if (operations.length) await writeFoundryConfigBatch(operations, persistence);
    return { drafts };
  });
}

async function existingFoundryConfigDraft(
  appRoot: string,
  draftId: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  tenant: PlatformTenantScope,
): Promise<FoundryConfigDraftRecord | null> {
  try {
    return await getFoundryConfigDraftRecord(
      appRoot,
      draftId,
      storage,
      persistence,
      tenant,
    );
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "status" in error &&
      error.status === 404
    ) {
      return null;
    }
    throw error;
  }
}

function foundryConfigDraftMatchesCreateRequest(
  existing: FoundryConfigDraftRecord,
  requested: FoundryConfigDraftRecord,
): boolean {
  return (
    existing.kind === requested.kind &&
    existing.title === requested.title &&
    existing.createdBy === requested.createdBy &&
    existing.projectId === requested.projectId &&
    existing.branchId === requested.branchId &&
    existing.resourceId === requested.resourceId &&
    existing.resourceType === requested.resourceType &&
    existing.resourceName === requested.resourceName &&
    canonicalFoundryConfigValue(existing.payload) ===
      canonicalFoundryConfigValue(requested.payload) &&
    canonicalFoundryConfigValue(existing.notes) ===
      canonicalFoundryConfigValue(requested.notes)
  );
}

function canonicalFoundryConfigValue(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalFoundryConfigValue).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(
        ([key, entry]) =>
          `${JSON.stringify(key)}:${canonicalFoundryConfigValue(entry)}`,
      )
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export async function createObjectTypeDraft(
  appRoot: string,
  request: FoundryConfigDraftCreateRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  options: { deterministicDraftId?: string } = {},
): Promise<{ draft: FoundryConfigDraftRecord }> {
  return createFoundryConfigDraft(
    appRoot,
    {
      ...request,
      kind: "ontology_object_type",
      payload: request.objectType ?? request.payload ?? request,
    },
    storage,
    persistence,
    context,
    options,
  );
}

export async function reviseObjectTypeDraft(
  appRoot: string,
  draftId: string,
  request: FoundryConfigDraftCreateRequest & FoundryConfigTransitionRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  filters: FoundryConfigAccessFilters = {},
): Promise<FoundryConfigDraftResponse> {
  const tenant = foundryConfigTenantFromContextOrFilters(context, filters);
  return withFoundryConfigMutationLock(
    storage,
    persistence,
    tenant,
    async () => {
      const previous = await getFoundryConfigDraft(
        appRoot,
        draftId,
        storage,
        persistence,
        {
          ...filters,
          ...foundryConfigContextTenant(context),
        },
      );
      if (previous.kind !== "ontology_object_type") {
        throw new FoundryConfigError("object type draft not found", 404);
      }
      assertTransitionPreconditions(
        previous,
        request,
        "object type draft revision",
      );
      assertDraftStatus(
        previous,
        ["draft", "validated", "in_review"],
        "object type draft revision",
      );
      const payload = request.objectType ?? request.payload;
      if (!isRecord(payload))
        throw new FoundryConfigError(
          "object type draft revision requires objectType",
          400,
        );
      if (stringValue(payload.id) !== stringValue(previous.payload.id)) {
        throw new FoundryConfigError(
          "object type draft revision cannot change the object type id",
          409,
        );
      }
      const authoring = await foundryConfigAuthoringContext(context, { ...previous, ...tenant });
      const actor = requiredFoundryConfigActor(
        stringValue(request.actor),
        "object type draft revision",
      );
      const updatedAt = nowIso();
      const candidate: FoundryConfigDraftRecord = {
        ...previous,
        title: stringValue(request.title) || previous.title,
        status: "draft",
        revision: nextDraftRevision(previous),
        updatedAt,
        payload,
        notes: request.notes ? stringArray(request.notes) : previous.notes,
        validation: undefined,
        review: undefined,
        ontologyWorkingState: previous.ontologyWorkingState
          ? {
              ...previous.ontologyWorkingState,
              conflicts: undefined,
              breakingChanges: undefined,
              checkedAgainstVersion: undefined,
            }
          : createOntologyWorkingStateMetadata(
              "ontology_object_type",
              payload,
              authoring.ontology?.(),
              authoring.actions?.(),
            ),
      };
      const workspaceDrafts = await pendingOntologyPromotionDrafts(
        candidate,
        storage,
        persistence,
        authoring,
      );
      const gated = applyOntologyWorkingStateValidationGate(
        candidate,
        validateDraft(
          candidate.kind,
          candidate.payload,
          authoring,
          candidate.draftId,
          workspaceDrafts,
        ),
        authoring.ontology?.(),
        authoring.actions?.(),
      );
      const updated = { ...gated.draft, validation: gated.validation };
      await writeFoundryConfigBatch(
        [
          foundryConfigDraftRecordOperation(
            updated,
            storage,
            {
              updatedAt: previous.updatedAt,
              status: previous.status,
            },
            tenant,
          ),
          foundryConfigAuditEventOperation(
            {
              event: "draft.revised",
              draftId: previous.draftId,
              kind: previous.kind,
              status: updated.status,
              actor,
              revision: updated.revision,
            },
            storage,
            tenant,
          ),
        ],
        persistence,
      );
      return { draft: updated };
    },
  );
}
