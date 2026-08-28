import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type {
  PlatformAgentSessionCleanupScheduler
} from "../platform/agents/platform_agent_session_cleanup_scheduler.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import { handleAgentSessionCleanupSchedulerRoutes } from "./agent_session_cleanup_scheduler.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

describe("agent session cleanup scheduler routes", () => {
  it("requires platform admin permission for scheduler status", async () => {
    await withAgentSessionCleanupSchedulerApi(scheduler(), async ({ request }) => {
      const response = await request("/api/runtime/agents/sessions/cleanup-scheduler");

      assert.equal(response.status, 403);
      assert.equal(response.body.error, "agent session cleanup scheduler status requires platform admin permission");
    }, authService("user"));
  });

  it("exposes scheduler status for platform admins", async () => {
    const calls: string[] = [];
    await withAgentSessionCleanupSchedulerApi(scheduler(calls), async ({ request }) => {
      const response = await request("/api/runtime/agents/sessions/cleanup-scheduler");

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "platform_agent_session_cleanup_scheduler");
      const status = response.body.scheduler as JsonObject;
      assert.equal(status.started, false);
      assert.equal(status.intervalMs, 60000);
      assert.deepEqual(status.scope, {
        organizationId: "org-one",
        spaceId: "space-one"
      });
      assert.deepEqual(calls, ["status"]);
    }, authService("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN]));
  });

  it("runs the scheduler manually for platform admins", async () => {
    const calls: string[] = [];
    await withAgentSessionCleanupSchedulerApi(scheduler(calls), async ({ request }) => {
      const response = await request("/api/runtime/agents/sessions/cleanup-scheduler/run", { method: "POST" });

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "platform_agent_session_cleanup_scheduler_run");
      assert.equal((response.body.result as JsonObject).status, "completed");
      assert.equal((((response.body.result as JsonObject).result as JsonObject).cleaned), 1);
      assert.deepEqual(calls, ["runOnce", "status"]);
    }, authService("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN]));
  });

  it("starts and stops the scheduler for platform admins", async () => {
    const calls: string[] = [];
    await withAgentSessionCleanupSchedulerApi(scheduler(calls), async ({ request }) => {
      let response = await request("/api/runtime/agents/sessions/cleanup-scheduler/start", { method: "POST" });

      assert.equal(response.status, 200);
      assert.equal(((response.body.scheduler as JsonObject).started), true);

      response = await request("/api/runtime/agents/sessions/cleanup-scheduler/stop", { method: "POST" });

      assert.equal(response.status, 200);
      assert.equal(((response.body.scheduler as JsonObject).started), false);
      assert.deepEqual(calls, ["start", "status", "stop", "status"]);
    }, authService("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN]));
  });
});

function scheduler(calls: string[] = []): PlatformAgentSessionCleanupScheduler {
  let started = false;
  return {
    start() {
      calls.push("start");
      started = true;
    },
    stop() {
      calls.push("stop");
      started = false;
    },
    async runOnce() {
      calls.push("runOnce");
      return {
        ok: true,
        status: "completed",
        startedAt: "2026-07-07T00:00:00.000Z",
        finishedAt: "2026-07-07T00:00:01.000Z",
        result: {
          ok: true,
          kind: "agent_session_cleanup",
          generatedAt: "2026-07-07T00:00:01.000Z",
          total: 1,
          cleaned: 1,
          failed: 0,
          sessions: []
        }
      };
    },
    status() {
      calls.push("status");
      return {
        running: false,
        started,
        intervalMs: 60000,
        limit: 100,
        ticks: 0,
        completedTicks: 0,
        emptyTicks: 0,
        skippedTicks: 0,
        failedTicks: 0,
        scope: {
          organizationId: "org-one",
          spaceId: "space-one"
        }
      };
    }
  };
}

async function withAgentSessionCleanupSchedulerApi(
  schedulerService: PlatformAgentSessionCleanupScheduler,
  callback: (client: { request: (path: string, options?: { method?: string; body?: unknown }) => Promise<ApiResponse> }) => Promise<void>,
  auth: PlatformAuthService
): Promise<void> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    void handleAgentSessionCleanupSchedulerRoutes(request, response, url, {
      scheduler: schedulerService,
      auth
    }).catch((error: unknown) => {
      response.statusCode = routeErrorStatus(error);
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify(routeErrorBody(error)));
    });
  });

  await listen(server);
  const port = (server.address() as AddressInfo).port;
  try {
    await callback({
      request: async (path, options = {}) => {
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody ? { "Content-Type": "application/json" } : undefined,
          body: hasBody ? JSON.stringify(options.body) : undefined
        });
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
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username: userId,
        displayName: userId,
        organizationId: "org-one",
        defaultSpaceId: "space-one",
        status: "active",
        roles: [],
        groups: [],
        permissions,
        createdAt: "2026-07-07T00:00:00.000Z",
        updatedAt: "2026-07-07T00:00:00.000Z"
      },
      session: {
        organizationId: "org-one",
        spaceId: "space-one",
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
      auth: {
        ok: true
      }
    })
  } as unknown as PlatformAuthService;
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
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}
