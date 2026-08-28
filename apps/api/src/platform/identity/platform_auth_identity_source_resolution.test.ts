import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAuthStoredIdentitySource } from "./platform_auth_model.js";
import type { PlatformAuthRepository } from "./platform_auth_repository.js";
import { listScopedIdentitySources } from "./platform_auth_identity_source_reads.js";
import { listPlatformAuthUserGroups, platformAuthStatus } from "./platform_auth_service_helpers.js";

describe("login identity source resolution", () => {
  it("pages only through the tenant-scoped identity source directory", async () => {
    const sources = Array.from({ length: 205 }, (_, index) => identitySource(index));
    const requests: Array<{ organizationId?: string; spaceId?: string; cursorName?: string }> = [];
    const repository = {
      listIdentitySourceDirectory: async (
        scope: { organizationId?: string; spaceId?: string } | undefined,
        options: { cursorName?: string; cursorSourceId?: string; limit: number }
      ) => {
        requests.push({ ...scope, cursorName: options.cursorName });
        const start = options.cursorName
          ? sources.findIndex((source) => source.name === options.cursorName) + 1
          : 0;
        return sources.slice(start, start + options.limit);
      }
    };

    const loaded = await listScopedIdentitySources(repository, {
      organizationId: "org-one",
      spaceId: "space-one"
    });

    assert.equal(loaded.length, 205);
    assert.equal(requests.length, 2);
    assert.deepEqual(requests.map(({ organizationId, spaceId }) => ({ organizationId, spaceId })), [
      { organizationId: "org-one", spaceId: "space-one" },
      { organizationId: "org-one", spaceId: "space-one" }
    ]);
    assert.equal(requests[1]?.cursorName, "source-199");
  });

  it("fails closed when the identity source cursor does not advance", async () => {
    const page = Array.from({ length: 200 }, (_, index) => identitySource(index));
    const repository = {
      listIdentitySourceDirectory: async () => page
    };

    await assert.rejects(
      listScopedIdentitySources(repository),
      /identity source pagination cursor did not advance/
    );
  });

  it("fails closed when the tenant identity source directory exceeds its total limit", async () => {
    const sources = Array.from({ length: 1_001 }, (_, index) => identitySource(index));
    let calls = 0;
    const repository = {
      listIdentitySourceDirectory: async (
        _scope: unknown,
        options: { cursorName?: string; limit: number }
      ) => {
        calls += 1;
        const start = options.cursorName
          ? sources.findIndex((source) => source.name === options.cursorName) + 1
          : 0;
        return sources.slice(start, start + options.limit);
      }
    };

    await assert.rejects(
      listScopedIdentitySources(repository),
      /identity source directory exceeds the configured limit/
    );
    assert.equal(calls, 6);
  });

  it("builds auth status from aggregate counts without loading full user or cross-tenant source tables", async () => {
    const repository = {
      backend: "memory",
      ready: async () => undefined,
      countUsersByStatus: async () => ({ total: 12_000, active: 11_500, disabled: 500 }),
      countActiveSessions: async () => 700,
      countActiveApiKeys: async () => 20,
      listIdentitySourceDirectory: async () => [identitySource(1)],
      listUsers: async () => { throw new Error("full user scan must not run"); },
      listIdentitySources: async () => { throw new Error("cross-tenant identity source scan must not run"); }
    } as unknown as PlatformAuthRepository;

    const status = await platformAuthStatus(repository);

    assert.deepEqual(status.users, { total: 12_000, active: 11_500, disabled: 500 });
    assert.equal(status.sessions.active, 700);
    assert.equal(status.apiKeys?.active, 20);
    assert.deepEqual((status.externalProviders ?? []).map((source) => source.sourceId), ["source-001"]);
  });

  it("resolves only a user's group memberships on authenticated request paths", async () => {
    const calls: string[][] = [];
    const repository = {
      listGroupsByIds: async (groupIds: string[]) => {
        calls.push(groupIds);
        return [];
      },
      listGroups: async () => { throw new Error("full tenant group scan must not run"); }
    };

    await listPlatformAuthUserGroups(repository, {
      groups: ["group-operators", "group-reviewers"],
      organizationId: "org-one",
      defaultSpaceId: "space-one"
    });

    assert.deepEqual(calls, [["group-operators", "group-reviewers"]]);
  });
});

function identitySource(index: number): PlatformAuthStoredIdentitySource {
  const suffix = String(index).padStart(3, "0");
  return {
    sourceId: `source-${suffix}`,
    realmId: `realm-${suffix}`,
    name: `source-${suffix}`,
    displayName: `Source ${suffix}`,
    organizationId: "org-one",
    defaultSpaceId: "space-one",
    type: "oidc",
    status: "active",
    authenticationMode: "external_sso",
    userProvisioning: "just_in_time",
    groupProvisioning: "external_managed",
    managedInPlatform: false,
    loginEnabled: true,
    createdAt: "2026-07-22T00:00:00.000Z",
    updatedAt: "2026-07-22T00:00:00.000Z"
  };
}
