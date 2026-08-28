import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  AIP_EMBEDDING_MAX_RESPONSE_BYTES,
  AIP_SPEECH_AUDIO_MAX_RESPONSE_BYTES,
  buildEffectiveAipControlSettings,
  createAipControlService,
  createAipEmbeddingProviderConfig as createAipEmbeddingProviderConfigImpl,
  createAipLlmProviderConfig as createAipLlmProviderConfigImpl,
  createAipSpeechProviderConfig as createAipSpeechProviderConfigImpl,
  defaultAipControlSettings,
  deleteAipModelCredential as deleteAipModelCredentialImpl,
  listAipModelCredentials as listAipModelCredentialsImpl,
  readAipControlSettings as readAipControlSettingsImpl,
  requestAipEmbedding,
  requestAipSpeech,
  testAipLlmConnection as testAipLlmConnectionImpl,
  writeAipControlSettings as writeAipControlSettingsImpl,
  writeAipModelCredential as writeAipModelCredentialImpl,
  writeAipProviderCredential as writeAipProviderCredentialImpl
} from "./aip_control.js";

const TEST_TENANT = {
  organizationId: "org-aip-control-test",
  spaceId: "space-aip-control-test"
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

const withTestTenant = <T extends { organizationId?: string; spaceId?: string } | null | undefined>(value: T) => ({
  ...value,
  organizationId: value?.organizationId ?? TEST_TENANT.organizationId,
  spaceId: value?.spaceId ?? TEST_TENANT.spaceId
});

const writeAipModelCredential = (...args: Parameters<typeof writeAipModelCredentialImpl>) =>
  writeAipModelCredentialImpl(
    args[0],
    args[1],
    args[2],
    withTestTenant(args[3]),
    args[4],
    args[5],
    args[6]
  );

const writeAipProviderCredential = (...args: Parameters<typeof writeAipProviderCredentialImpl>) =>
  writeAipProviderCredentialImpl(
    args[0],
    args[1],
    args[2],
    withTestTenant(args[3]),
    args[4],
    args[5],
    args[6],
    args[7]
  );

const deleteAipModelCredential = (...args: Parameters<typeof deleteAipModelCredentialImpl>) =>
  deleteAipModelCredentialImpl(
    args[0],
    args[1],
    withTestTenant(args[2]),
    args[3],
    args[4],
    args[5]
  );

const listAipModelCredentials = (...args: Parameters<typeof listAipModelCredentialsImpl>) =>
  listAipModelCredentialsImpl(
    args[0],
    withTestTenant(args[1]),
    args[2],
    args[3],
    args[4]
  );

const testAipLlmConnection = (...args: Parameters<typeof testAipLlmConnectionImpl>) =>
  testAipLlmConnectionImpl(
    args[0],
    args[1],
    withTestTenant(args[2]),
    args[3],
    args[4],
    args[5]
  );

type TestAipProviderConfigOptions =
  Omit<Parameters<typeof createAipLlmProviderConfigImpl>[0], "tenant">
  & { tenant?: Parameters<typeof createAipLlmProviderConfigImpl>[0]["tenant"] };

const createAipLlmProviderConfig = (
  options: TestAipProviderConfigOptions
) => createAipLlmProviderConfigImpl({
  ...options,
  tenant: options.tenant ?? TEST_TENANT
});

const createAipEmbeddingProviderConfig = (
  options: TestAipProviderConfigOptions
) => createAipEmbeddingProviderConfigImpl({
  ...options,
  tenant: options.tenant ?? TEST_TENANT
});

const createAipSpeechProviderConfig = (
  options: TestAipProviderConfigOptions
) => createAipSpeechProviderConfigImpl({
  ...options,
  tenant: options.tenant ?? TEST_TENANT
});
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import { createPlatformModelResourceRegistryService } from "../platform/model-resources/platform_model_resource_registry.js";
import { createPlatformSecretStore } from "../platform/secrets/platform_secret_store.js";

let appRoot = "";
let persistence: PlatformPersistenceService;
const originalEnv: Record<string, string | undefined> = {};

function captureEnv(name: string): void {
  originalEnv[name] = process.env[name];
}

function restoreEnv(): void {
  for (const [name, value] of Object.entries(originalEnv)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}

describe("AIP model credentials", () => {
  beforeEach(async () => {
    appRoot = await mkdtemp(join(tmpdir(), "platform-aip-control-"));
    persistence = createMemoryPlatformPersistence();
    [
      "AIP_EMBEDDING_API_BASE",
      "AIP_EMBEDDING_API_PATH",
      "AIP_EMBEDDING_API_KEY",
      "OPENAI_API_KEY"
    ].forEach(captureEnv);
    delete process.env.AIP_EMBEDDING_API_BASE;
    delete process.env.AIP_EMBEDDING_API_PATH;
    delete process.env.AIP_EMBEDDING_API_KEY;
    delete process.env.OPENAI_API_KEY;
  });

  it("rejects tenant-sensitive AIP operations without an explicit organization and space", async () => {
    await assert.rejects(
      () => readAipControlSettingsImpl(appRoot, {}, persistence),
      /requires explicit organizationId and spaceId/
    );
    await assert.rejects(
      () => writeAipControlSettingsImpl(appRoot, { actor: "admin" }, {}, persistence),
      /requires explicit organizationId and spaceId/
    );
    await assert.rejects(
      () => createAipLlmProviderConfigImpl({
        appRoot,
        persistence,
        settingsOverride: defaultAipControlSettings()
      } as unknown as Parameters<typeof createAipLlmProviderConfigImpl>[0]),
      /requires explicit organizationId and spaceId/
    );
  });

  afterEach(async () => {
    restoreEnv();
    if (appRoot) await rm(appRoot, { recursive: true, force: true });
    appRoot = "";
  });

  it("requires PostgreSQL persistence for AIP control settings", async () => {
    await assert.rejects(
      () => readAipControlSettings(appRoot),
      /PostgreSQL persistence is required for AIP control settings/
    );
    await assert.rejects(
      () => writeAipControlSettings(appRoot, {
        actor: "admin",
        defaultChatModelId: "deepseek-test",
        defaultEmbeddingModelId: "embedding-test"
      }),
      /PostgreSQL persistence is required for AIP control settings/
    );
  });

  it("starts without fabricated model or provider infrastructure", () => {
    const settings = defaultAipControlSettings();

    assert.equal(settings.defaultChatModelId, "");
    assert.equal(settings.defaultEmbeddingModelId, "");
    assert.equal(settings.defaultSpeechModelId, "");
    assert.equal(settings.geoRestriction, "");
    assert.deepEqual(settings.providerConnections, []);
    assert.deepEqual(settings.registeredModels, []);
  });

  it("rejects relative API bases when saving models or provider connections", async () => {
    const updatedAt = new Date(0).toISOString();
    await assert.rejects(
      () => writeAipControlSettings(appRoot, {
        actor: "admin",
        providerConnections: [{
          id: "openai-compatible",
          kind: "chat",
          provider: "openai_compatible",
          displayName: "OpenAI-compatible",
          status: "enabled",
          apiBase: "admin",
          updatedAt
        }]
      }, {}, persistence),
      /providerConnections\[0\]\.apiBase must be an absolute HTTP\(S\) URL/
    );
    await assert.rejects(
      () => writeAipControlSettings(appRoot, {
        actor: "admin",
        defaultChatModelId: "relative-model",
        registeredModels: [{
          id: "relative-model",
          kind: "chat",
          displayName: "Relative model",
          provider: "openai_compatible",
          model: "relative-model",
          status: "enabled",
          apiBase: "admin",
          capabilities: ["chat"],
          updatedAt
        }]
      }, {}, persistence),
      /registeredModels\[0\]\.apiBase must be an absolute HTTP\(S\) URL/
    );
  });

  it("rejects a legacy relative provider API base at final runtime resolution", async () => {
    const updatedAt = new Date(0).toISOString();
    const settings = {
      ...defaultAipControlSettings("admin"),
      defaultChatModelId: "legacy-relative-model",
      providerConnections: [{
        id: "legacy-provider",
        kind: "chat" as const,
        provider: "openai_compatible" as const,
        displayName: "Legacy provider",
        status: "enabled" as const,
        apiBase: "admin",
        updatedAt
      }],
      registeredModels: [{
        id: "legacy-relative-model",
        kind: "chat" as const,
        displayName: "Legacy relative model",
        provider: "openai_compatible" as const,
        providerConnectionId: "legacy-provider",
        model: "legacy-relative-model",
        status: "enabled" as const,
        capabilities: ["chat" as const],
        updatedAt
      }]
    };

    await assert.rejects(
      () => createAipLlmProviderConfig({
        appRoot,
        persistence,
        settingsOverride: settings,
        modelId: "legacy-relative-model",
        enforceAccess: false
      }),
      /AIP chat model API base: legacy-relative-model must be an absolute HTTP\(S\) URL/
    );
  });

  it("rejects a speech model without an explicit governed voice binding", async () => {
    await assert.rejects(
      () => writeAipControlSettings(appRoot, {
        actor: "admin",
        defaultSpeechModelId: "speech-test",
        registeredModels: [{
          id: "speech-test",
          kind: "speech",
          displayName: "Speech Test",
          provider: "openai_compatible",
          model: "speech-test",
          status: "enabled",
          apiPath: "/audio/speech",
          capabilities: ["speech_synthesis"],
          updatedAt: new Date(0).toISOString()
        }]
      }, {}, persistence),
      /speech\.defaultVoice is required/
    );
  });

  it("preserves stored credential refs when a sanitized settings update omits them", async () => {
    const initial = await readAipControlSettings(appRoot, {}, persistence);
    const modelCredentialRefs = [
      {
        kind: "platform_secret_ref" as const,
        scope: "user" as const,
        purpose: "aip_model_api_key",
        ref: "user-alice-model-key",
        status: "configured" as const,
        ownerUserId: "user_alice",
        ownerUsername: "alice"
      },
      {
        kind: "platform_secret_ref" as const,
        scope: "user" as const,
        purpose: "aip_model_api_key",
        ref: "user-bob-model-key",
        status: "configured" as const,
        ownerUserId: "user_bob",
        ownerUsername: "bob"
      }
    ];
    const providerCredentialRefs = [{
      kind: "platform_secret_ref" as const,
      scope: "platform" as const,
      purpose: "aip_model_api_key",
      ref: "platform-provider-key",
      status: "configured" as const
    }];
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "chat-test",
      registeredModels: [{
        id: "chat-test",
        kind: "chat",
        displayName: "Chat Test",
        provider: "openai_compatible",
        providerConnectionId: "chat-provider",
        model: "chat-test",
        status: "enabled",
        capabilities: ["chat"],
        credentialRefs: modelCredentialRefs,
        updatedAt: initial.updatedAt
      }],
      providerConnections: [{
        id: "chat-provider",
        kind: "chat",
        provider: "openai_compatible",
        displayName: "Chat Provider",
        status: "enabled",
        apiBase: "https://chat.example.test/v1",
        credentialRefs: providerCredentialRefs,
        updatedAt: initial.updatedAt
      }]
    }, {}, persistence);

    const sanitized = await readAipControlSettings(appRoot, {}, persistence);
    const service = createAipControlService(appRoot, {}, persistence);
    const updated = await service.writeSettings({
      actor: "admin",
      registeredModels: sanitized.registeredModels.map(({ credentialRefs: _refs, ...model }) => model),
      providerConnections: sanitized.providerConnections.map(({ credentialRefs: _refs, ...connection }) => connection)
    }, TEST_TENANT);

    assert.deepEqual(
      updated.registeredModels[0]?.credentialRefs?.map((ref) => ref.ref).sort(),
      ["user-alice-model-key", "user-bob-model-key"]
    );
    assert.deepEqual(
      updated.providerConnections[0]?.credentialRefs?.map((ref) => ref.ref),
      ["platform-provider-key"]
    );

    const forgedRef = {
      kind: "platform_secret_ref" as const,
      scope: "platform" as const,
      purpose: "aip_model_api_key",
      ref: "client-forged-key",
      status: "configured" as const
    };
    const afterForgedUpdate = await service.writeSettings({
      actor: "admin",
      registeredModels: updated.registeredModels.map((model, index) => index === 0
        ? { ...model, credentialRefs: [forgedRef] }
        : model),
      providerConnections: updated.providerConnections.map((connection, index) => index === 0
        ? { ...connection, credentialRefs: [forgedRef] }
        : connection)
    }, TEST_TENANT);

    assert.deepEqual(
      afterForgedUpdate.registeredModels[0]?.credentialRefs?.map((ref) => ref.ref).sort(),
      ["user-alice-model-key", "user-bob-model-key"]
    );
    assert.deepEqual(
      afterForgedUpdate.providerConnections[0]?.credentialRefs?.map((ref) => ref.ref),
      ["platform-provider-key"]
    );
    assert.equal(JSON.stringify(afterForgedUpdate).includes("client-forged-key"), false);
  });

  it("stores model API keys as platform secret refs and resolves them at runtime", async () => {
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "deepseek-test",
      defaultEmbeddingModelId: "embedding-test",
      registeredModels: [
        {
          id: "deepseek-test",
          kind: "chat",
          displayName: "DeepSeek Test",
          provider: "deepseek",
          model: "deepseek-test",
          status: "enabled",
          apiBase: "https://api.deepseek.com",
          capabilities: ["chat"],
          updatedAt: new Date(0).toISOString()
        },
        {
          id: "embedding-test",
          kind: "embedding",
          displayName: "Embedding Test",
          provider: "openai",
          model: "embedding-test",
          status: "enabled",
          capabilities: ["embeddings"],
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, {}, persistence);

    const modelResources = createPlatformModelResourceRegistryService({
      appRoot,
      persistence,
      seedSettings: () => readAipControlSettings(appRoot, {}, persistence)
    });
    const result = await writeAipModelCredential(appRoot, "deepseek-test", {
      apiKey: "sk-secret-test",
      scope: "user"
    }, {
      userId: "admin",
      username: "admin",
      displayName: "Platform Admin"
    }, {}, persistence, modelResources);

    assert.equal(result.credentialRef.kind, "platform_secret_ref");
    assert.equal(result.credentialRef.scope, "user");
    assert.equal(result.credentialRef.ownerUserId, "admin");
    assert.equal(result.credentialRef.status, "configured");

    const settingsJson = JSON.stringify(result.settings);
    assert.equal(settingsJson.includes("sk-secret-test"), false);
    assert.equal(settingsJson.includes("platform_secret_ref"), true);
    const registry = await modelResources.registry(TEST_TENANT);
    assert.equal(
      registry.endpoints.find((endpoint) => endpoint.assetId === "deepseek-test")
        ?.credentialRefs?.some((ref) => ref.ref === result.credentialRef.ref),
      true
    );

    const resolution = await createAipLlmProviderConfig({
      appRoot,
      modelId: "deepseek-test",
      enforceAccess: false,
      actor: {
        userId: "admin",
        username: "admin"
      },
      persistence,
      modelResources
    });
    assert.equal(resolution.config.apiKey, "sk-secret-test");
    assert.equal(resolution.selectedModel?.credentialRefs?.[0]?.ref, result.credentialRef.ref);
  });

  it("isolates settings, model resources, and credentials through one tenant-aware service", async () => {
    const modelResources = createPlatformModelResourceRegistryService({
      appRoot,
      persistence,
      seedSettings: (tenant) => readAipControlSettings(appRoot, {}, persistence, undefined, tenant)
    });
    const tenantOne = { organizationId: "org-one", spaceId: "space-one" };
    const tenantTwo = { organizationId: "org-two", spaceId: "space-two" };
    const model = (apiBase: string) => ({
      id: "shared-chat",
      kind: "chat" as const,
      displayName: "Shared Chat",
      provider: "openai_compatible" as const,
      model: "shared-chat",
      status: "enabled" as const,
      apiBase,
      capabilities: ["chat" as const],
      updatedAt: new Date(0).toISOString()
    });

    await writeAipControlSettings(appRoot, {
      actor: "tenant-one-admin",
      defaultChatModelId: "shared-chat",
      registeredModels: [model("https://tenant-one.example.test/v1")]
    }, {}, persistence, modelResources, { tenant: tenantOne });
    await writeAipControlSettings(appRoot, {
      actor: "tenant-two-admin",
      defaultChatModelId: "shared-chat",
      registeredModels: [model("https://tenant-two.example.test/v1")]
    }, {}, persistence, modelResources, { tenant: tenantTwo });

    await writeAipModelCredential(appRoot, "shared-chat", {
      apiKey: "tenant-one-key",
      scope: "platform"
    }, { username: "tenant-one-admin", ...tenantOne }, {}, persistence, modelResources);
    await writeAipModelCredential(appRoot, "shared-chat", {
      apiKey: "tenant-two-key",
      scope: "platform"
    }, { username: "tenant-two-admin", ...tenantTwo }, {}, persistence, modelResources);

    const first = await createAipLlmProviderConfig({
      appRoot,
      persistence,
      modelResources,
      modelId: "shared-chat",
      enforceAccess: false,
      tenant: tenantOne
    });
    const second = await createAipLlmProviderConfig({
      appRoot,
      persistence,
      modelResources,
      modelId: "shared-chat",
      enforceAccess: false,
      tenant: tenantTwo
    });

    assert.equal(first.config.apiBase, "https://tenant-one.example.test/v1");
    assert.equal(first.config.apiKey, "tenant-one-key");
    assert.equal(second.config.apiBase, "https://tenant-two.example.test/v1");
    assert.equal(second.config.apiKey, "tenant-two-key");
    assert.equal((await modelResources.registry(tenantOne)).endpoints[0]?.apiBase, "https://tenant-one.example.test/v1");
    assert.equal((await modelResources.registry(tenantTwo)).endpoints[0]?.apiBase, "https://tenant-two.example.test/v1");
    assert.equal((await listAipModelCredentials(appRoot, tenantOne, { includeAll: true }, {}, persistence)).length, 1);
    assert.equal((await listAipModelCredentials(appRoot, tenantTwo, { includeAll: true }, {}, persistence)).length, 1);
  });

  it("lets sibling registered models inherit a provider connection credential", async () => {
    const updatedAt = new Date(0).toISOString();
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "deepseek-v4-pro",
      providerConnections: [{
        id: "deepseek",
        kind: "chat",
        provider: "deepseek",
        displayName: "DeepSeek",
        status: "enabled",
        apiBase: "https://api.deepseek.example/v1",
        updatedAt
      }],
      registeredModels: ["deepseek-v4-pro", "deepseek-v4-flash"].map((model) => ({
        id: model,
        kind: "chat" as const,
        displayName: model,
        provider: "deepseek" as const,
        providerConnectionId: "deepseek",
        model,
        status: "enabled" as const,
        capabilities: ["chat" as const],
        updatedAt
      }))
    }, {}, persistence);
    await writeAipProviderCredential(appRoot, "deepseek", {
      apiKey: "sk-provider",
      scope: "platform"
    }, { username: "admin" }, {}, persistence);

    const resolution = await createAipLlmProviderConfig({
      appRoot,
      persistence,
      modelId: "deepseek-v4-flash",
      enforceAccess: false
    });

    assert.equal(resolution.config.apiKey, "sk-provider");
    assert.equal(resolution.config.apiBase, "https://api.deepseek.example/v1");
    assert.equal(resolution.config.model, "deepseek-v4-flash");
  });

  it("restores a missing provider connection when saving a provider credential", async () => {
    const updatedAt = new Date(0).toISOString();
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "deepseek-v4-flash",
      providerConnections: [],
      registeredModels: [{
        id: "deepseek-v4-flash",
        kind: "chat",
        displayName: "DeepSeek V4 Flash",
        provider: "deepseek",
        providerConnectionId: "deepseek",
        model: "deepseek-v4-flash",
        status: "enabled",
        apiBase: "https://api.deepseek.example/v1",
        capabilities: ["chat"],
        updatedAt
      }]
    }, {}, persistence);
    assert.equal((await readAipControlSettings(appRoot, {}, persistence)).providerConnections.length, 0);

    await assert.rejects(
      () => writeAipProviderCredential(appRoot, "deepseek", {
        apiKey: "sk-provider-unprivileged",
        scope: "platform"
      }, { username: "credential-operator" }, {}, persistence),
      /AIP provider connection is not registered: deepseek/
    );
    assert.equal((await readAipControlSettings(appRoot, {}, persistence)).providerConnections.length, 0);

    const result = await writeAipProviderCredential(appRoot, "deepseek", {
      apiKey: "sk-provider-restored",
      scope: "platform"
    }, { username: "admin" }, {}, persistence, undefined, { allowProviderConfiguration: true });

    assert.equal(result.providerConnection.id, "deepseek");
    assert.equal(result.providerConnection.kind, "chat");
    assert.equal(result.providerConnection.credentialRefs?.[0]?.status, "configured");

    const settings = await readAipControlSettings(appRoot, {}, persistence);
    assert.equal(settings.providerConnections.some((connection) => connection.id === "deepseek"), true);

    const resolution = await createAipLlmProviderConfig({
      appRoot,
      persistence,
      modelId: "deepseek-v4-flash",
      enforceAccess: false
    });

    assert.equal(resolution.config.apiKey, "sk-provider-restored");
    assert.equal(resolution.config.apiBase, "https://api.deepseek.example/v1");
  });

  it("keeps user-scoped model API keys separate from platform credentials", async () => {
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "deepseek-test",
      defaultEmbeddingModelId: "embedding-test",
      registeredModels: [
        {
          id: "deepseek-test",
          kind: "chat",
          displayName: "DeepSeek Test",
          provider: "deepseek",
          model: "deepseek-test",
          status: "enabled",
          apiBase: "https://api.deepseek.com",
          capabilities: ["chat"],
          updatedAt: new Date(0).toISOString()
        },
        {
          id: "embedding-test",
          kind: "embedding",
          displayName: "Embedding Test",
          provider: "openai",
          model: "embedding-test",
          status: "enabled",
          capabilities: ["embeddings"],
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, {}, persistence);

    await writeAipModelCredential(appRoot, "deepseek-test", {
      apiKey: "sk-platform",
      scope: "platform"
    }, {
      userId: "admin",
      username: "admin"
    }, {}, persistence);

    const userResult = await writeAipModelCredential(appRoot, "deepseek-test", {
      apiKey: "sk-bob",
      scope: "user"
    }, {
      userId: "user_bob",
      username: "bob"
    }, {}, persistence);

    assert.equal(userResult.model.credentialRefs?.length, 2);
    assert.equal(userResult.model.credentialRefs?.some((ref) => ref.scope === "platform"), true);
    assert.equal(userResult.model.credentialRefs?.some((ref) => ref.scope === "user" && ref.ownerUserId === "user_bob"), true);

    const bobResolution = await createAipLlmProviderConfig({
      appRoot,
      modelId: "deepseek-test",
      enforceAccess: false,
      actor: {
        userId: "user_bob",
        username: "bob"
      },
      persistence
    });
    assert.equal(bobResolution.config.apiKey, "sk-bob");

    const aliceResolution = await createAipLlmProviderConfig({
      appRoot,
      modelId: "deepseek-test",
      enforceAccess: false,
      actor: {
        userId: "user_alice",
        username: "alice"
      },
      persistence
    });
    assert.equal(aliceResolution.config.apiKey, "sk-platform");

    const runtimeResolution = await createAipLlmProviderConfig({
      appRoot,
      modelId: "deepseek-test",
      enforceAccess: false,
      persistence
    });
    assert.equal(runtimeResolution.config.apiKey, "sk-platform");

    const bobCredentials = await listAipModelCredentials(appRoot, {
      userId: "user_bob",
      username: "bob"
    }, {}, {}, persistence);
    assert.deepEqual(
      bobCredentials.map((credential) => credential.scope).sort(),
      ["user"]
    );
    assert.equal(bobCredentials.some((credential) => credential.ownerUserId === "user_bob"), true);

    const aliceCredentials = await listAipModelCredentials(appRoot, {
      userId: "user_alice",
      username: "alice"
    }, {}, {}, persistence);
    assert.deepEqual(aliceCredentials.map((credential) => credential.scope), []);

    const platformCredentials = await listAipModelCredentials(
      appRoot,
      undefined,
      { includePlatform: true },
      {},
      persistence
    );
    assert.deepEqual(platformCredentials.map((credential) => credential.scope), ["platform"]);

    const allCredentials = await listAipModelCredentials(appRoot, undefined, { includeAll: true }, {}, persistence);
    assert.equal(allCredentials.length, 2);
  });

  it("keeps a credential intact when removing its settings references cannot be persisted", async () => {
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      registeredModels: [
        {
          id: "deepseek-delete-test",
          kind: "chat",
          displayName: "DeepSeek Delete Test",
          provider: "deepseek",
          model: "deepseek-delete-test",
          status: "enabled",
          capabilities: ["chat"],
          apiBase: "https://api.deepseek.com",
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, {}, persistence);
    const written = await writeAipModelCredential(appRoot, "deepseek-delete-test", {
      apiKey: "sk-delete-test",
      scope: "platform"
    }, { username: "admin" }, {}, persistence);
    let attemptedKinds: string[] = [];
    const failingPersistence = new Proxy(persistence, {
      get(target, property, receiver) {
        if (property === "writeBatch") {
          return async (operations: Parameters<PlatformPersistenceService["writeBatch"]>[0]) => {
            attemptedKinds = operations.map((operation) => operation.kind);
            throw new Error("simulated settings write failure");
          };
        }
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });

    await assert.rejects(
      () => deleteAipModelCredential(
        appRoot,
        written.credentialRef.ref,
        { username: "admin" },
        {},
        failingPersistence
      ),
      /simulated settings write failure/
    );

    assert.equal(attemptedKinds.includes("platform-secret.delete"), true);
    assert.equal(attemptedKinds.includes("aip-control.settings.upsert"), true);
    const credentials = await listAipModelCredentials(
      appRoot,
      undefined,
      { includeAll: true },
      {},
      persistence
    );
    assert.equal(credentials.some((item) => item.ref === written.credentialRef.ref), true);
    const settings = await readAipControlSettings(appRoot, {}, persistence);
    assert.equal(
      settings.registeredModels.some((model) =>
        model.credentialRefs?.some((ref) => ref.ref === written.credentialRef.ref)
      ),
      true
    );
  });

  it("keeps settings references intact when credential deletion fails", async () => {
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      registeredModels: [{
        id: "deepseek-delete-secret-failure",
        kind: "chat",
        displayName: "DeepSeek Delete Secret Failure",
        provider: "deepseek",
        model: "deepseek-delete-secret-failure",
        status: "enabled",
        capabilities: ["chat"],
        apiBase: "https://api.deepseek.com",
        updatedAt: new Date(0).toISOString()
      }]
    }, {}, persistence);
    const written = await writeAipModelCredential(appRoot, "deepseek-delete-secret-failure", {
      apiKey: "sk-delete-secret-failure",
      scope: "platform"
    }, { username: "admin" }, {}, persistence);
    const failingPersistence = new Proxy(persistence, {
      get(target, property, receiver) {
        if (property === "writeBatch") {
          return async (operations: Parameters<PlatformPersistenceService["writeBatch"]>[0]) => {
            if (operations.some((operation) => operation.kind === "platform-secret.delete")) {
              throw new Error("simulated secret delete failure");
            }
            return target.writeBatch(operations);
          };
        }
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });

    await assert.rejects(
      deleteAipModelCredential(
        appRoot,
        written.credentialRef.ref,
        { username: "admin" },
        {},
        failingPersistence
      ),
      /simulated secret delete failure/
    );

    const settings = await readAipControlSettings(appRoot, {}, persistence);
    assert.equal(
      settings.registeredModels.some((model) =>
        model.credentialRefs?.some((ref) => ref.ref === written.credentialRef.ref)
      ),
      true
    );
    assert.equal(
      (await listAipModelCredentials(appRoot, undefined, { includeAll: true }, {}, persistence))
        .some((item) => item.ref === written.credentialRef.ref),
      true
    );
  });

  it("persists credential rotation and its settings reference in one write batch", async () => {
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      registeredModels: [
        {
          id: "deepseek-atomic-test",
          kind: "chat",
          displayName: "DeepSeek Atomic Test",
          provider: "deepseek",
          model: "deepseek-atomic-test",
          status: "enabled",
          capabilities: ["chat"],
          apiBase: "https://api.deepseek.com",
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, {}, persistence);
    const initial = await writeAipModelCredential(appRoot, "deepseek-atomic-test", {
      apiKey: "sk-before-rotation",
      scope: "platform"
    }, { username: "admin" }, {}, persistence);
    let compositeKinds: string[] = [];
    const failingPersistence = new Proxy(persistence, {
      get(target, property, receiver) {
        if (property === "writeBatch") {
          return async (operations: Parameters<PlatformPersistenceService["writeBatch"]>[0]) => {
            const kinds = operations.map((operation) => operation.kind);
            if (kinds.includes("platform-secret.upsert") && kinds.includes("aip-control.settings.upsert")) {
              compositeKinds = kinds;
              throw new Error("simulated atomic batch failure");
            }
            return target.writeBatch(operations);
          };
        }
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
    const failingModelResources = createPlatformModelResourceRegistryService({
      appRoot,
      persistence: failingPersistence,
      seedSettings: () => readAipControlSettings(appRoot, {}, persistence)
    });

    await assert.rejects(
      () => writeAipModelCredential(appRoot, "deepseek-atomic-test", {
        apiKey: "sk-after-rotation",
        scope: "platform"
      }, { username: "admin" }, {}, failingPersistence, failingModelResources),
      /simulated atomic batch failure/
    );

    assert.equal(compositeKinds.includes("platform-secret.upsert"), true);
    assert.equal(compositeKinds.includes("aip-control.settings.upsert"), true);
    assert.equal(compositeKinds.includes("model-resource-registry.upsert"), true);
    const secretStore = createPlatformSecretStore(appRoot, {}, persistence);
    assert.equal(
      await secretStore.getSecret(initial.credentialRef, TEST_TENANT),
      "sk-before-rotation"
    );
    const settings = await readAipControlSettings(appRoot, {}, persistence);
    const model = settings.registeredModels.find((item) => item.id === "deepseek-atomic-test");
    assert.equal(model?.credentialRefs?.some((ref) => ref.ref === initial.credentialRef.ref), true);
  });

  it("does not use LLM environment API keys for AIP Control model credentials", async () => {
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "deepseek-test",
      defaultEmbeddingModelId: "embedding-test",
      registeredModels: [
        {
          id: "deepseek-test",
          kind: "chat",
          displayName: "DeepSeek Test",
          provider: "deepseek",
          model: "deepseek-test",
          status: "enabled",
          apiBase: "https://api.deepseek.com",
          capabilities: ["chat"],
          updatedAt: new Date(0).toISOString()
        },
        {
          id: "embedding-test",
          kind: "embedding",
          displayName: "Embedding Test",
          provider: "openai",
          model: "embedding-test",
          status: "enabled",
          capabilities: ["embeddings"],
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, {}, persistence);

    const defaultResolution = await createAipLlmProviderConfig({
      appRoot,
      modelId: "deepseek-test",
      enforceAccess: false,
      persistence
    });
    assert.equal(defaultResolution.config.apiKey, "");
  });

  it("does not resolve another account's user-scoped model API key", async () => {
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "deepseek-test",
      defaultEmbeddingModelId: "embedding-test",
      registeredModels: [
        {
          id: "deepseek-test",
          kind: "chat",
          displayName: "DeepSeek Test",
          provider: "deepseek",
          model: "deepseek-test",
          status: "enabled",
          apiBase: "https://api.deepseek.com",
          capabilities: ["chat"],
          updatedAt: new Date(0).toISOString()
        },
        {
          id: "embedding-test",
          kind: "embedding",
          displayName: "Embedding Test",
          provider: "openai",
          model: "embedding-test",
          status: "enabled",
          apiBase: "https://api.openai.com/v1",
          capabilities: ["embeddings"],
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, {}, persistence);

    await writeAipModelCredential(appRoot, "deepseek-test", {
      apiKey: "sk-bob-private",
      scope: "user"
    }, {
      userId: "user_bob",
      username: "bob"
    }, {}, persistence);

    const bobResolution = await createAipLlmProviderConfig({
      appRoot,
      modelId: "deepseek-test",
      enforceAccess: false,
      actor: {
        userId: "user_bob",
        username: "bob"
      },
      persistence
    });
    assert.equal(bobResolution.config.apiKey, "sk-bob-private");

    const aliceResolution = await createAipLlmProviderConfig({
      appRoot,
      modelId: "deepseek-test",
      enforceAccess: false,
      actor: {
        userId: "user_alice",
        username: "alice"
      },
      persistence
    });
    assert.equal(aliceResolution.config.apiKey, "");

    const runtimeResolution = await createAipLlmProviderConfig({
      appRoot,
      modelId: "deepseek-test",
      enforceAccess: false,
      persistence
    });
    assert.equal(runtimeResolution.config.apiKey, "");
  });

  it("keeps chat and embedding model defaults separate", async () => {
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "deepseek-test",
      defaultEmbeddingModelId: "embedding-test",
      registeredModels: [
        {
          id: "deepseek-test",
          kind: "chat",
          displayName: "DeepSeek Test",
          provider: "deepseek",
          model: "deepseek-test",
          status: "enabled",
          capabilities: ["chat", "embeddings"],
          updatedAt: new Date(0).toISOString()
        },
        {
          id: "embedding-test",
          kind: "embedding",
          displayName: "Embedding Test",
          provider: "openai",
          model: "embedding-test",
          status: "enabled",
          capabilities: ["chat", "embeddings"],
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, {}, persistence);

    const settings = await readAipControlSettings(appRoot, {}, persistence);
    assert.deepEqual(settings.registeredModels.find((model) => model.id === "deepseek-test")?.capabilities, ["chat"]);
    assert.deepEqual(settings.registeredModels.find((model) => model.id === "embedding-test")?.capabilities, ["embeddings"]);

    const effective = buildEffectiveAipControlSettings(settings);
    assert.equal(effective.defaultChatModel, "deepseek-test");
    assert.equal(effective.defaultEmbeddingModel, "embedding-test");
    assert.deepEqual(effective.chatModelOptions, ["deepseek-test"]);
    assert.deepEqual(effective.embeddingModelOptions, ["embedding-test"]);

    await assert.rejects(
      () => createAipLlmProviderConfig({
        appRoot,
        modelId: "embedding-test",
        enforceAccess: true,
        persistence
      }),
      /AIP chat model is not registered: embedding-test/
    );
  });

  it("treats Omni as an explicit model kind on the conversational runtime path", async () => {
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "minicpm-omni",
      providerConnections: [{
        id: "openai_compatible-omni",
        kind: "omni",
        provider: "openai_compatible",
        displayName: "OpenAI-compatible Omni",
        status: "enabled",
        apiBase: "http://203.0.113.10:9100/v1",
        authMode: "none",
        updatedAt: new Date(0).toISOString()
      }],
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
    }, {}, persistence);

    const settings = await readAipControlSettings(appRoot, {}, persistence);
    const effective = buildEffectiveAipControlSettings(settings);
    const resolution = await createAipLlmProviderConfig({
      appRoot,
      modelId: "minicpm-omni",
      enforceAccess: false,
      persistence
    });

    assert.equal(settings.registeredModels[0]?.kind, "omni");
    assert.equal(effective.defaultChatModel, "minicpm-omni");
    assert.deepEqual(effective.chatModelOptions, ["minicpm-omni"]);
    assert.equal(resolution.selectedModel?.kind, "omni");
    assert.equal(resolution.config.model, "MiniCPM-o-4_5-awq");
    assert.equal(resolution.config.apiBase, "http://203.0.113.10:9100/v1");
    assert.equal(settings.providerConnections[0]?.authMode, "none");
    assert.equal(resolution.config.authMode, "none");
    assert.equal(effective.configuredProviderConnectionCount, 1);
  });

  it("uses the model resource registry default chat model without an experimental runtime gate", async () => {
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      allowExperimentalModels: false,
      defaultChatModelId: "deepseek-v4-pro",
      defaultEmbeddingModelId: "embedding-test",
      registeredModels: [
        {
          id: "deepseek-v4-pro",
          kind: "chat",
          displayName: "DeepSeek V4 Pro",
          provider: "deepseek",
          model: "deepseek-v4-pro",
          status: "enabled",
          apiBase: "https://api.deepseek.com",
          capabilities: ["chat"],
          updatedAt: new Date(0).toISOString()
        },
        {
          id: "deepseek-v4-flash",
          kind: "chat",
          displayName: "DeepSeek V4 Flash",
          provider: "deepseek",
          model: "deepseek-v4-flash",
          status: "enabled",
          experimental: true,
          apiBase: "https://api.deepseek.com",
          capabilities: ["chat"],
          updatedAt: new Date(0).toISOString()
        },
        {
          id: "embedding-test",
          kind: "embedding",
          displayName: "Embedding Test",
          provider: "openai",
          model: "embedding-test",
          status: "enabled",
          apiBase: "https://api.openai.com/v1",
          capabilities: ["embeddings"],
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, {}, persistence);

    const modelResources = createPlatformModelResourceRegistryService({
      appRoot,
      persistence,
      seedSettings: () => readAipControlSettings(appRoot, {}, persistence)
    });
    const settings = await readAipControlSettings(appRoot, {}, persistence);
    await modelResources.replaceFromAipControlSettings({
      ...settings,
      defaultChatModelId: "deepseek-v4-flash"
    }, "admin", TEST_TENANT);

    const resolution = await createAipLlmProviderConfig({
      appRoot,
      persistence,
      modelResources,
      modelId: undefined,
      enforceAccess: true
    });

    assert.equal(resolution.selectedModel?.id, "deepseek-v4-flash");
    assert.equal(resolution.config.model, "deepseek-v4-flash");
    assert.equal(resolution.config.thinkingMode, "disabled");
  });

  it("commits AIP settings and the model resource registry in one write batch", async () => {
    const updatedAt = new Date(0).toISOString();
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "chat-primary",
      registeredModels: ["chat-primary", "chat-alternate"].map((model) => ({
        id: model,
        kind: "chat" as const,
        displayName: model,
        provider: "openai_compatible" as const,
        providerConnectionId: "chat-provider",
        model,
        status: "enabled" as const,
        apiBase: "https://chat.example.test/v1",
        capabilities: ["chat" as const],
        updatedAt
      }))
    }, {}, persistence);
    const initialSettings = await readAipControlSettings(appRoot, {}, persistence);
    const baseModelResources = createPlatformModelResourceRegistryService({
      appRoot,
      persistence,
      seedSettings: () => readAipControlSettings(appRoot, {}, persistence)
    });
    await baseModelResources.replaceFromAipControlSettings(initialSettings, "admin", TEST_TENANT);
    const beforeRegistry = await baseModelResources.registry(TEST_TENANT);
    let attemptedKinds: string[] = [];
    const failingPersistence = new Proxy(persistence, {
      get(target, property, receiver) {
        if (property === "writeBatch") {
          return async (operations: Parameters<PlatformPersistenceService["writeBatch"]>[0]) => {
            const kinds = operations.map((operation) => operation.kind);
            if (kinds.includes("aip-control.settings.upsert")) {
              attemptedKinds = kinds;
              throw new Error("simulated combined settings failure");
            }
            return target.writeBatch(operations);
          };
        }
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
    const failingModelResources = createPlatformModelResourceRegistryService({
      appRoot,
      persistence: failingPersistence,
      seedSettings: () => readAipControlSettings(appRoot, {}, persistence)
    });
    const alternateChatModel = initialSettings.registeredModels.find((model) =>
      model.id !== initialSettings.defaultChatModelId && (model.kind === "chat" || model.kind === "omni")
    );
    assert.ok(alternateChatModel);

    await assert.rejects(
      writeAipControlSettings(appRoot, {
        actor: "admin",
        defaultChatModelId: alternateChatModel.id
      }, {}, failingPersistence, failingModelResources),
      /simulated combined settings failure/
    );

    assert.equal(attemptedKinds.includes("aip-control.settings.upsert"), true);
    assert.equal(attemptedKinds.includes("model-resource-registry.upsert"), true);
    assert.equal((await readAipControlSettings(appRoot, {}, persistence)).defaultChatModelId, initialSettings.defaultChatModelId);
    assert.deepEqual(await baseModelResources.registry(TEST_TENANT), beforeRegistry);
  });

  it("defaults MiMo chat models to non-thinking and preserves an explicit override", async () => {
    const initial = await readAipControlSettings(appRoot, {}, persistence);
    const baseModel = {
      id: "xiaomi-mimo-v2-5",
      kind: "chat" as const,
      displayName: "Xiaomi MiMo 2.5",
      provider: "openai_compatible" as const,
      providerConnectionId: "xiaomi-mimo",
      model: "mimo-v2.5",
      status: "enabled" as const,
      apiBase: "https://api.xiaomimimo.com/v1",
      capabilities: ["chat" as const],
      updatedAt: new Date(0).toISOString()
    };
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      registeredModels: [...initial.registeredModels, baseModel]
    }, {}, persistence);

    const defaultResolution = await createAipLlmProviderConfig({
      appRoot,
      persistence,
      modelId: baseModel.id,
      enforceAccess: false
    });
    assert.equal(defaultResolution.config.thinkingMode, "disabled");

    await writeAipControlSettings(appRoot, {
      actor: "admin",
      registeredModels: [...initial.registeredModels, { ...baseModel, thinkingMode: "enabled" as const }]
    }, {}, persistence);
    const enabledResolution = await createAipLlmProviderConfig({
      appRoot,
      persistence,
      modelId: baseModel.id,
      enforceAccess: false
    });
    assert.equal(enabledResolution.config.thinkingMode, "enabled");
  });

  it("maps the governed Qwen thinking switch to chat-template control", async () => {
    const initial = await readAipControlSettings(appRoot, {}, persistence);
    const qwenModel = {
      id: "Qwen3.8-27B-AEON-ULTIMATE-UNCENSORED-NVFP4",
      kind: "chat" as const,
      displayName: "Qwen 3.8 27B",
      provider: "openai_compatible" as const,
      model: "local",
      status: "enabled" as const,
      apiBase: "http://192.168.71.69:8000/v1",
      capabilities: ["chat" as const, "reasoning" as const],
      updatedAt: new Date(0).toISOString()
    };
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      registeredModels: [...initial.registeredModels, qwenModel]
    }, {}, persistence);

    const disabled = await createAipLlmProviderConfig({
      appRoot,
      persistence,
      modelId: qwenModel.id,
      enforceAccess: false
    });
    assert.equal(disabled.config.thinkingMode, "disabled");
    assert.equal(disabled.config.chatTemplateThinkingControl, true);

    await writeAipControlSettings(appRoot, {
      actor: "admin",
      registeredModels: [...initial.registeredModels, { ...qwenModel, thinkingMode: "enabled" as const }]
    }, {}, persistence);
    const enabled = await createAipLlmProviderConfig({
      appRoot,
      persistence,
      modelId: qwenModel.id,
      enforceAccess: false
    });
    assert.equal(enabled.config.thinkingMode, "enabled");
    assert.equal(enabled.config.chatTemplateThinkingControl, true);
  });

  it("aborts AIP embedding provider requests with the caller signal", async () => {
    let requestClosed = false;
    let markReceived!: () => void;
    const receivedRequest = new Promise<void>((resolve) => {
      markReceived = resolve;
    });
    const server = createServer((request, response) => {
      markReceived();
      request.on("close", () => {
        requestClosed = true;
      });
      response.setHeader("Content-Type", "application/json");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const controller = new AbortController();
    const abortError = new Error("embedding cancelled");
    const promise = requestAipEmbedding({
      provider: "openai",
      model: "embedding-test",
      apiBase: `http://127.0.0.1:${address.port}`,
      apiPath: "/embeddings",
      requestFormat: "openai",
      apiKey: "sk-test",
      timeoutMs: 30_000
    }, "cancel this embedding", {
      signal: controller.signal
    });
    await receivedRequest;
    controller.abort(abortError);

    try {
      await assert.rejects(promise, (error) => {
        const message = error instanceof Error ? error.message : String(error);
        return error === abortError || /embedding cancelled|abort/i.test(message);
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.equal(requestClosed, true);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  });

  it("rejects oversized AIP embedding responses before buffering the body", async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, {
        "Content-Type": "application/json",
        "Content-Length": String(AIP_EMBEDDING_MAX_RESPONSE_BYTES + 1)
      });
      response.end("{}");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      await assert.rejects(() => requestAipEmbedding({
        provider: "openai",
        model: "embedding-test",
        apiBase: `http://127.0.0.1:${address.port}`,
        apiPath: "/embeddings",
        requestFormat: "openai",
        apiKey: "sk-test",
        timeoutMs: 5_000
      }, "bounded embedding"), new RegExp(`exceeded ${AIP_EMBEDDING_MAX_RESPONSE_BYTES} bytes`));
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it("does not forward AIP embedding credentials through provider redirects", async () => {
    let redirectedRequests = 0;
    const server = createServer((request, response) => {
      if (request.url === "/redirected") {
        redirectedRequests += 1;
        response.end(JSON.stringify({ data: [{ embedding: [1] }] }));
        return;
      }
      response.writeHead(307, { Location: "/redirected" });
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      await assert.rejects(() => requestAipEmbedding({
        provider: "openai",
        model: "embedding-test",
        apiBase: `http://127.0.0.1:${address.port}`,
        apiPath: "/embeddings",
        requestFormat: "openai",
        apiKey: "embedding-secret",
        timeoutMs: 5_000
      }, "do not redirect"));
      assert.equal(redirectedRequests, 0);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it("treats OpenAI-compatible reasoning responses with empty content as a successful LLM probe", async () => {
    const server = createServer((_request, response) => {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({
        choices: [{
          finish_reason: "stop",
          message: {
            role: "assistant",
            content: null,
            reasoning_content: "checked connectivity"
          }
        }],
        usage: {
          prompt_tokens: 4,
          completion_tokens: 2,
          total_tokens: 6
        }
      }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      await writeAipControlSettings(appRoot, {
        actor: "admin",
        defaultChatModelId: "deepseek-reasoning-test",
        defaultEmbeddingModelId: "embedding-test",
        registeredModels: [
          {
            id: "deepseek-reasoning-test",
            kind: "chat",
            displayName: "DeepSeek Reasoning Test",
            provider: "deepseek",
            model: "deepseek-reasoning-test",
            status: "enabled",
            apiBase: `http://127.0.0.1:${address.port}`,
            capabilities: ["chat", "reasoning"],
            updatedAt: new Date(0).toISOString()
          },
          {
            id: "embedding-test",
            kind: "embedding",
            displayName: "Embedding Test",
            provider: "local",
            model: "embedding-test",
            status: "enabled",
            apiBase: "http://127.0.0.1:1",
            capabilities: ["embeddings"],
            updatedAt: new Date(0).toISOString()
          }
        ]
      }, {}, persistence);
      await writeAipModelCredential(appRoot, "deepseek-reasoning-test", {
        apiKey: "sk-reasoning-test",
        scope: "platform"
      }, {
        userId: "admin",
        username: "admin"
      }, {}, persistence);

      const response = await testAipLlmConnection(appRoot, {
        modelId: "deepseek-reasoning-test",
        consumer: "aip-control",
        prompt: "Reply with exactly: pong"
      }, undefined, {}, persistence);

      assert.equal(response.ok, true);
      assert.equal(response.status, "ready");
      assert.equal(response.contentPreview, "Connection succeeded; provider returned an empty assistant message.");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it("probes draft AIP settings without persisting them", async () => {
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "saved-chat",
      defaultEmbeddingModelId: "embedding-test",
      registeredModels: [
        {
          id: "saved-chat",
          kind: "chat",
          displayName: "Saved Chat",
          provider: "openai_compatible",
          model: "saved-chat",
          status: "enabled",
          apiBase: "http://127.0.0.1:1",
          capabilities: ["chat"],
          updatedAt: new Date(0).toISOString()
        },
        {
          id: "embedding-test",
          kind: "embedding",
          displayName: "Embedding Test",
          provider: "local",
          model: "embedding-test",
          status: "enabled",
          apiBase: "http://127.0.0.1:1",
          capabilities: ["embeddings"],
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, {}, persistence);

    const response = await testAipLlmConnection(appRoot, {
      modelId: "draft-chat",
      consumer: "aip-control",
      dryRun: true,
      settings: {
        defaultChatModelId: "draft-chat",
        registeredModels: [
          {
            id: "draft-chat",
            kind: "chat",
            displayName: "Draft Chat",
            provider: "openai_compatible",
            model: "draft-chat",
            status: "enabled",
            apiBase: "http://127.0.0.1:2",
            capabilities: ["chat"],
            updatedAt: new Date(1).toISOString()
          }
        ]
      }
    }, undefined, {}, persistence);

    assert.equal(response.ok, true);
    assert.equal(response.modelId, "draft-chat");
    assert.equal(response.model, "draft-chat");
    assert.equal(response.apiBase, "http://127.0.0.1:2");

    const persisted = await readAipControlSettings(appRoot, {}, persistence);
    assert.equal(persisted.defaultChatModelId, "saved-chat");
    assert.equal(persisted.registeredModels.some((model) => model.id === "draft-chat"), false);
  });

  it("normalizes optional model pricing and rate limit metadata", async () => {
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "priced-chat",
      defaultEmbeddingModelId: "embedding-test",
      registeredModels: [
        {
          id: "priced-chat",
          kind: "chat",
          displayName: "Priced Chat",
          provider: "openai",
          model: "gpt-priced",
          status: "enabled",
          capabilities: ["chat", "tools"],
          pricing: {
            currency: "USD",
            inputUsdPerMillionTokens: 2.5,
            outputUsdPerMillionTokens: 10
          },
          rateLimits: {
            requestsPerMinute: 120,
            tokensPerMinute: 200000,
            concurrentRequests: 8,
            estimatedCostUsdPerHour: 1.25,
            estimatedCostUsdPerDay: 12.5,
            estimatedCostUsdPerMonth: 250,
            userEstimatedCostUsdPerDay: 5,
            userEstimatedCostUsdPerMonth: 100,
            teamEstimatedCostUsdPerDay: 25,
            teamEstimatedCostUsdPerMonth: 500,
            organizationEstimatedCostUsdPerDay: 50,
            organizationEstimatedCostUsdPerMonth: 1000
          },
          updatedAt: new Date(0).toISOString()
        },
        {
          id: "embedding-test",
          kind: "embedding",
          displayName: "Embedding Test",
          provider: "openai",
          model: "embedding-test",
          status: "enabled",
          capabilities: ["embeddings"],
          pricing: {
            currency: "USD",
            inputUsdPerMillionTokens: 0,
            outputUsdPerMillionTokens: -1
          },
          rateLimits: {
            requestsPerMinute: 0,
            tokensPerMinute: -1,
            concurrentRequests: 2
          },
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, {}, persistence);

    const settings = await readAipControlSettings(appRoot, {}, persistence);
    const chat = settings.registeredModels.find((model) => model.id === "priced-chat");
    const embedding = settings.registeredModels.find((model) => model.id === "embedding-test");

    assert.deepEqual(chat?.pricing, {
      currency: "USD",
      inputUsdPerMillionTokens: 2.5,
      outputUsdPerMillionTokens: 10
    });
    assert.deepEqual(chat?.rateLimits, {
      requestsPerMinute: 120,
      tokensPerMinute: 200000,
      concurrentRequests: 8,
      estimatedCostUsdPerHour: 1.25,
      estimatedCostUsdPerDay: 12.5,
      estimatedCostUsdPerMonth: 250,
      userEstimatedCostUsdPerDay: 5,
      userEstimatedCostUsdPerMonth: 100,
      teamEstimatedCostUsdPerDay: 25,
      teamEstimatedCostUsdPerMonth: 500,
      organizationEstimatedCostUsdPerDay: 50,
      organizationEstimatedCostUsdPerMonth: 1000
    });
    assert.equal(embedding?.pricing, undefined);
    assert.deepEqual(embedding?.rateLimits, {
      concurrentRequests: 2
    });
  });

  it("probes local embedding models through the embeddings text adapter", async () => {
    const calls: Array<{ url?: string; body: unknown; authorization?: string }> = [];
    const server = createServer((request, response) => {
      let raw = "";
      request.setEncoding("utf8");
      request.on("data", (chunk) => {
        raw += chunk;
      });
      request.on("end", () => {
        calls.push({
          url: request.url,
          body: raw ? JSON.parse(raw) : null,
          authorization: request.headers.authorization
        });
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({
          object: "list",
          model: "google/siglip2-base-patch16-224",
          modality: "text",
          dim: 3,
          data: [{ embedding: [0.1, 0.2, 0.3] }]
        }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      assert.equal(typeof address, "object");
      const apiBase = `http://127.0.0.1:${address && typeof address === "object" ? address.port : 0}`;
      const previousEmbeddingApiBase = process.env.AIP_EMBEDDING_API_BASE;
      const previousEmbeddingApiPath = process.env.AIP_EMBEDDING_API_PATH;
      await writeAipControlSettings(appRoot, {
        actor: "admin",
        defaultChatModelId: "deepseek-test",
        defaultEmbeddingModelId: "local-embedding-test",
        registeredModels: [
          {
            id: "deepseek-test",
            kind: "chat",
            displayName: "DeepSeek Test",
            provider: "deepseek",
            model: "deepseek-test",
            status: "enabled",
            capabilities: ["chat"],
            updatedAt: new Date(0).toISOString()
          },
          {
            id: "local-embedding-test",
            kind: "embedding",
            displayName: "Local Embedding Test",
            provider: "local",
            model: "google/siglip2-base-patch16-224",
            status: "enabled",
            apiBase,
            apiPath: "/custom/embed",
            requestFormat: "input_only",
            capabilities: ["embeddings"],
            updatedAt: new Date(0).toISOString()
          }
        ]
      }, {}, persistence);

      process.env.AIP_EMBEDDING_API_BASE = "http://127.0.0.1:1";
      process.env.AIP_EMBEDDING_API_PATH = "/should-not-override-model-resource";
      await writeAipModelCredential(appRoot, "local-embedding-test", {
        apiKey: "selected-model-key",
        scope: "platform"
      }, {
        userId: "admin",
        username: "admin"
      }, {}, persistence);

      process.env.AIP_EMBEDDING_API_KEY = "wrong-env-key";
      try {
        const response = await testAipLlmConnection(appRoot, {
          modelId: "local-embedding-test",
          consumer: "aip-control",
          prompt: "bearing failure"
        }, undefined, {}, persistence);

        assert.equal(response.ok, true);
        assert.equal(response.status, "ready");
        assert.equal(response.model, "google/siglip2-base-patch16-224");
        assert.equal(response.contentPreview, "Embedding probe returned 3 dimensions.");
        assert.equal(calls.length, 1);
        assert.equal(calls[0]?.url, "/custom/embed");
        assert.deepEqual(calls[0]?.body, { input: "bearing failure" });
        assert.equal(calls[0]?.authorization, "Bearer selected-model-key");
      } finally {
        if (previousEmbeddingApiBase === undefined) {
          delete process.env.AIP_EMBEDDING_API_BASE;
        } else {
          process.env.AIP_EMBEDDING_API_BASE = previousEmbeddingApiBase;
        }
        if (previousEmbeddingApiPath === undefined) {
          delete process.env.AIP_EMBEDDING_API_PATH;
        } else {
          process.env.AIP_EMBEDDING_API_PATH = previousEmbeddingApiPath;
        }
      }
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it("does not resolve embeddings from legacy env when no embedding model is registered", async () => {
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "deepseek-test",
      defaultEmbeddingModelId: "missing-embedding",
      registeredModels: [
        {
          id: "deepseek-test",
          kind: "chat",
          displayName: "DeepSeek Test",
          provider: "deepseek",
          model: "deepseek-test",
          status: "enabled",
          capabilities: ["chat"],
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, {}, persistence);

    process.env.AIP_EMBEDDING_API_BASE = "http://127.0.0.1:1";
    process.env.AIP_EMBEDDING_API_PATH = "/legacy-env-embedding";
    process.env.AIP_EMBEDDING_API_KEY = "legacy-env-key";
    process.env.OPENAI_API_KEY = "legacy-openai-key";

    await assert.rejects(
      () => createAipEmbeddingProviderConfig({
        appRoot,
        persistence,
        modelId: "runtime-default",
        enforceAccess: false
      }),
      /AIP embedding model is not registered/
    );
  });

  it("inherits provider connection API bases and still rejects missing provider endpoints", async () => {
    const updatedAt = new Date(0).toISOString();
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "deepseek-test",
      defaultEmbeddingModelId: "embedding-test",
      providerConnections: [{
        id: "deepseek",
        kind: "chat",
        provider: "deepseek",
        displayName: "DeepSeek",
        status: "enabled",
        apiBase: "https://api.deepseek.example",
        updatedAt
      }],
      registeredModels: [
        {
          id: "deepseek-test",
          kind: "chat",
          displayName: "DeepSeek Test",
          provider: "deepseek",
          providerConnectionId: "deepseek",
          model: "deepseek-test",
          status: "enabled",
          capabilities: ["chat"],
          updatedAt
        },
        {
          id: "embedding-test",
          kind: "embedding",
          displayName: "Embedding Test",
          provider: "local",
          model: "embedding-test",
          status: "enabled",
          apiPath: "/embeddings",
          requestFormat: "input_only",
          capabilities: ["embeddings"],
          updatedAt
        }
      ]
    }, {}, persistence);

    const chatConfig = await createAipLlmProviderConfig({
      appRoot,
      persistence,
      modelId: "deepseek-test",
      enforceAccess: false
    });
    assert.equal(chatConfig.config.apiBase, "https://api.deepseek.example");
    await assert.rejects(
      () => createAipEmbeddingProviderConfig({
        appRoot,
        persistence,
        modelId: "embedding-test",
        enforceAccess: false
      }),
      /AIP embedding model is missing API base: embedding-test/
    );
  });

  it("stores new credentials without requiring environment variables", async () => {
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "deepseek-test",
      defaultEmbeddingModelId: "embedding-test",
      registeredModels: [
        {
          id: "deepseek-test",
          kind: "chat",
          displayName: "DeepSeek Test",
          provider: "deepseek",
          model: "deepseek-test",
          status: "enabled",
          apiBase: "https://api.deepseek.com",
          capabilities: ["chat"],
          updatedAt: new Date(0).toISOString()
        },
        {
          id: "embedding-test",
          kind: "embedding",
          displayName: "Embedding Test",
          provider: "openai",
          model: "embedding-test",
          status: "enabled",
          apiBase: "https://api.openai.com/v1",
          capabilities: ["embeddings"],
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, {}, persistence);

    const result = await writeAipModelCredential(appRoot, "deepseek-test", {
        apiKey: "sk-secret-test",
        scope: "user"
      }, {
        userId: "admin",
        username: "admin"
      }, {}, persistence);
    assert.equal(result.credentialRef.status, "configured");

    const resolution = await createAipLlmProviderConfig({
      appRoot,
      persistence,
      modelId: "deepseek-test",
      actor: { userId: "admin", username: "admin" },
      enforceAccess: false
    });
    assert.equal(resolution.config.apiKey, "sk-secret-test");
  });

  it("round-trips an independently governed speech model through the model resource registry", async () => {
    const updatedAt = new Date(0).toISOString();
    const modelResources = createPlatformModelResourceRegistryService({
      appRoot,
      persistence,
      seedSettings: () => readAipControlSettings(appRoot, {}, persistence)
    });
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultSpeechModelId: "cosyvoice-tts",
      providerConnections: [{
        id: "cosyvoice",
        kind: "speech",
        provider: "openai_compatible",
        displayName: "CosyVoice",
        status: "enabled",
        apiBase: "http://203.0.113.10:9101/v1",
        updatedAt
      }],
      registeredModels: [{
        id: "cosyvoice-tts",
        kind: "speech",
        displayName: "CosyVoice TTS",
        provider: "openai_compatible",
        providerConnectionId: "cosyvoice",
        model: "CosyVoice-300M-SFT",
        status: "enabled",
        apiPath: "/audio/speech",
        speech: { defaultVoice: "中文女", responseFormat: "wav", speed: 1 },
        capabilities: ["speech_synthesis"],
        updatedAt
      }]
    }, {}, persistence, modelResources);

    const settings = await readAipControlSettings(appRoot, {}, persistence, modelResources);
    assert.equal(settings.defaultSpeechModelId, "cosyvoice-tts");
    assert.deepEqual(settings.registeredModels[0]?.speech, {
      defaultVoice: "中文女",
      responseFormat: "wav",
      speed: 1
    });
    const resolution = await createAipSpeechProviderConfig({
      appRoot,
      persistence,
      modelResources,
      modelId: "runtime-default",
      enforceAccess: false
    });
    assert.equal(resolution.config.apiBase, "http://203.0.113.10:9101/v1");
    assert.equal(resolution.config.apiPath, "/audio/speech");
    assert.equal(resolution.config.defaultVoice, "中文女");
  });

  it("calls an OpenAI-compatible speech endpoint and returns binary audio metadata", async () => {
    let observedAuthorization = "";
    let observedBody: Record<string, unknown> | undefined;
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      observedAuthorization = String(request.headers.authorization ?? "");
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        observedBody = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
        response.statusCode = 200;
        response.setHeader("Content-Type", "audio/wav");
        response.end(Buffer.from("RIFF-test"));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      const result = await requestAipSpeech({
        provider: "openai_compatible",
        model: "CosyVoice-300M-SFT",
        apiBase: `http://127.0.0.1:${String(address.port)}/v1`,
        apiPath: "/audio/speech",
        apiKey: "speech-secret",
        defaultVoice: "中文女",
        responseFormat: "wav",
        speed: 1,
        timeoutMs: 5_000
      }, "你好");
      assert.equal(observedAuthorization, "Bearer speech-secret");
      assert.deepEqual(observedBody, {
        model: "CosyVoice-300M-SFT",
        input: "你好",
        voice: "中文女",
        speed: 1,
        response_format: "wav"
      });
      assert.equal(result.contentType, "audio/wav");
      assert.equal(Buffer.from(result.audio).toString("utf8"), "RIFF-test");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it("rejects oversized AIP speech audio before buffering the body", async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, {
        "Content-Type": "audio/wav",
        "Content-Length": String(AIP_SPEECH_AUDIO_MAX_RESPONSE_BYTES + 1)
      });
      response.end("RIFF");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      await assert.rejects(() => requestAipSpeech({
        provider: "openai_compatible",
        model: "speech-test",
        apiBase: `http://127.0.0.1:${address.port}`,
        apiPath: "/audio/speech",
        apiKey: "speech-secret",
        defaultVoice: "test",
        responseFormat: "wav",
        speed: 1,
        timeoutMs: 5_000
      }, "bounded speech"), new RegExp(`exceeded ${AIP_SPEECH_AUDIO_MAX_RESPONSE_BYTES} bytes`));
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it("does not forward AIP speech credentials through provider redirects", async () => {
    let redirectedRequests = 0;
    const server = createServer((request, response) => {
      if (request.url === "/redirected") {
        redirectedRequests += 1;
        response.end("RIFF");
        return;
      }
      response.writeHead(307, { Location: "/redirected" });
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      await assert.rejects(() => requestAipSpeech({
        provider: "openai_compatible",
        model: "speech-test",
        apiBase: `http://127.0.0.1:${address.port}`,
        apiPath: "/audio/speech",
        apiKey: "speech-secret",
        authMode: "api_key_header",
        defaultVoice: "test",
        responseFormat: "wav",
        speed: 1,
        timeoutMs: 5_000
      }, "不要重定向"));
      assert.equal(redirectedRequests, 0);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});
