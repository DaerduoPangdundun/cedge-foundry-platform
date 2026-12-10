import { foundryConfigContextTenant, foundryConfigAuthoringContext, foundryConfigTenantFromContextOrFilters, foundryConfigTenantFromScope } from "../access/foundry_config_tenant.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { assertDraftStatus, assertTransitionPreconditions, isOntologyDraftKind, isOntologyWorkingStateDraftKind, nextDraftRevision, nowIso, requiredFoundryConfigActor, stringArray, stringValue, uniqueStrings, validateDraft } from "../drafts/foundry_config_draft_model.js";
import { FoundryConfigError, type FoundryConfigDraftRecord, type FoundryConfigDraftStatus, type FoundryConfigTransitionRequest, type FoundryConfigValidation, type FoundryConfigValidationContext } from "../contracts/foundry_config_types.js";
import { validateFoundryConfigObjectSecurityReferences } from "../access/foundry_config_object_security_references.js";
import { foundryConfigAuditEventOperation } from "../history/foundry_config_audit.js";
import { foundryConfigDraftRecordOperation } from "../drafts/foundry_config_draft_store.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { applyOntologyWorkingStateValidationGate, ontologyWorkingStateFromDraft, refreshPreviouslyResolvedOntologyLinkChangeImpacts } from "../../../ontology/working-state/ontology_working_state_model.js";
import { createPlatformBlobStore } from "../../../core/persistence/platform_blob_store.js";
import { hasMarketplaceProductDraft, marketplaceProductDraftPackageIssues } from "../../../marketplace/packages/marketplace_product_blob_package.js";
import { marketplaceProductPublicationPolicyIssues } from "../../../marketplace/products/marketplace_product_publication_policy.js";
import type { FoundryConfigAccessFilters } from "../contracts/foundry_config_access.js";
import { getFoundryConfigDraft, pendingOntologyPromotionDrafts } from "../queries/foundry_config_queries.js";
import { configPersistenceNamespace, withFoundryConfigMutationLock, writeFoundryConfigBatch } from "../persistence/foundry_config_mutation.js";

export function foundryConfigDraftValidatedAuditEvent(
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

export async function prepareFoundryConfigDraftValidation(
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
  authoring: FoundryConfigValidationContext;
}> {
  const previousDraft = await getFoundryConfigDraft(
    appRoot,
    draftId,
    storage,
    persistence,
    {
      ...filters,
      ...foundryConfigContextTenant(context),
    },
  );
  const tenant = foundryConfigTenantFromContextOrFilters(context, filters);
  const isWorkingState = isOntologyWorkingStateDraftKind(previousDraft.kind);
  const authoring = isWorkingState
    ? await foundryConfigAuthoringContext(context, { ...previousDraft, ...tenant })
    : context;
  const registry = isWorkingState ? authoring.ontology?.() : undefined;
  const actions = isWorkingState ? authoring.actions?.() : undefined;
  const draft = mode === "workspace" && isWorkingState
    ? refreshPreviouslyResolvedOntologyLinkChangeImpacts(previousDraft, registry, actions, nowIso())
    : previousDraft;
  const workspaceDrafts =
    mode === "workspace" && isOntologyDraftKind(draft.kind)
      ? await pendingOntologyPromotionDrafts(
          draft,
          storage,
          persistence,
          authoring,
        )
      : [];
  const gated = applyOntologyWorkingStateValidationGate(
    draft,
    validateDraft(
      draft.kind,
      draft.payload,
      authoring,
      draft.draftId,
      workspaceDrafts,
    ),
    registry,
    actions,
  );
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
    previousDraft,
    validation,
    authoring,
  };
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
      const { draft, previousDraft, validation, authoring } =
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
          authoring.ontology?.(),
          authoring.actions?.(),
          authoring.tenant?.spaceId,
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
