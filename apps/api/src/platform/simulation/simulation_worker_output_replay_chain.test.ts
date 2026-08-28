import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationRun,
  SimulationWorkerResultEnvelope
} from "#shared/simulation";
import {
  normalizeSimulationWorkerResultEnvelope
} from "./simulation_worker_contract.js";
import type { SimulationWorkerResultRecord } from "./simulation_worker_store.js";
import {
  resolveSimulationWorkerOutputReplaySourceChain
} from "./simulation_worker_output_replay_chain.js";
import type {
  SimulationWorkerOutputReplaySource,
  SimulationWorkerOutputReplaySourceQuery
} from "./simulation_worker_output_replay_source.js";

describe("simulation worker output replay source chain", () => {
  it("continues past missing sources and resolves from the first found source", async () => {
    const raw = rawReplayFixture();
    const result = resultRecordFixture({
      outputHash: normalizeReplay(raw).outputHash
    });
    const first = sourceFixture("source-one", { kind: "not_found" });
    const second = sourceFixture("source-two", { replayedResult: raw });
    const third = sourceFixture("source-three", { replayedResult: raw });

    const outcome = await resolveSimulationWorkerOutputReplaySourceChain({
      result,
      run: runFixture(),
      sources: [first, second, third]
    });

    assert.equal(outcome.kind, "ready");
    assert.equal(outcome.kind === "ready" && outcome.sourceId, "source-two");
    assert.deepEqual(outcome.attempts.map((attempt) => attempt.kind), ["not_found", "ready"]);
    assert.equal(first.queries.length, 1);
    assert.equal(second.queries.length, 1);
    assert.equal(third.queries.length, 0);
  });

  it("continues past unavailable sources and keeps attempt evidence", async () => {
    const raw = rawReplayFixture();
    const result = resultRecordFixture({
      outputHash: normalizeReplay(raw).outputHash
    });
    const first = sourceFixture("source-one", { kind: "unavailable", reason: "temporary outage" });
    const second = sourceFixture("source-two", { replayedResult: raw });

    const outcome = await resolveSimulationWorkerOutputReplaySourceChain({
      result,
      run: runFixture(),
      sources: [first, second]
    });

    assert.equal(outcome.kind, "ready");
    assert.deepEqual(outcome.attempts.map((attempt) => attempt.kind), ["source_unavailable", "ready"]);
    assert.equal(outcome.attempts[0]?.reason, "temporary outage");
  });

  it("returns source_unavailable when no source is found and at least one source is unavailable", async () => {
    const outcome = await resolveSimulationWorkerOutputReplaySourceChain({
      result: resultRecordFixture(),
      run: runFixture(),
      sources: [
        sourceFixture("source-one", { kind: "not_found" }),
        sourceFixture("source-two", { kind: "unavailable", reason: "storage timeout" })
      ]
    });

    assert.equal(outcome.kind, "source_unavailable");
    assert.deepEqual(outcome.attempts.map((attempt) => attempt.sourceId), ["source-one", "source-two"]);
  });

  it("returns not_found when every source misses or no source exists", async () => {
    const missingOutcome = await resolveSimulationWorkerOutputReplaySourceChain({
      result: resultRecordFixture(),
      run: runFixture(),
      sources: [
        sourceFixture("source-one", { kind: "not_found" }),
        sourceFixture("source-two", { kind: "not_found" })
      ]
    });
    const emptyOutcome = await resolveSimulationWorkerOutputReplaySourceChain({
      result: resultRecordFixture(),
      run: runFixture(),
      sources: []
    });

    assert.equal(missingOutcome.kind, "not_found");
    assert.equal(emptyOutcome.kind, "not_found");
    assert.equal(emptyOutcome.attempts.length, 0);
  });

  it("stops on invalid replay instead of masking corrupted output with later sources", async () => {
    const later = sourceFixture("source-two", { replayedResult: rawReplayFixture() });

    const outcome = await resolveSimulationWorkerOutputReplaySourceChain({
      result: resultRecordFixture(),
      run: runFixture(),
      sources: [
        sourceFixture("source-one", {
          replayedResult: rawReplayFixture({ tickIndex: 0 })
        }),
        later
      ]
    });

    assert.equal(outcome.kind, "invalid_replay");
    assert.equal(outcome.kind === "invalid_replay" && outcome.sourceId, "source-one");
    assert.equal(later.queries.length, 0);
  });

  it("stops on adapter semantic outcomes from a found source", async () => {
    const later = sourceFixture("source-two", { replayedResult: rawReplayFixture() });

    const outcome = await resolveSimulationWorkerOutputReplaySourceChain({
      result: resultRecordFixture({ outputHash: "sha256:other" }),
      run: runFixture(),
      sources: [
        sourceFixture("source-one", { replayedResult: rawReplayFixture() }),
        later
      ]
    });

    assert.equal(outcome.kind, "mismatch");
    assert.equal(outcome.kind === "mismatch" && outcome.sourceId, "source-one");
    assert.equal(later.queries.length, 0);
  });
});

function sourceFixture(
  sourceId: string,
  options: Partial<{
    kind: "found" | "not_found" | "unavailable";
    reason: string;
    replayedResult: SimulationWorkerResultEnvelope;
  }> = {}
): SimulationWorkerOutputReplaySource & { queries: SimulationWorkerOutputReplaySourceQuery[] } {
  const queries: SimulationWorkerOutputReplaySourceQuery[] = [];
  return {
    async loadWorkerOutput(query) {
      queries.push(query);
      const kind = options.kind ?? "found";
      if (kind === "not_found") {
        return {
          kind,
          sourceId
        };
      }
      if (kind === "unavailable") {
        return {
          kind,
          reason: options.reason,
          sourceId
        };
      }
      return {
        kind,
        replayedResult: options.replayedResult ?? rawReplayFixture(),
        sourceId
      };
    },
    queries
  };
}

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

function resultRecordFixture(patch: Partial<SimulationWorkerResultRecord> = {}): SimulationWorkerResultRecord {
  return {
    createdAt: "2026-06-25T00:01:00.000Z",
    decisionKind: "ready_to_commit",
    diagnostics: [],
    jobId: "job-one",
    outputHash: normalizeReplay(rawReplayFixture()).outputHash,
    resultId: "result-one",
    runId: "run-one",
    status: "pending_commit",
    tickIndex: 1,
    workerVersion: "worker-test",
    ...patch
  };
}

function runFixture(patch: Partial<SimulationRun> = {}): SimulationRun {
  return {
    clockMode: "manual",
    createdAt: "2026-06-25T00:00:00.000Z",
    currentTick: 0,
    parameters: {},
    runId: "run-one",
    scenarioId: "scenario-one",
    snapshot: { frozenAt: "2026-06-25T00:00:00.000Z" },
    status: "running",
    updatedAt: "2026-06-25T00:00:00.000Z",
    ...patch
  };
}
