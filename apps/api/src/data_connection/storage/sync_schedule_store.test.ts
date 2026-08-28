import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createDataConnectionSyncScheduleStore } from "./sync_schedule_store.js";

describe("Data Connection sync schedule store", () => {
  it("summarizes schedules without traversing schedule pages", async () => {
    const persistence = createMemoryPlatformPersistence();
    const audit = persistence.dataConnectionAudit;
    assert.ok(audit);
    let pageReads = 0;
    audit.listSyncSchedulesPage = async () => {
      pageReads += 1;
      throw new Error("schedule pages must not be read for a summary");
    };
    const store = createDataConnectionSyncScheduleStore({
      storage: { namespace: "runtime-one" },
      persistence
    });

    const summary = await store.summarize?.({
      projectId: "project-one",
      dueAtOrBefore: "2026-07-22T00:00:00.000Z"
    });
    assert.equal(summary?.total, 0);
    assert.equal(pageReads, 0);
  });
});
