import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  configuredPlatformActionBranchService,
  createPlatformGlobalBranchingHttpService,
  PLATFORM_GLOBAL_BRANCHING_ENDPOINT_ENV,
  PLATFORM_GLOBAL_BRANCHING_TOKEN_FILE_ENV
} from "./action_branch_http_service.js";

describe("Global Branching HTTP Action provider", () => {
  it("resolves an exact tenant, project, actor, branch, and index scope", async () => {
    const requests: Array<{ url: URL; init?: RequestInit }> = [];
    const service = createPlatformGlobalBranchingHttpService({
      endpoint: "https://branching.example.test/foundry/",
      bearerTokenFile: "C:\\secrets\\global-branching-token"
    }, {
      readTokenFile: async () => "rotated-token\n",
      fetch: async (input, init) => {
        requests.push({ url: new URL(String(input)), init });
        return jsonResponse(resolveResponse());
      }
    });

    const record = await service.get(scope());

    assert.equal(service.providerKind, "global_branching");
    assert.deepEqual(record, {
      source: "global_branching",
      branchName: "feature/action-test",
      projectId: "project-one",
      organizationId: "org-one",
      spaceId: "space-one",
      branchOwnerId: "branch-owner",
      authorizedActorId: "actor-one",
      status: "active",
      indexedObjectTypeIds: ["Document", "Ticket"],
      catalogRevision: "catalog-v17"
    });
    assert.equal(
      requests[0]?.url.href,
      "https://branching.example.test/foundry/v1/action-branches/resolve?branchName=feature%2Faction-test&projectId=project-one"
    );
    assert.deepEqual(requests[0]?.init?.headers, {
      accept: "application/json",
      authorization: "Bearer rotated-token",
      "x-platform-actor-id": "actor-one",
      "x-platform-organization-id": "org-one",
      "x-platform-project-id": "project-one",
      "x-platform-space-id": "space-one"
    });
    assert.equal(requests[0]?.init?.redirect, "error");
  });

  it("fails closed when the provider response drifts from authorized scope", async () => {
    const service = createPlatformGlobalBranchingHttpService({
      endpoint: "https://branching.example.test",
      bearerTokenFile: "C:\\secrets\\global-branching-token"
    }, {
      readTokenFile: async () => "token",
      fetch: async () => jsonResponse({
        ...resolveResponse(),
        authorization: { actorId: "another-actor", allowed: true }
      })
    });

    await assert.rejects(
      () => service.get(scope()),
      /authorization.actorId does not match the authorized request scope/
    );
  });

  it("returns null only for an authoritative not-found response", async () => {
    const service = createPlatformGlobalBranchingHttpService({
      endpoint: "http://127.0.0.1:9900",
      bearerTokenFile: "C:\\secrets\\global-branching-token"
    }, {
      readTokenFile: async () => "token",
      fetch: async () => new Response("", { status: 404 })
    });

    assert.equal(await service.get(scope()), null);
  });

  it("requires endpoint and token file together and rejects insecure remote endpoints", () => {
    assert.equal(configuredPlatformActionBranchService({}), undefined);
    assert.throws(
      () => configuredPlatformActionBranchService({
        [PLATFORM_GLOBAL_BRANCHING_ENDPOINT_ENV]: "https://branching.example.test"
      }),
      /must be configured together/
    );
    assert.throws(
      () => createPlatformGlobalBranchingHttpService({
        endpoint: "http://branching.example.test",
        bearerTokenFile: "C:\\secrets\\global-branching-token"
      }),
      /must use HTTPS/
    );
  });
});

function scope() {
  return {
    branchName: "feature/action-test",
    projectId: "project-one",
    organizationId: "org-one",
    spaceId: "space-one",
    actor: "actor-one"
  };
}

function resolveResponse() {
  return {
    ok: true,
    kind: "global_branching_action_branch",
    branch: {
      source: "global_branching",
      branchName: "feature/action-test",
      projectId: "project-one",
      organizationId: "org-one",
      spaceId: "space-one",
      branchOwnerId: "branch-owner",
      status: "active",
      catalogRevision: "catalog-v17"
    },
    authorization: {
      actorId: "actor-one",
      allowed: true
    },
    ontologyIndex: {
      objectTypeIds: ["Ticket", "Document", "Ticket"]
    }
  };
}

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}
