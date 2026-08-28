import assert from "node:assert/strict";
import test from "node:test";
import { createPlatformNotepadAiJobScheduler } from "./platform_notepad_ai_job_scheduler.js";

test("Notepad AI job scheduler is bounded, non-overlapping and reports worker outcomes", async () => {
  let calls = 0;
  let scheduled: (() => void) | undefined;
  const scheduler = createPlatformNotepadAiJobScheduler({
    worker: {
      runOnce: async () => {
        calls += 1;
        return calls === 1 ? { status: "idle" } : { status: "succeeded" };
      }
    },
    scope: { namespace: "foundry-platform", organizationId: "org-a", spaceId: "space-a" },
    workerId: "worker-a",
    intervalMs: 50,
    leaseMs: 100,
    setTimer: (callback) => { scheduled = callback; return {}; },
    clearTimer: () => { scheduled = undefined; }
  });
  scheduler.start();
  assert.equal(scheduler.status().started, true);
  assert.equal(scheduler.status().intervalMs, 1000);
  assert.equal(scheduler.status().leaseMs, 5000);
  assert.ok(scheduled);
  assert.equal((await scheduler.runOnce()).status, "idle");
  assert.equal((await scheduler.runOnce()).status, "succeeded");
  assert.equal(scheduler.status().emptyTicks, 1);
  assert.equal(scheduler.status().completedTicks, 1);
  assert.equal(scheduler.status().lastError, undefined);
  assert.ok(scheduler.status().lastStartedAt);
  assert.ok(scheduler.status().lastFinishedAt);
  scheduler.stop();
  assert.equal(scheduler.status().started, false);
});

test("Notepad AI job scheduler retains worker failures for dependency alerting", async () => {
  const scheduler = createPlatformNotepadAiJobScheduler({
    worker: {
      runOnce: async () => ({
        status: "failed",
        job: { error: "model request failed" }
      } as never)
    },
    scope: { namespace: "foundry-platform", organizationId: "org-a", spaceId: "space-a" },
    workerId: "worker-a",
    intervalMs: 5_000,
    leaseMs: 60_000
  });

  assert.equal((await scheduler.runOnce()).status, "failed");
  assert.equal(scheduler.status().failedTicks, 1);
  assert.equal(scheduler.status().lastError, "model request failed");
});
