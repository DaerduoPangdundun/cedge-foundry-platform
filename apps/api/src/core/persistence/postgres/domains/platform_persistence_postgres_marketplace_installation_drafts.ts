import pg from "pg";
import type { MarketplaceInstallationDraft } from "#shared/marketplace";
import type {
  MarketplaceInstallationDraftListResult,
  MarketplaceInstallationDraftStoredRecord,
  PlatformMarketplaceInstallationDraftPersistence,
} from "../../platform_marketplace_installation_draft_persistence.js";
import type { PlatformPersistenceRecordWriteExpectation } from "../../platform_persistence_primitives.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import {
  PostgresPlatformResourceKernelPersistence,
  registerPostgresPlatformResourceKind,
  upsertPostgresPlatformResource,
} from "./platform_persistence_postgres_resource_kernel.js";
import { releasePostgresTenantClient } from "../platform_persistence_postgres_tenant.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";

export const MARKETPLACE_INSTALLATION_DRAFT_RESOURCE_KIND = "platform.marketplace.installation-draft";

export class PostgresMarketplaceInstallationDraftPersistence
implements PlatformMarketplaceInstallationDraftPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;

  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>,
  ) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }

  async get(
    namespace: string,
    draftId: string,
    tenant: PlatformTenantScope = {},
  ): Promise<MarketplaceInstallationDraftStoredRecord | null> {
    const resource = await this.resources.getResource<MarketplaceInstallationDraft>(
      namespace,
      resourceId(draftId),
      tenant,
    );
    return resource?.kindId === MARKETPLACE_INSTALLATION_DRAFT_RESOURCE_KIND
      ? { draft: resource.body, createdAt: resource.createdAt, updatedAt: resource.updatedAt }
      : null;
  }

  async listActive(
    namespace: string,
    projectId: string,
    limit: number,
    tenant: PlatformTenantScope = {},
  ): Promise<MarketplaceInstallationDraftListResult> {
    const page = await this.resources.listResources<MarketplaceInstallationDraft>({
      ...tenant,
      namespace,
      kindId: MARKETPLACE_INSTALLATION_DRAFT_RESOURCE_KIND,
      projectId,
      status: "active",
      limit: limit + 1,
    });
    return {
      drafts: page.resources.slice(0, limit).map((resource) => resource.body),
      truncated: page.resources.length > limit || Boolean(page.nextCursor),
    };
  }

  async upsert(
    namespace: string,
    draft: MarketplaceInstallationDraft,
    tenant: PlatformTenantScope = {},
    expected?: PlatformPersistenceRecordWriteExpectation,
  ): Promise<void> {
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await registerPostgresPlatformResourceKind(client, {
        ...tenant,
        namespace,
        kindId: MARKETPLACE_INSTALLATION_DRAFT_RESOURCE_KIND,
        displayName: "Marketplace installation draft",
        description: "Durable configuration for a resumable Marketplace installation job.",
        scope: "project",
        lifecycle: "mutable",
        currentSchemaVersion: 1,
        updatedAt: draft.updatedAt,
      });
      await upsertPostgresPlatformResource(client, {
        ...tenant,
        namespace,
        resourceId: resourceId(draft.draftId),
        kindId: MARKETPLACE_INSTALLATION_DRAFT_RESOURCE_KIND,
        projectId: draft.projectId,
        name: draft.productSelections.map((selection) => selection.productId).join(" + "),
        status: draft.status === "active" ? "active" : "archived",
        schemaVersion: 1,
        body: draft,
        metadata: {
          draftId: draft.draftId,
          currentProductId: draft.currentProductId,
          productCount: draft.productSelections.length,
        },
        changedAt: draft.updatedAt,
        changedBy: draft.updatedBy,
        ...(expected?.updatedAt ? { expectedUpdatedAt: expected.updatedAt } : {}),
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

function resourceId(draftId: string): string {
  return `marketplace-installation-draft/${draftId}`;
}
