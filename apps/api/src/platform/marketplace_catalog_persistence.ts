import type { FoundryConfigDraftRecord } from "./foundry-config/contracts/foundry_config_types.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "./tenancy/platform_tenant_scope.js";

export const MARKETPLACE_CATALOG_PROJECTION_ENTRY_KINDS = [
  "store",
  "product",
  "version_policy",
  "lifecycle_policy",
  "remote_store_policy",
  "auto_upgrade_policy"
] as const;

/**
 * Keep the projection a bounded metadata cache.  The complete publication
 * stream remains in Foundry Config; this limit only protects the current
 * Marketplace read model from becoming an unbounded version archive.
 */
export const MARKETPLACE_CATALOG_PROJECTION_MAX_ENTRIES = 50_000;
export const MARKETPLACE_CATALOG_PROJECTION_MAX_PAGE_SIZE = 5_000;

export type MarketplaceCatalogProjectionEntryKind =
  typeof MARKETPLACE_CATALOG_PROJECTION_ENTRY_KINDS[number];

export interface MarketplaceCatalogProjectionCursor {
  entryKind: MarketplaceCatalogProjectionEntryKind;
  entryId: string;
}

export interface MarketplaceCatalogProjectionEntry {
  entryKind: MarketplaceCatalogProjectionEntryKind;
  entryId: string;
  sourceRecordId: string;
  sourceDraftId: string;
  sourcePublishedVersion?: string;
  publishedAt: string;
  publishedBy?: string;
  payload: Record<string, unknown>;
}

export interface MarketplaceCatalogProjectionListOptions extends PlatformTenantScope {
  entryKinds?: MarketplaceCatalogProjectionEntryKind[];
  limit?: number;
  cursor?: MarketplaceCatalogProjectionCursor;
}

export interface MarketplaceCatalogProjectionPage {
  entries: MarketplaceCatalogProjectionEntry[];
  nextCursor?: MarketplaceCatalogProjectionCursor;
}

export interface MarketplaceCatalogProjectionRebuildOptions extends PlatformTenantScope {
  namespace: string;
  records: Array<FoundryConfigDraftRecord & { recordId?: string }>;
}

export interface MarketplaceCatalogProjectionPersistence {
  listCurrentEntries(
    namespace: string,
    options?: MarketplaceCatalogProjectionListOptions
  ): Promise<MarketplaceCatalogProjectionEntry[]>;
  listCurrentEntriesPage(
    namespace: string,
    options?: MarketplaceCatalogProjectionListOptions
  ): Promise<MarketplaceCatalogProjectionPage>;
  projectionReady(namespace: string, tenant?: PlatformTenantScope): Promise<boolean>;
  rebuild(options: MarketplaceCatalogProjectionRebuildOptions): Promise<void>;
}

export function marketplaceCatalogProjectionStorageKey(
  namespace: string,
  entry: Pick<MarketplaceCatalogProjectionEntry, "entryKind" | "entryId">,
  tenant: PlatformTenantScope = {}
): string {
  const resolvedTenant = platformTenantScope(tenant);
  return [
    namespace,
    resolvedTenant.organizationId,
    resolvedTenant.spaceId,
    entry.entryKind,
    entry.entryId
  ].join("\u0000");
}

export function marketplaceCatalogProjectionStorageKeyPrefix(
  namespace: string,
  tenant: PlatformTenantScope = {}
): string {
  const resolvedTenant = platformTenantScope(tenant);
  return [namespace, resolvedTenant.organizationId, resolvedTenant.spaceId, ""].join("\u0000");
}

export function marketplaceCatalogProjectionReadyKey(
  namespace: string,
  tenant: PlatformTenantScope = {}
): string {
  const resolvedTenant = platformTenantScope(tenant);
  return [namespace, resolvedTenant.organizationId, resolvedTenant.spaceId].join("\u0000");
}

export function compareMarketplaceCatalogProjectionEntries(
  left: MarketplaceCatalogProjectionEntry,
  right: MarketplaceCatalogProjectionEntry
): number {
  return left.publishedAt.localeCompare(right.publishedAt)
    || left.sourceDraftId.localeCompare(right.sourceDraftId)
    || (left.sourcePublishedVersion ?? "").localeCompare(right.sourcePublishedVersion ?? "")
    || left.sourceRecordId.localeCompare(right.sourceRecordId);
}

