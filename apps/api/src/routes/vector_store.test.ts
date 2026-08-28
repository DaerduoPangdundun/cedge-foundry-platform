import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { PlatformVectorStoreStatusResponse } from "#shared/vector-store";
import type { PlatformVectorStoreService } from "../platform/vector-store/platform_vector_store.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import type { PlatformAuthService, PlatformAuthUser } from "../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../platform/identity/platform_auth.js";
import { handleVectorStoreRoutes } from "./vector_store.js";

type JsonObject = Record<string, unknown>;

describe("vector store routes", () => {
  it("requires platform admin before exposing vector store infrastructure status", async () => {
    let statusCalls = 0;
    let observedTenant: unknown;
    const service: PlatformVectorStoreService = {
      status: async (tenant) => {
        statusCalls += 1;
        observedTenant = tenant;
        return vectorStoreStatus();
      },
      upsert: async () => ({ ok: true, kind: "vector_store_upsert", collectionName: "unused", dimension: 0, upserted: 0 }),
      search: async () => ({ ok: true, kind: "vector_store_search", collectionName: "unused", results: [] })
    };

    await withVectorStoreApi(service, async ({ request }) => {
      const response = await request("/api/vector-store");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "vector store status access requires platform admin permission");
      assert.equal(statusCalls, 0);
    }, {
      auth: authService("member")
    });

    await withVectorStoreApi(service, async ({ request }) => {
      const response = await request("/api/vector-store");
      assert.equal(response.status, 200);
      assert.equal(((response.body.store as JsonObject).address), "milvus.internal:19530");
      assert.equal(statusCalls, 1);
      assert.deepEqual(observedTenant, {
        organizationId: "org-vector-active",
        spaceId: "space-vector-active"
      });
    }, {
      auth: authService("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN], {
        organizationId: "org-vector-default",
        defaultSpaceId: "space-vector-default",
        sessionOrganizationId: "org-vector-active",
        sessionSpaceId: "space-vector-active"
      })
    });
  });
});

async function withVectorStoreApi(
  service: PlatformVectorStoreService,
  run: (context: { request: (path: string) => Promise<{ status: number; body: JsonObject }> }) => Promise<void>,
  options: { auth?: PlatformAuthService } = {}
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleVectorStoreRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        {
          vectorStore: service,
          auth: options.auth ?? authService("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN])
        }
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(routeErrorStatus(error), { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(routeErrorBody(error)));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path) => {
        const response = await fetch(`http://127.0.0.1:${port}${path}`);
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      }
    });
  } finally {
    await close(server);
  }
}

function authService(
  userId: string,
  permissions: string[] = [],
  tenant: {
    organizationId?: string;
    defaultSpaceId?: string;
    sessionOrganizationId?: string;
    sessionSpaceId?: string;
  } = {}
): PlatformAuthService {
  const user: PlatformAuthUser = {
    userId,
    username: userId,
    displayName: userId,
    status: "active",
    roles: [],
    groups: [],
    permissions,
    ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
    ...(tenant.defaultSpaceId ? { defaultSpaceId: tenant.defaultSpaceId } : {}),
    createdAt: "2026-06-16T00:00:00.000Z",
    updatedAt: "2026-06-16T00:00:00.000Z"
  };
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user,
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions,
        source: "verified_session"
      },
      auth: { ok: true },
      session: {
        sessionId: "vector-store-test-session",
        userId,
        issuedAt: "2026-06-16T00:00:00.000Z",
        expiresAt: "2026-06-17T00:00:00.000Z",
        lastSeenAt: "2026-06-16T00:00:00.000Z",
        credentialSource: "cookie",
        authenticationMethods: ["password", "totp"],
        assurance: "multi_factor",
        ...(tenant.sessionOrganizationId ? { organizationId: tenant.sessionOrganizationId } : {}),
        ...(tenant.sessionSpaceId ? { spaceId: tenant.sessionSpaceId } : {})
      }
    })
  } as unknown as PlatformAuthService;
}

function vectorStoreStatus(): PlatformVectorStoreStatusResponse {
  return {
    ok: true,
    kind: "vector_store_status",
    generatedAt: "2026-06-16T00:00:00.000Z",
    store: {
      kind: "milvus",
      mode: "standalone",
      address: "milvus.internal:19530",
      healthUrl: "http://milvus.internal:9091/healthz",
      defaultDatabase: "default",
      configured: true,
      ready: true
    },
    defaultIndexes: [{
      indexId: "vector-index:model-one:default",
      displayName: "Model default vector index",
      embeddingAssetId: "model-one",
      embeddingEndpointId: "model-one:primary",
      vectorStore: "milvus",
      collectionName: "platform_embeddings_model_one",
      dimension: 1536,
      distanceMetric: "COSINE",
      scope: { type: "platform" },
      source: { kind: "aip_control", id: "model-one" },
      updatedAt: "2026-06-16T00:00:00.000Z"
    }]
  };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
