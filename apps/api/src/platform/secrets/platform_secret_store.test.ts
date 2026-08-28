import assert from "node:assert/strict";
import type { PlatformSecretMetadata } from "#shared/secrets";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  auditPlatformSecretRootKeyContinuity,
  createPlatformSecretStore as createRawPlatformSecretStore,
  migratePlatformSecretRootKeyWrapping,
  platformSecretNamespace,
  withCompensatedPlatformSecretDelete
} from "./platform_secret_store.js";
import type { PlatformSecretPageOptions } from "./platform_secret_persistence.js";
import { platformTenantScope as resolvePlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

const SECRET_TEST_TENANT = { organizationId: "org-secret-test", spaceId: "space-secret-test" };
const platformTenantScope = (scope = SECRET_TEST_TENANT) => resolvePlatformTenantScope(scope);

function createPlatformSecretStore(...args: Parameters<typeof createRawPlatformSecretStore>): ReturnType<typeof createRawPlatformSecretStore> {
  const store = createRawPlatformSecretStore(...args);
  return {
    putSecret: (request, tenant = SECRET_TEST_TENANT) => store.putSecret(request, tenant),
    getSecret: (ref, tenant = SECRET_TEST_TENANT) => store.getSecret(ref, tenant),
    deleteSecret: (ref, tenant = SECRET_TEST_TENANT) => store.deleteSecret(ref, tenant),
    listSecrets: (options, tenant = SECRET_TEST_TENANT) => store.listSecrets(options, tenant)
  };
}

describe("platform secret store", () => {
  it("wraps the database root key with an external master key", async () => {
    const previousMasterKey = process.env.PLATFORM_SECRET_MASTER_KEY;
    const previousSessionSecret = process.env.PLATFORM_IDENTITY_SESSION_SECRET;
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.PLATFORM_SECRET_MASTER_KEY = Buffer.alloc(32, 7).toString("base64url");
    delete process.env.PLATFORM_IDENTITY_SESSION_SECRET;
    process.env.NODE_ENV = "test";
    try {
      const persistence = createMemoryPlatformPersistence();
      const store = createPlatformSecretStore("D:\\foundry_platform", {}, persistence);
      await store.putSecret({
        ref: "integration:wrapped-root",
        scope: "platform",
        purpose: "integration_token",
        value: "wrapped-secret-value"
      });

      const root = await persistence.secrets!.getSecret(
        platformSecretNamespace(),
        "__platform_secret_root_key_v1",
        platformTenantScope()
      );
      assert.match(root?.keyId ?? "", /^external-master-key:/u);
      assert.ok(root?.iv);
      assert.ok(root?.authTag);
      assert.notEqual(root?.ciphertext, Buffer.alloc(32, 7).toString("base64url"));
      assert.equal(await store.getSecret("integration:wrapped-root"), "wrapped-secret-value");

      process.env.PLATFORM_SECRET_MASTER_KEY = Buffer.alloc(32, 8).toString("base64url");
      await assert.rejects(
        () => store.getSecret("integration:wrapped-root"),
        /external master key does not match/u
      );
    } finally {
      restoreEnv("PLATFORM_SECRET_MASTER_KEY", previousMasterKey);
      restoreEnv("PLATFORM_IDENTITY_SESSION_SECRET", previousSessionSecret);
      restoreEnv("NODE_ENV", previousNodeEnv);
    }
  });

  it("rotates the external master key without re-encrypting data secrets", async () => {
    const priorCurrent = process.env.PLATFORM_SECRET_MASTER_KEY;
    const priorPrevious = process.env.PLATFORM_SECRET_PREVIOUS_MASTER_KEYS;
    const priorNodeEnv = process.env.NODE_ENV;
    const oldKey = Buffer.alloc(32, 17).toString("base64url");
    const newKey = Buffer.alloc(32, 18).toString("base64url");
    const tenant = { organizationId: "org-secret-rotation", spaceId: "space-secret-rotation" };
    process.env.NODE_ENV = "test";
    process.env.PLATFORM_SECRET_MASTER_KEY = oldKey;
    delete process.env.PLATFORM_SECRET_PREVIOUS_MASTER_KEYS;
    try {
      const persistence = createMemoryPlatformPersistence();
      const store = createPlatformSecretStore("D:\\foundry_platform", {}, persistence);
      await store.putSecret({
        ref: "integration:rotated-root",
        scope: "platform",
        purpose: "integration_token",
        value: "survives-master-key-rotation"
      }, tenant);
      const before = await persistence.secrets!.getSecret(
        platformSecretNamespace(),
        "__platform_secret_root_key_v1",
        platformTenantScope(tenant)
      );

      process.env.PLATFORM_SECRET_MASTER_KEY = newKey;
      process.env.PLATFORM_SECRET_PREVIOUS_MASTER_KEYS = oldKey;
      assert.equal(await store.getSecret("integration:rotated-root", tenant), "survives-master-key-rotation");

      const after = await persistence.secrets!.getSecret(
        platformSecretNamespace(),
        "__platform_secret_root_key_v1",
        platformTenantScope(tenant)
      );
      assert.notEqual(after?.keyId, before?.keyId);
      assert.match(after?.keyId ?? "", /^external-master-key:/u);

      delete process.env.PLATFORM_SECRET_PREVIOUS_MASTER_KEYS;
      assert.equal(await store.getSecret("integration:rotated-root", tenant), "survives-master-key-rotation");
    } finally {
      restoreEnv("PLATFORM_SECRET_MASTER_KEY", priorCurrent);
      restoreEnv("PLATFORM_SECRET_PREVIOUS_MASTER_KEYS", priorPrevious);
      restoreEnv("NODE_ENV", priorNodeEnv);
    }
  });

  it("migrates a legacy database root key when external wrapping is configured", async () => {
    const previousMasterKey = process.env.PLATFORM_SECRET_MASTER_KEY;
    const previousSessionSecret = process.env.PLATFORM_IDENTITY_SESSION_SECRET;
    const previousNodeEnv = process.env.NODE_ENV;
    delete process.env.PLATFORM_SECRET_MASTER_KEY;
    delete process.env.PLATFORM_IDENTITY_SESSION_SECRET;
    process.env.NODE_ENV = "test";
    try {
      const persistence = createMemoryPlatformPersistence();
      const store = createPlatformSecretStore("D:\\foundry_platform", {}, persistence);
      await store.putSecret({
        ref: "integration:legacy-root",
        scope: "platform",
        purpose: "integration_token",
        value: "legacy-secret-value"
      });
      const legacy = await persistence.secrets!.getSecret(
        platformSecretNamespace(),
        "__platform_secret_root_key_v1",
        platformTenantScope()
      );
      assert.equal(legacy?.keyId, "platform-managed-root-key");

      process.env.PLATFORM_SECRET_MASTER_KEY = Buffer.alloc(32, 9).toString("base64url");
      assert.equal(await store.getSecret("integration:legacy-root"), "legacy-secret-value");
      const migrated = await persistence.secrets!.getSecret(
        platformSecretNamespace(),
        "__platform_secret_root_key_v1",
        platformTenantScope()
      );
      assert.match(migrated?.keyId ?? "", /^external-master-key:/u);
      assert.ok(migrated?.iv);
      assert.ok(migrated?.authTag);
    } finally {
      restoreEnv("PLATFORM_SECRET_MASTER_KEY", previousMasterKey);
      restoreEnv("PLATFORM_IDENTITY_SESSION_SECRET", previousSessionSecret);
      restoreEnv("NODE_ENV", previousNodeEnv);
    }
  });

  it("fails closed in production when the external master key is absent", async () => {
    const previousMasterKey = process.env.PLATFORM_SECRET_MASTER_KEY;
    const previousSessionSecret = process.env.PLATFORM_IDENTITY_SESSION_SECRET;
    const previousNodeEnv = process.env.NODE_ENV;
    delete process.env.PLATFORM_SECRET_MASTER_KEY;
    process.env.PLATFORM_IDENTITY_SESSION_SECRET = "session-secret-is-not-a-production-kek";
    process.env.NODE_ENV = "production";
    try {
      const store = createPlatformSecretStore("D:\\foundry_platform", {}, createMemoryPlatformPersistence());
      await assert.rejects(
        () => store.putSecret({
          ref: "integration:production-no-kek",
          scope: "platform",
          purpose: "integration_token",
          value: "must-not-persist"
        }),
        /PLATFORM_SECRET_MASTER_KEY is required/u
      );
    } finally {
      restoreEnv("PLATFORM_SECRET_MASTER_KEY", previousMasterKey);
      restoreEnv("PLATFORM_IDENTITY_SESSION_SECRET", previousSessionSecret);
      restoreEnv("NODE_ENV", previousNodeEnv);
    }
  });

  it("lists encrypted secret metadata without exposing secret material", async () => {
    const store = createPlatformSecretStore("D:\\foundry_platform", {}, createMemoryPlatformPersistence());

    await store.putSecret({
      ref: "aip-control:platform:model:deepseek:api-key",
      scope: "platform",
      purpose: "aip_model_api_key",
      label: "Deepseek platform key",
      value: "platform-secret-value",
      actor: { username: "admin" }
    });
    await store.putSecret({
      ref: "aip-control:user:user-1:model:deepseek:api-key",
      scope: "user",
      purpose: "aip_model_api_key",
      label: "Deepseek user key",
      value: "user-secret-value",
      owner: { userId: "user-1", username: "alice" },
      actor: { userId: "user-1", username: "alice" }
    });
    await store.putSecret({
      ref: "integration:token:example",
      scope: "platform",
      purpose: "integration_token",
      value: "integration-secret-value",
      actor: { username: "admin" }
    });

    const all = await store.listSecrets();
    assert.equal(all.length, 3);
    assert.deepEqual(
      all.map((item) => item.ref).sort(),
      [
        "aip-control:platform:model:deepseek:api-key",
        "aip-control:user:user-1:model:deepseek:api-key",
        "integration:token:example"
      ]
    );
    assert.equal(JSON.stringify(all).includes("secret-value"), false);
    assert.equal(JSON.stringify(all).includes("ciphertext"), false);
    assert.equal(JSON.stringify(all).includes("authTag"), false);
    assert.equal(JSON.stringify(all).includes("platform_secret_root_key"), false);
    assert.equal(all.every((item) => item.kind === "platform_secret_ref"), true);
    assert.equal(all.every((item) => Boolean(item.createdAt) && Boolean(item.updatedAt)), true);

    const aipCredentials = await store.listSecrets({ purpose: "aip_model_api_key" });
    assert.equal(aipCredentials.length, 2);

    const aliceCredentials = await store.listSecrets({
      scope: "user",
      purpose: "aip_model_api_key",
      owner: { username: "alice" }
    });
    assert.equal(aliceCredentials.length, 1);
    assert.equal(aliceCredentials[0]?.ownerUserId, "user-1");

    assert.equal(await store.getSecret("aip-control:platform:model:deepseek:api-key"), "platform-secret-value");
    assert.equal(await store.getSecret("aip-control:user:user-1:model:deepseek:api-key"), "user-secret-value");

    const deleted = await store.deleteSecret("aip-control:user:user-1:model:deepseek:api-key");
    assert.equal(deleted?.ref, "aip-control:user:user-1:model:deepseek:api-key");
    assert.equal(await store.getSecret("aip-control:user:user-1:model:deepseek:api-key"), null);
    assert.equal((await store.listSecrets({ purpose: "aip_model_api_key" })).length, 1);
  });

  it("requires PostgreSQL persistence instead of falling back to local files", () => {
    assert.throws(
      () => createPlatformSecretStore("D:\\foundry_platform"),
      /PostgreSQL persistence is required/
    );
  });

  it("isolates values, metadata, root keys, and deletes by tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createPlatformSecretStore("D:\\foundry_platform", {}, persistence);
    const tenantOne = { organizationId: "org-one", spaceId: "space-one" };
    const tenantTwo = { organizationId: "org-two", spaceId: "space-two" };
    const request = {
      ref: "integration:shared-ref",
      scope: "platform" as const,
      purpose: "integration_token" as const,
      actor: { username: "admin" }
    };

    await store.putSecret({ ...request, value: "tenant-one-secret" }, tenantOne);
    await store.putSecret({ ...request, value: "tenant-two-secret" }, tenantTwo);

    assert.equal(await store.getSecret(request.ref, tenantOne), "tenant-one-secret");
    assert.equal(await store.getSecret(request.ref, tenantTwo), "tenant-two-secret");
    assert.deepEqual((await store.listSecrets({}, tenantOne)).map((secret) => secret.ref), [request.ref]);
    assert.deepEqual((await store.listSecrets({}, tenantTwo)).map((secret) => secret.ref), [request.ref]);

    assert.equal((await store.deleteSecret(request.ref, tenantOne))?.ref, request.ref);
    assert.equal(await store.getSecret(request.ref, tenantOne), null);
    assert.equal(await store.getSecret(request.ref, tenantTwo), "tenant-two-secret");
  });

  it("serializes first-write root key creation within a tenant", async () => {
    const store = createPlatformSecretStore(
      "D:\\foundry_platform",
      {},
      createMemoryPlatformPersistence()
    );
    const tenant = { organizationId: "org-concurrent", spaceId: "space-concurrent" };

    await Promise.all([
      store.putSecret({
        ref: "integration:concurrent-one",
        scope: "platform",
        purpose: "integration_token",
        value: "first-secret"
      }, tenant),
      store.putSecret({
        ref: "integration:concurrent-two",
        scope: "platform",
        purpose: "integration_token",
        value: "second-secret"
      }, tenant)
    ]);

    assert.equal(await store.getSecret("integration:concurrent-one", tenant), "first-secret");
    assert.equal(await store.getSecret("integration:concurrent-two", tenant), "second-secret");
  });

  it("does not replace a missing root key while encrypted secrets still exist", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createPlatformSecretStore("D:\\foundry_platform", {}, persistence);
    await store.putSecret({
      ref: "integration:orphaned-ciphertext",
      scope: "platform",
      purpose: "integration_token",
      value: "must-remain-bound-to-original-root"
    });
    const secretPersistence = persistence.secrets;
    assert.ok(secretPersistence);
    await secretPersistence.deleteSecret(
      platformSecretNamespace(),
      "__platform_secret_root_key_v1",
      platformTenantScope()
    );

    const continuity = await auditPlatformSecretRootKeyContinuity({}, persistence, SECRET_TEST_TENANT);
    assert.equal(continuity.status, "blocked");
    assert.equal(continuity.reason, "missing_root_key");
    assert.equal(continuity.rootPresent, false);
    assert.equal(continuity.encryptedSecrets, 1);
    assert.equal(continuity.matchingSecrets, 0);
    assert.equal(continuity.mismatchedSecrets, 1);
    assert.equal(continuity.mismatchedKeyIds.length, 1);
    assert.match(continuity.mismatchedKeyIds[0] ?? "", /^[a-f0-9]{16}$/u);

    await assert.rejects(
      () => store.putSecret({
        ref: "integration:new-secret",
        scope: "platform",
        purpose: "integration_token",
        value: "must-not-create-a-replacement-root"
      }),
      /root key is missing while encrypted secrets still exist/u
    );
    assert.equal(
      await secretPersistence.getSecret(
        platformSecretNamespace(),
        "__platform_secret_root_key_v1",
        platformTenantScope()
      ),
      null
    );
  });

  it("blocks user access to the reserved root key reference", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createPlatformSecretStore("D:\\foundry_platform", {}, persistence);
    await store.putSecret({
      ref: "integration:root-guard",
      scope: "platform",
      purpose: "integration_token",
      value: "still-decryptable"
    });
    const reservedRef = "__platform_secret_root_key_v1";

    await assert.rejects(
      () => store.putSecret({
        ref: reservedRef,
        scope: "platform",
        purpose: "integration_token",
        value: "must-not-overwrite-root"
      }),
      /root key is reserved/u
    );
    await assert.rejects(() => store.getSecret(reservedRef), /root key is reserved/u);
    await assert.rejects(() => store.deleteSecret(reservedRef), /root key is reserved/u);
    assert.equal(await store.getSecret("integration:root-guard"), "still-decryptable");
  });

  it("audits root-key continuity with bounded key-id aggregation", async () => {
    const persistence = createMemoryPlatformPersistence();
    assert.deepEqual(await auditPlatformSecretRootKeyContinuity({}, persistence, SECRET_TEST_TENANT), {
      status: "empty",
      rootPresent: false,
      rootWrapped: false,
      encryptedSecrets: 0,
      matchingSecrets: 0,
      mismatchedSecrets: 0,
      mismatchedKeyIds: []
    });
    const store = createPlatformSecretStore("D:\\foundry_platform", {}, persistence);
    await store.putSecret({
      ref: "integration:continuity-one",
      scope: "platform",
      purpose: "integration_token",
      value: "first-value"
    });
    await store.putSecret({
      ref: "integration:continuity-two",
      scope: "platform",
      purpose: "integration_token",
      value: "second-value"
    });

    const ready = await auditPlatformSecretRootKeyContinuity({}, persistence, SECRET_TEST_TENANT);
    assert.equal(ready.status, "ready");
    assert.equal(ready.encryptedSecrets, 2);
    assert.equal(ready.matchingSecrets, 2);
    assert.equal(ready.mismatchedSecrets, 0);
    assert.match(ready.dataKeyId ?? "", /^[a-f0-9]{16}$/u);

    const secretPersistence = persistence.secrets;
    assert.ok(secretPersistence);
    const mismatched = await secretPersistence.getSecret(
      platformSecretNamespace(),
      "integration:continuity-two",
      platformTenantScope()
    );
    assert.ok(mismatched);
    await persistence.writeBatch([{
      kind: "platform-secret.upsert",
      namespace: platformSecretNamespace(),
      secret: { ...mismatched, keyId: "retired-root-key-id" },
      ...platformTenantScope()
    }]);

    const blocked = await auditPlatformSecretRootKeyContinuity({}, persistence, SECRET_TEST_TENANT);
    assert.equal(blocked.status, "blocked");
    assert.equal(blocked.reason, "ciphertext_key_mismatch");
    assert.equal(blocked.encryptedSecrets, 2);
    assert.equal(blocked.matchingSecrets, 1);
    assert.equal(blocked.mismatchedSecrets, 1);
    assert.deepEqual(blocked.mismatchedKeyIds, ["retired-root-key-id"]);
    await assert.rejects(
      () => migratePlatformSecretRootKeyWrapping({}, persistence, SECRET_TEST_TENANT),
      /continuity check failed for 1 encrypted secret/u
    );
  });

  it("restores a deleted secret when reference deletion fails", async () => {
    const store = createPlatformSecretStore("D:\\foundry_platform", {}, createMemoryPlatformPersistence());
    const credentialRef = await store.putSecret({
      ref: "auth:identity-source:corp:client-secret",
      scope: "platform",
      purpose: "identity_source_client_secret",
      label: "Corporate login client secret",
      value: "client-secret-value",
      actor: { username: "admin" }
    });

    await assert.rejects(
      () => withCompensatedPlatformSecretDelete(
        store,
        credentialRef,
        async () => {
          throw new Error("simulated reference delete failure");
        },
        { actor: { username: "admin" }, tenant: SECRET_TEST_TENANT }
      ),
      /simulated reference delete failure/
    );
    assert.equal(await store.getSecret(credentialRef), "client-secret-value");

    const deleted = await withCompensatedPlatformSecretDelete(
      store,
      credentialRef,
      async () => "reference-deleted",
      { actor: { username: "admin" }, tenant: SECRET_TEST_TENANT }
    );
    assert.equal(deleted, "reference-deleted");
    assert.equal(await store.getSecret(credentialRef), null);
  });

  it("does not delete a secret when its audit event cannot be committed", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createPlatformSecretStore("D:\\foundry_platform", {}, persistence);
    const credentialRef = await store.putSecret({
      ref: "integration:token:audit-failure",
      scope: "platform",
      purpose: "integration_token",
      value: "still-present",
      actor: { username: "admin" }
    });
    persistence.appendEvent = async (event) => {
      if (event.eventType === "platform.secret.deleted") throw new Error("audit unavailable");
    };

    await assert.rejects(store.deleteSecret(credentialRef), /audit unavailable/u);

    assert.equal(await store.getSecret(credentialRef), "still-present");
  });

  it("lists secret metadata beyond the first persistence page", async () => {
    const firstCursor = { updatedAt: "2026-06-21T00:00:00.000Z", ref: "__platform_secret_root_key_v1" };
    const target: PlatformSecretMetadata = {
      kind: "platform_secret_ref",
      scope: "platform",
      purpose: "integration_token",
      ref: "integration:token:target",
      createdAt: "2026-06-20T00:00:00.000Z",
      updatedAt: "2026-06-20T00:00:00.000Z",
      status: "configured"
    };
    const pageCalls: PlatformSecretPageOptions[] = [];
    const persistence = {
      secrets: {
        getSecret: async () => null,
        deleteSecret: async () => null,
        listSecrets: async () => {
          throw new Error("fixed-window secret list should not be used");
        },
        listSecretsPage: async (_namespace: string, options: PlatformSecretPageOptions = {}) => {
          pageCalls.push(options);
          return pageCalls.length === 1
            ? {
                secrets: [{
                  kind: "platform_secret_ref",
                  scope: "platform",
                  purpose: "platform_secret_root_key",
                  ref: "__platform_secret_root_key_v1",
                  createdAt: firstCursor.updatedAt,
                  updatedAt: firstCursor.updatedAt,
                  status: "configured"
                }],
                nextCursor: firstCursor
              }
            : { secrets: [target] };
        }
      }
    } as unknown as PlatformPersistenceService;
    const store = createPlatformSecretStore("D:\\foundry_platform", {}, persistence);

    const secrets = await store.listSecrets({ purpose: "integration_token" });

    assert.deepEqual(secrets.map((secret) => secret.ref), [target.ref]);
    assert.equal(pageCalls.length, 2);
    assert.deepEqual(pageCalls[0], {
      scope: undefined,
      purpose: "integration_token",
      owner: undefined,
      ...platformTenantScope(),
      limit: 500
    });
    assert.deepEqual(pageCalls[1], {
      scope: undefined,
      purpose: "integration_token",
      owner: undefined,
      ...platformTenantScope(),
      limit: 500,
      cursor: firstCursor
    });
  });

  it("fails closed when the secret metadata cursor does not advance", async () => {
    const repeatedCursor = {
      updatedAt: "2026-07-22T00:00:00.000Z",
      ref: "integration:token:stalled"
    };
    const persistence = createMemoryPlatformPersistence();
    const secretPersistence = persistence.secrets;
    assert.ok(secretPersistence);
    secretPersistence.listSecretsPage = async () => ({
      secrets: [],
      nextCursor: repeatedCursor
    });
    const store = createPlatformSecretStore("D:\\foundry_platform", {}, persistence);

    await assert.rejects(
      store.listSecrets(),
      /platform secret pagination cursor did not advance/
    );
  });

  it("fails closed when a complete secret metadata scan exceeds its safety budget", async () => {
    const metadata = Array.from({ length: 5_001 }, (_, index): PlatformSecretMetadata => ({
      kind: "platform_secret_ref",
      scope: "platform",
      purpose: "integration_token",
      ref: `integration:token:bounded-${String(index).padStart(4, "0")}`,
      createdAt: new Date(Date.UTC(2026, 6, 23, 0, 0, index)).toISOString(),
      updatedAt: new Date(Date.UTC(2026, 6, 23, 0, 0, index)).toISOString(),
      status: "configured"
    })).sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) || right.ref.localeCompare(left.ref)
    );
    const persistence = createMemoryPlatformPersistence();
    const secretPersistence = persistence.secrets;
    assert.ok(secretPersistence);
    secretPersistence.listSecretsPage = async (_namespace, options = {}) => {
      const start = options.cursor
        ? metadata.findIndex((secret) =>
            secret.updatedAt === options.cursor?.updatedAt
            && secret.ref === options.cursor?.ref
          ) + 1
        : 0;
      const page = metadata.slice(start, start + (options.limit ?? 500));
      const next = start + page.length < metadata.length ? page.at(-1) : undefined;
      return {
        secrets: page,
        ...(next ? {
          nextCursor: {
            updatedAt: next.updatedAt,
            ref: next.ref
          }
        } : {})
      };
    };
    const store = createPlatformSecretStore("D:\\foundry_platform", {}, persistence);

    await assert.rejects(
      store.listSecrets(),
      /platform secret metadata scan exceeds the 5000-record safety limit/
    );
  });
});

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
