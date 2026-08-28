import type {
  FoundryConfigDraftRecord
} from "#shared/foundry-config";
import type {
  MarketplaceInstallation,
  MarketplaceUninstallJob
} from "#shared/marketplace";
import type {
  PlatformPersistenceService
} from "../../core/persistence/platform_persistence_service.js";
import {
  foundryConfigDraftRecordOperation
} from "../../platform/foundry-config/foundry_config_draft_store.js";
import {
  writeMarketplaceUninstallJob
} from "./marketplace_uninstall_persistence.js";

export const uninstallScope = {
  organizationId: "org-one",
  spaceId: "space-one",
  projectId: "project-one"
};

export const uninstallId = "marketplace-uninstall-installation-one";
export const authorizationDraftId = "marketplace-uninstall-authorization-one";

export async function seedUninstallReconciliation(
  persistence: PlatformPersistenceService,
  authorizationStatus: "published" | "rejected"
): Promise<void> {
  await persistence.writeBatch([
    {
      kind: "marketplace-installation.upsert",
      namespace: "default",
      organizationId: uninstallScope.organizationId,
      spaceId: uninstallScope.spaceId,
      installation: installation()
    },
    foundryConfigDraftRecordOperation(
      authorizationDraft(authorizationStatus),
      {},
      undefined,
      uninstallScope
    )
  ]);
  await writeMarketplaceUninstallJob(
    persistence,
    "default",
    uninstallJob(),
    uninstallScope
  );
}

export async function seedFailedUninstallReconciliation(
  persistence: PlatformPersistenceService
): Promise<void> {
  await persistence.writeBatch([
    {
      kind: "marketplace-installation.upsert",
      namespace: "default",
      organizationId: uninstallScope.organizationId,
      spaceId: uninstallScope.spaceId,
      installation: installation()
    },
    foundryConfigDraftRecordOperation(
      authorizationDraft("published"),
      {},
      undefined,
      uninstallScope
    )
  ]);
  await writeMarketplaceUninstallJob(
    persistence,
    "default",
    {
      ...uninstallJob(),
      attempt: 1,
      status: "failed",
      resources: [{
        kind: "ontology_object_type",
        resourceId: "owned-object",
        resourceName: "Owned object",
        sourceDraftId: "draft-owned-object",
        status: "failed",
        reason: "Cleanup review was rejected."
      }],
      failureReason: "Cleanup review was rejected."
    },
    uninstallScope
  );
}

export async function seedLegacyOntologyUninstallReconciliation(
  persistence: PlatformPersistenceService
): Promise<void> {
  const job: MarketplaceUninstallJob = {
    ...uninstallJob(),
    resources: [{
      kind: "ontology_object_type",
      resourceId: "owned-object",
      resourceName: "Owned object",
      sourceDraftId: "draft-owned-object",
      status: "pending"
    }]
  };
  const draft = authorizationDraft("published");
  draft.payload = {
    marketplaceUninstallRequest: {
      uninstallId: job.uninstallId,
      installationId: job.installationId,
      productId: "starter",
      productName: "Starter",
      version: "1.0.0",
      projectId: job.projectId,
      generatedDraftIds: [],
      resources: job.resources,
      reason: "legacy request",
      requestedAt: job.requestedAt,
      requestedBy: job.requestedBy,
      status: "requested"
    }
  };
  await persistence.writeBatch([
    {
      kind: "marketplace-installation.upsert",
      namespace: "default",
      organizationId: uninstallScope.organizationId,
      spaceId: uninstallScope.spaceId,
      installation: installation()
    },
    foundryConfigDraftRecordOperation(draft, {}, undefined, uninstallScope)
  ]);
  await writeMarketplaceUninstallJob(persistence, "default", job, uninstallScope);
}

function installation(): MarketplaceInstallation {
  return {
    installationId: "installation-one",
    productId: "starter",
    productName: "Starter",
    version: "1.0.0",
    projectId: uninstallScope.projectId,
    projectName: "Project one",
    status: "installed",
    installedAt: "2026-07-30T00:00:00.000Z",
    installedBy: "installer",
    inputValues: {},
    generatedDraftIds: []
  };
}

function uninstallJob(): MarketplaceUninstallJob {
  return {
    uninstallId,
    installationId: "installation-one",
    projectId: uninstallScope.projectId,
    status: "awaiting_authorization",
    authorizationDraftId,
    cleanupDraftIds: [],
    resources: [],
    requestedAt: "2026-07-30T01:00:00.000Z",
    requestedBy: "project-owner",
    updatedAt: "2026-07-30T01:00:00.000Z"
  };
}

function authorizationDraft(
  status: "published" | "rejected"
): FoundryConfigDraftRecord {
  const updatedAt = "2026-07-30T02:00:00.000Z";
  return {
    draftId: authorizationDraftId,
    kind: "workspace",
    title: "Uninstall Starter",
    status,
    createdAt: "2026-07-30T01:00:00.000Z",
    updatedAt,
    createdBy: "project-owner",
    projectId: uninstallScope.projectId,
    payload: {},
    notes: [],
    ...(status === "published"
      ? {
          publishedAt: updatedAt,
          publishedBy: "reviewer",
          publishedVersion: "v1"
        }
      : {})
  };
}
