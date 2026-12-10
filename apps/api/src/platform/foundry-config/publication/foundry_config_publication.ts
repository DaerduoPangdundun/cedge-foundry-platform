import { foundryConfigTenantFromContextOrFilters } from "../access/foundry_config_tenant.js";
import { platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild } from "#shared/platform-dataset-kernel";
import type { PlatformPersistenceService, PlatformPersistenceWriteOperation } from "../../../core/persistence/platform_persistence_service.js";
import { platformDatasetKernelProjectionResultWithActiveView } from "../../../core/persistence/platform_dataset_kernel_projection_writer.js";
import { commitPlatformDatasetKernelProjectionWriteBatch } from "../../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import { assertDraftStatus, assertTransitionPreconditions, isRecord, isOntologyDraftKind, isOntologyWorkingStateDraftKind, nowIso, requiredFoundryConfigActor, stringValue } from "../drafts/foundry_config_draft_model.js";
import { FoundryConfigError, type FoundryConfigDraftRecord, type FoundryConfigDraftResponse, type FoundryConfigTransitionRequest, type FoundryConfigValidationContext } from "../contracts/foundry_config_types.js";
import { foundryConfigAuditEventOperation } from "../history/foundry_config_audit.js";
import { foundryConfigWorkspaceLatestPublishedOperation } from "../workspace/foundry_config_workspace.js";
import { foundryConfigDraftRecordOperation, foundryConfigPublishedDraftRecordOperation } from "../drafts/foundry_config_draft_store.js";
import { foundryConfigOntologyDefinitionProjectionOperation, foundryConfigRequiredOntologyDefinitionProjectionOperation } from "../projection/foundry_config_ontology_projection.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { ontologyWorkingStateFromDraft } from "../../../ontology/working-state/ontology_working_state_model.js";
import { ontologyVersionActivationOperation } from "../../../ontology/lifecycle/ontology_lifecycle_model.js";
import { ontologyObjectIndexRebuildOperation } from "../../objects/index/platform_object_index_lifecycle.js";
import { platformOntologyGeneratedJoinTableOperations } from "../../../ontology/promotion/platform_ontology_generated_join_tables.js";
import { assertActionTypeTestRunPublicationEvidence } from "../drafts/foundry_config_action_test_run_gate.js";
import { assertMarketplaceProductPublicationActor, marketplaceProductPublicationPolicyFromDraft, marketplaceProductStoreIdFromDraft } from "../../../marketplace/products/marketplace_product_publication_policy.js";
import type { FoundryConfigAccessFilters } from "../contracts/foundry_config_access.js";
import { withFoundryConfigMutationLock, configPersistenceNamespace, writeFoundryConfigBatch } from "../persistence/foundry_config_mutation.js";
import { prepareFoundryConfigDraftValidation, foundryConfigDraftValidatedAuditEvent } from "../validation/foundry_config_validation.js";
import { refreshFoundryConfigOntologyOverlaysAfterCommit } from "../history/foundry_config_post_commit.js";
import { recordFoundryConfigPublishedOntologyHealth } from "./foundry_config_publication_health.js";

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
      const { draft, previousDraft, validation, authoring } =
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
      await assertActionTypeTestRunPublicationEvidence(draft, tenant, context, {
        persistence, namespace: configPersistenceNamespace(storage)
      });
      let ontologyApprovalSummary:
        { approvedBy?: string; approvedAt?: string } | undefined;
      if (isOntologyWorkingStateDraftKind(draft.kind)) {
        const state = ontologyWorkingStateFromDraft(
          draft,
          authoring.ontology?.(),
          authoring.actions?.(),
          authoring.tenant?.spaceId,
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
        ...(updated.branchId ? { branchId: updated.branchId } : {}),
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
              context: authoring,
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
          projectionOperation?.kind === "ontology-definition.projections.replace" ? true : undefined,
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
            coverage: "change_batch",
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
      tenant,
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
  if (result.ontologyVersion && persistence && context.ontology && materializationStatus === "ready") {
    postCommitWarnings.push(...await recordFoundryConfigPublishedOntologyHealth({
      draft: result.draft,
      versionId: result.ontologyVersion.versionId,
      storage,
      tenant,
      persistence,
      context,
    }));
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
