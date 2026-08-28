import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformMobileWorkspaceProvisioningService } from "../platform/mobile/platform_mobile_workspace_provisioning_service.js";
import { handleMobileWorkspaceProvisioningRoutes } from "./mobile_workspace_provisioning.js";

describe("mobile workspace provisioning routes", () => {
  it("uses only the app-bound Bearer identity and rejects client product selection", async () => {
    const calls: string[] = [];
    await withRoutes(nativeAuth("bearer"), provisioningService(calls), async (request) => {
      const status = await request("GET");
      assert.equal(status.status, 200);

      const provisioned = await request("POST", {});
      assert.equal(provisioned.status, 200);

      const override = await request("POST", { productId: "another-product" });
      assert.equal(override.status, 400);
      assert.equal(override.body.code, "INVALID_REQUEST_SCHEMA");
    });
    assert.deepEqual(calls, [
      "status:mainland-china-shrimp-mobile:user-one:org-acme:space-operations",
      "provision:mainland-china-shrimp-mobile:user-one:org-acme:space-operations"
    ]);
  });

  it("rejects a browser cookie session", async () => {
    await withRoutes(nativeAuth("cookie"), provisioningService([]), async (request) => {
      assert.equal((await request("GET")).status, 403);
    });
  });
});

function nativeAuth(credentialSource: "bearer" | "cookie"): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId: "user-one",
        username: "operator",
        displayName: "Operator",
        status: "active",
        roles: [],
        groups: [],
        permissions: [],
        organizationId: "org-acme",
        defaultSpaceId: "space-operations",
        createdAt: "2026-08-24T00:00:00.000Z",
        updatedAt: "2026-08-24T00:00:00.000Z"
      },
      principal: {
        id: "user-one",
        displayName: "Operator",
        source: "verified_session",
        roles: [],
        groups: [],
        permissions: []
      },
      session: {
        sessionId: "session-one",
        userId: "user-one",
        organizationId: "org-acme",
        spaceId: "space-operations",
        issuedAt: "2026-08-24T00:00:00.000Z",
        expiresAt: "2026-08-25T00:00:00.000Z",
        lastSeenAt: "2026-08-24T00:00:00.000Z",
        active: true,
        current: true,
        credentialSource,
        nativeDevice: {
          deviceId: "ios-device-001",
          platform: "ios",
          appId: "mainland-china-shrimp-mobile"
        }
      },
      auth: {
        ok: true,
        kind: "platform_auth_status",
        generatedAt: "2026-08-24T00:00:00.000Z",
        enabled: true
      }
    })
  } as unknown as PlatformAuthService;
}

function provisioningService(calls: string[]): PlatformMobileWorkspaceProvisioningService {
  const result = (context: Parameters<PlatformMobileWorkspaceProvisioningService["status"]>[0]) => ({
    ok: true as const,
    kind: "platform_mobile_workspace_provisioning" as const,
    provisioning: {
      provisioningId: "mobile-workspace-one",
      status: "ready" as const,
      appId: context.appId,
      productId: "mainland-china-shrimp-operations",
      version: "0.1.0",
      userId: context.actor.userId,
      organizationId: context.organizationId,
      spaceId: context.spaceId,
      projectId: "project-one",
      projectName: "Mainland China Shrimp - Operator",
      attempt: 1,
      createdAt: "2026-08-25T00:00:00.000Z",
      updatedAt: "2026-08-25T00:00:00.000Z"
    }
  });
  return {
    status: async (context) => {
      calls.push(`status:${context.appId}:${context.actor.userId}:${context.organizationId}:${context.spaceId}`);
      return result(context);
    },
    provision: async (context) => {
      calls.push(`provision:${context.appId}:${context.actor.userId}:${context.organizationId}:${context.spaceId}`);
      return result(context);
    }
  };
}

async function withRoutes(
  auth: PlatformAuthService,
  provisioning: PlatformMobileWorkspaceProvisioningService,
  task: (request: (method: string, body?: unknown) => Promise<{ status: number; body: Record<string, unknown> }>) => Promise<void>
) {
  const server = createServer(async (incoming, response) => {
    const url = new URL(incoming.url ?? "/", "http://127.0.0.1");
    if (await handleMobileWorkspaceProvisioningRoutes(incoming, response, url, { auth, provisioning })) return;
    response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    await task(async (method, body) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/mobile/workspace-provisioning`, {
        method,
        headers: { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    });
  } finally {
    await close(server);
  }
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
