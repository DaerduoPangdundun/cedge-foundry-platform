import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { MarketplaceProduct } from "#shared/marketplace";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createAipControlService, readAipControlSettings } from "../../aip_control/aip_control.js";
import { createPlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";
import { getFoundryConfigDraft } from "../../platform/foundry-config/foundry_config.js";
import { foundryConfigDraftRecordOperation } from "../../platform/foundry-config/foundry_config_draft_store.js";
import {
  installMarketplaceProduct,
  reconcileMarketplaceInstallation
} from "../core/marketplace.js";
import {
  marketplaceInstallationResourceStates,
  marketplaceProductResourceManifestIssues
} from "../packages/marketplace_resource_manifest.js";
import {
  prepareMarketplaceModelResourceInstallation,
  preflightMarketplaceModelResources
} from "./marketplace_model_resource_installer.js";

const tenant = { organizationId: "org-model", spaceId: "space-model" };
const projectScope = { ...tenant, projectId: "project-model" };

test("accepts portable model metadata but rejects credentials in a Marketplace package", () => {
  const valid = marketplaceProduct().resourceManifest!;
  assert.equal(
    marketplaceProductResourceManifestIssues(valid).some((issue) => issue.severity === "error"),
    false
  );
  const withCredential = structuredClone(valid);
  (withCredential.resources[0]!.model as unknown as Record<string, unknown>).credentialRefs = [{
    kind: "platform_secret_ref",
    ref: "secret-must-not-ship"
  }];
  const issues = marketplaceProductResourceManifestIssues(withCredential);
  assert.equal(issues.some((issue) => issue.code === "model_resource_credentials_forbidden"), true);
});

test("fails closed when the tenant model Registry cannot be read", async () => {
  const issues = await preflightMarketplaceModelResources(
    marketplaceProduct(),
    {
      aipControl: {
        readSettings: async () => ({
          version: 1,
          aipEnabled: true,
          palantirModelAccess: { mode: "everyone", groupIds: [] },
          registeredModelAccess: { mode: "everyone", groupIds: [] },
          allowExperimentalModels: false,
          geoRestriction: "",
          defaultChatModelId: "",
          defaultEmbeddingModelId: "",
          defaultSpeechModelId: "",
          providerConnections: [],
          registeredModels: [],
          updatedAt: "2026-08-07T00:00:00.000Z"
        })
      },
      modelResources: {
        registry: async () => {
          throw new Error("registry unavailable");
        }
      } as never
    },
    tenant
  );
  assert.deepEqual(issues, [{
    code: "model_registry_unavailable",
    message: "The tenant-scoped AIP Control or model resource Registry could not be read: registry unavailable"
  }]);
});

test("registers a Marketplace model atomically into tenant AIP settings and the model Registry", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-model-resource-"));
  const persistence = createMemoryPlatformPersistence();
  try {
    const modelResources = createPlatformModelResourceRegistryService({
      appRoot,
      persistence,
      seedSettings: (scope) => readAipControlSettings(appRoot, {}, persistence, undefined, scope)
    });
    const aipControl = createAipControlService(appRoot, {}, persistence, modelResources);
    const context = { aipControl, modelResources };
    const preflightIssues = await preflightMarketplaceModelResources(
      marketplaceProduct(),
      context,
      tenant
    );
    assert.deepEqual(preflightIssues, []);
    const plan = await prepareMarketplaceModelResourceInstallation(
      appRoot,
      marketplaceProduct(),
      "marketplace-reviewer",
      {},
      persistence,
      tenant,
      context
    );
    await persistence.writeBatch(plan.operations);

    const settings = await aipControl.readSettings(tenant);
    const registered = settings.registeredModels.find((model) => model.id === "shipment-chat");
    assert.equal(registered?.status, "disabled");
    assert.equal(registered?.credentialRefs, undefined);
    const registry = await modelResources.registry(tenant);
    assert.equal(registry.assets.find((asset) => asset.assetId === "shipment-chat")?.status, "disabled");
    assert.equal((await modelResources.registry({
      organizationId: "org-other",
      spaceId: "space-other"
    })).assets.some((asset) => asset.assetId === "shipment-chat"), false);
    assert.equal(JSON.stringify(plan.operations).includes("secret-must-not-ship"), false);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("waits for governed output review before Marketplace model registration", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-model-review-"));
  const persistence = createMemoryPlatformPersistence();
  try {
    const modelResources = createPlatformModelResourceRegistryService({
      appRoot,
      persistence,
      seedSettings: (scope) => readAipControlSettings(appRoot, {}, persistence, undefined, scope)
    });
    const aipControl = createAipControlService(appRoot, {}, persistence, modelResources);
    const context = { aipControl, modelResources };
    const installed = await installMarketplaceProduct(
      appRoot,
      { stores: [], products: [marketplaceProduct()] },
      {
        idempotencyKey: "marketplace-model-review-0001",
        productId: "shipment-model-package",
        version: "1.0.0",
        ...projectScope,
        projectName: "Model project",
        installedBy: "installer"
      },
      {},
      persistence,
      projectScope,
      context
    );
    assert.equal(installed.installation.status, "installing");
    assert.equal(
      installed.installation.resourceStates?.find((state) => state.resourceId === "shipment-chat")?.status,
      "pending"
    );
    assert.equal((await modelResources.registry(tenant)).assets.length, 0);

    const draftId = installed.installation.generatedDraftIds[0]!;
    const draft = await getFoundryConfigDraft(appRoot, draftId, {}, persistence, projectScope);
    const publishedAt = "2026-08-07T00:00:00.000Z";
    await persistence.writeBatch([foundryConfigDraftRecordOperation({
      ...draft,
      status: "published",
      revision: (draft.revision ?? 1) + 1,
      publishedAt,
      publishedBy: "reviewer",
      publishedVersion: "v1",
      updatedAt: publishedAt
    }, {}, undefined, tenant)]);
    assert.equal(
      (await getFoundryConfigDraft(appRoot, draftId, {}, persistence, projectScope)).status,
      "published"
    );

    const reconciled = await reconcileMarketplaceInstallation(
      appRoot,
      { stores: [], products: [marketplaceProduct()] },
      installed.installation.installationId,
      "reviewer",
      {},
      persistence,
      projectScope,
      context
    );
    assert.equal(reconciled.installation.status, "installed");
    assert.equal(
      reconciled.installation.resourceStates?.find((state) => state.resourceId === "shipment-chat")?.status,
      "registered"
    );
    assert.equal((await modelResources.registry(tenant)).assets.find((asset) => asset.assetId === "shipment-chat")?.status, "disabled");
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function marketplaceProduct(): MarketplaceProduct {
  return {
    productId: "shipment-model-package",
    storeId: "local",
    name: "Shipment model package",
    summary: "Shipment model package",
    description: "Portable model metadata for shipment workflows.",
    category: "AI",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "model",
    tags: ["model"],
    updatedAt: "2026-08-07T00:00:00.000Z",
    builder: "tester",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    resourceManifest: {
      schemaVersion: 1,
      resources: [{
        kind: "model",
        resourceId: "shipment-chat",
        label: "Shipment Chat",
        required: true,
        strategy: "model_resource_registry",
        dependencies: [],
        model: {
          id: "shipment-chat",
          kind: "chat",
          displayName: "Shipment Chat",
          provider: "openai_compatible",
          providerConnectionId: "shipment-provider",
          model: "shipment-chat-v1",
          apiBase: "https://models.example.test/v1",
          apiPath: "/chat/completions",
          capabilities: ["chat", "tools"],
          contextWindow: 32_000,
          maxOutputTokens: 4_000
        }
      }]
    },
    inputs: [],
    changelog: []
  };
}
