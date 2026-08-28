import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformRedisService, PlatformRedisSubscription } from "../../core/redis/platform_redis.js";
import type {
  PlatformAgentJobProgress,
  PlatformAgentJobRecord
} from "#shared/agents";
import type { PlatformAgentJobProgressPublication } from "./platform_agent_contract.js";
import { createRedisPlatformAgentJobProgressBus } from "./platform_agent_progress_redis.js";

const TEST_TENANT = {
  organizationId: "org-agent-progress-test",
  spaceId: "space-agent-progress-test"
} as const;

describe("redis platform agent progress bus", () => {
  it("fans out job progress publications through scope-filtered Redis channels", async () => {
    const redis = new FakeRedisService();
    const bus = createRedisPlatformAgentJobProgressBus(redis, { channel: "agent-progress-test" });
    const scoped: PlatformAgentJobProgressPublication[] = [];
    const unrelated: PlatformAgentJobProgressPublication[] = [];
    const scopedSubscription = bus.subscribeScope({
      ...TEST_TENANT,
      projectId: "project-a",
      resourceType: "runtime-agent"
    }, (publication) => {
      scoped.push(publication);
    });
    const unrelatedSubscription = bus.subscribeScope({
      ...TEST_TENANT,
      projectId: "project-b",
      resourceType: "runtime-agent"
    }, (publication) => {
      unrelated.push(publication);
    });

    await bus.publish(publication("job-a", {
      projectId: "project-a",
      resourceId: "agent-resource-a",
      resourceType: "runtime-agent"
    }));
    await bus.publish(publication("job-b", {
      projectId: "project-b",
      resourceId: "agent-resource-b",
      resourceType: "runtime-agent"
    }));
    await scopedSubscription.unsubscribe();
    await unrelatedSubscription.unsubscribe();

    assert.deepEqual(scoped.map((item) => item.job.jobId), ["job-a"]);
    assert.deepEqual(unrelated.map((item) => item.job.jobId), ["job-b"]);
    assert.equal(redis.publishCount, 2);
    assert.equal(redis.activeSubscriptions, 0);
  });

  it("does not deliver identical job scopes across tenants", async () => {
    const redis = new FakeRedisService();
    const bus = createRedisPlatformAgentJobProgressBus(redis, { channel: "agent-progress-tenant-test" });
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };
    const delivered: PlatformAgentJobProgressPublication[] = [];
    const subscription = bus.subscribe("shared-job", (item) => {
      delivered.push(item);
    }, {
      ...tenantA,
      projectId: "shared-project",
      resourceId: "shared-resource"
    });

    await bus.publish(publication("shared-job", {
      ...tenantB,
      projectId: "shared-project",
      resourceId: "shared-resource",
      resourceType: "runtime-agent"
    }));
    await bus.publish(publication("shared-job", {
      ...tenantA,
      projectId: "shared-project",
      resourceId: "shared-resource",
      resourceType: "runtime-agent"
    }));
    await subscription.unsubscribe();

    assert.equal(delivered.length, 1);
    assert.equal(delivered[0]?.job.organizationId, tenantA.organizationId);
    assert.equal(delivered[0]?.job.spaceId, tenantA.spaceId);
  });
});

function publication(
  jobId: string,
  scope: {
    organizationId?: string;
    spaceId?: string;
    projectId: string;
    resourceId: string;
    resourceType: "runtime-agent";
  }
): PlatformAgentJobProgressPublication {
  const tenant = {
    organizationId: scope.organizationId ?? TEST_TENANT.organizationId,
    spaceId: scope.spaceId ?? TEST_TENANT.spaceId
  };
  const progress: PlatformAgentJobProgress = {
    stage: "running",
    message: "Running.",
    updatedAt: "2026-06-16T00:00:00.000Z",
    totalSteps: 1,
    completedSteps: 0,
    failedSteps: 0,
    steps: [],
    events: [{
      eventId: `event-${jobId}`,
      createdAt: "2026-06-16T00:00:00.000Z",
      stage: "running",
      message: "Running."
    }]
  };
  const job: PlatformAgentJobRecord = {
    ...tenant,
    jobId,
    agentId: "agent-a",
    jobType: "agent_run",
    status: "running",
    projectBinding: {
      ...scope,
      ...tenant
    },
    priority: 50,
    queuedAt: "2026-06-16T00:00:00.000Z",
    createdAt: "2026-06-16T00:00:00.000Z",
    updatedAt: "2026-06-16T00:00:00.000Z",
    createdBy: "test",
    updatedBy: "test",
    maxAttempts: 1,
    attempts: 1,
    request: {
      actor: "test",
      input: "Run test."
    },
    progress,
    ...scope
  };
  return {
    job,
    progress,
    latestEvent: progress.events?.at(-1),
    terminal: false
  };
}

class FakeRedisService implements PlatformRedisService {
  private readonly handlers = new Map<string, Set<(value: unknown) => Promise<void> | void>>();
  publishCount = 0;

  get activeSubscriptions(): number {
    let count = 0;
    for (const handlers of this.handlers.values()) count += handlers.size;
    return count;
  }

  async close(): Promise<void> {
    this.handlers.clear();
  }

  async delete(): Promise<number> {
    return 0;
  }

  async getJson<T>(): Promise<T | null> {
    return null;
  }

  async increment(): Promise<{ count: number; ttlSeconds: number }> {
    return { count: 1, ttlSeconds: 60 };
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async publishJson(channel: string, value: unknown): Promise<number> {
    this.publishCount += 1;
    const handlers = [...(this.handlers.get(channel) ?? [])];
    await Promise.all(handlers.map((handler) => Promise.resolve(handler(value))));
    return handlers.length;
  }

  async setJson(): Promise<void> {}

  async status(): Promise<{ configured: boolean; ok: boolean }> {
    return { configured: true, ok: true };
  }

  async subscribeJson<T>(channel: string, handler: (message: T) => Promise<void> | void): Promise<PlatformRedisSubscription> {
    let handlers = this.handlers.get(channel);
    if (!handlers) {
      handlers = new Set();
      this.handlers.set(channel, handlers);
    }
    const wrapped = handler as (value: unknown) => Promise<void> | void;
    handlers.add(wrapped);
    return {
      unsubscribe: async () => {
        const current = this.handlers.get(channel);
        if (!current) return;
        current.delete(wrapped);
        if (!current.size) this.handlers.delete(channel);
      }
    };
  }

  async withLock<T>(_key: string, _ttlMs: number, task: () => Promise<T>): Promise<T> {
    return task();
  }
}
