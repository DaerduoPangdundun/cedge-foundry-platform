import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationRun,
  SimulationWorkerResultEnvelope
} from "#shared/simulation";
import { createMemorySimulationStore } from "./memory_simulation_store.js";
import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import { SimulationServiceError } from "./simulation_errors.js";
import {
  createSimulationWorkerOutputReplayQueryRuntimeHandler
} from "./simulation_worker_output_replay_query_runtime_handler.js";
import {
  normalizeSimulationWorkerResultEnvelope
} from "./simulation_worker_contract.js";
import type {
  SimulationWorkerOutputReplaySource,
  SimulationWorkerOutputReplaySourceQuery
} from "./simulation_worker_output_replay_source.js";
import type { SimulationWorkerResultRecord } from "./simulation_worker_store.js";

const T0 = "2026-06-26T00:00:00.000Z";

describe("simulation worker output replay query runtime handler", () => {
  it("loads scoped run and result evidence before resolving source-chain replay", async () => {
    const { handler, ledger, source, workerStores } = runtimeFixture();
    const replay = rawReplayFixture();
    await ledger.createRun(runFixture());
    await workerStores.results.createResult(resultFixture({
      outputHash: normalizeReplay(replay).outputHash
    }));

    const result = await handler.resolveResultReplay({
      resultId: "result-one",
      runId: "run-one",
      scope: { projectId: "project-one" }
    });

    assert.equal(result.kind, "simulation_worker_output_replay");
    assert.equal(result.outcome.kind, "ready");
    assert.deepEqual(result.outcome.attempts.map((attempt) => attempt.sourceId), ["source-one"]);
    assert.equal(source.queries[0]?.resultId, "result-one");
  });

  it("does not invoke sources when the run is hidden by scope", async () => {
    const { handler, ledger, source, workerStores } = runtimeFixture();
    await ledger.createRun(runFixture());
    await workerStores.results.createResult(resultFixture());

    const error = await handler.resolveResultReplay({
      resultId: "result-one",
      runId: "run-one",
      scope: { projectId: "project-two" }
    }).catch((caught: unknown) => caught);

    assert.ok(error instanceof SimulationServiceError);
    assert.equal(error.status, 404);
    assert.equal(source.queries.length, 0);
  });

  it("does not invoke sources when the result is missing or belongs to another run", async () => {
    const { handler, ledger, source, workerStores } = runtimeFixture();
    await ledger.createRun(runFixture());
    await workerStores.results.createResult(resultFixture({
      resultId: "result-two",
      runId: "run-two"
    }));

    await assert.rejects(
      () => handler.resolveResultReplay({ resultId: "result-one", runId: "run-one" }),
      (error) => error instanceof SimulationServiceError && error.status === 404
    );
    await assert.rejects(
      () => handler.resolveResultReplay({ resultId: "result-two", runId: "run-one" }),
      (error) => error instanceof SimulationServiceError && error.status === 404
    );
    assert.equal(source.queries.length, 0);
  });

  it("validates required ids before store access", async () => {
    const { handler, ledger, source } = runtimeFixture();
    let runLookups = 0;
    ledger.getRun = async () => {
      runLookups += 1;
      return null;
    };

    await assert.rejects(
      () => handler.resolveResultReplay({ resultId: "result-one", runId: " " }),
      (error) => error instanceof SimulationServiceError && error.status === 400
    );
    await assert.rejects(
      () => handler.resolveResultReplay({ resultId: "", runId: "run-one" }),
      (error) => error instanceof SimulationServiceError && error.status === 400
    );
    assert.equal(runLookups, 0);
    assert.equal(source.queries.length, 0);
  });

  it("returns not_found source-chain evidence when no replay source has payload", async () => {
    const { handler, ledger, workerStores } = runtimeFixture({ sources: [] });
    await ledger.createRun(runFixture());
    await workerStores.results.createResult(resultFixture());

    const result = await handler.resolveResultReplay({
      resultId: "result-one",
      runId: "run-one"
    });

    assert.equal(result.outcome.kind, "not_found");
    assert.equal(result.outcome.attempts.length, 0);
  });
});

function runtimeFixture(options: { sources?: SimulationWorkerOutputReplaySource[] } = {}) {
  const ledger = createMemorySimulationStore();
  const workerStores = createMemorySimulationWorkerStores();
  const source = sourceFixture();
  const handler = createSimulationWorkerOutputReplayQueryRuntimeHandler({
    ledger,
    results: workerStores.results,
    sources: options.sources ?? [source]
  });
  return { handler, ledger, source, workerStores };
}

function sourceFixture(): SimulationWorkerOutputReplaySource & { queries: SimulationWorkerOutputReplaySourceQuery[] } {
  const queries: SimulationWorkerOutputReplaySourceQuery[] = [];
  return {
    async loadWorkerOutput(query) {
      queries.push(query);
      return {
        kind: "found",
        replayedResult: rawReplayFixture(),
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

function runFixture(patch: Partial<SimulationRun> = {}): SimulationRun {
  return {
    clockMode: "manual",
    createdAt: T0,
    currentTick: 0,
    parameters: {},
    projectId: "project-one",
    runId: "run-one",
    scenarioId: "scenario-one",
    snapshot: {},
    status: "created",
    updatedAt: T0,
    ...patch
  };
}

function resultFixture(patch: Partial<SimulationWorkerResultRecord> = {}): SimulationWorkerResultRecord {
  return {
    createdAt: T0,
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
