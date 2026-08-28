import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  PlatformRuntimeLifecycleEventStore,
  previousRuntimeWasUnclean
} from "./platform_runtime_lifecycle_events.js";

describe("platform runtime lifecycle events", () => {
  it("persists ordered events and returns newest first with bounded pages", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-runtime-events-"));
    let timestamp = Date.parse("2026-07-15T12:00:00.000Z");
    try {
      const store = new PlatformRuntimeLifecycleEventStore(appRoot, () => new Date(timestamp), 42);
      await store.record({ event: "starting", state: "starting" });
      timestamp += 1_000;
      await store.record({ event: "ready", state: "ready", runtimeId: "foundry-platform" });

      const response = await store.list(1);
      assert.equal(response.kind, "platform_runtime_lifecycle_events");
      assert.equal(response.currentRuntimeInstanceId, store.runtimeInstanceId);
      assert.equal(response.events.length, 1);
      assert.equal(response.events[0]?.event, "ready");
      assert.equal(response.events[0]?.processId, 42);

      const persisted = await readFile(join(appRoot, ".platform", "runtime", "lifecycle-events.jsonl"), "utf8");
      assert.equal(persisted.trim().split(/\r?\n/u).length, 2);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("ignores malformed history lines and detects interrupted previous runtimes", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-runtime-events-"));
    try {
      const first = new PlatformRuntimeLifecycleEventStore(appRoot, () => new Date("2026-07-15T12:00:00.000Z"), 10);
      await first.record({ event: "ready", state: "ready" });
      const second = new PlatformRuntimeLifecycleEventStore(appRoot, () => new Date("2026-07-15T12:01:00.000Z"), 11);
      const previous = await second.latest();
      assert.equal(previousRuntimeWasUnclean(previous), true);
      await second.record({ event: "failed", state: "failed" });
      assert.equal(previousRuntimeWasUnclean(await second.latest()), false);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });
});
