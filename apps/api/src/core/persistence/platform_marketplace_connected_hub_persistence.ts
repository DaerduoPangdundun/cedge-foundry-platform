import type {
  MarketplaceConnectedHub,
  MarketplaceConnectedHubPublication,
} from "#shared/marketplace";
import type {
  MarketplaceConnectedHubStoredRecord,
  MarketplaceConnectedHubUpsertOptions,
  PlatformMarketplaceConnectedHubPersistence,
} from "../../marketplace/hubs/marketplace_connected_hub_persistence.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { listAllPersistenceRecords } from "./platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";

const AREA = "marketplace-connected-hubs";
const HUB_RECORD_TYPE = "connected-hub";
const PUBLICATION_RECORD_TYPE = "connected-hub-publication";
const MAX_PAGE_SIZE = 500;

export function createPlatformMarketplaceConnectedHubPersistence(
  persistence: Pick<PlatformPersistenceService, "getRecord" | "listRecords" | "upsertRecord">,
): PlatformMarketplaceConnectedHubPersistence {
  return {
    listHubs: async (namespace, tenant = {}, limit = MAX_PAGE_SIZE) => {
      const boundedLimit = Math.max(1, Math.min(Math.floor(limit), MAX_PAGE_SIZE));
      const records = await listAllPersistenceRecords<MarketplaceConnectedHub>(persistence, {
        ...scope(namespace, tenant),
        recordType: HUB_RECORD_TYPE,
      }, boundedLimit, boundedLimit);
      return records.map(storedRecord);
    },
    getHub: async (namespace, hubId, tenant = {}) => {
      const record = await persistence.getRecord<MarketplaceConnectedHub>({
        ...scope(namespace, tenant),
        recordType: HUB_RECORD_TYPE,
        recordId: hubId,
      });
      return record ? storedRecord(record) : null;
    },
    upsertHub: async (namespace, hub, options, tenant = {}) => {
      await persistence.upsertRecord({
        ...scope(namespace, tenant),
        recordType: HUB_RECORD_TYPE,
        recordId: hub.hubId,
        payload: hub,
        createdAt: options.createdAt,
        updatedAt: options.updatedAt,
      }, expectation(options));
    },
    getPublication: async (namespace, publicationId, tenant = {}) => {
      const record = await persistence.getRecord<MarketplaceConnectedHubPublication>({
        ...scope(namespace, tenant),
        recordType: PUBLICATION_RECORD_TYPE,
        recordId: publicationId,
      });
      return record ? storedRecord(record) : null;
    },
    upsertPublication: async (namespace, publication, options, tenant = {}) => {
      await persistence.upsertRecord({
        ...scope(namespace, tenant),
        recordType: PUBLICATION_RECORD_TYPE,
        recordId: publication.publicationId,
        payload: publication,
        createdAt: options.createdAt,
        updatedAt: options.updatedAt,
      }, expectation(options));
    },
  };
}

function scope(namespace: string, tenant: PlatformTenantScope) {
  return {
    namespace,
    area: AREA,
    ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
  };
}

function storedRecord<T>(record: { payload: T; createdAt: string; updatedAt: string }): MarketplaceConnectedHubStoredRecord<T> {
  return { payload: record.payload, createdAt: record.createdAt, updatedAt: record.updatedAt };
}

function expectation(options: MarketplaceConnectedHubUpsertOptions) {
  return options.expectedUpdatedAt ? { updatedAt: options.expectedUpdatedAt } : undefined;
}
