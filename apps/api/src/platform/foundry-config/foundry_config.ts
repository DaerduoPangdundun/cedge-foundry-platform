import { randomUUID } from "node:crypto";
import {
  foundryConfigContextTenant,
  foundryConfigTenantFromContextOrFilters,
  foundryConfigTenantFromScope,
} from "./foundry_config_tenant.js";
import type {
  OntologyOverlayRefreshResult,
  OntologyWorkingStateHistoryResponse,
  OntologyWorkingStateConflictResolutionRequest,
  OntologySchemaMigrationPlanRequest,
  OntologyWorkingStateResourceReviewRequest,
  OntologyWorkingStateResponse,
  OntologyWorkingStatesResponse,
} from "#shared/ontology";
import { platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild } from "#shared/platform-dataset-kernel";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation,
} from "../../core/persistence/platform_persistence_service.js";
import {
  platformDatasetKernelProjectionResultWithActiveView,
  type PlatformDatasetKernelProjectionPublishResult,
} from "../../core/persistence/platform_dataset_kernel_projection_writer.js";
import { commitPlatformDatasetKernelProjectionWriteBatch } from "../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import {
  assertDraftStatus,
  assertTransitionPreconditions,
  isRecord,
  isOntologyDraftKind,
  isOntologyWorkingStateDraftKind,
  isoString,
  nextDraftRevision,
  normalizeCreateRequest,
  nowIso,
  objectTypeDeletionImpact, affectedOntologyLinkTypeIds,
  objectTypeLabelFromOntology,
  deletionPolicyFromImpact,
  requiredFoundryConfigActor,
  stringArray,
  stringValue,
  uniqueStrings,
  validateDraft,
} from "./foundry_config_draft_model.js";
import {
  FoundryConfigError,
  type FoundryConfigDraftCreateRequest,
  type FoundryConfigDraftKind,
  type FoundryConfigDraftRecord,
  type FoundryConfigDraftResponse,
  type FoundryConfigDraftStatus,
  type FoundryConfigOntologyOverlayApprovalResponse,
  type FoundryConfigOntologyOverlayBundle,
  type FoundryConfigOntologyOverlayImportRequest,
  type FoundryConfigOntologyOverlayImportResult,
  type FoundryConfigOntologyProjectionRebuildResult,
  type FoundryConfigObjectTypeDeletePreflightResponse,
  type FoundryConfigObjectTypesDeleteRequest,
  type FoundryConfigObjectTypesDeletePreflightResponse,
  type FoundryConfigOntologyResourcesDeletePreflightResponse,
  type FoundryConfigOntologyResourcesDeleteRequest,
  type FoundryConfigTransitionRequest,
  type FoundryConfigValidation,
  type FoundryConfigValidationContext,
  type FoundryConfigWorkspaceResponse,
} from "./foundry_config_types.js";
import {
  createOntologyOverlayPromotionMetadata,
  evaluateOntologyOverlayBundleArtifact,
} from "./foundry_config_overlay_artifacts.js";
import type { PlatformOntologyPromotionDraft } from "../../ontology/promotion/platform_ontology_promotion_validation.js";
import {
  normalizeOntologyOverlayBundle,
  planOntologyOverlayImports,
  previewFoundryConfigOntologyOverlayImport,
  validateOntologyOverlayImportBundle,
} from "./foundry_config_overlay_imports.js";
import { prepareFoundryConfigOntologyOverlayApproval } from "./foundry_config_overlay_approval_responses.js";
import {
  foundryConfigObjectSecurityReferenceIssues,
  foundryConfigObjectSecurityReferences,
  hasFoundryConfigObjectSecurityReferences,
} from "./foundry_config_object_security_references.js";
import {
  foundryConfigOntologyOverlayImportApprovalFailure,
  foundryConfigOntologyOverlayImportSkipped,
  foundryConfigOntologyOverlayImportSuccess,
  foundryConfigOntologyOverlayImportValidationFailure,
} from "./foundry_config_overlay_import_results.js";
import { writeFoundryConfigOntologyOverlayImportPlan } from "./foundry_config_overlay_import_writes.js";
import {
  appendFoundryConfigAuditEvent,
  foundryConfigAuditEventOperation,
} from "./foundry_config_audit.js";
import {
  foundryConfigOntologyOverlayApprovalOperation,
  listFoundryConfigOntologyOverlayApprovals,
  resolveFoundryConfigOntologyOverlayImportApproval,
} from "./foundry_config_overlay_approvals.js";
import {
  foundryConfigWorkspaceRoot,
  foundryConfigWorkspaceLatestPublishedOperation,
  getFoundryConfigWorkspaceLatestPublished,
} from "./foundry_config_workspace.js";
import {
  foundryConfigDraftRecordOperation,
  foundryConfigPublishedDraftRecordOperation,
  getFoundryConfigDraftRecord,
  listFoundryConfigDraftRecords,
  listPublishedFoundryConfigDrafts,
  listPublishedFoundryConfigOntologyDrafts,
} from "./foundry_config_draft_store.js";
import {
  foundryConfigOntologyDefinitionProjectionOperation,
  foundryConfigRequiredOntologyDefinitionProjectionOperation,
  foundryConfigOntologyDefinitionProjectionRebuildOperations,
} from "./foundry_config_ontology_projection.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { FoundryConfigPublishedDraftListOptions } from "./foundry_config_persistence.js";
import {
  projectContextMatches,
  type PlatformProjectContextFilters,
} from "../projects/project_context_filtering.js";
import type { PlatformProjectAccessOptions } from "../projects/platform_project_contract.js";
import {
  platformTenantScope,
  type PlatformTenantScope,
} from "../tenancy/platform_tenant_scope.js";
import {
  applyOntologyWorkingStateResourceReview,
  applyOntologySchemaMigrationPlan,
  applyOntologyWorkingStateValidationGate,
  createOntologyWorkingStateMetadata,
  evaluateOntologyWorkingStateConflicts,
  ontologyWorkingStateResponse,
  ontologyWorkingStateFromDraft,
  ontologyWorkingStatesResponse,
  reconcileOntologyWorkingStateDraft,
  rebasedOntologyWorkingStateMetadata,
  resolveOntologyWorkingStateDraftConflicts,
} from "../../ontology/working-state/ontology_working_state_model.js";
import {
  ontologyHealthPersistenceNamespace,
  ontologyHealthReplaceOperation,
  ontologyVersionActivationOperation,
} from "../../ontology/lifecycle/ontology_lifecycle_model.js";
import { ontologyObjectIndexRebuildOperation } from "../objects/platform_object_index_lifecycle.js";
import { platformOntologyGeneratedJoinTableOperations } from "../../ontology/promotion/platform_ontology_generated_join_tables.js";
import { assertOntologyBranch } from "../../ontology/branching/ontology_branch_model.js";
import { createPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { assertActionTypeTestRunPublicationEvidence } from "./foundry_config_action_test_run_gate.js";
import {
  hasMarketplaceProductDraft,
  marketplaceProductDraftPackageIssues,
} from "../../marketplace/packages/marketplace_product_blob_package.js";
import {
  assertMarketplaceProductPublicationActor,
  marketplaceProductPublicationPolicyFromDraft,
  marketplaceProductPublicationPolicyIssues,
  marketplaceProductStoreIdFromDraft,
} from "../../marketplace/products/marketplace_product_publication_policy.js";

export * from "./foundry_config_types.js";
export { listFoundryConfigOntologyOverlayApprovals } from "./foundry_config_overlay_approvals.js";
export { previewFoundryConfigOntologyOverlayImport } from "./foundry_config_overlay_imports.js";
export {
  FOUNDRY_CONFIG_ONTOLOGY_DEFINITION_PROJECTION_ID,
  FOUNDRY_CONFIG_TRANSACTION_AREA,
  FOUNDRY_CONFIG_TRANSACTION_STREAM,
  createFoundryConfigOntologyDefinitionProjectionWorker,
  foundryConfigOntologyDefinitionProjectionOperationFromTransaction,
  runFoundryConfigOntologyDefinitionProjectionBatch,
  type FoundryConfigOntologyDefinitionProjectionRunResult,
  type FoundryConfigOntologyDefinitionProjectionRunnerOptions,
  type FoundryConfigOntologyDefinitionProjectionState,
  type FoundryConfigTransactionPayload,
} from "./foundry_config_ontology_projection_runner.js";

type FoundryConfigAccessFilters = PlatformProjectContextFilters &
  PlatformProjectAccessOptions &
  PlatformTenantScope;

function configPersistenceNamespace(
  storage: PlatformStorageOptions = {},
): string {
  return persistenceNamespace(storage.namespace);
}

const foundryConfigMutationLocks = new Map<string, Promise<void>>();

async function withFoundryConfigMutationLock<T>(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  tenantScope: PlatformTenantScope,
  task: () => Promise<T>,
): Promise<T> {
  const tenant = platformTenantScope(tenantScope);
  const key = `foundry-config:${JSON.stringify([
    configPersistenceNamespace(storage),
    tenant.organizationId,
    tenant.spaceId,
  ])}`;
  const previous = foundryConfigMutationLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pending = previous.catch(() => undefined).then(() => current);
  foundryConfigMutationLocks.set(key, pending);

  await previous.catch(() => undefined);
  try {
    return persistence?.withAdvisoryLock
      ? await persistence.withAdvisoryLock(key, task)
      : await task();
  } finally {
    release();
    if (foundryConfigMutationLocks.get(key) === pending) {
      foundryConfigMutationLocks.delete(key);
    }
  }
}

async function writeFoundryConfigBatch(
  operations: PlatformPersistenceWriteOperation[],
  persistence?: PlatformPersistenceService,
): Promise<void> {
  if (!persistence) {
    throw new FoundryConfigError(
      "PostgreSQL persistence is required for Foundry Config storage",
      503,
    );
  }
  await persistence.writeBatch(operations);
}

function foundryConfigDraftValidatedAuditEvent(
  draftId: string,
  validation: FoundryConfigValidation,
  status: FoundryConfigDraftStatus,
): Record<string, unknown> {
  return {
    event: "draft.validated",
    draftId,
    ok: validation.ok,
    status,
    promotion: validation.promotion
      ? {
          ok: validation.promotion.ok,
          promoted: validation.promotion.promoted,
          errors: validation.promotion.summary.errors,
          warnings: validation.promotion.summary.warnings,
        }
      : undefined,
  };
}

function foundryConfigErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function logFoundryConfigPostCommitFailure(
  message: string,
  error: unknown,
): void {
  console.warn(
    `[foundry-config] ${message}: ${foundryConfigErrorMessage(error)}`,
  );
}

async function appendFoundryConfigPostCommitOutcomeEvent(
  appRoot: string,
  event: Record<string, unknown>,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  warnings: string[],
  warning: string,
): Promise<void> {
  try {
    await appendFoundryConfigAuditEvent(appRoot, event, storage, persistence);
  } catch (error) {
    warnings.push(warning);
    logFoundryConfigPostCommitFailure(warning, error);
  }
}

async function refreshFoundryConfigOntologyOverlaysAfterCommit({
  appRoot,
  auditFailureWarning,
  context,
  failureEvent,
  persistence,
  refreshFailureWarning,
  storage,
  successEvent,
}: {
  appRoot: string;
  auditFailureWarning: string;
  context: FoundryConfigValidationContext;
  failureEvent: Record<string, unknown>;
  persistence?: PlatformPersistenceService;
  refreshFailureWarning: string;
  storage: PlatformStorageOptions;
  successEvent: Record<string, unknown>;
}): Promise<{ refresh?: OntologyOverlayRefreshResult; warnings: string[] }> {
  const warnings: string[] = [];
  const refreshOverlays = context.ontologyOverlays?.refresh;
  if (!refreshOverlays) {
    await appendFoundryConfigPostCommitOutcomeEvent(
      appRoot,
      successEvent,
      storage,
      persistence,
      warnings,
      auditFailureWarning,
    );
    return { warnings };
  }

  try {
    const refresh = await refreshOverlays();
    await appendFoundryConfigPostCommitOutcomeEvent(
      appRoot,
      { ...successEvent, refresh },
      storage,
      persistence,
      warnings,
      auditFailureWarning,
    );
    return { refresh, warnings };
  } catch (error) {
    const message = foundryConfigErrorMessage(error);
    warnings.push(refreshFailureWarning);
    logFoundryConfigPostCommitFailure(refreshFailureWarning, error);
    await appendFoundryConfigPostCommitOutcomeEvent(
      appRoot,
      { ...failureEvent, error: message },
      storage,
      persistence,
      warnings,
      auditFailureWarning,
    );
    return { warnings };
  }
}

async function prepareFoundryConfigDraftValidation(
  appRoot: string,
  draftId: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  context: FoundryConfigValidationContext,
  filters: FoundryConfigAccessFilters = {},
  mode: "workspace" | "publish" = "workspace",
): Promise<{
  draft: FoundryConfigDraftRecord;
  previousDraft: FoundryConfigDraftRecord;
  validation: FoundryConfigValidation;
}> {
  const draft = await getFoundryConfigDraft(
    appRoot,
    draftId,
    storage,
    persistence,
    {
      ...filters,
      ...foundryConfigContextTenant(context),
    },
  );
  const workspaceDrafts =
    mode === "workspace" && isOntologyDraftKind(draft.kind)
      ? await pendingOntologyPromotionDrafts(
          appRoot,
          draft.projectId,
          draft.draftId,
          storage,
          persistence,
          context,
        )
      : [];
  const gated = applyOntologyWorkingStateValidationGate(
    draft,
    validateDraft(
      draft.kind,
      draft.payload,
      context,
      draft.draftId,
      workspaceDrafts,
    ),
    context.ontology?.(),
    context.actions?.(),
  );
  const tenant = foundryConfigTenantFromContextOrFilters(context, filters);
  const [marketplacePackageIssues, objectSecurityReferenceIssues] =
    await Promise.all([
      marketplaceProductDraftPackageIssues(
        draft.payload,
        createPlatformBlobStore(appRoot, storage),
        tenant,
      ),
      validateFoundryConfigObjectSecurityReferences(draft, context, tenant),
    ]);
  const externalIssues = [
    ...marketplacePackageIssues,
    ...marketplaceProductPublicationPolicyIssues(draft),
    ...objectSecurityReferenceIssues,
  ];
  if (mode === "publish" && hasMarketplaceProductDraft(draft.payload)) {
    if (!persistence?.marketplaceCatalog) {
      externalIssues.push(
        "Marketplace catalog projection persistence is required for Marketplace product publication.",
      );
    } else {
      try {
        await persistence.marketplaceCatalog.listCurrentEntriesPage(
          configPersistenceNamespace(storage),
          { ...tenant, limit: 1 },
        );
      } catch (error) {
        externalIssues.push(
          `Marketplace catalog projection infrastructure is unavailable: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
  const validation = externalIssues.length
    ? {
        ...gated.validation,
        ok: false,
        errors: [...new Set([...gated.validation.errors, ...externalIssues])],
      }
    : gated.validation;
  const nextStatus =
    validation.ok && draft.status === "draft" ? "validated" : draft.status;
  return {
    draft: {
      ...gated.draft,
      status: nextStatus,
      revision: nextDraftRevision(draft),
      validation,
      updatedAt: nowIso(),
    },
    previousDraft: draft,
    validation,
  };
}

async function validateFoundryConfigObjectSecurityReferences(
  draft: FoundryConfigDraftRecord,
  context: FoundryConfigValidationContext,
  tenant: PlatformTenantScope,
): Promise<string[]> {
  const references = foundryConfigObjectSecurityReferences(draft);
  if (!hasFoundryConfigObjectSecurityReferences(references)) return [];
  if (!context.validateObjectSecurityReferences) {
    throw new FoundryConfigError(
      "object security reference validation is unavailable",
      503,
    );
  }
  try {
    const validation = await context.validateObjectSecurityReferences(
      references,
      tenant,
    );
    const issues = foundryConfigObjectSecurityReferenceIssues(validation);
    return issues.length
      ? [`object security policy references are invalid (${issues.join("; ")})`]
      : [];
  } catch (error) {
    const message = foundryConfigErrorMessage(error);
    const status =
      typeof (error as { status?: unknown })?.status === "number"
        ? (error as { status: number }).status
        : 503;
    if (status >= 500) {
      throw new FoundryConfigError(
        `object security reference validation is unavailable: ${message}`,
        503,
      );
    }
    return [`object security policy references are invalid (${message})`];
  }
}

async function pendingOntologyPromotionDrafts(
  appRoot: string,
  projectId: string | undefined,
  excludeDraftId: string | undefined,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  context: FoundryConfigValidationContext,
): Promise<PlatformOntologyPromotionDraft[]> {
  if (!projectId) return [];
  const drafts = await listFoundryConfigDraftRecords(
    appRoot,
    {
      limit: 500,
      projectId,
      ...foundryConfigContextTenant(context),
    },
    storage,
    persistence,
  );
  return drafts
    .filter(
      (candidate) =>
        candidate.draftId !== excludeDraftId &&
        isOntologyDraftKind(candidate.kind) &&
        candidate.status !== "published" &&
        candidate.status !== "rejected",
    )
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
    .map((candidate) => ({
      draftId: candidate.draftId,
      kind: candidate.kind,
      payload: candidate.payload,
    }));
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
  return ontologyWorkingStatesResponse(
    drafts,
    context.ontology?.(),
    context.actions?.(),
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
  return ontologyWorkingStateResponse(
    draft,
    context.ontology?.(),
    context.actions?.(),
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

export async function rebaseOntologyWorkingState(
  appRoot: string,
  workingStateId: string,
  request: FoundryConfigTransitionRequest = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  filters: FoundryConfigAccessFilters = {},
): Promise<OntologyWorkingStateResponse> {
  const tenant = foundryConfigTenantFromContextOrFilters(context, filters);
  return withFoundryConfigMutationLock(
    storage,
    persistence,
    tenant,
    async () => {
      const registry = context.ontology?.();
      const actions = context.actions?.();
      if (!registry)
        throw new FoundryConfigError(
          "active ontology is unavailable; working state cannot be rebased",
          503,
        );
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
      assertTransitionPreconditions(draft, request, "rebase");
      assertDraftStatus(draft, ["draft", "validated", "in_review"], "rebase");
      if (!draft.ontologyWorkingState) {
        throw new FoundryConfigError(
          "working state has no authoritative base metadata and must be recreated",
          409,
        );
      }
      const conflicts = evaluateOntologyWorkingStateConflicts(
        draft.ontologyWorkingState,
        registry,
        actions,
      );
      const unsafeConflicts = conflicts.filter(
        (conflict) => conflict.code !== "base_version_stale",
      );
      if (unsafeConflicts.length) {
        throw new FoundryConfigError(
          "working state conflicts with changed ontology resources and cannot be automatically rebased",
          409,
          {
            conflicts: unsafeConflicts,
          },
        );
      }
      if (!conflicts.length)
        return ontologyWorkingStateResponse(draft, registry, actions);

      const now = nowIso();
      const actor = requiredFoundryConfigActor(
        stringValue(request.actor),
        "ontology working state rebase",
      );
      const {
        validation: _validation,
        review: _review,
        ...draftWithoutValidationAndReview
      } = draft;
      const updated: FoundryConfigDraftRecord = {
        ...draftWithoutValidationAndReview,
        status: "draft",
        revision: nextDraftRevision(draft),
        updatedAt: now,
        ontologyWorkingState: rebasedOntologyWorkingStateMetadata(
          draft.ontologyWorkingState,
          registry,
          actions,
          actor,
          now,
        ),
      };
      await writeFoundryConfigBatch(
        [
          foundryConfigDraftRecordOperation(
            updated,
            storage,
            {
              updatedAt: draft.updatedAt,
              status: draft.status,
            },
            tenant,
          ),
          foundryConfigAuditEventOperation(
            {
              event: "ontology_working_state.rebased",
              draftId: draft.draftId,
              actor,
              previousBaseVersion: draft.ontologyWorkingState.baseVersion,
              baseVersion: updated.ontologyWorkingState?.baseVersion,
              revision: updated.revision,
            },
            storage,
            tenant,
          ),
        ],
        persistence,
      );
      return ontologyWorkingStateResponse(updated, registry, actions);
    },
  );
}

export async function resolveOntologyWorkingStateConflicts(
  appRoot: string,
  workingStateId: string,
  request: OntologyWorkingStateConflictResolutionRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  filters: FoundryConfigAccessFilters = {},
): Promise<OntologyWorkingStateResponse> {
  const tenant = foundryConfigTenantFromContextOrFilters(context, filters);
  return withFoundryConfigMutationLock(
    storage,
    persistence,
    tenant,
    async () => {
      const registry = context.ontology?.();
      const actions = context.actions?.();
      if (!registry)
        throw new FoundryConfigError(
          "active ontology is unavailable; conflicts cannot be resolved",
          503,
        );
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
      assertTransitionPreconditions(draft, request, "conflict resolution");
      assertDraftStatus(
        draft,
        ["draft", "validated", "in_review"],
        "conflict resolution",
      );
      const actor = requiredFoundryConfigActor(
        stringValue(request.actor),
        "ontology conflict resolution",
      );
      const now = nowIso();
      let resolved: FoundryConfigDraftRecord;
      try {
        resolved = resolveOntologyWorkingStateDraftConflicts(
          draft,
          registry,
          actions,
          request.resolutions,
          actor,
          now,
        );
      } catch (error) {
        throw new FoundryConfigError(foundryConfigErrorMessage(error), 409);
      }
      const {
        validation: _validation,
        review: _review,
        ...resolvedWithoutValidationAndReview
      } = resolved;
      const updated: FoundryConfigDraftRecord = {
        ...resolvedWithoutValidationAndReview,
        status: "draft",
        revision: nextDraftRevision(draft),
        updatedAt: now,
      };
      await writeFoundryConfigBatch(
        [
          foundryConfigDraftRecordOperation(
            updated,
            storage,
            {
              updatedAt: draft.updatedAt,
              status: draft.status,
            },
            tenant,
          ),
          foundryConfigAuditEventOperation(
            {
              event: "ontology_working_state.conflicts_resolved",
              draftId: draft.draftId,
              actor,
              previousBaseVersion: draft.ontologyWorkingState?.baseVersion,
              baseVersion: updated.ontologyWorkingState?.baseVersion,
              resolutions:
                updated.ontologyWorkingState?.lastConflictResolutions ?? [],
              revision: updated.revision,
            },
            storage,
            tenant,
          ),
        ],
        persistence,
      );
      return ontologyWorkingStateResponse(updated, registry, actions);
    },
  );
}

export async function saveOntologySchemaMigrationPlan(
  appRoot: string,
  workingStateId: string,
  request: OntologySchemaMigrationPlanRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  filters: FoundryConfigAccessFilters = {},
): Promise<OntologyWorkingStateResponse> {
  const tenant = foundryConfigTenantFromContextOrFilters(context, filters);
  return withFoundryConfigMutationLock(
    storage,
    persistence,
    tenant,
    async () => {
      const registry = context.ontology?.();
      const actions = context.actions?.();
      if (!registry)
        throw new FoundryConfigError(
          "active ontology is unavailable; schema migrations cannot be planned",
          503,
        );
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
      assertTransitionPreconditions(draft, request, "schema migration plan");
      assertDraftStatus(
        draft,
        ["draft", "validated", "in_review"],
        "schema migration plan",
      );
      const actor = requiredFoundryConfigActor(
        stringValue(request.actor),
        "ontology schema migration plan",
      );
      const now = nowIso();
      let planned: FoundryConfigDraftRecord;
      try {
        planned = applyOntologySchemaMigrationPlan(
          reconcileOntologyWorkingStateDraft(draft, registry, actions),
          request.instructions,
          actor,
          now,
        );
      } catch (error) {
        throw new FoundryConfigError(foundryConfigErrorMessage(error), 409);
      }
      const {
        validation: _validation,
        review: _review,
        ...plannedWithoutValidationAndReview
      } = planned;
      const updated: FoundryConfigDraftRecord = {
        ...plannedWithoutValidationAndReview,
        status: "draft",
        revision: nextDraftRevision(draft),
        updatedAt: now,
      };
      await writeFoundryConfigBatch(
        [
          foundryConfigDraftRecordOperation(
            updated,
            storage,
            {
              updatedAt: draft.updatedAt,
              status: draft.status,
            },
            tenant,
          ),
          foundryConfigAuditEventOperation(
            {
              event: "ontology_working_state.schema_migration_plan_saved",
              draftId: draft.draftId,
              actor,
              breakingChanges:
                updated.ontologyWorkingState?.breakingChanges ?? [],
              schemaMigrationPlan:
                updated.ontologyWorkingState?.schemaMigrationPlan,
              invalidatedReview:
                draft.status === "in_review" || Boolean(draft.review),
              revision: updated.revision,
            },
            storage,
            tenant,
          ),
        ],
        persistence,
      );
      return ontologyWorkingStateResponse(updated, registry, actions);
    },
  );
}

export async function reviewOntologyWorkingStateResource(
  appRoot: string,
  workingStateId: string,
  request: OntologyWorkingStateResourceReviewRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  filters: FoundryConfigAccessFilters = {},
): Promise<OntologyWorkingStateResponse> {
  const tenant = foundryConfigTenantFromContextOrFilters(context, filters);
  return withFoundryConfigMutationLock(
    storage,
    persistence,
    tenant,
    async () => {
      const registry = context.ontology?.();
      const actions = context.actions?.();
      if (!registry)
        throw new FoundryConfigError(
          "active ontology is unavailable; working state cannot be reviewed",
          503,
        );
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
      assertTransitionPreconditions(draft, request, "resource review");
      assertDraftStatus(draft, ["in_review"], "resource review");
      const actor = requiredFoundryConfigActor(
        stringValue(request.actor),
        "ontology resource review",
      );
      const administrativeOverrideReason = stringValue(
        request.administrativeOverrideReason,
      );
      const now = nowIso();
      let reviewed: FoundryConfigDraftRecord;
      try {
        reviewed = applyOntologyWorkingStateResourceReview(
          draft,
          request.resource,
          {
            reviewer: actor,
            decision: request.decision,
            decidedAt: now,
            ...(stringValue(request.comment)
              ? { comment: stringValue(request.comment) }
              : {}),
            ...(administrativeOverrideReason
              ? { administrativeOverrideReason }
              : {}),
          },
          { allowAuthorReview: Boolean(administrativeOverrideReason) },
        );
      } catch (error) {
        throw new FoundryConfigError(foundryConfigErrorMessage(error), 409);
      }
      const updated: FoundryConfigDraftRecord = {
        ...reviewed,
        revision: nextDraftRevision(draft),
        updatedAt: now,
      };
      const policy = updated.ontologyWorkingState?.protectionPolicies?.find(
        (candidate) =>
          candidate.resource.kind === request.resource.kind &&
          candidate.resource.id === request.resource.id &&
          (!request.resource.projectId ||
            candidate.resource.projectId === request.resource.projectId),
      );
      await writeFoundryConfigBatch(
        [
          foundryConfigDraftRecordOperation(
            updated,
            storage,
            {
              updatedAt: draft.updatedAt,
              status: draft.status,
            },
            tenant,
          ),
          foundryConfigAuditEventOperation(
            {
              event: `ontology_working_state.resource_${request.decision}`,
              draftId: draft.draftId,
              actor,
              resource: policy?.resource ?? request.resource,
              policyId: policy?.policyId,
              decision: request.decision,
              comment: stringValue(request.comment) || undefined,
              administrativeOverride: Boolean(administrativeOverrideReason),
              administrativeOverrideReason:
                administrativeOverrideReason || undefined,
              revision: updated.revision,
            },
            storage,
            tenant,
          ),
        ],
        persistence,
      );
      return ontologyWorkingStateResponse(updated, registry, actions);
    },
  );
}

export interface FoundryConfigDraftCreatePlan {
  draft: FoundryConfigDraftRecord;
  operations: PlatformPersistenceWriteOperation[];
  reused: boolean;
}

export async function planFoundryConfigDraftCreation(
  appRoot: string,
  request: FoundryConfigDraftCreateRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  options: {
    deterministicDraftId?: string;
    additionalPendingDrafts?: readonly FoundryConfigDraftRecord[];
  } = {},
): Promise<FoundryConfigDraftCreatePlan> {
  const kind = request.kind ?? "workspace";
  const normalized = normalizeCreateRequest(kind, request);
  const createdAt = nowIso();
  const tenant = foundryConfigContextTenant(context);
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
    await assertOntologyBranch({
      persistence,
      namespace: configPersistenceNamespace(storage),
      tenant,
      projectId: normalized.projectId,
      branchId: normalized.branchId,
      currentVersion:
        context.ontology?.()?.version ?? "ontology-version-unavailable",
    });
  }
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
    ...(isOntologyWorkingStateDraftKind(normalized.kind)
      ? {
          ontologyWorkingState: createOntologyWorkingStateMetadata(
            normalized.kind,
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
  const persistedWorkspaceDrafts = isOntologyDraftKind(normalized.kind)
    ? await pendingOntologyPromotionDrafts(
        appRoot,
        normalized.projectId,
        undefined,
        storage,
        persistence,
        context,
      )
    : [];
  const additionalWorkspaceDrafts = (options.additionalPendingDrafts ?? [])
    .filter(
      (candidate) =>
        candidate.draftId !== baseDraft.draftId &&
        candidate.projectId === normalized.projectId &&
        isOntologyDraftKind(candidate.kind) &&
        candidate.status !== "published" &&
        candidate.status !== "rejected",
    )
    .map((candidate) => ({
      draftId: candidate.draftId,
      kind: candidate.kind,
      payload: candidate.payload,
    }));
  const workspaceDrafts = [
    ...persistedWorkspaceDrafts,
    ...additionalWorkspaceDrafts,
  ];
  const gated = applyOntologyWorkingStateValidationGate(
    baseDraft,
    validateDraft(
      normalized.kind,
      normalized.payload,
      context,
      undefined,
      workspaceDrafts,
    ),
    context.ontology?.(),
    context.actions?.(),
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
  const plan = await planFoundryConfigDraftCreation(
    appRoot,
    request,
    storage,
    persistence,
    context,
    options,
  );
  if (plan.operations.length) {
    await writeFoundryConfigBatch(plan.operations, persistence);
  }
  return { draft: plan.draft };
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
  const drafts: FoundryConfigDraftRecord[] = [];
  const operations: PlatformPersistenceWriteOperation[] = [];
  for (const request of requests) {
    const plan = await planFoundryConfigDraftCreation(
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
              context.ontology?.(),
              context.actions?.(),
            ),
      };
      const workspaceDrafts = await pendingOntologyPromotionDrafts(
        appRoot,
        candidate.projectId,
        candidate.draftId,
        storage,
        persistence,
        context,
      );
      const gated = applyOntologyWorkingStateValidationGate(
        candidate,
        validateDraft(
          candidate.kind,
          candidate.payload,
          context,
          candidate.draftId,
          workspaceDrafts,
        ),
        context.ontology?.(),
        context.actions?.(),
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

export async function createObjectTypeDeleteDraft(
  appRoot: string,
  objectTypeId: string,
  request: FoundryConfigDraftCreateRequest = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
): Promise<{ draft: FoundryConfigDraftRecord }> {
  const id = stringValue(objectTypeId);
  if (!id || !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(id)) {
    throw new FoundryConfigError(
      "object type id must start with a letter and contain only letters, numbers, dot, underscore, or dash",
      400,
    );
  }
  const activeOntology = context.ontology?.();
  const activeObjectType = activeOntology?.objectTypes?.find(
    (item) => item.id === id,
  );
  const title = objectTypeLabelFromOntology(activeObjectType, id);
  const deletedAt = nowIso();
  const createdBy = requiredFoundryConfigActor(
    request.createdBy,
    "object type delete draft creation",
  );
  const authoritativeObjectCount = await objectTypeDeletionObjectCount(
    id,
    request,
    context,
  );
  const deletionImpact = objectTypeDeletionImpact(
    id,
    activeOntology,
    request.deletionImpact ?? request.impact,
    context,
    authoritativeObjectCount,
  );
  const payload: Record<string, unknown> = {
    kind: "ontology",
    title: stringValue(request.title) || `Delete ${title}`,
    createdBy,
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    ...(request.resourceName ? { resourceName: request.resourceName } : {}),
    notes: stringArray(request.notes),
    payload: {
      operation: "delete",
      ...(request.projectId ? { projectId: request.projectId } : {}),
      ...(request.resourceId ? { resourceId: request.resourceId } : {}),
      ...(request.resourceType ? { resourceType: request.resourceType } : {}),
      ...(request.resourceName ? { resourceName: request.resourceName } : {}),
      ...(request.projectId
        ? {
            projectBinding: {
              projectId: request.projectId,
              ...(request.resourceId ? { resourceId: request.resourceId } : {}),
              ...(request.resourceType
                ? { resourceType: request.resourceType }
                : {}),
              ...(request.resourceName
                ? { resourceName: request.resourceName }
                : {}),
            },
          }
        : {}),
      deletedObjectTypes: [id],
      deletionImpact,
      objectTypes: [
        {
          id,
          operation: "delete",
          deleted: true,
          deletedAt,
          deletedBy: createdBy,
          label: activeObjectType?.label ?? title,
          ...(activeObjectType?.description
            ? { description: activeObjectType.description }
            : {}),
        },
      ],
    },
  };
  const validation = validateDraft(
    "ontology",
    payload.payload as Record<string, unknown>,
    context,
  );
  if (!validation.ok) {
    throw new FoundryConfigError("object type deletion preflight failed", 409, {
      objectTypeId: id,
      errors: validation.errors,
      warnings: validation.warnings,
    });
  }
  return createFoundryConfigDraft(
    appRoot,
    payload as FoundryConfigDraftCreateRequest,
    storage,
    persistence,
    context,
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

export async function previewObjectTypeDeleteDraft(
  objectTypeId: string,
  request: FoundryConfigDraftCreateRequest = {},
  context: FoundryConfigValidationContext = {},
): Promise<FoundryConfigObjectTypeDeletePreflightResponse> {
  const id = stringValue(objectTypeId);
  if (!id || !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(id)) {
    throw new FoundryConfigError(
      "object type id must start with a letter and contain only letters, numbers, dot, underscore, or dash",
      400,
    );
  }
  const activeOntology = context.ontology?.();
  const activeObjectType = activeOntology?.objectTypes?.find(
    (item) => item.id === id,
  );
  const authoritativeObjectCount = await objectTypeDeletionObjectCount(
    id,
    request,
    context,
  );
  const deletionImpact = objectTypeDeletionImpact(
    id,
    activeOntology,
    request.deletionImpact ?? request.impact,
    context,
    authoritativeObjectCount,
  );
  const payload = {
    operation: "delete",
    deletedObjectTypes: [id],
    deletionImpact,
    objectTypes: [
      {
        id,
        operation: "delete",
        deleted: true,
        label:
          activeObjectType?.label ??
          objectTypeLabelFromOntology(activeObjectType, id),
      },
    ],
  };
  const validation = validateDraft("ontology", payload, context);
  return {
    ok: true,
    kind: "foundry_config_object_type_delete_preflight",
    generatedAt: nowIso(),
    objectTypeId: id,
    objectTypeLabel: objectTypeLabelFromOntology(activeObjectType, id),
    canCreateDraft: validation.ok,
    deletionImpact,
    validation,
  };
}

export async function previewObjectTypesDeleteDraft(
  request: FoundryConfigObjectTypesDeleteRequest,
  context: FoundryConfigValidationContext = {},
): Promise<FoundryConfigObjectTypesDeletePreflightResponse> {
  const objectTypeIds = normalizeBulkObjectTypeIds(request.objectTypeIds);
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
  return ontologyResourcesDeletePreflight(selection, request, context);
}

async function objectTypeDeletionObjectCount(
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

export async function createOntologyResourcesDeleteDraft(
  appRoot: string,
  request: FoundryConfigOntologyResourcesDeleteRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  options: { deterministicDraftId?: string } = {},
): Promise<{ draft: FoundryConfigDraftRecord }> {
  const selection = normalizeOntologyResourceDeleteSelection(request);
  const preflight = await ontologyResourcesDeletePreflight(
    selection,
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
  const createdBy = requiredFoundryConfigActor(
    request.createdBy,
    "ontology resource delete draft creation",
  );
  const payload = await ontologyResourcesDeletePayload(
    selection,
    createdBy,
    request,
    context,
  );
  return createFoundryConfigDraft(
    appRoot,
    {
      kind: "ontology",
      title:
        stringValue(request.title) ||
        `Delete ${selection.objectTypeIds.length + selection.actionTypeIds.length + selection.linkTypeIds.length} ontology resources`,
      createdBy,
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

function normalizeOntologyResourceDeleteSelection(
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
  const resourceCount =
    objectTypeIds.length + actionTypeIds.length + linkTypeIds.length;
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

async function ontologyResourcesDeletePreflight(
  selection: {
    objectTypeIds: string[];
    actionTypeIds: string[];
    linkTypeIds: string[];
  },
  request: FoundryConfigOntologyResourcesDeleteRequest,
  context: FoundryConfigValidationContext,
): Promise<FoundryConfigOntologyResourcesDeletePreflightResponse> {
  const payload = await ontologyResourcesDeletePayload(
    selection,
    "preflight",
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
  return {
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
}

async function ontologyResourcesDeletePayload(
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
        selection.objectTypeIds.length +
        selection.actionTypeIds.length +
        selection.linkTypeIds.length,
    },
  };
}

function normalizeBulkObjectTypeIds(value: unknown): string[] {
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

async function bulkObjectTypeDeletePayload(
  objectTypeIds: string[],
  actor: string,
  request: FoundryConfigObjectTypesDeleteRequest,
  context: FoundryConfigValidationContext,
  ignoredActionTypeIds: string[] = [],
): Promise<Record<string, unknown>> {
  const activeOntology = context.ontology?.();
  const deletedAt = nowIso();
  const ignoredActionTypeIdSet = new Set(ignoredActionTypeIds);
  const deletionImpacts: Array<{
    objectTypeId: string;
    objectTypeLabel: string;
    deletionImpact: Record<string, unknown>;
  }> = await Promise.all(
    objectTypeIds.map(async (objectTypeId) => {
      const activeObjectType = activeOntology?.objectTypes?.find(
        (item) => item.id === objectTypeId,
      );
      const authoritativeObjectCount = await objectTypeDeletionObjectCount(
        objectTypeId,
        request,
        context,
      );
      const rawDeletionImpact = objectTypeDeletionImpact(
        objectTypeId,
        activeOntology,
        undefined,
        context,
        authoritativeObjectCount,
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
      return {
        objectTypeId,
        objectTypeLabel: objectTypeLabelFromOntology(
          activeObjectType,
          objectTypeId,
        ),
        deletionImpact: {
          ...adjustedImpact,
          deletionPolicy: deletionPolicyFromImpact(adjustedImpact),
        },
      };
    }),
  );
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
    objectTypeCount: objectTypeIds.length,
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
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    ...(request.resourceName ? { resourceName: request.resourceName } : {}),
    ...(request.projectId
      ? {
          projectBinding: {
            projectId: request.projectId,
            ...(request.resourceId ? { resourceId: request.resourceId } : {}),
            ...(request.resourceType
              ? { resourceType: request.resourceType }
              : {}),
            ...(request.resourceName
              ? { resourceName: request.resourceName }
              : {}),
          },
        }
      : {}),
    deletedObjectTypes: objectTypeIds,
    deletionImpact,
    deletionImpacts,
    objectTypes: deletionImpacts.map((item) => ({
      id: item.objectTypeId,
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
    const key =
      stringValue(record.id) ||
      `${stringValue(record.kind)}:${stringValue(record.label)}` ||
      `item-${index}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push(record);
  });
  return result;
}

export async function validateFoundryConfigDraft(
  appRoot: string,
  draftId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  filters: FoundryConfigAccessFilters = {},
): Promise<{
  draft: FoundryConfigDraftRecord;
  validation: FoundryConfigValidation;
}> {
  const tenant = foundryConfigTenantFromContextOrFilters(context, filters);
  return withFoundryConfigMutationLock(
    storage,
    persistence,
    tenant,
    async () => {
      const {
        draft: updated,
        previousDraft,
        validation,
      } = await prepareFoundryConfigDraftValidation(
        appRoot,
        draftId,
        storage,
        persistence,
        context,
        filters,
      );
      const validatedEvent = foundryConfigDraftValidatedAuditEvent(
        draftId,
        validation,
        updated.status,
      );
      await writeFoundryConfigBatch(
        [
          foundryConfigDraftRecordOperation(
            updated,
            storage,
            {
              updatedAt: previousDraft.updatedAt,
              status: previousDraft.status,
            },
            tenant,
          ),
          foundryConfigAuditEventOperation(validatedEvent, storage, tenant),
        ],
        persistence,
      );
      return { draft: updated, validation };
    },
  );
}

export async function requestFoundryConfigDraftReview(
  appRoot: string,
  draftId: string,
  request: FoundryConfigTransitionRequest = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  filters: FoundryConfigAccessFilters = {},
): Promise<{ draft: FoundryConfigDraftRecord }> {
  const tenant = foundryConfigTenantFromContextOrFilters(context, filters);
  return withFoundryConfigMutationLock(
    storage,
    persistence,
    tenant,
    async () => {
      const { draft, previousDraft, validation } =
        await prepareFoundryConfigDraftValidation(
          appRoot,
          draftId,
          storage,
          persistence,
          context,
          filters,
        );
      assertTransitionPreconditions(previousDraft, request, "review");
      assertDraftStatus(
        previousDraft,
        ["draft", "validated", "in_review"],
        "review",
      );
      if (!validation.ok) {
        throw new FoundryConfigError(
          "draft validation failed; fix errors before review",
          409,
        );
      }
      if (isOntologyWorkingStateDraftKind(draft.kind)) {
        const state = ontologyWorkingStateFromDraft(
          draft,
          context.ontology?.(),
          context.actions?.(),
        );
        if (!state.canRequestReview && previousDraft.status !== "in_review") {
          throw new FoundryConfigError(
            "ontology working state must use project permissioning and pass merge checks before review",
            409,
            {
              conflicts: state.conflicts,
              breakingChanges: state.breakingChanges,
              schemaMigrationIssues: state.schemaMigrationIssues,
              policyIssues: state.policyIssues,
              mergeChecks: state.mergeChecks,
            },
          );
        }
      }
      const now = nowIso();
      const updated: FoundryConfigDraftRecord = {
        ...draft,
        status: "in_review",
        updatedAt: now,
        review: {
          requestedBy: requiredFoundryConfigActor(
            stringValue(request.actor),
            "foundry config review request",
          ),
          requestedAt: now,
          reviewer: stringValue(request.reviewer) || undefined,
          changeTicket: stringValue(request.changeTicket) || undefined,
          notes: stringArray(request.notes),
          ...(draft.review?.resourceReviews
            ? { resourceReviews: draft.review.resourceReviews }
            : {}),
        },
      };
      const validatedEvent = foundryConfigDraftValidatedAuditEvent(
        draftId,
        validation,
        draft.status,
      );
      const reviewEvent = {
        event: "draft.review_requested",
        draftId,
        status: updated.status,
        actor: updated.review?.requestedBy,
      };
      await writeFoundryConfigBatch(
        [
          foundryConfigDraftRecordOperation(
            updated,
            storage,
            {
              updatedAt: previousDraft.updatedAt,
              status: previousDraft.status,
            },
            tenant,
          ),
          foundryConfigAuditEventOperation(validatedEvent, storage, tenant),
          foundryConfigAuditEventOperation(reviewEvent, storage, tenant),
        ],
        persistence,
      );
      return { draft: updated };
    },
  );
}

export async function rejectFoundryConfigDraft(
  appRoot: string,
  draftId: string,
  request: FoundryConfigTransitionRequest = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: FoundryConfigAccessFilters = {},
): Promise<{ draft: FoundryConfigDraftRecord }> {
  const tenant = foundryConfigTenantFromScope(filters);
  return withFoundryConfigMutationLock(
    storage,
    persistence,
    tenant,
    async () => {
      const draft = await getFoundryConfigDraft(
        appRoot,
        draftId,
        storage,
        persistence,
        filters,
      );
      assertTransitionPreconditions(draft, request, "reject");
      assertDraftStatus(draft, ["draft", "validated", "in_review"], "reject");
      const now = nowIso();
      const actor = requiredFoundryConfigActor(
        stringValue(request.actor),
        "foundry config draft rejection",
      );
      const updated: FoundryConfigDraftRecord = {
        ...draft,
        status: "rejected",
        revision: nextDraftRevision(draft),
        updatedAt: now,
        review: {
          ...draft.review,
          reviewer: stringValue(request.reviewer) || draft.review?.reviewer,
          changeTicket:
            stringValue(request.changeTicket) || draft.review?.changeTicket,
          notes: uniqueStrings([
            ...(draft.review?.notes ?? []),
            ...stringArray(request.notes),
          ]),
          rejectedBy: actor,
          rejectedAt: now,
        },
      };
      const rejectedEvent = {
        event: "draft.rejected",
        draftId,
        status: updated.status,
        kind: updated.kind,
        actor,
      };
      await writeFoundryConfigBatch(
        [
          foundryConfigDraftRecordOperation(
            updated,
            storage,
            {
              updatedAt: draft.updatedAt,
              status: draft.status,
            },
            tenant,
          ),
          foundryConfigAuditEventOperation(rejectedEvent, storage, tenant),
        ],
        persistence,
      );
      return { draft: updated };
    },
  );
}

export async function publishFoundryConfigDraft(
  appRoot: string,
  draftId: string,
  request: FoundryConfigTransitionRequest = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  filters: FoundryConfigAccessFilters = {},
): Promise<FoundryConfigDraftResponse> {
  const tenant = foundryConfigTenantFromContextOrFilters(context, filters);
  const result = await withFoundryConfigMutationLock(
    storage,
    persistence,
    tenant,
    async () => {
      const { draft, previousDraft, validation } =
        await prepareFoundryConfigDraftValidation(
          appRoot,
          draftId,
          storage,
          persistence,
          context,
          filters,
          "publish",
        );
      assertTransitionPreconditions(previousDraft, request, "publish");
      assertDraftStatus(
        previousDraft,
        isOntologyWorkingStateDraftKind(previousDraft.kind)
          ? ["in_review"]
          : ["draft", "validated", "in_review"],
        "publish",
      );
      if (!validation.ok) {
        throw new FoundryConfigError(
          `draft validation failed; cannot publish${validation.errors.length ? `: ${validation.errors.join("; ")}` : ""}`,
          409,
          { validation },
        );
      }
      await assertActionTypeTestRunPublicationEvidence(draft, tenant, context);
      let ontologyApprovalSummary:
        { approvedBy?: string; approvedAt?: string } | undefined;
      if (isOntologyWorkingStateDraftKind(draft.kind)) {
        const state = ontologyWorkingStateFromDraft(
          draft,
          context.ontology?.(),
          context.actions?.(),
        );
        if (!state.canPublish) {
          throw new FoundryConfigError(
            "ontology proposal cannot merge until every resource policy and merge check passes",
            409,
            {
              conflicts: state.conflicts,
              breakingChanges: state.breakingChanges,
              schemaMigrationIssues: state.schemaMigrationIssues,
              policyIssues: state.policyIssues,
              mergeChecks: state.mergeChecks,
            },
          );
        }
        const approvals = state.resourceReviews.filter(
          (review) => review.decision === "approved",
        );
        const lastApproval = [...approvals].sort((left, right) =>
          right.decidedAt.localeCompare(left.decidedAt),
        )[0];
        ontologyApprovalSummary = lastApproval
          ? {
              approvedBy: lastApproval.reviewer,
              approvedAt: lastApproval.decidedAt,
            }
          : undefined;
      }
      const now = nowIso();
      const publicationActor = requiredFoundryConfigActor(
        stringValue(request.approvedBy) || stringValue(request.actor),
        "foundry config draft publish",
      );
      const marketplaceStoreId = marketplaceProductStoreIdFromDraft(draft);
      if (marketplaceStoreId) {
        if (!draft.projectId) {
          throw new FoundryConfigError(
            "Marketplace product publication requires an owning store project.",
            409,
          );
        }
        const policySnapshot = marketplaceProductPublicationPolicyFromDraft(draft);
        if (policySnapshot && policySnapshot.storeId !== marketplaceStoreId) {
          throw new FoundryConfigError(
            "Marketplace product publication policy does not match the product store.",
            409,
          );
        }
        if (!context.marketplaceProductPublicationPolicy) {
          throw new FoundryConfigError(
            "Marketplace store publication policy infrastructure is unavailable.",
            503,
          );
        }
        let authoritativePolicy;
        try {
          authoritativePolicy = await context.marketplaceProductPublicationPolicy(
            { storeId: marketplaceStoreId, projectId: draft.projectId },
            tenant,
          );
        } catch (error) {
          throw new FoundryConfigError(
            `Marketplace store publication policy could not be resolved: ${error instanceof Error ? error.message : String(error)}`,
            503,
          );
        }
        if (!authoritativePolicy || authoritativePolicy.storeId !== marketplaceStoreId) {
          throw new FoundryConfigError(
            `Marketplace store '${marketplaceStoreId}' is unavailable in the authoritative publication scope.`,
            409,
          );
        }
        try {
          assertMarketplaceProductPublicationActor(
            draft,
            publicationActor,
            authoritativePolicy,
          );
        } catch (error) {
          throw new FoundryConfigError(
            error instanceof Error ? error.message : String(error),
            409,
          );
        }
      }
      const ontologyParent = isOntologyDraftKind(draft.kind)
        ? await persistence?.ontologyDefinitions?.getActiveVersion?.(
            configPersistenceNamespace(storage),
            tenant,
          )
        : null;
      if (
        isOntologyDraftKind(draft.kind) &&
        !persistence?.ontologyDefinitions?.getActiveVersion
      ) {
        throw new FoundryConfigError(
          "immutable ontology version persistence is required for publication",
          503,
        );
      }
      const publishedVersion = `foundry-config-${now.replace(/[:.]/g, "-")}`;
      const updated: FoundryConfigDraftRecord = {
        ...draft,
        status: "published",
        updatedAt: now,
        publishedAt: now,
        publishedBy: publicationActor,
        review: isOntologyWorkingStateDraftKind(draft.kind)
          ? {
              ...draft.review,
              ...ontologyApprovalSummary,
            }
          : draft.review,
        publishedVersion,
      };
      const latestPublished = {
        latestPublishedDraftId: draftId,
        latestPublishedVersion: publishedVersion,
        latestPublishedAt: now,
      };
      const validatedEvent = foundryConfigDraftValidatedAuditEvent(
        draftId,
        validation,
        draft.status,
      );
      const publishedEvent = {
        event: "draft.published",
        draftId,
        status: updated.status,
        publishedVersion,
        actor: publicationActor,
        resourceReviews: updated.review?.resourceReviews ?? [],
        protectionPolicies:
          updated.ontologyWorkingState?.protectionPolicies ?? [],
        breakingChanges: updated.ontologyWorkingState?.breakingChanges ?? [],
        schemaMigrationPlan: updated.ontologyWorkingState?.schemaMigrationPlan,
      };
      const projectionOperation = isOntologyDraftKind(updated.kind)
        ? foundryConfigRequiredOntologyDefinitionProjectionOperation(
            updated,
            storage,
            tenant,
          )
        : foundryConfigOntologyDefinitionProjectionOperation(
            updated,
            storage,
            tenant,
          );
      // Action types use the same protected working-state review workflow, but
      // they are versioned by the immutable Foundry Config publication itself.
      // Activating an Ontology version for an action-only change makes the
      // current Object Index stale and needlessly rebuilds every object.
      const ontologyVersionOperation = isOntologyDraftKind(updated.kind)
        ? ontologyVersionActivationOperation({
            draft: updated,
            publishedVersion,
            publishedAt: now,
            publishedBy: publicationActor,
            parent: ontologyParent,
            ...(projectionOperation?.kind ===
            "ontology-definition.projections.replace"
              ? { projection: projectionOperation }
              : {}),
            namespace: configPersistenceNamespace(storage),
            tenant,
          })
        : undefined;
      const objectIndexBaseSnapshot =
        ontologyVersionOperation && updated.projectId
          ? await persistence?.objectIndex?.getLatestSnapshot(
              configPersistenceNamespace(storage),
              tenant,
            )
          : undefined;
      const objectIndexRebuildOperation = ontologyVersionOperation
        ? ontologyObjectIndexRebuildOperation({
            ontologyVersionId: ontologyVersionOperation.activation.versionId,
            namespace: configPersistenceNamespace(storage),
            tenant,
            requestedAt: now,
            createdBy: publicationActor,
            reason: `foundry-config-publish:${draftId}`,
            ...(updated.projectId
              ? {
                  projectId: updated.projectId,
                  expectedSnapshotId:
                    objectIndexBaseSnapshot?.snapshotId ?? null,
                  idempotencyKey: ontologyVersionOperation.activation.versionId,
                  approvalId: `foundry-config-publication:${draftId}:${publishedVersion}`,
                }
              : {}),
          })
        : undefined;
      let generatedJoinTableOperations: PlatformPersistenceWriteOperation[] =
        [];
      if (isOntologyDraftKind(updated.kind)) {
        try {
          generatedJoinTableOperations =
            await platformOntologyGeneratedJoinTableOperations({
              draft: {
                draftId: updated.draftId,
                kind: updated.kind,
                payload: updated.payload,
              },
              actor: publicationActor,
              access: filters,
              tenant,
              context,
            });
        } catch (error) {
          const status =
            isRecord(error) && typeof error.status === "number"
              ? error.status
              : 409;
          throw new FoundryConfigError(
            `generated ontology join table provisioning failed: ${error instanceof Error ? error.message : String(error)}`,
            status,
          );
        }
      }
      const operations: PlatformPersistenceWriteOperation[] = [
        foundryConfigDraftRecordOperation(
          updated,
          storage,
          {
            updatedAt: previousDraft.updatedAt,
            status: previousDraft.status,
          },
          tenant,
        ),
        foundryConfigAuditEventOperation(validatedEvent, storage, tenant),
        foundryConfigPublishedDraftRecordOperation(
          updated,
          `${draftId}-${publishedVersion}`,
          now,
          storage,
          tenant,
        ),
        foundryConfigWorkspaceLatestPublishedOperation(
          latestPublished,
          storage,
          tenant,
        ),
        ...generatedJoinTableOperations,
        ...(projectionOperation ? [projectionOperation] : []),
        ...(ontologyVersionOperation ? [ontologyVersionOperation] : []),
        ...(objectIndexRebuildOperation ? [objectIndexRebuildOperation] : []),
        ...(isOntologyDraftKind(updated.kind) &&
        context.ontologyOverlays?.refresh
          ? [
              foundryConfigAuditEventOperation(
                {
                  event: "draft.published_ontology_overlay_refresh_requested",
                  draftId,
                  status: updated.status,
                  publishedVersion,
                  actor: publicationActor,
                },
                storage,
                tenant,
              ),
            ]
          : []),
        foundryConfigAuditEventOperation(
          {
            ...publishedEvent,
            ...(ontologyVersionOperation
              ? {
                  ontologyVersionId:
                    ontologyVersionOperation.activation.versionId,
                }
              : {}),
          },
          storage,
          tenant,
        ),
      ];
      if (isOntologyDraftKind(updated.kind)) {
        if (!persistence) {
          throw new FoundryConfigError(
            "PostgreSQL persistence is required for Foundry Config ontology projections",
            503,
          );
        }
        if (
          projectionOperation?.kind !==
          "ontology-definition.projections.replace"
        ) {
          throw new FoundryConfigError(
            "Published ontology drafts must produce an ontology definition projection operation",
            500,
          );
        }
        const writeProjection =
          platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild({
            generatedAt: now,
            snapshotId: `ontology-projection:${draftId}:${publishedVersion}`,
            operations: [projectionOperation],
          });
        const projectionLedger =
          await commitPlatformDatasetKernelProjectionWriteBatch(
            persistence,
            operations,
            writeProjection,
            {
              namespace: configPersistenceNamespace(storage),
              ...tenant,
            },
          );
        if (!projectionLedger.receipt) {
          throw new FoundryConfigError(
            "DatasetKernel ontology draft publish did not publish a receipt",
            500,
          );
        }
        if (!projectionLedger.activeView) {
          throw new FoundryConfigError(
            "DatasetKernel ontology draft publish did not publish an active view",
            500,
          );
        }
        return platformDatasetKernelProjectionResultWithActiveView(
          {
            draft: updated,
            refreshOntologyOverlays: true,
            publishedVersion,
            ...(ontologyVersionOperation
              ? { ontologyVersion: ontologyVersionOperation.activation }
              : {}),
            writeProjection,
            publishReceipt: projectionLedger.receipt,
          } satisfies FoundryConfigDraftResponse & {
            refreshOntologyOverlays: boolean;
            publishedVersion: string;
          },
          projectionLedger.activeView,
        );
      }
      await writeFoundryConfigBatch(operations, persistence);
      return {
        draft: updated,
        refreshOntologyOverlays: isOntologyDraftKind(updated.kind),
        publishedVersion,
        ...(ontologyVersionOperation
          ? { ontologyVersion: ontologyVersionOperation.activation }
          : {}),
      };
    },
  );
  let postCommitWarnings: string[] = [];
  let materializationStatus: NonNullable<FoundryConfigDraftResponse["materializationStatus"]> =
    result.refreshOntologyOverlays ? "refresh_pending" : "not_required";
  if (result.refreshOntologyOverlays) {
    const refreshOutcome = await refreshFoundryConfigOntologyOverlaysAfterCommit({
      appRoot,
      auditFailureWarning:
        "Published ontology overlay refresh outcome audit failed",
      context,
      failureEvent: {
        event: "draft.published_ontology_overlay_load_failed",
        draftId,
        status: result.draft.status,
        publishedVersion: result.publishedVersion,
      },
      persistence,
      refreshFailureWarning:
        "Published ontology overlay refresh failed after commit",
      storage,
      successEvent: {
        event: "draft.published_ontology_overlay_loaded",
        draftId,
        status: result.draft.status,
        publishedVersion: result.publishedVersion,
      },
    });
    postCommitWarnings = [
      ...refreshOutcome.warnings,
      ...(refreshOutcome.refresh?.warnings ?? []),
      ...(refreshOutcome.refresh?.errors ?? [])
    ];
    if (!context.ontologyOverlays?.refresh) {
      postCommitWarnings.push("Ontology overlay refresh handler is unavailable");
    }
    materializationStatus = refreshOutcome.refresh?.ok === true
      && refreshOutcome.refresh.errors.length === 0
      ? "ready"
      : "refresh_pending";
  }
  if (result.ontologyVersion && persistence && context.ontology) {
    const registry = context.ontology();
    if (registry) {
      const evaluatedAt = nowIso();
      try {
        const healthOperation = ontologyHealthReplaceOperation(registry, {
          evaluatedAt,
          activeVersionId: result.ontologyVersion.versionId,
          namespace: ontologyHealthPersistenceNamespace(
            configPersistenceNamespace(storage),
            result.draft.projectId ?? filters.projectId,
          ),
          tenant: foundryConfigTenantFromContextOrFilters(context, filters),
        });
        await persistence.writeBatch([
          healthOperation,
          foundryConfigAuditEventOperation(
            {
              event: "ontology.health_evaluated",
              draftId,
              actor: result.draft.publishedBy,
              ontologyVersionId: result.ontologyVersion.versionId,
              evaluatedAt,
              observations: healthOperation.observations.length,
              blocking: healthOperation.observations.filter(
                (item) => item.blocksPublication,
              ).length,
            },
            storage,
            foundryConfigTenantFromContextOrFilters(context, filters),
          ),
        ]);
      } catch (error) {
        await persistence
          .writeBatch([
            foundryConfigAuditEventOperation(
              {
                event: "ontology.health_evaluation_failed",
                draftId,
                actor: result.draft.publishedBy,
                ontologyVersionId: result.ontologyVersion.versionId,
                error: error instanceof Error ? error.message : String(error),
              },
              storage,
              foundryConfigTenantFromContextOrFilters(context, filters),
            ),
          ])
          .catch(() => undefined);
      }
    }
  }
  const {
    refreshOntologyOverlays: _refreshOntologyOverlays,
    publishedVersion: _publishedVersion,
    ...response
  } = result;
  return {
    ...response,
    materializationStatus,
    ...(postCommitWarnings.length ? { warnings: postCommitWarnings } : {})
  };
}

export async function exportFoundryConfigOntologyOverlays(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {},
): Promise<FoundryConfigOntologyOverlayBundle> {
  const overlays = await listPublishedFoundryConfigOntologyDrafts(appRoot, storage, persistence, tenant);
  const latest = overlays.at(-1);
  const generatedAt = nowIso();
  const bundle: Omit<FoundryConfigOntologyOverlayBundle, "promotion"> = {
    ok: true,
    kind: "foundry_config_ontology_overlay_bundle",
    version: "foundry-config-ontology-overlays-v1",
    generatedAt,
    namespace: configPersistenceNamespace(storage),
    source: "foundry-config",
    summary: {
      overlays: overlays.length,
      ontologyObjectTypeDrafts: overlays.filter(
        (overlay) => overlay.kind === "ontology_object_type",
      ).length,
      ontologyDrafts: overlays.filter((overlay) => overlay.kind === "ontology")
        .length,
      ...(latest?.publishedAt ? { latestPublishedAt: latest.publishedAt } : {}),
      ...(latest?.publishedVersion
        ? { latestPublishedVersion: latest.publishedVersion }
        : {}),
    },
    overlays,
  };
  return {
    ...bundle,
    promotion: createOntologyOverlayPromotionMetadata(bundle, generatedAt),
  };
}

export async function rebuildFoundryConfigOntologyDefinitionProjections(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
): Promise<FoundryConfigOntologyProjectionRebuildResult> {
  const generatedAt = nowIso();
  const namespace = configPersistenceNamespace(storage);
  const tenant = foundryConfigContextTenant(context);
  if (!persistence) {
    throw new FoundryConfigError(
      "PostgreSQL persistence is required for Foundry Config ontology projections",
      503,
    );
  }

  const result = await withFoundryConfigMutationLock(
    storage,
    persistence,
    tenant,
    async () => {
      const overlays = await listPublishedFoundryConfigOntologyDrafts(
        appRoot,
        storage,
        persistence,
        tenant,
      );
      const projectionOperations =
        foundryConfigOntologyDefinitionProjectionRebuildOperations(
          overlays,
          storage,
          tenant,
        );
      const projectedDefinitions = projectionOperations.reduce(
        (total, operation) =>
          operation.kind === "ontology-definition.projections.replace"
            ? total + operation.definitions.length
            : total,
        0,
      );
      const replaceOperations = projectionOperations.filter(
        (
          operation,
        ): operation is Extract<
          typeof operation,
          { kind: "ontology-definition.projections.replace" }
        > => operation.kind === "ontology-definition.projections.replace",
      );
      const writeProjection =
        platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild({
          generatedAt,
          snapshotId: `ontology-projection:${generatedAt}`,
          operations: replaceOperations,
        });
      const operations = [
        ...projectionOperations,
        foundryConfigAuditEventOperation(
          {
            event: "ontology.projections.rebuilt",
            namespace,
            overlays: overlays.length,
            projectedDefinitions,
          },
          storage,
          tenant,
        ),
      ];
      const projectionLedger: PlatformDatasetKernelProjectionPublishResult =
        await commitPlatformDatasetKernelProjectionWriteBatch(
          persistence,
          operations,
          writeProjection,
          {
            namespace,
            ...tenant,
          },
        );
      if (!projectionLedger.receipt) {
        throw new FoundryConfigError(
          "DatasetKernel ontology projection rebuild did not publish a receipt",
          500,
        );
      }
      if (!projectionLedger.activeView) {
        throw new FoundryConfigError(
          "DatasetKernel ontology projection rebuild did not publish an active view",
          500,
        );
      }
      return {
        ok: true as const,
        kind: "foundry_config_ontology_projection_rebuild" as const,
        generatedAt,
        namespace,
        persistence: "postgres" as const,
        writeProjection,
        publishReceipt: projectionLedger.receipt,
        activeView: projectionLedger.activeView,
        overlays: overlays.length,
        projectedDefinitions,
        warnings: [] as string[],
      };
    },
  );

  const refreshOverlays = context.ontologyOverlays?.refresh;
  if (!refreshOverlays) return result;
  try {
    return {
      ...result,
      refresh: await refreshOverlays(),
    };
  } catch (error) {
    const warning = `Published ontology overlay refresh failed after projection rebuild: ${foundryConfigErrorMessage(error)}`;
    logFoundryConfigPostCommitFailure(
      "Published ontology overlay refresh failed after projection rebuild",
      error,
    );
    return {
      ...result,
      warnings: [...result.warnings, warning],
    };
  }
}

export async function approveFoundryConfigOntologyOverlayImport(
  appRoot: string,
  request: FoundryConfigOntologyOverlayImportRequest | unknown = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
): Promise<FoundryConfigOntologyOverlayApprovalResponse> {
  const prepared = await prepareFoundryConfigOntologyOverlayApproval(
    request,
    context,
  );
  if (!prepared.ok) return prepared.response;
  const tenant = foundryConfigContextTenant(context);
  await writeFoundryConfigBatch(
    [
      foundryConfigOntologyOverlayApprovalOperation(
        prepared.approval,
        storage,
        tenant,
      ),
      foundryConfigAuditEventOperation(prepared.approvedEvent, storage, tenant),
    ],
    persistence,
  );
  return prepared.response;
}

export async function importFoundryConfigOntologyOverlays(
  appRoot: string,
  request: FoundryConfigOntologyOverlayImportRequest | unknown = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
): Promise<FoundryConfigOntologyOverlayImportResult> {
  const tenant = foundryConfigContextTenant(context);
  const result =
    await withFoundryConfigMutationLock<FoundryConfigOntologyOverlayImportResult>(
      storage,
      persistence,
      tenant,
      async () => {
        const body = isRecord(request) ? request : {};
        const overlays = normalizeOntologyOverlayBundle(request);
        const artifact = evaluateOntologyOverlayBundleArtifact(request);
        const importedAt = nowIso();
        const importedBy = requiredFoundryConfigActor(
          body.actor,
          "ontology overlay import",
        );
        const validation = validateOntologyOverlayImportBundle(
          overlays,
          context,
        );
        const errors = uniqueStrings([
          ...artifact.errors,
          ...validation.errors,
        ]);
        let warnings = uniqueStrings([
          ...artifact.warnings,
          ...validation.warnings,
        ]);
        if (errors.length) {
          return foundryConfigOntologyOverlayImportValidationFailure({
            importedAt,
            importedBy,
            skipped: overlays.length,
            artifact: artifact.artifact,
            errors,
            warnings,
          });
        }

        const importPlan = await planOntologyOverlayImports(
          appRoot,
          overlays,
          body,
          importedAt,
          storage,
          persistence,
          tenant,
        );
        const latestCandidate = importPlan.items
          .map((item) => item.overlay)
          .sort(
            (left, right) =>
              (left.publishedAt ?? left.updatedAt).localeCompare(
                right.publishedAt ?? right.updatedAt,
              ) ||
              left.draftId.localeCompare(right.draftId) ||
              (left.publishedVersion ?? "").localeCompare(
                right.publishedVersion ?? "",
              ),
          )
          .at(-1);
        const workspaceLatest = latestCandidate
          ? await getFoundryConfigWorkspaceLatestPublished(
              appRoot,
              storage,
              persistence,
              tenant,
            )
          : undefined;
        const currentLatestAt = stringValue(workspaceLatest?.latestPublishedAt);
        const candidateLatestAt =
          latestCandidate?.publishedAt ?? latestCandidate?.updatedAt ?? "";
        const latest =
          latestCandidate &&
          (!currentLatestAt || candidateLatestAt >= currentLatestAt)
            ? latestCandidate
            : undefined;
        const approval = importPlan.items.length
          ? await resolveFoundryConfigOntologyOverlayImportApproval(
              appRoot,
              request,
              artifact.artifact,
              storage,
              persistence,
              importedBy,
              tenant,
            )
          : { errors: [], warnings: [], approval: undefined };
        const approvalErrors = uniqueStrings(approval.errors);
        warnings = uniqueStrings([...warnings, ...approval.warnings]);
        if (approvalErrors.length) {
          return foundryConfigOntologyOverlayImportApprovalFailure({
            importedAt,
            importedBy,
            skipped: overlays.length,
            artifact: artifact.artifact,
            approval: approval.approval,
            errors: approvalErrors,
            warnings,
          });
        }

        const written = await writeFoundryConfigOntologyOverlayImportPlan({
          appRoot,
          approval: approval.approval,
          importedAt,
          importedBy,
          items: importPlan.items,
          lifecycleEvent: importPlan.items.length
            ? {
                event: "ontology_overlays.import_committed",
                actor: importedBy,
                imported: importPlan.items.length,
                skipped: importPlan.skipped,
                artifact: artifact.artifact,
                approvalId: approval.approval?.approvalId,
                latestPublishedVersion: latest?.publishedVersion,
              }
            : {
                event: "ontology_overlays.import_skipped",
                actor: importedBy,
                skipped: importPlan.skipped,
                artifact: artifact.artifact,
                latestPublishedVersion: latest?.publishedVersion,
              },
          latest,
          persistence,
          storage,
          tenant,
        });

        if (!importPlan.items.length) {
          return foundryConfigOntologyOverlayImportSkipped({
            importedAt,
            importedBy,
            skipped: importPlan.skipped,
            artifact: artifact.artifact,
            approval: written.approval,
            writeProjection: written.writeProjection,
            publishReceipt: written.publishReceipt,
            activeView: written.activeView,
            warnings,
          });
        }

        return foundryConfigOntologyOverlayImportSuccess({
          importedAt,
          importedBy,
          imported: importPlan.items.length,
          skipped: importPlan.skipped,
          artifact: artifact.artifact,
          approval: written.approval,
          writeProjection: written.writeProjection,
          publishReceipt: written.publishReceipt,
          activeView: written.activeView,
          warnings,
          latest,
        });
      },
    );
  if (!result.ok) return result;

  if (result.imported === 0) {
    return result;
  }

  const postCommit = await refreshFoundryConfigOntologyOverlaysAfterCommit({
    appRoot,
    auditFailureWarning:
      "Imported ontology overlays refresh outcome audit failed",
    context,
    failureEvent: {
      event: "ontology_overlays.import_refresh_failed",
      actor: result.importedBy,
      imported: result.imported,
      artifact: result.artifact,
      approvalId: result.approval?.approvalId,
      latestPublishedVersion: result.latestPublishedVersion,
    },
    persistence,
    refreshFailureWarning:
      "Imported ontology overlays refresh failed after commit",
    storage,
    successEvent: {
      event: "ontology_overlays.import_refresh_succeeded",
      actor: result.importedBy,
      imported: result.imported,
      artifact: result.artifact,
      approvalId: result.approval?.approvalId,
      latestPublishedVersion: result.latestPublishedVersion,
    },
  });

  return {
    ...result,
    warnings: uniqueStrings([...result.warnings, ...postCommit.warnings]),
    ...(postCommit.refresh ? { refresh: postCommit.refresh } : {}),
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
