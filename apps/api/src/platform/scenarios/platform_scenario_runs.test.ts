import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AiScenarioRunRecord } from "#shared/ai";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  getPlatformScenarioRun,
  listPlatformScenarioRuns,
  persistPlatformScenarioRun
} from "./platform_scenario_runs.js";

describe("platform scenario run store", () => {
  it("requires PostgreSQL persistence for scenario run storage", async () => {
    const run = scenarioRun("run-one");

    await assert.rejects(
      () => persistPlatformScenarioRun("D:\\foundry_platform", run, true),
      /PostgreSQL persistence is required for platform scenario runs/
    );
    await assert.rejects(
      () => getPlatformScenarioRun("D:\\foundry_platform", run.runId),
      /PostgreSQL persistence is required for platform scenario runs/
    );
    await assert.rejects(
      () => listPlatformScenarioRuns("D:\\foundry_platform"),
      /PostgreSQL persistence is required for platform scenario runs/
    );
  });

  it("persists, reads, and lists scenario runs through PostgreSQL persistence", async () => {
    const persistence = createMemoryPlatformPersistence();
    const run = scenarioRun("run-one", "2026-06-05T12:00:00.000Z");
    const olderRun = scenarioRun("run-two", "2026-06-04T12:00:00.000Z");

    const audit = await persistPlatformScenarioRun(
      "D:\\foundry_platform",
      olderRun,
      true,
      { namespace: "runtime-one" },
      persistence
    );
    assert.equal(audit.written, true);
    assert.match(audit.path ?? "", /^postgres:\/\//);

    await persistPlatformScenarioRun(
      "D:\\foundry_platform",
      run,
      true,
      { namespace: "runtime-one" },
      persistence
    );

    assert.deepEqual(
      await getPlatformScenarioRun("D:\\foundry_platform", "run-one", { namespace: "runtime-one" }, persistence),
      run
    );
    assert.deepEqual(
      (await listPlatformScenarioRuns("D:\\foundry_platform", 10, { namespace: "runtime-one" }, persistence))
        .map((item) => item.runId),
      ["run-one", "run-two"]
    );
  });

  it("keeps explicit non-persistence runs as no-op audit results", async () => {
    assert.deepEqual(
      await persistPlatformScenarioRun("D:\\foundry_platform", scenarioRun("run-one"), false),
      { written: false }
    );
  });
});

function scenarioRun(runId: string, createdAt = "2026-06-05T12:00:00.000Z"): AiScenarioRunRecord {
  return {
    runId,
    createdAt,
    completedAt: createdAt,
    mode: "scenario_run",
    scenarioId: "scenario-one",
    scenarioTitle: "Scenario One",
    target: "Plant A",
    executionTarget: {
      kind: "free_text",
      target: "Plant A"
    },
    status: "completed",
    riskLevel: "low",
    writeCapable: false,
    ontology: {
      objectTypeIds: ["Plant"],
      toolNames: ["inspect"],
      completedToolNames: ["inspect"],
      resultRefs: []
    },
    selectedToolboxes: ["inspection"],
    steps: [{
      id: "step-one",
      label: "Inspect",
      status: "completed",
      resultSummary: "Complete"
    }],
    report: {
      summary: "Complete",
      findings: [],
      nextActions: [],
      resultRefs: []
    }
  };
}
