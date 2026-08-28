import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { McpToolSurfaceResponse } from "#shared/mcp";
import type { PlatformMcpService } from "../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import { handleMcpRoutes } from "./mcp.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
}

describe("mcp routes", () => {
  it("preserves the active session tenant across MCP surface and RPC dispatch", async () => {
    const seenOptions: unknown[] = [];
    await withMcpApi(async ({ request }) => {
      const surface = await request("/api/mcp/tool-surface");
      assert.equal(surface.status, 200);
      const rpc = await request("/api/mcp/rpc", {
        method: "POST",
        body: { jsonrpc: "2.0", id: 1, method: "tools/list" }
      });
      assert.equal(rpc.status, 200);
      assert.deepEqual(seenOptions, [
        {
          organizationId: "org-mcp-active",
          spaceId: "space-mcp-active",
          includeRuntimeTools: false
        },
        {
          organizationId: "org-mcp-active",
          spaceId: "space-mcp-active",
          includeRuntimeTools: false
        }
      ]);
    }, {
      mcp: mcpService(seenOptions),
      auth: authService(authUser("mcp-user", [], {
        organizationId: "org-mcp-default",
        defaultSpaceId: "space-mcp-default"
      }), {
        organizationId: "org-mcp-active",
        spaceId: "space-mcp-active"
      })
    });
  });

  it("requires platform admin before exposing internal runtime tools", async () => {
    const seenOptions: unknown[] = [];
    await withMcpApi(async ({ request }) => {
      const response = await request("/api/mcp/tool-surface?includeRuntimeTools=true");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "platform admin permission is required for internal MCP runtime tools");

      const rpc = await request("/api/mcp/rpc?includeRuntimeTools=true", {
        method: "POST",
        body: {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list"
        }
      });
      assert.equal(rpc.status, 403);
      assert.equal(rpc.body.error, "platform admin permission is required for internal MCP runtime tools");
      assert.deepEqual(seenOptions, []);
    }, {
      mcp: mcpService(seenOptions),
      auth: authService(authUser("mcp-user"))
    });

    await withMcpApi(async ({ request }) => {
      const response = await request("/api/mcp/tool-surface?includeRuntimeTools=true");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "mcp_tool_surface");
      assert.equal((seenOptions[0] as { includeRuntimeTools?: boolean }).includeRuntimeTools, true);
    }, {
      mcp: mcpService(seenOptions),
      auth: authService(authUser("mcp-admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN]))
    });
  });
});

async function withMcpApi(
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  context: {
    mcp?: PlatformMcpService;
    auth?: PlatformAuthService;
  } = {}
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleMcpRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"), {
        mcp: context.mcp ?? mcpService(),
        auth: context.auth
      });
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
      request: async (path, options = {}) => {
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: options.body ? { "Content-Type": "application/json" } : undefined,
          body: options.body ? JSON.stringify(options.body) : undefined
        });
        return {
          status: response.status,
          body: response.headers.get("content-type")?.includes("application/json")
            ? await response.json() as JsonObject
            : {}
        };
      }
    });
  } finally {
    await close(server);
  }
}

function mcpService(optionsLog: unknown[] = []): PlatformMcpService {
  return {
    toolSurface: async (options = {}): Promise<McpToolSurfaceResponse> => {
      optionsLog.push(options);
      return {
        ok: true,
        kind: "mcp_tool_surface",
        generatedAt: "2026-06-16T00:00:00.000Z",
        version: "test",
        summary: {
          total: 0,
          ontologyObjectQueries: 0,
          ontologyActions: 0,
          logicFunctions: 0,
          agentFunctions: 0,
          runtimeTools: 0,
          readOnly: 0,
          writeCapable: 0
        },
        tools: [],
        gaps: [],
        nextActions: []
      };
    }
  };
}

function authService(
  user: PlatformAuthUser | null,
  activeTenant?: { organizationId: string; spaceId: string }
): PlatformAuthService {
  return {
    currentSession: async () => user
      ? {
          ok: true,
          authenticated: true,
          user,
          principal: {
            id: user.userId,
            displayName: user.displayName,
            roles: user.roles,
            groups: user.groups,
            permissions: user.permissions,
            source: "verified_session"
          },
          session: {
            sessionId: "session-one",
            userId: user.userId,
            assurance: "multi_factor",
            createdAt: "2026-06-16T00:00:00.000Z",
            expiresAt: "2026-06-17T00:00:00.000Z",
            active: true,
            organizationId: activeTenant?.organizationId ?? "org-mcp-test",
            spaceId: activeTenant?.spaceId ?? "space-mcp-test"
          },
          auth: { configured: true, passwordLoginEnabled: true, externalLoginEnabled: false }
        }
      : { ok: true, authenticated: false, auth: { configured: true, passwordLoginEnabled: true, externalLoginEnabled: false } },
    status: async () => ({ configured: true, passwordLoginEnabled: true, externalLoginEnabled: false })
  } as unknown as PlatformAuthService;
}

function authUser(
  userId: string,
  permissions: string[] = [],
  tenant: { organizationId?: string; defaultSpaceId?: string } = {}
): PlatformAuthUser {
  return {
    userId,
    username: userId,
    displayName: userId,
    roles: [],
    groups: [],
    permissions,
    ...tenant,
    status: "active",
    createdAt: "2026-06-16T00:00:00.000Z",
    updatedAt: "2026-06-16T00:00:00.000Z"
  };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
