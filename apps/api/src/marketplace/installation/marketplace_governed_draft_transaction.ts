import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type {
  MarketplaceActionTypePackage,
  MarketplaceDataSourceResolution,
  MarketplaceOntologyObjectTypePackage,
  MarketplaceOntologyLinkPackage,
  MarketplaceResolvedInstallationTarget,
  MarketplaceProduct
} from "#shared/marketplace";
import type { PlatformPersistenceService, PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import {
  planFoundryConfigDraftCreation,
  type FoundryConfigValidationContext
} from "../../platform/foundry-config/foundry_config.js";
import type { FoundryConfigDraftCreateRequest } from "../../platform/foundry-config/contracts/foundry_config_types.js";

export interface MarketplaceGovernedDraftDescriptor {
  checkpoint: string;
  deterministicDraftId: string;
  request: FoundryConfigDraftCreateRequest;
}

export interface MarketplaceGovernedDraftTransactionPlan {
  generatedDraftIds: string[];
  generatedDrafts: Array<{ draftId: string; kind: FoundryConfigDraftRecord["kind"] }>;
  drafts: FoundryConfigDraftRecord[];
  operations: PlatformPersistenceWriteOperation[];
  lastCheckpoint?: string;
}

export function marketplaceOntologyDraftPayload(
  product: MarketplaceProduct,
  packaged: MarketplaceOntologyObjectTypePackage,
  installationId: string,
  dataSourceResolutions: MarketplaceDataSourceResolution[],
  target?: MarketplaceResolvedInstallationTarget
): Record<string, unknown> {
  return {
    ...structuredClone(packaged.definition),
    marketplace: {
      productId: product.productId,
      version: product.version,
      installationId,
      ...(target ? { target: structuredClone(target) } : {}),
      preserveSourceOntologyApiNames: target?.preserveSourceOntologyApiNames === true,
      datasourceMode: packaged.datasourceMode,
      dataSourceResolutions: structuredClone(dataSourceResolutions)
    }
  };
}

export function marketplaceOntologyLinkDraftPayload(
  product: MarketplaceProduct,
  packaged: MarketplaceOntologyLinkPackage,
  installationId: string,
  projectId: string,
  target?: MarketplaceResolvedInstallationTarget
): Record<string, unknown> {
  return {
    projectId,
    links: [{
      ...structuredClone(packaged.definition),
      projectId
    }],
    marketplace: {
      productId: product.productId,
      version: product.version,
      installationId,
      ...(target ? { target: structuredClone(target) } : {}),
      preserveSourceOntologyApiNames: target?.preserveSourceOntologyApiNames === true,
      resourceKind: "ontology_link",
      resourceId: packaged.definition.id
    }
  };
}

export function marketplaceActionDraftPayload(
  product: MarketplaceProduct,
  packaged: MarketplaceActionTypePackage,
  installationId: string,
  projectId: string,
  target?: MarketplaceResolvedInstallationTarget
): Record<string, unknown> {
  const definition = structuredClone(packaged.definition);
  return {
    ...definition,
    projectId,
    projectBinding: { projectId, source: "marketplace_product" },
    marketplace: {
      productId: product.productId,
      version: product.version,
      installationId,
      ...(target ? { target: structuredClone(target) } : {}),
      preserveSourceOntologyApiNames: target?.preserveSourceOntologyApiNames === true,
      dependencies: structuredClone(packaged.dependencies)
    }
  };
}

export async function planMarketplaceGovernedDraftTransaction(
  appRoot: string,
  descriptors: readonly MarketplaceGovernedDraftDescriptor[],
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  context: FoundryConfigValidationContext
): Promise<MarketplaceGovernedDraftTransactionPlan> {
  const drafts: FoundryConfigDraftRecord[] = [];
  const operations: PlatformPersistenceWriteOperation[] = [];
  let lastCheckpoint: string | undefined;
  for (const descriptor of descriptors) {
    const plan = await planFoundryConfigDraftCreation(
      appRoot,
      descriptor.request,
      storage,
      persistence,
      context,
      {
        deterministicDraftId: descriptor.deterministicDraftId,
        additionalPendingDrafts: drafts
      }
    );
    drafts.push(plan.draft);
    operations.push(...plan.operations);
    lastCheckpoint = descriptor.checkpoint;
  }
  return {
    generatedDraftIds: drafts.map((draft) => draft.draftId),
    generatedDrafts: drafts.map((draft) => ({ draftId: draft.draftId, kind: draft.kind })),
    drafts,
    operations,
    ...(lastCheckpoint ? { lastCheckpoint } : {})
  };
}
