import { foundryConfigContextTenant } from "../access/foundry_config_tenant.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { isRecord, nowIso, requiredFoundryConfigActor, stringValue, uniqueStrings } from "../drafts/foundry_config_draft_model.js";
import { type FoundryConfigOntologyOverlayApprovalResponse, type FoundryConfigOntologyOverlayBundle, type FoundryConfigOntologyOverlayImportRequest, type FoundryConfigOntologyOverlayImportResult, type FoundryConfigValidationContext } from "../contracts/foundry_config_types.js";
import { createOntologyOverlayPromotionMetadata, evaluateOntologyOverlayBundleArtifact } from "./foundry_config_overlay_artifacts.js";
import { normalizeOntologyOverlayBundle, planOntologyOverlayImports, validateOntologyOverlayImportBundle } from "./foundry_config_overlay_imports.js";
import { prepareFoundryConfigOntologyOverlayApproval } from "./foundry_config_overlay_approval_responses.js";
import { foundryConfigOntologyOverlayImportApprovalFailure, foundryConfigOntologyOverlayImportSkipped, foundryConfigOntologyOverlayImportSuccess, foundryConfigOntologyOverlayImportValidationFailure } from "./foundry_config_overlay_import_results.js";
import { writeFoundryConfigOntologyOverlayImportPlan } from "./foundry_config_overlay_import_writes.js";
import { foundryConfigAuditEventOperation } from "../history/foundry_config_audit.js";
import { foundryConfigOntologyOverlayApprovalOperation, resolveFoundryConfigOntologyOverlayImportApproval } from "./foundry_config_overlay_approvals.js";
import { getFoundryConfigWorkspaceLatestPublished } from "../workspace/foundry_config_workspace.js";
import { listPublishedFoundryConfigOntologyDrafts } from "../drafts/foundry_config_draft_store.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { configPersistenceNamespace, writeFoundryConfigBatch, withFoundryConfigMutationLock } from "../persistence/foundry_config_mutation.js";
import { refreshFoundryConfigOntologyOverlaysAfterCommit } from "../history/foundry_config_post_commit.js";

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
        if (artifact.errors.length) {
          return foundryConfigOntologyOverlayImportValidationFailure({
            importedAt,
            importedBy,
            skipped: overlays.length,
            artifact: artifact.artifact,
            errors: uniqueStrings(artifact.errors),
            warnings: uniqueStrings(artifact.warnings),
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
        if (!importPlan.items.length) {
          await writeFoundryConfigBatch([foundryConfigAuditEventOperation({
            event: "ontology_overlays.import_skipped",
            actor: importedBy,
            skipped: importPlan.skipped,
            artifact: artifact.artifact,
          }, storage, tenant)], persistence);
          return foundryConfigOntologyOverlayImportSkipped({
            importedAt,
            importedBy,
            skipped: importPlan.skipped,
            artifact: artifact.artifact,
            warnings: uniqueStrings(artifact.warnings),
          });
        }
        const validation = await validateOntologyOverlayImportBundle(overlays, context);
        let warnings = uniqueStrings([...artifact.warnings, ...validation.warnings]);
        if (validation.errors.length) {
          return foundryConfigOntologyOverlayImportValidationFailure({
            importedAt,
            importedBy,
            skipped: overlays.length,
            artifact: artifact.artifact,
            errors: uniqueStrings(validation.errors),
            warnings,
          });
        }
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
        const approval = await resolveFoundryConfigOntologyOverlayImportApproval(
          appRoot,
          request,
          artifact.artifact,
          storage,
          persistence,
          importedBy,
          tenant,
        );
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
          lifecycleEvent: {
            event: "ontology_overlays.import_committed",
            actor: importedBy,
            imported: importPlan.items.length,
            skipped: importPlan.skipped,
            artifact: artifact.artifact,
            approvalId: approval.approval?.approvalId,
            latestPublishedVersion: latest?.publishedVersion,
          },
          latest,
          persistence,
          storage,
          tenant,
        });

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

  // A retry can repair the runtime after a committed import failed to refresh it.
  if (result.imported === 0 && result.skipped === 0) {
    return result;
  }

  const postCommit = await refreshFoundryConfigOntologyOverlaysAfterCommit({
    appRoot,
    auditFailureWarning:
      "Imported ontology overlays refresh outcome audit failed",
    tenant,
    context,
    failureEvent: {
      event: "ontology_overlays.import_refresh_failed",
      actor: result.importedBy,
      imported: result.imported,
      skipped: result.skipped,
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
      skipped: result.skipped,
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
