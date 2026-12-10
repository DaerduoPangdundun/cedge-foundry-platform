import { foundryConfigAuthoringContext, foundryConfigContextTenant, foundryConfigTenantFromContextOrFilters } from "../access/foundry_config_tenant.js";
import type { OntologyWorkingStateConflictResolutionRequest, OntologySchemaMigrationPlanRequest, OntologyWorkingStateResourceReviewBatchRequest, OntologyWorkingStateResourceReviewRequest, OntologyWorkingStateResponse } from "#shared/ontology";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { assertDraftStatus, assertTransitionPreconditions, isOntologyWorkingStateDraftKind, nextDraftRevision, nowIso, requiredFoundryConfigActor, stringValue } from "../drafts/foundry_config_draft_model.js";
import { FoundryConfigError, type FoundryConfigDraftRecord, type FoundryConfigTransitionRequest, type FoundryConfigValidationContext } from "../contracts/foundry_config_types.js";
import { foundryConfigAuditEventOperation } from "../history/foundry_config_audit.js";
import { foundryConfigDraftRecordOperation } from "../drafts/foundry_config_draft_store.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { applyOntologyWorkingStateResourceReviews, applyOntologySchemaMigrationPlan, evaluateOntologyWorkingStateConflicts, ontologyWorkingStateResponse, reconcileOntologyWorkingStateDraft, rebasedOntologyWorkingStateMetadata, resolveOntologyWorkingStateDraftConflicts } from "../../../ontology/working-state/ontology_working_state_model.js";
import type { FoundryConfigAccessFilters } from "../contracts/foundry_config_access.js";
import { withFoundryConfigMutationLock, writeFoundryConfigBatch } from "../persistence/foundry_config_mutation.js";
import { getFoundryConfigDraft } from "../queries/foundry_config_queries.js";
import { foundryConfigErrorMessage } from "../history/foundry_config_post_commit.js";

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
      const authoring = await foundryConfigAuthoringContext(context, { ...draft, ...tenant });
      const registry = authoring.ontology?.();
      const actions = authoring.actions?.();
      if (!registry) throw new FoundryConfigError("active ontology is unavailable; working state cannot be rebased", 503);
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
        return ontologyWorkingStateResponse(draft, registry, actions, authoring.tenant?.spaceId);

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
      return ontologyWorkingStateResponse(updated, registry, actions, authoring.tenant?.spaceId);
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
      const authoring = await foundryConfigAuthoringContext(context, { ...draft, ...tenant });
      const registry = authoring.ontology?.();
      const actions = authoring.actions?.();
      if (!registry) throw new FoundryConfigError("active ontology is unavailable; conflicts cannot be resolved", 503);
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
      return ontologyWorkingStateResponse(updated, registry, actions, authoring.tenant?.spaceId);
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
      const authoring = await foundryConfigAuthoringContext(context, { ...draft, ...tenant });
      const registry = authoring.ontology?.();
      const actions = authoring.actions?.();
      if (!registry) throw new FoundryConfigError("active ontology is unavailable; schema migrations cannot be planned", 503);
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
      return ontologyWorkingStateResponse(updated, registry, actions, authoring.tenant?.spaceId);
    },
  );
}

export async function reviewOntologyWorkingStateResource(
  appRoot: string,
  workingStateId: string,
  request: OntologyWorkingStateResourceReviewRequest | OntologyWorkingStateResourceReviewBatchRequest,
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
      const authoring = await foundryConfigAuthoringContext(context, { ...draft, ...tenant });
      const registry = authoring.ontology?.();
      const actions = authoring.actions?.();
      if (!registry) throw new FoundryConfigError("active ontology is unavailable; working state cannot be reviewed", 503);
      const actor = requiredFoundryConfigActor(
        stringValue(request.actor),
        "ontology resource review",
      );
      const administrativeOverrideReason = stringValue(
        request.administrativeOverrideReason,
      );
      const comment = stringValue(request.comment);
      const now = nowIso();
      let reviewed: ReturnType<typeof applyOntologyWorkingStateResourceReviews>;
      try {
        reviewed = applyOntologyWorkingStateResourceReviews(
          draft,
          "resources" in request ? request.resources : [request.resource],
          {
            reviewer: actor,
            decision: request.decision,
            decidedAt: now,
            ...(comment ? { comment } : {}),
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
        ...reviewed.draft,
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
          ...reviewed.policies.map((policy) => foundryConfigAuditEventOperation(
            {
              event: `ontology_working_state.resource_${request.decision}`,
              draftId: draft.draftId,
              actor,
              resource: policy.resource,
              policyId: policy.policyId,
              ...(updated.branchId ? { branchId: updated.branchId } : {}),
              decision: request.decision,
              comment: comment || undefined,
              administrativeOverride: Boolean(administrativeOverrideReason),
              administrativeOverrideReason:
                administrativeOverrideReason || undefined,
              revision: updated.revision,
            },
            storage,
            tenant,
          )),
        ],
        persistence,
      );
      return ontologyWorkingStateResponse(updated, registry, actions, authoring.tenant?.spaceId);
    },
  );
}
