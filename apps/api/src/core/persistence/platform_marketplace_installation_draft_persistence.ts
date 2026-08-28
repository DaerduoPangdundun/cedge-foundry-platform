import type { MarketplaceInstallationDraft } from "#shared/marketplace";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformPersistenceRecord,
  PlatformPersistenceRecordWriteExpectation,
} from "./platform_persistence_primitives.js";

const AREA = "marketplace-installation-drafts";
const RECORD_TYPE = "installation-draft";

export interface MarketplaceInstallationDraftListResult {
  drafts: MarketplaceInstallationDraft[];
  truncated: boolean;
}

export interface MarketplaceInstallationDraftStoredRecord {
  draft: MarketplaceInstallationDraft;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformMarketplaceInstallationDraftPersistence {
  get(
    namespace: string,
    draftId: string,
    tenant?: PlatformTenantScope,
  ): Promise<MarketplaceInstallationDraftStoredRecord | null>;
  listActive(
    namespace: string,
    projectId: string,
    limit: number,
    tenant?: PlatformTenantScope,
  ): Promise<MarketplaceInstallationDraftListResult>;
  upsert(
    namespace: string,
    draft: MarketplaceInstallationDraft,
    tenant?: PlatformTenantScope,
    expected?: PlatformPersistenceRecordWriteExpectation,
  ): Promise<void>;
}

interface MarketplaceInstallationDraftPrimitiveStore {
  getRecord<T>(key: {
    namespace: string;
    area: string;
    recordType: string;
    recordId: string;
    organizationId?: string;
    spaceId?: string;
  }): Promise<PlatformPersistenceRecord<T> | null>;
  listRecords<T>(query: {
    namespace: string;
    area: string;
    recordType: string;
    limit?: number;
    payloadTextFilters?: Array<{ path: string[]; equals: string }>;
    organizationId?: string;
    spaceId?: string;
  }): Promise<PlatformPersistenceRecord<T>[]>;
  upsertRecord<T>(
    record: PlatformPersistenceRecord<T>,
    expected?: PlatformPersistenceRecordWriteExpectation,
  ): Promise<void>;
}

/** Dedicated Marketplace draft adapter; callers never depend on generic records. */
export function createPlatformMarketplaceInstallationDraftPersistence(
  store: MarketplaceInstallationDraftPrimitiveStore,
): PlatformMarketplaceInstallationDraftPersistence {
  return {
    get: async (namespace, draftId, tenant = {}) => {
      const record = await store.getRecord<MarketplaceInstallationDraft>({
        namespace,
        area: AREA,
        recordType: RECORD_TYPE,
        recordId: draftId,
        ...tenant,
      });
      return record ? {
        draft: structuredClone(record.payload),
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      } : null;
    },
    listActive: async (namespace, projectId, limit, tenant = {}) => {
      const records = await store.listRecords<MarketplaceInstallationDraft>({
        namespace,
        area: AREA,
        recordType: RECORD_TYPE,
        limit: limit + 1,
        payloadTextFilters: [
          { path: ["projectId"], equals: projectId },
          { path: ["status"], equals: "active" },
        ],
        ...tenant,
      });
      return {
        drafts: records.slice(0, limit).map((record) => structuredClone(record.payload)),
        truncated: records.length > limit,
      };
    },
    upsert: (namespace, draft, tenant = {}, expected) => store.upsertRecord({
      namespace,
      area: AREA,
      recordType: RECORD_TYPE,
      recordId: draft.draftId,
      payload: draft,
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
      ...tenant,
    }, expected),
  };
}
