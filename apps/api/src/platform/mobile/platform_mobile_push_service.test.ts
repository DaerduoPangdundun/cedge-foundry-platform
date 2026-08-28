import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG } from "../../core/runtime/runtime_env.js";
import { createPlatformSecretStore } from "../secrets/platform_secret_store.js";
import { createPlatformMobilePushService } from "./platform_mobile_push_service.js";

const TENANT = { organizationId: "org-acme", spaceId: "space-operations" } as const;
const ACTOR = { userId: "user-one", username: "operator", displayName: "Operator" };
const originalSecret = process.env[PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG];

beforeEach(() => {
  process.env[PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG] = "mobile-push-test-session-secret";
});

afterEach(() => {
  if (originalSecret === undefined) delete process.env[PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG];
  else process.env[PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG] = originalSecret;
});

describe("platform mobile push service", () => {
  it("stores push tokens as encrypted tenant secrets and exposes only fingerprints", async () => {
    const persistence = createMemoryPlatformPersistence();
    const secrets = createPlatformSecretStore("unused", {}, persistence);
    const service = createPlatformMobilePushService(persistence.mobile!, secrets);
    const token = "a".repeat(64);
    const created = await service.register({
      deviceId: "ios-device-001",
      appId: "com.example.foundry",
      provider: "apns",
      environment: "sandbox",
      token,
      appVersion: "1.0.0",
      locale: "zh-CN",
      timeZone: "Asia/Shanghai",
      topics: ["operations", "alerts", "operations"]
    }, ACTOR, TENANT);

    assert.equal(created.registration.status, "active");
    assert.equal(created.registration.tokenFingerprint.startsWith("sha256:"), true);
    assert.equal(JSON.stringify(created).includes(token), false);
    assert.deepEqual(created.registration.topics, ["alerts", "operations"]);
    const secretRef = `mobile-push:${created.registration.registrationId}`;
    assert.equal(await secrets.getSecret(secretRef, TENANT), token);

    const raw = await persistence.getRecord<Record<string, unknown>>({
      namespace: "default",
      area: "mobile-push-registrations",
      recordType: "mobile-push-registration",
      recordId: created.registration.registrationId,
      ...TENANT
    });
    assert.ok(raw);
    assert.equal(JSON.stringify(raw).includes(token), false);
    assert.equal((raw.payload.tokenSecretRef as { ref?: string }).ref, secretRef);
  });

  it("updates idempotently, isolates tenants and users, and revokes with optimistic concurrency", async () => {
    const persistence = createMemoryPlatformPersistence();
    const secrets = createPlatformSecretStore("unused", {}, persistence);
    const service = createPlatformMobilePushService(persistence.mobile!, secrets);
    const request = {
      deviceId: "android-device-001",
      appId: "com.example.foundry",
      provider: "fcm" as const,
      environment: "production" as const,
      token: "fcm-registration-token-one"
    };
    const first = await service.register(request, ACTOR, TENANT);
    const updated = await service.register({ ...request, token: "fcm-registration-token-two", appVersion: "2.0.0" }, ACTOR, TENANT);
    assert.equal(updated.registration.registrationId, first.registration.registrationId);
    assert.notEqual(updated.registration.updatedAt, first.registration.updatedAt);
    assert.notEqual(updated.registration.tokenFingerprint, first.registration.tokenFingerprint);
    assert.equal((await service.list(ACTOR, TENANT)).registrations.length, 1);
    assert.equal((await service.list({ userId: "user-two" }, TENANT)).registrations.length, 0);
    assert.equal((await service.list(ACTOR, { ...TENANT, spaceId: "space-other" })).registrations.length, 0);

    await assert.rejects(
      () => service.unregister(updated.registration.registrationId, first.registration.updatedAt, ACTOR, TENANT),
      /changed before deletion/u
    );
    const revoked = await service.unregister(
      updated.registration.registrationId,
      updated.registration.updatedAt,
      ACTOR,
      TENANT
    );
    assert.equal(revoked.registration.status, "revoked");
    assert.equal((await service.list(ACTOR, TENANT)).registrations.length, 0);
    assert.equal(await secrets.getSecret(`mobile-push:${updated.registration.registrationId}`, TENANT), null);
  });
});
