import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createInMemoryPlatformRateLimitService } from "./platform_rate_limit.js";

describe("in-memory platform rate limits", () => {
  it("enforces a fixed window and resets after expiry", async () => {
    let timestamp = 1_000;
    const rateLimits = createInMemoryPlatformRateLimitService({ now: () => timestamp });

    assert.equal((await rateLimits.consume("client-a", { limit: 2, windowSeconds: 10 })).allowed, true);
    assert.equal((await rateLimits.consume("client-a", { limit: 2, windowSeconds: 10 })).allowed, true);
    const rejected = await rateLimits.consume("client-a", { limit: 2, windowSeconds: 10 });
    assert.equal(rejected.allowed, false);
    assert.equal(rejected.retryAfterSeconds, 10);

    timestamp += 10_000;
    const reset = await rateLimits.consume("client-a", { limit: 2, windowSeconds: 10 });
    assert.equal(reset.allowed, true);
    assert.equal(reset.count, 1);
  });

  it("fails closed instead of evicting active windows when client-key capacity is exhausted", async () => {
    let timestamp = 1_000;
    const rateLimits = createInMemoryPlatformRateLimitService({ maxEntries: 2, now: () => timestamp });
    await rateLimits.consume("client-a", { limit: 1, windowSeconds: 60 });
    await rateLimits.consume("client-b", { limit: 1, windowSeconds: 60 });
    const overflow = await rateLimits.consume("client-c", { limit: 1, windowSeconds: 60 });
    assert.equal(overflow.allowed, false);
    assert.equal(overflow.retryAfterSeconds, 60);

    const retainedClient = await rateLimits.consume("client-a", { limit: 1, windowSeconds: 60 });
    assert.equal(retainedClient.allowed, false);
    assert.equal(retainedClient.count, 2);

    timestamp += 60_000;
    const afterExpiry = await rateLimits.consume("client-c", { limit: 1, windowSeconds: 60 });
    assert.equal(afterExpiry.allowed, true);
    assert.equal(afterExpiry.count, 1);
  });
});
