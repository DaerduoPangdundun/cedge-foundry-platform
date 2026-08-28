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
  resolveSimulationWorkerOutputReplayFromSource,
  type SimulationWorkerOutputReplaySource,
  type SimulationWorkerOutputReplaySourceQuery
} from "./simulation_worker_output_replay_source.js";

describe("simulation worker output replay source resolver", () => {
  it("loads source output, normalizes it, and returns a ready adapter outcome", async () => {
    const raw = rawReplayFixture();
    const result = resultRecordFixture({
      outputHash: normalizeReplay(raw).outputHash
    });
    const source = sourceFixture({ replayedResult: raw });

    const outcome = await resolveSimulationWorkerOutputReplayFromSource({
      result,
      run: runFixture(),
      source
    });

    assert.equal(outcome.kind, "ready");
    assert.equal(outcome.kind === "ready" && outcome.sourceId, "source-one");
    assert.equal(source.queries[0]?.outputHash, result.outputHash);
    assert.equal(source.queries[0]?.resultId, "result-one");
  });

  it("returns not_found when the source has no replay output", async () => {
    const source = sourceFixture({ kind: "not_found" });

    const outcome = await resolveSimulationWorkerOutputReplayFromSource({
      result: resultRecordFixture(),
      run: runFixture(),
      source
    });

    assert.equal(outcome.kind, "not_found");
    assert.equal(outcome.sourceId, "source-one");
  });

  it("returns source_unavailable without normalizing output", async () => {
    const source = sourceFixture({ kind: "unavailable", reason: "temporary outage" });

    const outcome = await resolveSimulationWorkerOutputReplayFromSource({
      result: resultRecordFixture(),
      run: runFixture(),
      source
    });

    assert.equal(outcome.kind, "source_unavailable");
    assert.equal(outcome.kind === "source_unavailable" && outcome.reason, "temporary outage");
  });

  it("returns invalid_replay when raw source output fails normalization", async () => {
    const source = sourceFixture({
      replayedResult: {
        ...rawReplayFixture(),
        tickIndex: 0
      }
    });

    const outcome = await resolveSimulationWorkerOutputReplayFromSource({
      result: resultRecordFixture(),
      run: runFixture(),
      source
    });

    assert.equal(outcome.kind, "invalid_replay");
    assert.match(outcome.kind === "invalid_replay" ? outcome.errorMessage : "", /tickIndex/);
  });

  it("surfaces adapter mismatch when canonical replay output does not match result evidence", async () => {
    const source = sourceFixture({ replayedResult: rawReplayFixture() });

    const outcome = await resolveSimulationWorkerOutputReplayFromSource({
      result: resultRecordFixture({ outputHash: "sha256:other" }),
      run: runFixture(),
      source
    });

    assert.equal(outcome.kind, "mismatch");
    assert.equal(outcome.kind === "mismatch" && outcome.reason, "output_hash_mismatch");
  });
});

function sourceFixture(options: Partial<{
  kind: "found" | "not_found" | "unavailable";
  reason: string;
  replayedResult: SimulationWorkerResultEnvelope;
}> = {}): SimulationWorkerOutputReplaySource & { queries: SimulationWorkerOutputReplaySourceQuery[] } {
  const queries: SimulationWorkerOutputReplaySourceQuery[] = [];
  return {
    async loadWorkerOutput(query) {
      queries.push(query);
      const kind = options.kind ?? "found";
      if (kind === "not_found") {
        return {
          kind,
          sourceId: "source-one"
        };
      }
      if (kind === "unavailable") {
        return {
          kind,
          reason: options.reason,
          sourceId: "source-one"
        };
      }
      return {
        kind,
        replayedResult: options.replayedResult ?? rawReplayFixture(),
        sourceId: "source-one"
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
