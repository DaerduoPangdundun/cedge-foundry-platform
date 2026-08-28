import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { withPlatformLogicHistoryWriteLock } from "./platform_logic_history_write_lock.js";

test("Logic history writes serialize on their tenant dataset scope", async () => {
  const keys: string[] = [];
  let taskRan = false;
  const persistence = {
    withAdvisoryLock: async <T>(key: string, task: () => Promise<T>): Promise<T> => {
      keys.push(key);
      return task();
    }
  } as PlatformPersistenceService;

  const result = await withPlatformLogicHistoryWriteLock(
    persistence,
    {
      namespace: "foundry",
      tenant: { organizationId: "org-one", spaceId: "space-one" },
      projectId: "project-one",
      resourceId: "logic-one"
    },
    async () => {
      taskRan = true;
      return "committed";
    }
  );

  assert.equal(result, "committed");
  assert.equal(taskRan, true);
  assert.equal(keys.length, 1);
  assert.match(keys[0]!, /logic-history-active-view/);
  assert.match(keys[0]!, /org-one/);
  assert.match(keys[0]!, /space-one/);
  assert.match(keys[0]!, /project-one/);
  assert.match(keys[0]!, /logic-one/);
});

test("Logic history writes remain usable for persistence adapters without advisory locks", async () => {
  const result = await withPlatformLogicHistoryWriteLock(
    {} as PlatformPersistenceService,
    { namespace: "foundry", tenant: {} },
    async () => 42
  );
  assert.equal(result, 42);
});
