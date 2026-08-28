import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  defaultAipControlSettings,
  readAipControlSettings as readAipControlSettingsImpl,
  writeAipControlSettings as writeAipControlSettingsImpl
} from "../../aip_control/aip_control.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  createPlatformModelResourceRegistryService as createPlatformModelResourceRegistryServiceImpl
} from "./platform_model_resource_registry.js";

const TEST_TENANT = {
  organizationId: "org-model-resource-test",
  spaceId: "space-model-resource-test"
};

const readAipControlSettings = (...args: Parameters<typeof readAipControlSettingsImpl>) =>
  readAipControlSettingsImpl(args[0], args[1], args[2], args[3], args[4] ?? TEST_TENANT);

const writeAipControlSettings = (...args: Parameters<typeof writeAipControlSettingsImpl>) =>
  writeAipControlSettingsImpl(
    args[0],
    args[1],
    args[2],
    args[3],
    args[4],
    { ...args[5], tenant: args[5]?.tenant ?? TEST_TENANT }
  );

const createPlatformModelResourceRegistryService = (
  options: Parameters<typeof createPlatformModelResourceRegistryServiceImpl>[0]
) => createPlatformModelResourceRegistryServiceImpl({
  ...options,
  tenant: options.tenant ?? TEST_TENANT
});

let appRoot = "";
let persistence: PlatformPersistenceService;

describe("platform model resource registry", () => {
  beforeEach(async () => {
    appRoot = await mkdtemp(join(tmpdir(), "platform-model-resources-"));
    persistence = createMemoryPlatformPersistence();
  });

  afterEach(async () => {
    if (appRoot) await rm(appRoot, { recursive: true, force: true });
    appRoot = "";
  });

  it("uses model resources as the first-class source behind AIP control", async () => {
    const modelResources = createPlatformModelResourceRegistryService({
      appRoot,
      persistence,
      seedSettings: () => defaultAipControlSettings()
    });

    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "deepseek-test",
      defaultEmbeddingModelId: "tourgpt-siglip2",
      registeredModels: [
        {
          id: "deepseek-test",
          kind: "chat",
          displayName: "DeepSeek Test",
          provider: "deepseek",
          model: "deepseek-test",
          status: "enabled",
          apiBase: "https://api.deepseek.com",
          capabilities: ["chat", "tools"],
          contextWindow: 128000,
          maxOutputTokens: 30000,
          temperature: 0.5,
          updatedAt: new Date(0).toISOString()
        },
        {
          id: "tourgpt-siglip2",
          kind: "embedding",
          displayName: "TourGPT SigLIP2 Embedding",
          provider: "local",
          model: "google/siglip2-base-patch16-224",
          status: "enabled",
          apiBase: "http://203.0.113.10:8200",
          apiPath: "/v1/embeddings/text",
          requestFormat: "input_only",
          capabilities: ["embeddings"],
          contextWindow: 768,
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, {}, persistence, modelResources);

    const registry = await modelResources.registry();
    assert.equal(registry.assets.length, 2);
    assert.equal(registry.endpoints.length, 2);
    const chatAsset = registry.assets.find((asset) => asset.assetId === "deepseek-test");
    assert.equal(chatAsset?.contextWindow, 128000);
    assert.equal(chatAsset?.maxOutputTokens, 30000);
    assert.equal(chatAsset?.temperature, 0.5);
    assert.equal(registry.bindings.find((binding) => binding.capability === "aip_logic_chat")?.assetId, "deepseek-test");
    assert.equal(registry.bindings.find((binding) => binding.capability === "semantic_embedding")?.assetId, "tourgpt-siglip2");
    assert.equal(registry.vectorIndexes[0]?.vectorStore, "milvus");
    assert.equal(registry.vectorIndexes[0]?.collectionName, "platform_embeddings_tourgpt_siglip2");

    const embeddingEndpoint = registry.endpoints.find((endpoint) => endpoint.assetId === "tourgpt-siglip2");
    assert.equal(embeddingEndpoint?.protocol, "input_only_embeddings");
    assert.equal(embeddingEndpoint?.apiBase, "http://203.0.113.10:8200");
    assert.equal(embeddingEndpoint?.apiPath, "/v1/embeddings/text");
    assert.equal(embeddingEndpoint?.authMode, "none");

    const objectRecords = await modelResources.objectRecords();
    assert.deepEqual(
      [...new Set(objectRecords.map((record) => record.objectTypeId))].sort(),
      ["platform.AIModel", "platform.ModelBinding", "platform.ModelEndpoint", "platform.VectorIndex"]
    );
    assert.ok(objectRecords.some((record) =>
      record.objectTypeId === "platform.AIModel"
      && record.objectId === "tourgpt-siglip2"
      && record.links?.["ai-model-has-endpoint"]?.includes("tourgpt-siglip2:primary")
    ));

    const aipSettings = await readAipControlSettings(appRoot, {}, persistence, modelResources);
    assert.equal(aipSettings.defaultEmbeddingModelId, "tourgpt-siglip2");
    const chatModel = aipSettings.registeredModels.find((model) => model.id === "deepseek-test");
    assert.equal(chatModel?.contextWindow, 128000);
    assert.equal(chatModel?.maxOutputTokens, 30000);
    assert.equal(chatModel?.temperature, 0.5);
    assert.equal(aipSettings.registeredModels.find((model) => model.id === "tourgpt-siglip2")?.apiPath, "/v1/embeddings/text");
  });

  it("projects Omni assets through the OpenAI chat endpoint protocol", async () => {
    const modelResources = createPlatformModelResourceRegistryService({
      appRoot,
      persistence,
      seedSettings: () => defaultAipControlSettings()
    });

    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "minicpm-omni",
      registeredModels: [{
        id: "minicpm-omni",
        kind: "omni",
        displayName: "MiniCPM-o 4.5 AWQ",
        provider: "openai_compatible",
        providerConnectionId: "openai_compatible-omni",
        model: "MiniCPM-o-4_5-awq",
        status: "enabled",
        apiBase: "http://203.0.113.10:9100/v1",
        capabilities: ["chat", "vision", "audio_input", "video"],
        updatedAt: new Date(0).toISOString()
      }]
    }, {}, persistence, modelResources);

    const registry = await modelResources.registry();
    assert.equal(registry.assets[0]?.kind, "omni");
    assert.equal(registry.endpoints[0]?.protocol, "openai_chat");
    assert.equal(registry.bindings.find((binding) => binding.capability === "aip_logic_chat")?.assetId, "minicpm-omni");
  });

  it("isolates model resource registries by organization and space", async () => {
    const modelResources = createPlatformModelResourceRegistryService({
      appRoot,
      persistence,
      seedSettings: () => defaultAipControlSettings()
    });
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };
    const base = defaultAipControlSettings();

    await modelResources.replaceFromAipControlSettings({
      ...base,
      defaultChatModelId: "tenant-a-chat",
      registeredModels: [{
        id: "tenant-a-chat",
        kind: "chat",
        displayName: "Tenant A Chat",
        provider: "openai_compatible",
        model: "tenant-a-chat",
        status: "enabled",
        capabilities: ["chat"],
        updatedAt: new Date(0).toISOString()
      }]
    }, "tenant-a-admin", tenantA);

    assert.deepEqual((await modelResources.registry(tenantA)).assets.map((asset) => asset.assetId), ["tenant-a-chat"]);
    assert.equal((await modelResources.registry(tenantB)).assets.some((asset) => asset.assetId === "tenant-a-chat"), false);
  });
});