export function marketplaceCatalogProjectionEntriesFromPublishedDraft(
  draft: FoundryConfigDraftRecord,
  sourceRecordId = marketplaceCatalogProjectionSourceRecordId(draft)
): MarketplaceCatalogProjectionEntry[] {
  if (draft.status !== "published") return [];
  const publishedAt = draft.publishedAt ?? draft.updatedAt ?? draft.createdAt;
  const entries: MarketplaceCatalogProjectionEntry[] = [];
  const payload = draft.payload ?? {};

  const product = recordValue(payload.marketplaceProduct);
  const productContent = product ? recordValue(product.content) : undefined;
  if (
    product
    && stringValue(product.productId)
    && stringValue(product.storeId)
    && stringValue(product.name)
    && stringValue(product.version)
    && productContent
    && Array.isArray(productContent.actionTypes)
    && Array.isArray(productContent.ontologyObjects)
  ) {
    entries.push(entry(
      "product",
      coordinate(stringValue(product.productId), stringValue(product.version)),
      marketplaceCatalogProjectionProductMetadata(product),
      draft,
      sourceRecordId,
      publishedAt
    ));
  }

  const store = recordValue(payload.marketplaceStore);
  if (
    store
    && stringValue(store.storeId)
    && stringValue(store.projectId)
    && stringValue(store.name)
    && stringValue(store.description)
    && store.kind === "local"
    && stringValue(store.owner)
    && Array.isArray(store.tags)
  ) {
    entries.push(entry(
      "store",
      stringValue(store.storeId),
      store,
      draft,
      sourceRecordId,
      publishedAt
    ));
  }

  const versionPolicy = recordValue(payload.marketplaceProductVersionPolicy);
  if (
    versionPolicy?.status === "recalled"
    && stringValue(versionPolicy.productId)
    && stringValue(versionPolicy.storeId)
    && stringValue(versionPolicy.version)
    && stringValue(versionPolicy.reason)
    && stringValue(versionPolicy.requestedAt)
    && stringValue(versionPolicy.requestedBy)
  ) {
    entries.push(entry(
      "version_policy",
      coordinate(stringValue(versionPolicy.productId), stringValue(versionPolicy.version)),
      versionPolicy,
      draft,
      sourceRecordId,
      publishedAt
    ));
  }

  const lifecyclePolicy = recordValue(payload.marketplaceProductLifecyclePolicy);
  if (
    lifecyclePolicy?.status === "deprecated"
    && stringValue(lifecyclePolicy.productId)
    && stringValue(lifecyclePolicy.storeId)
    && stringValue(lifecyclePolicy.reason)
    && stringValue(lifecyclePolicy.requestedAt)
    && stringValue(lifecyclePolicy.requestedBy)
  ) {
    entries.push(entry(
      "lifecycle_policy",
      stringValue(lifecyclePolicy.productId),
      lifecyclePolicy,
      draft,
      sourceRecordId,
      publishedAt
    ));
  }

  const remoteStorePolicy = recordValue(payload.marketplaceRemoteStorePolicy);
  if (
    remoteStorePolicy
    && stringValue(remoteStorePolicy.storeId)
    && typeof remoteStorePolicy.enabled === "boolean"
    && Array.isArray(remoteStorePolicy.allowedGroupIds)
    && remoteStorePolicy.allowedGroupIds.every((groupId) => typeof groupId === "string" && Boolean(groupId.trim()))
    && stringValue(remoteStorePolicy.updatedAt)
    && stringValue(remoteStorePolicy.updatedBy)
  ) {
    entries.push(entry(
      "remote_store_policy",
      stringValue(remoteStorePolicy.storeId),
      remoteStorePolicy,
      draft,
      sourceRecordId,
      publishedAt
    ));
  }

  const autoUpgradePolicy = recordValue(payload.marketplaceAutoUpgradePolicy);
  const maintenanceWindow = recordValue(autoUpgradePolicy?.maintenanceWindow);
  if (
    autoUpgradePolicy
    && stringValue(autoUpgradePolicy.productId)
    && stringValue(autoUpgradePolicy.projectId)
    && typeof autoUpgradePolicy.enabled === "boolean"
    && stringValue(autoUpgradePolicy.releaseChannel)
    && maintenanceWindow
    && stringValue(maintenanceWindow.day)
    && stringValue(maintenanceWindow.startTime)
    && stringValue(maintenanceWindow.endTime)
    && stringValue(maintenanceWindow.timeZone)
    && stringValue(autoUpgradePolicy.requestedAt)
    && stringValue(autoUpgradePolicy.requestedBy)
  ) {
    entries.push(entry(
      "auto_upgrade_policy",
      coordinate(stringValue(autoUpgradePolicy.projectId), stringValue(autoUpgradePolicy.productId)),
      autoUpgradePolicy,
      draft,
      sourceRecordId,
      publishedAt
    ));
  }

  return entries;
}

