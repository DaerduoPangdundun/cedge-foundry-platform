import { foundryConfigAuthoringContext, foundryConfigContextTenant, foundryConfigTenantFromContextOrFilters, foundryConfigTenantFromScope } from "../access/foundry_config_tenant.js";
import type { OntologyWorkingStateHistoryResponse, OntologyWorkingStateResponse, OntologyWorkingStatesResponse } from "#shared/ontology";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { isOntologyDraftKind, isOntologyWorkingStateDraftKind, nowIso, stringValue } from "../drafts/foundry_config_draft_model.js";
import { FoundryConfigError, type FoundryConfigDraftKind, type FoundryConfigDraftRecord, type FoundryConfigDraftStatus, type FoundryConfigValidationContext, type FoundryConfigWorkspaceResponse } from "../contracts/foundry_config_types.js";
import type { PlatformOntologyWorkspaceDraft } from "../../../ontology/promotion/platform_ontology_promotion_contract.js";
import { foundryConfigWorkspaceRoot, getFoundryConfigWorkspaceLatestPublished } from "../workspace/foundry_config_workspace.js";
import { getFoundryConfigDraftRecord, listFoundryConfigDraftRecords, listPublishedFoundryConfigDrafts } from "../drafts/foundry_config_draft_store.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { FoundryConfigPublishedDraftListOptions } from "../persistence/foundry_config_persistence.js";
import { projectContextMatches } from "../../projects/access/project_context_filtering.js";
import { type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { ontologyWorkingStateResponse, ontologyWorkingStatesResponse } from "../../../ontology/working-state/ontology_working_state_model.js";
import type { FoundryConfigAccessFilters } from "../contracts/foundry_config_access.js";
import { configPersistenceNamespace } from "../persistence/foundry_config_mutation.js";
import { ONTOLOGY_MAIN_BRANCH_ID } from "../../../ontology/branching/ontology_branch_model.js";
import { readFoundryConfigPendingOntologyDrafts } from "./foundry_config_pending_ontology_drafts.js";

export async function pendingOntologyPromotionDrafts(
  scope: Pick<FoundryConfigDraftRecord, "projectId" | "branchId" | "draftId">,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  context: FoundryConfigValidationContext,
  additionalDrafts: readonly FoundryConfigDraftRecord[] = [],
): Promise<PlatformOntologyWorkspaceDraft[]> {
  const { projectId, draftId } = scope;
  if (!projectId) return [];
  const { drafts, branchIds } = await readFoundryConfigPendingOntologyDrafts({
    ...foundryConfigContextTenant(context), projectId, branchId: scope.branchId || ONTOLOGY_MAIN_BRANCH_ID
  }, storage, persistence);
  const staged = additionalDrafts.filter(candidate => candidate.projectId === projectId
    && branchIds?.includes(candidate.branchId || ONTOLOGY_MAIN_BRANCH_ID)
    && isOntologyDraftKind(candidate.kind)
    && candidate.status !== "published" && candidate.status !== "rejected");
  return [...drafts, ...staged]
    .filter(
      (candidate) => candidate.draftId !== draftId,
    )
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.draftId.localeCompare(right.draftId))
    .map(({ draftId, kind, payload, validation }) => {
      // Re-evaluate ontology issues against today's branch. Persisted errors from other gates still block this draft.
      const promotionErrors = new Set(validation?.promotion?.issues
        .filter((item) => item.severity === "error")
        .map((item) => item.message));
      const hasNonPromotionErrors = validation?.errors.some((message) => !promotionErrors.has(message));
      return { draftId, kind, payload, hasNonPromotionErrors };
    });
}

function assertFoundryConfigDraftScope(
  draft: FoundryConfigDraftRecord,
  filters: FoundryConfigAccessFilters = {},
): FoundryConfigDraftRecord {
  if (!projectContextMatches(draft, filters)) {
    throw new FoundryConfigError("foundry config draft not found", 404);
  }
  return draft;
}

export async function getFoundryConfigDraft(
  appRoot: string,
  draftId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: FoundryConfigAccessFilters = {},
): Promise<FoundryConfigDraftRecord> {
  return assertFoundryConfigDraftScope(
    await getFoundryConfigDraftRecord(
      appRoot,
      draftId,
      storage,
      persistence,
      foundryConfigTenantFromScope(filters),
    ),
    filters,
  );
}

export async function listFoundryConfigDrafts(
  appRoot: string,
  options: {
    limit?: number;
    cursor?: string;
    status?: FoundryConfigDraftStatus;
    kind?: FoundryConfigDraftKind;
    projectId?: string;
    branchId?: string;
    resourceId?: string;
    resourceType?: string;
  } & PlatformTenantScope = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
): Promise<FoundryConfigDraftRecord[]> {
  return listFoundryConfigDraftRecords(appRoot, options, storage, persistence);
}

export async function listPublishedFoundryConfigDraftRecords(
  appRoot: string,
  options: FoundryConfigPublishedDraftListOptions = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
): Promise<FoundryConfigDraftRecord[]> {
  return listPublishedFoundryConfigDrafts(
    appRoot,
    options,
    storage,
    persistence,
  );
}

