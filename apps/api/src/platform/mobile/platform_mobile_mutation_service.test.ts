import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import { createPlatformMobileMutationService } from "./platform_mobile_mutation_service.js";

const CONTEXT = {
  actor: { userId: "user-one" },
  tenant: { organizationId: "org-acme", spaceId: "space-operations" }
} as const;

describe("platform mobile offline mutation batches", () => {
  it("persists idempotent receipts without storing request payloads", async () => {
    const persistence = createMemoryPlatformPersistence();
    let applies = 0;
    const service = createPlatformMobileMutationService(persistence.mobile!, {
      "mobile.push_registration.upsert": async () => {
        applies += 1;
        return { resourceVersion: "2026-08-24T00:00:00.000Z", result: { registrationId: "mpr-one" } };
      },
      "mobile.push_registration.revoke": async () => ({}),
      "mobile.upload.cancel": async () => ({})
    });
    const request = {
      batchId: "batch-one",
      mutations: [{
        mutationId: "mutation-one",
        idempotencyKey: "install-one:push:1",
        kind: "mobile.push_registration.upsert" as const,
        payload: { token: "sensitive-device-token", deviceId: "device-one" }
      }]
    };
    const first = await service.applyBatch(request, CONTEXT);
    const duplicate = await service.applyBatch(request, CONTEXT);
    assert.equal(first.results[0]?.status, "applied");
    assert.equal(duplicate.results[0]?.status, "duplicate");
    assert.equal(applies, 1);
    const records = await persistence.listRecords<Record<string, unknown>>({
      namespace: "default",
      area: "mobile-mutation-receipts",
      recordType: "mobile-mutation-receipt",
      ...CONTEXT.tenant,
      limit: 10
    });
    assert.equal(JSON.stringify(records).includes("sensitive-device-token"), false);
  });

  it("returns explicit version conflicts and leaves transient failures retryable", async () => {
    const persistence = createMemoryPlatformPersistence();
    let transientCalls = 0;
    const service = createPlatformMobileMutationService(persistence.mobile!, {
      "mobile.push_registration.upsert": async () => ({}),
      "mobile.push_registration.revoke": async () => { throw new HttpRouteError("stale registration version", 409); },
      "mobile.upload.cancel": async () => { transientCalls += 1; throw new HttpRouteError("storage unavailable", 503); }
    });
    const request = {
      batchId: "batch-two",
      mutations: [
        { mutationId: "conflict", idempotencyKey: "key-conflict", kind: "mobile.push_registration.revoke" as const, payload: {} },
        { mutationId: "retry", idempotencyKey: "key-retry", kind: "mobile.upload.cancel" as const, payload: {} }
      ]
    };
    const first = await service.applyBatch(request, CONTEXT);
    const second = await service.applyBatch(request, CONTEXT);
    assert.deepEqual(first.results.map((item) => item.status), ["conflict", "retryable"]);
    assert.deepEqual(second.results.map((item) => item.status), ["duplicate", "retryable"]);
    assert.equal(first.results[0]?.code, "VERSION_CONFLICT");
    assert.equal(transientCalls, 2);
  });

  it("detects an idempotency key reused for different mutation content", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformMobileMutationService(persistence.mobile!, {
      "mobile.push_registration.upsert": async () => ({}),
      "mobile.push_registration.revoke": async () => ({}),
      "mobile.upload.cancel": async () => ({})
    });
    await service.applyBatch({
      batchId: "one",
      mutations: [{ mutationId: "one", idempotencyKey: "stable-key", kind: "mobile.upload.cancel", payload: { uploadId: "one" } }]
    }, CONTEXT);
    const reused = await service.applyBatch({
      batchId: "two",
      mutations: [{ mutationId: "two", idempotencyKey: "stable-key", kind: "mobile.upload.cancel", payload: { uploadId: "two" } }]
    }, CONTEXT);
    assert.equal(reused.results[0]?.status, "conflict");
    assert.equal(reused.results[0]?.code, "IDEMPOTENCY_KEY_REUSED");
  });
});
