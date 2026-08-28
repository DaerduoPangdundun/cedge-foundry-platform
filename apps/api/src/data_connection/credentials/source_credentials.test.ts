import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSourceCredentialRotateRequest
} from "#shared/data-connection";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformSecretStore } from "../../platform/secrets/platform_secret_store.js";
import {
  deleteDataConnectionSourceCredential,
  listDataConnectionSourceCredentials,
  rotateDataConnectionSourceCredential
} from "./source_credentials.js";

const TEST_SCOPE = { projectId: "project-one", organizationId: "org-one", spaceId: "space-one" } as const;

describe("data connection source credentials", () => {
  it("stores configured REST API keys in the platform secret boundary", async () => {
    const store = createPlatformSecretStore("D:\\foundry_platform", {}, createMemoryPlatformPersistence());
    const registry = registryWithSource({
      id: "project-rest-api",
      kind: "rest-api",
      authMode: "api_key",
      projectBindings: [{
        projectId: "project-one",
        resourceId: "project-rest-api",
        resourceType: "data_connection_source",
        origin: "configured_source"
      }]
    });
    registry.sourceTypes = [{
      id: "rest-api",
      name: "REST API",
      family: "api",
      status: "generally_available",
      description: "REST API",
      icon: "cloud",
      capabilities: ["read"],
      workerSupport: ["foundry_worker"],
      setupRequirements: [],
      configuration: {
        version: "1",
        connectionModes: ["direct"],
        defaultConnectionMode: "direct",
        fields: [],
        credentialModes: [{
          id: "apiKey",
          label: "API key",
          fields: [{ key: "apiKey", label: "API key", type: "secret", required: true }]
        }]
      }
    }];

    const rotated = await rotateDataConnectionSourceCredential(store, registry, {
      sourceId: "project-rest-api",
      values: { apiKey: "rest-api-secret" }
    }, TEST_SCOPE);

    assert.equal(rotated.ok, true);
    assert.equal(rotated.credential.status, "configured");
    assert.equal(await store.getSecret(rotated.credential.secretRef!.ref, TEST_SCOPE), JSON.stringify({ apiKey: "rest-api-secret" }));
    assert.equal(JSON.stringify(rotated).includes("rest-api-secret"), false);
  });

  it("stores source credentials through platform secrets and reports rotation state without secret material", async () => {
    const store = createPlatformSecretStore("D:\\foundry_platform", {}, createMemoryPlatformPersistence());
    const registry = registryWithSource({
      id: "source-postgres",
      name: "PostgreSQL source",
      authMode: "basic",
      credentialRotation: {
        intervalDays: 30,
        warnBeforeDays: 7
      }
    });

    const missing = await listDataConnectionSourceCredentials(
      store,
      registry,
      TEST_SCOPE,
      new Date("2026-06-19T00:00:00.000Z")
    );
    assert.equal(missing.ok, false);
    assert.equal(missing.summary.missing, 1);
    assert.equal(missing.credentials[0]?.status, "missing");
    assert.equal(missing.credentials[0]?.secretRef?.ref, "data-connection:project:project-one:source:source-postgres:credential");
    await store.putSecret({
      ref: missing.credentials[0]!.secretRef!.ref,
      scope: "user",
      purpose: "data_connection_credential",
      value: "user-scope-secret",
      actor: { username: "operator" }
    }, TEST_SCOPE);
    const stillMissing = await listDataConnectionSourceCredentials(
      store,
      registry,
      TEST_SCOPE,
      new Date("2026-06-19T00:00:00.000Z")
    );
    assert.equal(stillMissing.credentials[0]?.status, "missing");

    const rotated = await rotateDataConnectionSourceCredential(
      store,
      registry,
      {
        sourceId: "source-postgres",
        value: "super-secret-password",
        requestedBy: "operator",
        projectId: "project-one",
        scope: "user"
      } as unknown as DataConnectionSourceCredentialRotateRequest,
      TEST_SCOPE,
      new Date("2026-06-19T00:00:00.000Z")
    );
    assert.equal(rotated.ok, true);
    assert.equal(rotated.credential.status, "configured");
    assert.equal(rotated.credential.secretRef?.scope, "platform");
    assert.equal(JSON.stringify(rotated).includes("super-secret-password"), false);
    const lastRotatedAt = new Date(rotated.credential.rotation?.lastRotatedAt ?? rotated.generatedAt);

    const due = await listDataConnectionSourceCredentials(
      store,
      registry,
      TEST_SCOPE,
      addDays(lastRotatedAt, 24)
    );
    assert.equal(due.credentials[0]?.status, "rotation_due");
    assert.equal(due.summary.rotationDue, 1);
    assert.equal(JSON.stringify(due).includes("super-secret-password"), false);

    const expired = await listDataConnectionSourceCredentials(
      store,
      registry,
      TEST_SCOPE,
      addDays(lastRotatedAt, 31)
    );
    assert.equal(expired.credentials[0]?.status, "expired");
    assert.equal(expired.summary.expired, 1);
    assert.equal(expired.ok, false);
  });

  it("preserves configured PostgreSQL credential structure during rotation", async () => {
    const store = createPlatformSecretStore("D:\\foundry_platform", {}, createMemoryPlatformPersistence());
    const registry = registryWithSource({
      id: "project-postgres",
      projectBindings: [{
        projectId: "project-one",
        resourceId: "project-postgres",
        resourceType: "data_connection_source",
        origin: "configured_source"
      }]
    });
    registry.sourceTypes = [{
      id: "postgresql",
      name: "PostgreSQL",
      family: "database",
      status: "generally_available",
      description: "PostgreSQL",
      icon: "database",
      capabilities: ["read"],
      workerSupport: ["foundry_worker"],
      setupRequirements: [],
      configuration: {
        version: "2",
        connectionModes: ["direct"],
        defaultConnectionMode: "direct",
        fields: [],
        credentialModes: [{
          id: "username_password",
          label: "Username and password",
          fields: [
            { key: "username", label: "Username", type: "string", required: true },
            { key: "password", label: "Password", type: "secret", required: true }
          ]
        }]
      }
    }];

    await assert.rejects(
      rotateDataConnectionSourceCredential(store, registry, { sourceId: "project-postgres", value: "plain-password" }, TEST_SCOPE),
      /credential value is required/
    );
    await assert.rejects(
      rotateDataConnectionSourceCredential(store, registry, { sourceId: "project-postgres", values: { username: "reader" } }, TEST_SCOPE),
      /credential field is required: password/
    );
    const rotated = await rotateDataConnectionSourceCredential(store, registry, {
      sourceId: "project-postgres",
      values: { username: "reader", password: "rotated-secret" }
    }, TEST_SCOPE);

    assert.equal(rotated.ok, true);
    assert.equal(await store.getSecret(rotated.credential.secretRef!.ref, TEST_SCOPE), JSON.stringify({ username: "reader", password: "rotated-secret" }));
    assert.equal(JSON.stringify(rotated).includes("rotated-secret"), false);
    assert.equal(await deleteDataConnectionSourceCredential(store, "project-postgres", TEST_SCOPE), true);
    assert.equal(await store.getSecret(rotated.credential.secretRef!.ref, TEST_SCOPE), null);
    assert.equal(await deleteDataConnectionSourceCredential(store, "project-postgres", TEST_SCOPE), false);
  });

  it("isolates the same project source credential across tenants", async () => {
    const store = createPlatformSecretStore("D:\\foundry_platform", {}, createMemoryPlatformPersistence());
    const registry = registryWithSource({ id: "shared-source", authMode: "api_key" });
    const tenantOne = { projectId: "shared-project", organizationId: "org-one", spaceId: "space-one" };
    const tenantTwo = { projectId: "shared-project", organizationId: "org-two", spaceId: "space-two" };

    const first = await rotateDataConnectionSourceCredential(
      store,
      registry,
      { sourceId: "shared-source", value: "tenant-one-secret" },
      tenantOne
    );
    const second = await rotateDataConnectionSourceCredential(
      store,
      registry,
      { sourceId: "shared-source", value: "tenant-two-secret" },
      tenantTwo
    );
    const ref = first.credential.secretRef!.ref;

    assert.equal(ref, second.credential.secretRef!.ref);
    assert.equal(await store.getSecret(ref, tenantOne), "tenant-one-secret");
    assert.equal(await store.getSecret(ref, tenantTwo), "tenant-two-secret");
    assert.equal((await listDataConnectionSourceCredentials(store, registry, tenantOne)).summary.configured, 1);
    assert.equal((await listDataConnectionSourceCredentials(store, registry, tenantTwo)).summary.configured, 1);
    assert.equal(await deleteDataConnectionSourceCredential(store, "shared-source", tenantOne), true);
    assert.equal(await store.getSecret(ref, tenantOne), null);
    assert.equal(await store.getSecret(ref, tenantTwo), "tenant-two-secret");
  });
});

function registryWithSource(overrides: Partial<DataConnectionSource>): DataConnectionRegistryResponse {
  const source: DataConnectionSource = {
    id: "source-one",
    name: "Source one",
    kind: "postgresql",
    status: "ready",
    runtime: "postgres_client",
    system: "postgres",
    description: "PostgreSQL source",
    owner: "data-platform",
    authMode: "basic",
    ontologyDataSources: [],
    capabilities: ["read"],
    syncIds: [],
    agentIds: [],
    webhookIds: [],
    health: {
      configured: true,
      diagnostics: []
    },
    ...overrides
  };
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-19T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 1,
      syncs: 0,
      agents: 0,
      webhooks: 0,
      ready: 1,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [source],
    sourceInstances: [],
    syncs: [],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "memory://data-connection",
      mode: "configured_overlay",
      files: [],
      validation: {
        ok: true,
        errors: [],
        warnings: []
      }
    },
    governance: {
      credentialStorage: "Platform secret store",
      writebackPolicy: "read-only",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}