export async function listOntologyWorkingStates(
  appRoot: string,
  options: {
    limit?: number;
    projectId?: string;
    branchId?: string;
    resourceId?: string;
    resourceType?: string;
  } & PlatformTenantScope = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
): Promise<OntologyWorkingStatesResponse> {
  const drafts = await listFoundryConfigDraftRecords(
    appRoot,
    {
      ...options,
      limit: options.limit ?? 500,
      ...foundryConfigTenantFromContextOrFilters(context, options),
    },
    storage,
    persistence,
  );
  const authoring = await foundryConfigAuthoringContext(context, options);
  return ontologyWorkingStatesResponse(
    drafts,
    authoring.ontology?.(),
    authoring.actions?.(),
    authoring.tenant?.spaceId,
  );
}

export async function getOntologyWorkingState(
  appRoot: string,
  workingStateId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  filters: FoundryConfigAccessFilters = {},
): Promise<OntologyWorkingStateResponse> {
  const draft = await getFoundryConfigDraft(
    appRoot,
    workingStateId,
    storage,
    persistence,
    {
      ...filters,
      ...foundryConfigContextTenant(context),
    },
  );
  if (!isOntologyWorkingStateDraftKind(draft.kind)) {
    throw new FoundryConfigError("ontology working state not found", 404);
  }
  const authoring = await foundryConfigAuthoringContext(context, { ...draft, ...foundryConfigTenantFromScope(filters) });
  return ontologyWorkingStateResponse(
    draft,
    authoring.ontology?.(),
    authoring.actions?.(),
    authoring.tenant?.spaceId,
  );
}

export async function getOntologyWorkingStateHistory(
  appRoot: string,
  workingStateId: string,
  options: { limit?: number } & PlatformTenantScope = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  filters: FoundryConfigAccessFilters = {},
): Promise<OntologyWorkingStateHistoryResponse> {
  const tenant = foundryConfigTenantFromContextOrFilters(context, {
    ...filters,
    ...options,
  });
  const draft = await getFoundryConfigDraft(
    appRoot,
    workingStateId,
    storage,
    persistence,
    {
      ...filters,
      ...foundryConfigContextTenant(context),
    },
  );
  if (!isOntologyWorkingStateDraftKind(draft.kind))
    throw new FoundryConfigError("ontology working state not found", 404);
  const listAuditEvents = persistence?.foundryConfig?.listAuditEvents;
  if (!listAuditEvents)
    throw new FoundryConfigError(
      "immutable ontology working state history is unavailable",
      503,
    );
  const events = await listAuditEvents.call(
    persistence.foundryConfig,
    configPersistenceNamespace(storage),
    {
      draftId: workingStateId,
      limit: Math.max(1, Math.min(options.limit ?? 200, 500)),
      ...tenant,
    },
  );
  return {
    ok: true,
    kind: "ontology_working_state_history",
    generatedAt: nowIso(),
    workingStateId,
    events: events.map((event) => {
      const actor =
        stringValue(event.payload.actor) ||
        stringValue(event.payload.createdBy) ||
        stringValue(event.payload.publishedBy);
      return {
        eventId: event.eventId,
        eventType: event.eventType,
        workingStateId,
        ...(actor ? { actor } : {}),
        createdAt: event.createdAt,
        payload: event.payload,
      };
    }),
  };
}

export async function getFoundryConfigWorkspace(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  options: {
    projectId?: string;
    branchId?: string;
    resourceId?: string;
    resourceType?: string;
  } & PlatformTenantScope = {},
): Promise<FoundryConfigWorkspaceResponse> {
  const tenant = foundryConfigTenantFromScope(options);
  const drafts = await listFoundryConfigDrafts(
    appRoot,
    {
      limit: 500,
      projectId: options.projectId,
      branchId: options.branchId,
      resourceId: options.resourceId,
      resourceType: options.resourceType,
      ...tenant,
    },
    storage,
    persistence,
  );
  const latestPublished = await getFoundryConfigWorkspaceLatestPublished(appRoot, storage, persistence, tenant);
  const summary: Record<FoundryConfigDraftStatus | "total", number> = {
    total: drafts.length,
    draft: 0,
    validated: 0,
    in_review: 0,
    published: 0,
    rejected: 0,
  };
  for (const draft of drafts) {
    summary[draft.status] += 1;
  }
  return {
    ok: true,
    kind: "foundry_config_workspace",
    generatedAt: nowIso(),
    root: foundryConfigWorkspaceRoot(appRoot, storage),
    summary,
    latestPublished,
    drafts,
    capabilities: [
      "draft object type changes",
      "draft object type deletions",
      "validate draft payloads",
      "validate ontology promotion candidates against the active registry",
      "request review",
      "publish versioned config snapshots",
      "load published ontology overlays into the active runtime registry",
      "export, preview, and import reviewed ontology overlay bundles",
      "attach digest and optional HMAC signature metadata to ontology overlay promotion artifacts",
      "persist signed ontology overlay promotion approvals before guarded import",
      "append audit log",
    ],
    nextActions: [
      "Continue expanding dedicated draft editors for ontology links, interfaces, groups, and shared properties.",
      "Expose persisted ontology overlay approval history in the Foundry web control plane.",
      "Expose promotion approval policy state and history in the Governance UI.",
    ],
  };
}
