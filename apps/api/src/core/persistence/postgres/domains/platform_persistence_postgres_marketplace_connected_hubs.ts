import pg from "pg";
import type {
  MarketplaceConnectedHub,
  MarketplaceConnectedHubPublication,
} from "#shared/marketplace";
import type {
  MarketplaceConnectedHubStoredRecord,
  MarketplaceConnectedHubUpsertOptions,
  PlatformMarketplaceConnectedHubPersistence,
} from "../../../../marketplace/hubs/marketplace_connected_hub_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformResourceRecord } from "../../../../platform/resources/platform_resource_kernel.js";
import {
  PostgresPlatformResourceKernelPersistence,
  registerPostgresPlatformResourceKind,
  upsertPostgresPlatformResource,
} from "./platform_persistence_postgres_resource_kernel.js";
import { releasePostgresTenantClient } from "../platform_persistence_postgres_tenant.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";

export const MARKETPLACE_CONNECTED_HUB_RESOURCE_KIND = "platform.marketplace.connected-hub";
export const MARKETPLACE_CONNECTED_HUB_PUBLICATION_RESOURCE_KIND = "platform.marketplace.connected-hub-publication";

const MAX_PAGE_SIZE = 500;

export class PostgresMarketplaceConnectedHubPersistence implements PlatformMarketplaceConnectedHubPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;

  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>,
  ) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }

  async listHubs(
    namespace: string,
    tenant: PlatformTenantScope = {},
    limit = MAX_PAGE_SIZE,
  ): Promise<Array<MarketplaceConnectedHubStoredRecord<MarketplaceConnectedHub>>> {
    const page = await this.resources.listResources<MarketplaceConnectedHub>({
      ...tenant,
      namespace,
      kindId: MARKETPLACE_CONNECTED_HUB_RESOURCE_KIND,
      status: "active",
      limit: boundedLimit(limit),
    });
    return page.resources.map(storedRecord);
  }

  async getHub(
    namespace: string,
    hubId: string,
    tenant: PlatformTenantScope = {},
  ): Promise<MarketplaceConnectedHubStoredRecord<MarketplaceConnectedHub> | null> {
    const resource = await this.resources.getResource<MarketplaceConnectedHub>(
      namespace,
      connectedHubResourceId(hubId),
      tenant,
    );
    return resource?.kindId === MARKETPLACE_CONNECTED_HUB_RESOURCE_KIND ? storedRecord(resource) : null;
  }

  async upsertHub(
    namespace: string,
    hub: MarketplaceConnectedHub,
    options: MarketplaceConnectedHubUpsertOptions,
    tenant: PlatformTenantScope = {},
  ): Promise<void> {
    await this.upsertGovernedResource({
      namespace,
      tenant,
      kindId: MARKETPLACE_CONNECTED_HUB_RESOURCE_KIND,
      resourceId: connectedHubResourceId(hub.hubId),
      name: hub.name,
      body: hub,
      options,
      changedBy: hub.updatedBy,
      metadata: {
        hubId: hub.hubId,
        connectionStatus: hub.connection.status,
        publishingStoreCount: hub.publishingStoreIds.length,
      },
    });
  }

  async getPublication(
    namespace: string,
    publicationId: string,
    tenant: PlatformTenantScope = {},
  ): Promise<MarketplaceConnectedHubStoredRecord<MarketplaceConnectedHubPublication> | null> {
    const resource = await this.resources.getResource<MarketplaceConnectedHubPublication>(
      namespace,
      connectedHubPublicationResourceId(publicationId),
      tenant,
    );
    return resource?.kindId === MARKETPLACE_CONNECTED_HUB_PUBLICATION_RESOURCE_KIND
      ? storedRecord(resource)
      : null;
  }

  async upsertPublication(
    namespace: string,
    publication: MarketplaceConnectedHubPublication,
    options: MarketplaceConnectedHubUpsertOptions,
    tenant: PlatformTenantScope = {},
  ): Promise<void> {
    await this.upsertGovernedResource({
      namespace,
      tenant,
      kindId: MARKETPLACE_CONNECTED_HUB_PUBLICATION_RESOURCE_KIND,
      resourceId: connectedHubPublicationResourceId(publication.publicationId),
      name: publication.publicationId,
      body: publication,
      options,
      metadata: {
        publicationId: publication.publicationId,
        hubId: publication.hubId,
        status: publication.status,
      },
    });
  }

  private async upsertGovernedResource<T>(input: {
    namespace: string;
    tenant: PlatformTenantScope;
    kindId: string;
    resourceId: string;
    name: string;
    body: T;
    options: MarketplaceConnectedHubUpsertOptions;
    changedBy?: string;
    metadata: Record<string, unknown>;
  }): Promise<void> {
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await registerPostgresPlatformResourceKind(client, resourceKind(input.namespace, input.kindId, input.options.updatedAt, input.tenant));
      await upsertPostgresPlatformResource(client, {
        ...input.tenant,
        namespace: input.namespace,
        resourceId: input.resourceId,
        kindId: input.kindId,
        name: input.name,
        status: "active",
        schemaVersion: 1,
        body: input.body,
        metadata: input.metadata,
        changedAt: input.options.updatedAt,
        ...(input.changedBy ? { changedBy: input.changedBy } : {}),
        ...(input.options.expectedUpdatedAt ? { expectedUpdatedAt: input.options.expectedUpdatedAt } : {}),
      });
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }
}

export function connectedHubResourceId(hubId: string): string {
  return `marketplace-connected-hub/${hubId}`;
}

export function connectedHubPublicationResourceId(publicationId: string): string {
  return `marketplace-connected-hub-publication/${publicationId}`;
}

function resourceKind(
  namespace: string,
  kindId: string,
  updatedAt: string,
  tenant: PlatformTenantScope,
) {
  const publication = kindId === MARKETPLACE_CONNECTED_HUB_PUBLICATION_RESOURCE_KIND;
  return {
    ...tenant,
    namespace,
    kindId,
    displayName: publication ? "Marketplace connected hub publication" : "Marketplace connected hub",
    description: publication
      ? "Governed, retryable publication state for a connected Marketplace hub."
      : "Governed Marketplace connected-hub configuration without credential material.",
    scope: "platform" as const,
    lifecycle: "versioned" as const,
    currentSchemaVersion: 1,
    jsonSchema: {
      type: "object",
      required: publication ? ["publicationId", "hubId", "status"] : ["hubId", "name", "hubUrl", "connection"],
      additionalProperties: true,
    },
    metadata: { owner: "marketplace" },
    updatedAt,
  };
}

function storedRecord<T>(resource: PlatformResourceRecord<T>): MarketplaceConnectedHubStoredRecord<T> {
  return { payload: resource.body, createdAt: resource.createdAt, updatedAt: resource.updatedAt };
}

function boundedLimit(limit: number): number {
  return Math.max(1, Math.min(Math.floor(limit), MAX_PAGE_SIZE));
}
