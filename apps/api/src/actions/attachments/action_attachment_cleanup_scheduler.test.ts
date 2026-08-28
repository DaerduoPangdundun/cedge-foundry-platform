import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionAttachmentObjectReader } from "./action_attachment_service.js";
import { ActionAttachmentCleanupScheduler } from "./action_attachment_cleanup_scheduler.js";

describe("Action attachment cleanup scheduler", () => {
  it("runs bounded reconciliation and exposes lifecycle evidence", async () => {
    const calls: number[] = [];
    let attached = false;
    const scheduler = new ActionAttachmentCleanupScheduler({
      attachObjectAccessResolver() {
        attached = true;
      },
      async reconcileLinkedOrphans(_objects: ActionAttachmentObjectReader, limit: number) {
        calls.push(limit);
        return { scanned: 1, updated: 1, deleted: 1, failed: 0 };
      }
    } as never, {
      async get() {
        return null;
      }
    }, {
      intervalMs: 60_000,
      limit: 25
    });

    scheduler.attachObjectAccessResolver(async () => null);

    const result = await scheduler.tick();
    assert.equal(attached, true);
    assert.deepEqual(result, { scanned: 1, updated: 1, deleted: 1, failed: 0 });
    assert.deepEqual(calls, [25]);
    assert.deepEqual(scheduler.status(), {
      started: false,
      running: false,
      intervalMs: 60_000,
      limit: 25,
      ticks: 1,
      completedTicks: 1,
      emptyTicks: 0,
      failedTicks: 0,
      lastStartedAt: scheduler.status().lastStartedAt,
      lastFinishedAt: scheduler.status().lastFinishedAt,
      lastResult: result
    });
    assert.ok(scheduler.status().lastStartedAt);
    assert.ok(scheduler.status().lastFinishedAt);
    scheduler.stop();
  });

  it("retains a failed reconciliation for dependency alerting", async () => {
    const scheduler = new ActionAttachmentCleanupScheduler({
      attachObjectAccessResolver() {},
      async reconcileLinkedOrphans() {
        throw new Error("object lookup failed");
      }
    } as never, { async get() { return null; } }, { intervalMs: 60_000, limit: 25 });

    assert.equal(await scheduler.tick(), undefined);
    assert.equal(scheduler.status().failedTicks, 1);
    assert.equal(scheduler.status().lastError, "object lookup failed");
  });
});
