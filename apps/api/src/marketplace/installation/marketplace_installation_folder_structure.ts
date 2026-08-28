import { createHash } from "node:crypto";
import type {
  MarketplaceInstallation,
  MarketplaceInstallationFolderState,
  MarketplaceInstallationPreflightIssue,
  MarketplaceProduct,
} from "#shared/marketplace";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceRecord,
  PlatformProjectService,
} from "../../platform/projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { marketplaceProjectAccess, marketplaceProjectResourceMetadata } from "../core/marketplace_project_access.js";
import type { MarketplaceRuntimeContext } from "./marketplace_installation_validation.js";

export interface MarketplaceInstallationFolderPlan {
  operations: PlatformPersistenceWriteOperation[];
  states: MarketplaceInstallationFolderState[];
  folderIdBySourceResourceId: Record<string, string>;
  requiresReplan?: boolean;
}

export function preflightMarketplaceInstallationFolderStructure(
  product: MarketplaceProduct,
  context: MarketplaceRuntimeContext,
): MarketplaceInstallationPreflightIssue[] {
  const structure = product.devops?.folderStructure;
  if (!structure?.enabled || !structure.folders.length) return [];
  const projects = context.projectResources;
  if (
    !projects?.getResource
    || !projects.getResourceBatchCreateOperations
    || !projects.getResourceUpdateOperations
  ) {
    return [{
      code: "folder_structure_registry_unavailable",
      message: "Folder Structure installation requires atomic project-folder hierarchy planning.",
    }];
  }
  return [];
}

