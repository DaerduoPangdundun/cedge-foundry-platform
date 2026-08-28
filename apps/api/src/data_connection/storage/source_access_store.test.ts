import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createDataConnectionSourceAccessStore } from "./source_access_store.js";

describe("Data Connection source access store", () => {
  it("persists one authoritative recent record per project, actor, and source", async () => {
    const store = createDataConnectionSourceAccessStore({
      persistence: createMemoryPlatformPersistence(),
      storage: { namespace: "source-access-test" }
    });
    const scope = { projectId: "project-one", actor: "user-one" };

    const first = await store.record("source-one", scope);
    await tick();
    const second = await store.record("source-two", scope);
    await tick();
    const updated = await store.record("source-one", scope);
    await store.record("source-other-actor", { projectId: "project-one", actor: "user-two" });
    await store.record("source-other-project", { projectId: "project-two", actor: "user-one" });

    const response = await store.list(12, scope);
    assert.deepEqual(response.accesses.map((access) => access.sourceId), ["source-one", "source-two"]);
    assert.equal(response.accesses[0]?.lastViewedAt, updated.access.lastViewedAt);
    assert.equal(response.accesses.some((access) => access.sourceId === "source-other-actor"), false);
    assert.equal(response.accesses.some((access) => access.sourceId === "source-other-project"), false);
    assert.equal(first.access.projectId, "project-one");
    assert.equal(second.access.actor, "user-one");
  });

  it("rejects unscoped or anonymous access instead of writing a global record", async () => {
    const store = createDataConnectionSourceAccessStore({ persistence: createMemoryPlatformPersistence() });
    await assert.rejects(() => store.record("source-one", { actor: "user-one" }), /requires projectId/);
    await assert.rejects(() => store.record("source-one", { projectId: "project-one" }), /requires verified actor/);
    await assert.rejects(() => store.list(12, { projectId: "project-one" }), /requires verified actor/);
  });
});

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 2));
}
