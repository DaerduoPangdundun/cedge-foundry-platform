import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { PlatformModelResourceRegistryResponse } from "#shared/model-resources";
import type { PlatformModelResourceRegistryService } from "../core/runtime/platform_runtime_services.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import type { PlatformAuthService, PlatformAuthUser } from "../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../platform/identity/platform_auth.js";
import { handleModelResourceRoutes } from "./model_resources.js";

type JsonObject = Record<string, unknown>;

describe("model resource routes", () => {
  it("requires platform admin before exposing model endpoints and credential refs", async () => {
    let registryCalls = 0;
    let registryTenant: { organizationId?: string; spaceId?: string } | undefined;
    const service: PlatformModelResourceRegistryService = {
      registry: async (tenant) => {
        registryCalls += 1;
        registryTenant = tenant;
        return registryResponse();
      },
      objectRecords: async () => []
    };

    await withModelResourceApi(service, async ({ request }) => {
      const response = await request("/api/model-resources");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "model resource registry access requires platform admin permission");
      assert.equal(registryCalls, 0);
    }, {
      auth: authService("member")
    });

    await withModelResourceApi(service, async ({ request }) => {
      const response = await request("/api/model-resources");
      assert.equal(response.status, 200);
      assert.equal((response.body.endpoints as JsonObject[])[0]?.credentialRefs instanceof Array, true);
      assert.equal(registryCalls, 1);
      assert.deepEqual(registryTenant, { organizationId: "org-route", spaceId: "space-session" });
    });
  });
});

async function withModelResourceApi(
  service: PlatformModelResourceRegistryService,
  run: (context: { request: (path: string) => Promise<{ status: number; body: JsonObject }> }) => Promise<void>,
  options: { auth?: PlatformAuthService } = {}
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleModelResourceRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        {
          modelResources: service,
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

function authService(userId: string, permissions: string[] = []): PlatformAuthService {
  const user: PlatformAuthUser = {
    userId,
    username: userId,
    displayName: userId,
    organizationId: "org-route",
    defaultSpaceId: "space-user",
    status: "active",
    roles: [],
    groups: [],
    permissions,
    createdAt: "2026-06-16T00:00:00.000Z",
    updatedAt: "2026-06-16T00:00:00.000Z"
  };
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user,
      session: {
        sessionId: "session-route",
        userId,
        organizationId: "org-route",
        spaceId: "space-session",
        issuedAt: "2026-06-16T00:00:00.000Z",
        expiresAt: "2026-06-17T00:00:00.000Z",
        lastSeenAt: "2026-06-16T00:00:00.000Z",
        credentialSource: "cookie",
        assurance: "multi_factor"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions,
        source: "verified_session"
      },
      auth: { ok: true }
    })
  } as unknown as PlatformAuthService;
}

function registryResponse(): PlatformModelResourceRegistryResponse {
  return {
    ok: true,
    kind: "model_resource_registry",
    generatedAt: "2026-06-16T00:00:00.000Z",
    assets: [],
    endpoints: [{
      endpointId: "model-one:primary",
      assetId: "model-one",
      displayName: "Model endpoint",
      protocol: "openai_chat",
      provider: "openai",
      apiBase: "https://api.example.test",
      authMode: "bearer_secret_ref",
      credentialRefs: [{ kind: "platform_secret_ref", purpose: "aip_model_api_key", ref: "secret:model-one", scope: "platform", status: "configured" }],
      status: "enabled",
      source: { kind: "aip_control", id: "model-one" },
      updatedAt: "2026-06-16T00:00:00.000Z"
    }],
    bindings: [],
    vectorIndexes: [],
    objectProjection: {
      generatedAt: "2026-06-16T00:00:00.000Z",
      records: []
    }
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
