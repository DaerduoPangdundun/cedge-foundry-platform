import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformAgentJobProgress,
  PlatformAgentJobRecord
} from "#shared/agents";
import { createInProcessPlatformAgentJobProgressHub } from "./platform_agent_progress_hub.js";

const TEST_TENANT = {
  organizationId: "org-agent-progress-test",
  spaceId: "space-agent-progress-test"
} as const;

describe("in-process platform agent progress hub", () => {
  it("records fanout metrics for matched handlers, failures, and subscribers", async () => {
    const hub = createInProcessPlatformAgentJobProgressHub();
    const delivered: string[] = [];
    const jobSubscription = hub.subscribe("job-one", (publication) => {
      delivered.push(`job:${publication.job.jobId}`);
    }, TEST_TENANT);
    const scopedSubscription = hub.subscribeScope({
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    }, (publication) => {
      delivered.push(`scope:${publication.job.jobId}`);
    });
    const failingSubscription = hub.subscribeScope({
      ...TEST_TENANT,
      projectId: "project-one"
    }, () => {
      throw new Error("progress handler failed");
    });

    assert.equal(hub.subscriberCount(), 3);
    assert.deepEqual(hub.metrics(), {
      publishCalls: 0,
      handlerDeliveries: 0,
      handlerFailures: 0,
      jobSubscribers: 1,
      scopeSubscribers: 2,
      totalSubscribers: 3
    });

    hub.publish({
      job: agentJobRecord("job-one"),
      progress: agentJobProgress("running"),
      latestEvent: {
        eventId: "event-one",
        stage: "running",
        message: "Job is running.",
        createdAt: "2026-06-17T00:00:00.000Z"
      },
      terminal: false
    });
    await nextTick();

    const metrics = hub.metrics();
    assert.deepEqual(delivered, ["job:job-one", "scope:job-one"]);
    assert.equal(metrics.publishCalls, 1);
    assert.equal(metrics.handlerDeliveries, 3);
    assert.equal(metrics.handlerFailures, 1);
    assert.equal(metrics.lastPublishedJobId, "job-one");
    assert.equal(typeof metrics.lastPublishedAt, "string");
    assert.equal(typeof metrics.lastHandlerFailureAt, "string");

    jobSubscription.unsubscribe();
    scopedSubscription.unsubscribe();
    failingSubscription.unsubscribe();
    assert.equal(hub.subscriberCount(), 0);
    assert.equal(hub.metrics().totalSubscribers, 0);
  });

  it("isolates identical job and project scopes by tenant", async () => {
    const hub = createInProcessPlatformAgentJobProgressHub();
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };
    const delivered: string[] = [];
    const jobSubscription = hub.subscribe("shared-job", () => {
      delivered.push("job");
    }, tenantA);
    const scopeSubscription = hub.subscribeScope({
      ...tenantA,
      projectId: "project-one",
      resourceId: "resource-one"
    }, () => {
      delivered.push("scope");
    });

    hub.publish({
      job: agentJobRecord("shared-job", tenantB),
      progress: agentJobProgress("running"),
      terminal: false
    });
    hub.publish({
      job: agentJobRecord("shared-job", tenantA),
      progress: agentJobProgress("running"),
      terminal: false
    });
    await nextTick();

    assert.deepEqual(delivered, ["job", "scope"]);
    jobSubscription.unsubscribe();
    scopeSubscription.unsubscribe();
  });
});

function agentJobRecord(
  jobId: string,
  tenant: { organizationId: string; spaceId: string } = TEST_TENANT
): PlatformAgentJobRecord {
  return {
    jobId,
    agentId: "agent-one",
    ...(tenant ?? {}),
    jobType: "agent_run",
    status: "running",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    createdAt: "2026-06-17T00:00:00.000Z",
    updatedAt: "2026-06-17T00:00:00.000Z",
    queuedAt: "2026-06-17T00:00:00.000Z",
    createdBy: "tester",
    updatedBy: "tester",
    priority: 50,
    attempts: 1,
    maxAttempts: 3,
    request: {
      actor: "tester",
      input: "Run progress hub test."
    },
    progress: agentJobProgress("running")
  };
}

function agentJobProgress(stage: PlatformAgentJobProgress["stage"]): PlatformAgentJobProgress {
  return {
    stage,
    message: "Progress hub test.",
    updatedAt: "2026-06-17T00:00:00.000Z",
    totalSteps: 1,
    completedSteps: 0,
    failedSteps: 0,
    steps: [],
    events: []
  };
}

function nextTick(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}