export async function prepareMarketplaceInstallationFolderStructure(
  product: MarketplaceProduct,
  projectId: string,
  installationId: string,
  sourceInstallation: MarketplaceInstallation | undefined,
  actor: string,
  context: MarketplaceRuntimeContext,
  tenant: PlatformTenantScope,
): Promise<MarketplaceInstallationFolderPlan> {
  const structure = product.devops?.folderStructure;
  if (!structure?.enabled) return { operations: [], states: [], folderIdBySourceResourceId: {} };
  const projects = context.projectResources;
  if (structure.folders.length && (
    !projects?.getResource
    || !projects.getResourceBatchCreateOperations
    || !projects.getResourceUpdateOperations
  )) {
    throw new Error("Folder Structure installation requires atomic project-folder hierarchy planning.");
  }
  const sourceStateByKey = new Map((sourceInstallation?.folderStates ?? []).map((state) => [state.folderKey, state]));
  const targetIdByKey = new Map(structure.folders.map((folder) => [
    folder.folderKey,
    sourceStateByKey.get(folder.folderKey)?.targetFolderId
      ?? marketplaceTargetFolderId(installationId, folder.folderKey),
  ]));
  const requests: Array<
    PlatformProjectResourceCreateRequest & PlatformProjectAccessOptions & PlatformTenantScope
  > = [];
  const states: MarketplaceInstallationFolderState[] = [];
  const existingFolders: Array<{
    folder: (typeof structure.folders)[number];
    resource: PlatformProjectResourceRecord;
    parentTargetFolderId?: string;
  }> = [];
  const access = marketplaceProjectAccess(context);
  for (const folder of structure.folders) {
    const targetFolderId = targetIdByKey.get(folder.folderKey)!;
    const parentTargetFolderId = folder.parentFolderKey
      ? targetIdByKey.get(folder.parentFolderKey)
      : context.installationTarget?.folderId;
    const existing = projects
      ? await readFolder(projects, projectId, targetFolderId, tenant, context)
      : undefined;
    if (existing && existing.status !== "deleted") {
      assertOwnedMarketplaceFolder(existing, product, folder.sourceFolderId);
      existingFolders.push({ folder, resource: existing, parentTargetFolderId });
      states.push({
        folderKey: folder.folderKey,
        sourceFolderId: folder.sourceFolderId,
        targetFolderId,
        name: folder.name,
        relativePath: folder.relativePath,
        ...(parentTargetFolderId ? { parentTargetFolderId } : {}),
        status: "materialized",
      });
      continue;
    }
    requests.push({
      resourceId: targetFolderId,
      name: folder.name,
      kind: "folder",
      resourceType: "folder",
      icon: "folder-close",
      status: "active",
      section: "files",
      actor: access.actor ?? actor,
      tags: [
        "marketplace",
        "folder-structure",
        `marketplace-installation:${installationId}`,
        `marketplace-product:${product.productId}`,
      ],
      metadata: marketplaceProjectResourceMetadata(context, {
        artifactType: "marketplace-folder",
        installationId,
        productId: product.productId,
        version: product.version,
        folderKey: folder.folderKey,
        sourceFolderId: folder.sourceFolderId,
        relativePath: folder.relativePath,
        ...(parentTargetFolderId ? { parentFolderId: parentTargetFolderId } : {}),
      }),
      ...access,
      ...tenant,
    });
    states.push({
      folderKey: folder.folderKey,
      sourceFolderId: folder.sourceFolderId,
      targetFolderId,
      name: folder.name,
      relativePath: folder.relativePath,
      ...(parentTargetFolderId ? { parentTargetFolderId } : {}),
      status: "pending",
    });
  }
  const planned = requests.length
    ? await projects!.getResourceBatchCreateOperations!(projectId, requests)
    : { resources: [], operations: [] };
  const plannedIds = new Set(planned.resources.map((resource) => resource.resourceId));
  const committedStates = states.map((state) => plannedIds.has(state.targetFolderId)
    ? { ...state, status: "materialized" as const }
    : state);
  const folderIdBySourceResourceId = Object.fromEntries(structure.placements.flatMap((placement) => {
    if (!placement.folderKey) return [];
    const folderId = targetIdByKey.get(placement.folderKey);
    return folderId ? [[placement.sourceResourceId, folderId]] : [];
  }));
  if (requests.length && existingFolders.length) {
    return {
      operations: planned.operations,
      states: committedStates,
      folderIdBySourceResourceId,
      requiresReplan: true,
    };
  }
  const updateOperations: PlatformPersistenceWriteOperation[] = [];
  for (const { folder, resource, parentTargetFolderId } of existingFolders) {
    const updated = await projects!.getResourceUpdateOperations!(projectId, resource.resourceId, {
      expectedUpdatedAt: resource.updatedAt,
      name: folder.name,
      status: "active",
      actor: access.actor ?? actor,
      tags: [
        "marketplace",
        "folder-structure",
        `marketplace-installation:${installationId}`,
        `marketplace-product:${product.productId}`,
      ],
      metadata: marketplaceProjectResourceMetadata(context, {
        artifactType: "marketplace-folder",
        installationId,
        productId: product.productId,
        version: product.version,
        folderKey: folder.folderKey,
        sourceFolderId: folder.sourceFolderId,
        relativePath: folder.relativePath,
        ...(parentTargetFolderId ? { parentFolderId: parentTargetFolderId } : {}),
      }),
      ...access,
      ...tenant,
    });
    updateOperations.push(...updated.operations);
  }
  return {
    operations: [...updateOperations, ...planned.operations],
    states: committedStates,
    folderIdBySourceResourceId,
  };
}

function marketplaceTargetFolderId(installationId: string, folderKey: string): string {
  const digest = createHash("sha256")
    .update(`${installationId}\u0000${folderKey}`)
    .digest("hex")
    .slice(0, 32);
  return `marketplace-folder-${digest}`;
}

async function readFolder(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  tenant: PlatformTenantScope,
  context: MarketplaceRuntimeContext,
): Promise<PlatformProjectResourceRecord | undefined> {
  try {
    return (await projects.getResource!(projectId, resourceId, {
      ...marketplaceProjectAccess(context),
      ...tenant,
    })).resource;
  } catch (error) {
    const statusCode = (error as { statusCode?: unknown; status?: unknown }).statusCode
      ?? (error as { status?: unknown }).status;
    if (statusCode === 404) return undefined;
    throw error;
  }
}

function assertOwnedMarketplaceFolder(
  resource: PlatformProjectResourceRecord,
  product: MarketplaceProduct,
  sourceFolderId: string,
): void {
  const metadata = resource.metadata ?? {};
  if (
    resource.kind !== "folder"
    || metadata.artifactType !== "marketplace-folder"
    || metadata.productId !== product.productId
    || metadata.sourceFolderId !== sourceFolderId
  ) {
    throw new Error(`Marketplace folder '${resource.resourceId}' collides with an unrelated project resource.`);
  }
}
