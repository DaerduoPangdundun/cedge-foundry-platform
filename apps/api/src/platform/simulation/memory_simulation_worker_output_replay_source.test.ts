import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationWorkerResultEnvelope
} from "#shared/simulation";
import {
  normalizeSimulationWorkerResultEnvelope
} from "./simulation_worker_contract.js";
import {
  createMemorySimulationWorkerOutputReplaySource
} from "./memory_simulation_worker_output_replay_source.js";

describe("memory simulation worker output replay source", () => {
  it("isolates identical result ids by tenant scope", async () => {
    const source = createMemorySimulationWorkerOutputReplaySource("memory-test");
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };
    const replayA = normalizeReplay(rawReplayFixture({ runId: "run-a" }));
    const replayB = normalizeReplay(rawReplayFixture({ runId: "run-b" }));

    await source.putWorkerOutputReplay({
      receivedAt: "2026-06-26T00:01:00.000Z",
      replayedResult: replayA,
      resultId: "shared-result"
    }, tenantA);
    await source.putWorkerOutputReplay({
      receivedAt: "2026-06-26T00:01:00.000Z",
      replayedResult: replayB,
      resultId: "shared-result"
    }, tenantB);

    const loadedA = await source.loadWorkerOutput({
      jobId: replayA.jobId,
      outputHash: replayA.outputHash,
      resultId: "shared-result",
      runId: replayA.runId,
      tickIndex: replayA.tickIndex
    }, tenantA);
    const loadedB = await source.loadWorkerOutput({
      jobId: replayB.jobId,
      outputHash: replayB.outputHash,
      resultId: "shared-result",
      runId: replayB.runId,
      tickIndex: replayB.tickIndex
    }, tenantB);

    assert.equal(loadedA.kind === "found" && loadedA.replayedResult.runId, "run-a");
    assert.equal(loadedB.kind === "found" && loadedB.replayedResult.runId, "run-b");
  });

  it("stores and loads replay output by result evidence", async () => {
    const source = createMemorySimulationWorkerOutputReplaySource("memory-test");
    const replayedResult = normalizeReplay(rawReplayFixture());
    await source.putWorkerOutputReplay({
      receivedAt: "2026-06-26T00:01:00.000Z",
      replayedResult,
      resultId: "result-one"
    });

    const loaded = await source.loadWorkerOutput({
      jobId: replayedResult.jobId,
      outputHash: replayedResult.outputHash,
      resultId: "result-one",
      runId: replayedResult.runId,
      tickIndex: replayedResult.tickIndex
    });

    assert.equal(loaded.kind, "found");
    assert.equal(loaded.sourceId, "memory-test");
    assert.equal(loaded.kind === "found" && loaded.replayedResult.outputHash, replayedResult.outputHash);
  });

  it("hides records when keyed evidence does not match", async () => {
    const source = createMemorySimulationWorkerOutputReplaySource();
    const replayedResult = normalizeReplay(rawReplayFixture());
    await source.putWorkerOutputReplay({
      receivedAt: "2026-06-26T00:01:00.000Z",
      replayedResult,
      resultId: "result-one"
    });

    const loaded = await source.loadWorkerOutput({
      jobId: replayedResult.jobId,
      outputHash: "sha256:other",
      resultId: "result-one",
      runId: replayedResult.runId,
      tickIndex: replayedResult.tickIndex
    });

    assert.equal(loaded.kind, "not_found");
  });
});

function rawReplayFixture(patch: Partial<SimulationWorkerResultEnvelope> = {}): SimulationWorkerResultEnvelope {
  return {
    diagnostics: [],
    events: [{ eventType: "worker.event", payload: { ok: true } }],
    jobId: "job-one",
    metrics: [{ metricKey: "worker.metric", metricValue: 1 }],
    runId: "run-one",
    statePatches: [{
      objectId: "zone-one",
      objectTypeId: "city_zone",
      state: { value: 1 }
    }],
    status: "completed",
    tickIndex: 1,
    workerVersion: "worker-test",
    ...patch
  };
}

function normalizeReplay(result: SimulationWorkerResultEnvelope) {
  return normalizeSimulationWorkerResultEnvelope(result, {
    jobId: result.jobId,
    runId: result.runId,
    tickIndex: result.tickIndex
  });
}
