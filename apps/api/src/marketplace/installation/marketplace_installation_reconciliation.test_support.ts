import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  FoundryConfigDraftRecord
} from "#shared/foundry-config";
import type {
  MarketplaceCatalogSeed,
  MarketplaceInstallationResponse
} from "#shared/marketplace";
import type {
  PlatformPersistenceService
} from "../../core/persistence/platform_persistence_service.js";
import {
  getFoundryConfigDraft
} from "../../platform/foundry-config/foundry_config.js";
import {
  foundryConfigDraftRecordOperation
} from "../../platform/foundry-config/foundry_config_draft_store.js";
import {
  installMarketplaceProduct
} from "../core/marketplace.js";

export const reconciliationScope = { projectId: "project-one" };

export function runtimePluginCatalog(): MarketplaceCatalogSeed {
  return {
    stores: [{
      storeId: "local",
      projectId: "project-one",
      name: "Local",
      description: "Local",
      kind: "local",
      owner: "owner",
      tags: [],
      updatedAt: "2026-01-01T00:00:00.000Z"
    }],
    products: [{
      productId: "connector-pack",
      storeId: "local",
      name: "Connector Pack",
      summary: "Connector Pack",
      description: "Connector Pack",
      category: "Applications",
      version: "1.0.0",
      releaseChannel: "stable",
      icon: "applications",
      tags: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
      builder: "Platform",
      capabilityIds: ["connector.runtime"],
      runtimePlugin: {
        pluginId: "connector-pack-plugin",
        module: "appRoot:plugins/connector_pack.js"
      },
      content: {
        ontologyObjects: [],
        actionTypes: [],
        toolboxes: ["connector.toolbox"],
        scenarios: [],
        codeTemplates: [],
        dataSources: []
      },
      inputs: [],
      changelog: []
    }]
  };
}

export async function installRuntimeProduct(
  appRoot: string,
  persistence: PlatformPersistenceService
): Promise<MarketplaceInstallationResponse> {
  return installMarketplaceProduct(
    appRoot,
    runtimePluginCatalog(),
    {
      idempotencyKey: "runtime-reconcile-install-0001",
      productId: "connector-pack",
      version: "1.0.0",
      projectId: "project-one",
      projectName: "Project one",
      installedBy: "installer"
    },
    {},
    persistence,
    reconciliationScope,
    {
      tools: {
        listToolboxes: () => [{ id: "connector.toolbox" }]
      } as never
    }
  );
}

export async function setInstallationDraftStatus(
  appRoot: string,
  persistence: PlatformPersistenceService,
  draftId: string,
  status: "published" | "rejected"
): Promise<FoundryConfigDraftRecord> {
  const current = await getFoundryConfigDraft(
    appRoot, draftId, {}, persistence, reconciliationScope
  );
  const updatedAt = "2026-07-30T08:00:00.000Z";
  const updated: FoundryConfigDraftRecord = {
    ...current,
    status,
    revision: (current.revision ?? 1) + 1,
    updatedAt,
    ...(status === "published"
      ? {
          publishedAt: updatedAt,
          publishedBy: "reviewer",
          publishedVersion: "v1"
        }
      : {})
  };
  await persistence.writeBatch([
    foundryConfigDraftRecordOperation(updated)
  ]);
  return updated;
}

export async function writeRuntimePluginModule(appRoot: string): Promise<void> {
  await mkdir(join(appRoot, "plugins"), { recursive: true });
  await writeFile(join(appRoot, "plugins", "connector_pack.js"), `
export default {
  id: "connector-pack-plugin",
  title: { default: "Connector Pack" },
  capabilities: [{
    id: "connector.runtime",
    title: "Connector runtime",
    description: "Runtime connector capability installed after governed review.",
    service: "dataConnection",
    routes: []
  }]
};
`);
}
