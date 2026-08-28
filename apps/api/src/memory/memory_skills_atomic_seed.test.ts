import assert from "node:assert/strict";
import { it } from "node:test";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import { writeSkillSeeds } from "./memory_skills.js";

it("commits all missing memory skill seeds and audit events in one batch", async () => {
  const persistence = createMemoryPlatformPersistence();
  const capturedBatches: Parameters<typeof persistence.writeBatch>[0][] = [];
  persistence.writeBatch = async (operations) => {
    capturedBatches.push(operations);
    throw new Error("injected memory skill seed failure");
  };

  await assert.rejects(
    writeSkillSeeds("unused", [
      { name: "skill-one", content: "title: Skill One" },
      { name: "skill-two", content: "title: Skill Two" },
      { name: "skill-one", content: "title: Duplicate Skill One" }
    ], {}, persistence),
    /injected memory skill seed failure/
  );

  assert.equal(capturedBatches.length, 1);
  assert.deepEqual(
    capturedBatches[0]
      .filter((operation) => operation.kind === "memory-skill.upsert")
      .map((operation) => operation.skill.name),
    ["skill-one", "skill-two"]
  );
  assert.equal(capturedBatches[0].filter((operation) => operation.kind === "event.append").length, 2);
  assert.equal(await persistence.memory?.getSkill("default", "skill-one"), null);
  assert.equal(await persistence.memory?.getSkill("default", "skill-two"), null);
});