/**
 * Keep the current catalog projection bounded and metadata-only.
 *
 * Published Foundry Config remains the authoritative source for the complete
 * product package. In particular, function/media/document package bytes must
 * never be copied into this current-state JSONB row: those bytes belong in the
 * blob/source boundary and are restored by sourceRecordId at catalog-read time.
 */
export function marketplaceCatalogProjectionProductMetadata(
  product: Record<string, unknown>
): Record<string, unknown> {
  const content = recordValue(product.content);
  const count = (key: string): number => {
    const value = content?.[key];
    return Array.isArray(value) ? value.length : 0;
  };
  return {
    projectionVersion: 1,
    payloadMode: "metadata-only",
    productId: stringValue(product.productId),
    storeId: stringValue(product.storeId),
    name: stringValue(product.name),
    version: stringValue(product.version),
    ...(stringValue(product.releaseChannel) ? { releaseChannel: stringValue(product.releaseChannel) } : {}),
    ...(stringValue(product.category) ? { category: stringValue(product.category) } : {}),
    ...(stringValue(product.updatedAt) ? { updatedAt: stringValue(product.updatedAt) } : {}),
    ...(stringValue(product.builder) ? { builder: stringValue(product.builder) } : {}),
    resourceCounts: {
      ontologyObjects: count("ontologyObjects"),
      actionTypes: count("actionTypes"),
      toolboxes: count("toolboxes"),
      scenarios: count("scenarios"),
      codeTemplates: count("codeTemplates"),
      dataSources: count("dataSources"),
      functions: count("functions"),
      mediaPackages: count("mediaPackages"),
      documentPackages: count("documentPackages")
    }
  };
}

export function marketplaceCatalogProjectionSourceRecordId(
  draft: FoundryConfigDraftRecord & { recordId?: string }
): string {
  return draft.recordId?.trim()
    || `${draft.draftId}-${draft.publishedVersion ?? "imported"}`;
}

export function marketplaceCatalogProjectionEntryPayloadKey(
  entryKind: MarketplaceCatalogProjectionEntryKind
): string {
  switch (entryKind) {
    case "store":
      return "marketplaceStore";
    case "product":
      return "marketplaceProduct";
    case "version_policy":
      return "marketplaceProductVersionPolicy";
    case "lifecycle_policy":
      return "marketplaceProductLifecyclePolicy";
    case "remote_store_policy":
      return "marketplaceRemoteStorePolicy";
    case "auto_upgrade_policy":
      return "marketplaceAutoUpgradePolicy";
  }
}

export function marketplaceCatalogProjectionDraftFromEntry(
  entry: MarketplaceCatalogProjectionEntry
): FoundryConfigDraftRecord {
  return {
    draftId: entry.sourceDraftId,
    kind: "workspace",
    title: "Marketplace catalog projection",
    status: "published",
    createdAt: entry.publishedAt,
    updatedAt: entry.publishedAt,
    publishedAt: entry.publishedAt,
    createdBy: entry.publishedBy ?? "marketplace-catalog-projection",
    ...(entry.publishedBy ? { publishedBy: entry.publishedBy } : {}),
    ...(entry.sourcePublishedVersion ? { publishedVersion: entry.sourcePublishedVersion } : {}),
    payload: {
      [marketplaceCatalogProjectionEntryPayloadKey(entry.entryKind)]: entry.payload
    },
    notes: []
  };
}

function entry(
  entryKind: MarketplaceCatalogProjectionEntryKind,
  entryId: string,
  payload: Record<string, unknown>,
  draft: FoundryConfigDraftRecord,
  sourceRecordId: string,
  publishedAt: string
): MarketplaceCatalogProjectionEntry {
  return {
    entryKind,
    entryId,
    sourceRecordId,
    sourceDraftId: draft.draftId,
    ...(draft.publishedVersion ? { sourcePublishedVersion: draft.publishedVersion } : {}),
    publishedAt,
    ...(draft.publishedBy ? { publishedBy: draft.publishedBy } : {}),
    payload
  };
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function coordinate(left: string, right: string): string {
  // PostgreSQL text and jsonb reject U+0000, so persisted projection IDs must
  // not reuse the in-memory NUL-delimited key convention. A JSON tuple is
  // deterministic, collision-free, cursor-safe, and reversible when needed.
  return JSON.stringify([left, right]);
}
