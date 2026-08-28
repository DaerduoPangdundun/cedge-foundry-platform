import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformAgentSessionCleanupRequest,
  PlatformAgentSessionCleanupResponse
} from "#shared/agents";
import {
  createPlatformAgentSessionCleanupScheduler
} from "./platform_agent_session_cleanup_scheduler.js";
import type { PlatformAgentStudioService } from "./platform_agent_contract.js";

describe("platform agent session cleanup scheduler", () => {
  it("runs session cleanup with the configured scope and limit", async () => {
    const requests: PlatformAgentSessionCleanupRequest[] = [];
    const scheduler = createPlatformAgentSessionCleanupScheduler({
      agents: cleanupAgents(async (request) => {
        requests.push(request);
        return cleanupResponse({
          total: 2,
          cleaned: 2
        });
      }),
      intervalMs: 500,
      limit: 7,
      request: {
        actor: "runtime-one:agent-session-cleanup",
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        resourceId: "agent-one",
        resourceType: "runtime-agent"
      }
    });

    const result = await scheduler.runOnce();

    assert.equal(result.status, "completed");
    assert.deepEqual(requests, [{
      actor: "runtime-one:agent-session-cleanup",
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      resourceId: "agent-one",
      resourceType: "runtime-agent",
      limit: 7
    }]);
    assert.equal(scheduler.status().ticks, 1);
    assert.equal(scheduler.status().completedTicks, 1);
    assert.equal(scheduler.status().emptyTicks, 0);
    assert.equal(scheduler.status().lastResult?.cleaned, 2);
    assert.deepEqual(scheduler.status().scope, {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      resourceId: "agent-one",
      resourceType: "runtime-agent"
    });
  });

  it("forwards an explicitly configured scheduler actor and records empty cleanup ticks", async () => {
    const requests: PlatformAgentSessionCleanupRequest[] = [];
    const scheduler = createPlatformAgentSessionCleanupScheduler({
      agents: cleanupAgents(async (request) => {
        requests.push(request);
        return cleanupResponse();
      }),
      request: {
        actor: "runtime-test:agent-session-cleanup",
        organizationId: "org-agent-cleanup-test",
        spaceId: "space-agent-cleanup-test"
      }
    });

    await scheduler.runOnce();

    assert.equal(requests[0]?.actor, "runtime-test:agent-session-cleanup");
    assert.equal(requests[0]?.limit, 100);
    assert.equal(scheduler.status().completedTicks, 1);
    assert.equal(scheduler.status().emptyTicks, 1);
  });

  it("skips overlapping cleanup ticks", async () => {
    let release: (() => void) | undefined;
    const scheduler = createPlatformAgentSessionCleanupScheduler({
      agents: cleanupAgents(() => new Promise<PlatformAgentSessionCleanupResponse>((resolve) => {
        release = () => resolve(cleanupResponse({ total: 1, cleaned: 1 }));
      }))
    });

    const firstRun = scheduler.runOnce();
    const secondRun = await scheduler.runOnce();
    release?.();
    await firstRun;

    assert.equal(secondRun.status, "skipped");
    assert.equal(scheduler.status().ticks, 1);
    assert.equal(scheduler.status().skippedTicks, 1);
  });

  it("schedules and clears runtime timers", () => {
    const timers: Array<() => void> = [];
    let cleared = 0;
    const scheduler = createPlatformAgentSessionCleanupScheduler({
      agents: cleanupAgents(async () => cleanupResponse()),
      intervalMs: 2500,
      setTimer: (callback) => {
        timers.push(callback);
        return {};
      },
      clearTimer: () => {
        cleared += 1;
      }
    });

    scheduler.start();
    scheduler.start();
    assert.equal(scheduler.status().started, true);
    assert.equal(timers.length, 1);

    scheduler.stop();
    assert.equal(scheduler.status().started, false);
    assert.equal(cleared, 1);
  });
});

function cleanupAgents(
  cleanupSessions: (request: PlatformAgentSessionCleanupRequest) => Promise<PlatformAgentSessionCleanupResponse>
): Required<Pick<PlatformAgentStudioService, "cleanupSessions">> {
  return { cleanupSessions };
}

function cleanupResponse(
  values: Partial<Pick<PlatformAgentSessionCleanupResponse, "total" | "cleaned" | "failed">> = {}
): PlatformAgentSessionCleanupResponse {
  return {
    ok: true,
    kind: "agent_session_cleanup",
    generatedAt: "2026-07-07T00:00:00.000Z",
    total: values.total ?? 0,
    cleaned: values.cleaned ?? 0,
    failed: values.failed ?? 0,
    sessions: []
  };
}
