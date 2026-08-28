import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAuthStoredIdentitySource } from "./platform_auth_model.js";
import type { PlatformAuthRepository } from "./platform_auth_repository.js";
import { identitySourceCountsByRealm } from "./platform_auth_service_identity_sources.js";

describe("identity source count reads", () => {
  it("bounds realm fanout and preserves source order", async () => {
    let activeRealms = 0;
    let peakRealms = 0;
    const startedCalls = new Map<string, number>();
    const completedCalls = new Map<string, number>();
    const sources = Array.from({ length: 24 }, (_, index) => ({
      realmId: `realm-${index}`
    } as PlatformAuthStoredIdentitySource));

    const count = async (realmId: string, value: number): Promise<number> => {
      const started = (startedCalls.get(realmId) ?? 0) + 1;
      startedCalls.set(realmId, started);
      if (started === 1) {
        activeRealms += 1;
        peakRealms = Math.max(peakRealms, activeRealms);
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 5));
      const completed = (completedCalls.get(realmId) ?? 0) + 1;
      completedCalls.set(realmId, completed);
      if (completed === 2) activeRealms -= 1;
      return value;
    };
    const repository = {
      countUsersByRealm: (realmId: string) => count(realmId, Number(realmId.slice(6))),
      countGroupsByRealm: (realmId: string) => count(realmId, Number(realmId.slice(6)) + 100)
    } as unknown as PlatformAuthRepository;

    const counts = await identitySourceCountsByRealm(repository, sources, {});

    assert.equal(peakRealms, 8);
    assert.deepEqual([...counts.entries()], sources.map((source, index) => [
      source.realmId,
      { users: index, groups: index + 100 }
    ]));
  });
});
