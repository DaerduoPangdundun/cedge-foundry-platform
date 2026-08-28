import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationRun } from "#shared/simulation";
import { createMemorySimulationStore } from "./memory_simulation_store.js";
import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import { SimulationServiceError } from "./simulation_errors.js";
import {
  createSimulationWorkerResultQueryRuntimeHandler
} from "./simulation_worker_result_query_runtime_handler.js";
import { createSimulationWorkerResultQueryService } from "./simulation_worker_result_query_service.js";
import type { SimulationWorkerResultRecord } from "./simulation_worker_store.js";

const T0 = "2026-06-25T00:00:00.000Z";

describe("simulation worker result query runtime handler", () => {
  it("loads scoped run evidence before listing worker results for a job", async () => {
    const { handler, ledger, workerStores } = runtimeFixture();
    await ledger.createRun(runFixture());
    await workerStores.results.createResult(resultFixture({ resultId: "result-one" }));
    await workerStores.results.createResult(resultFixture({
      outputHash: "sha256:two",
      resultId: "result-two",
      runId: "run-two"
    }));

    const result = await handler.listJobResults({
      jobId: "job-one",
      runId: "run-one",
      scope: { projectId: "project-one" }
    });

    assert.equal(result.kind, "simulation_worker_results");
    assert.equal(result.runId, "run-one");
    assert.deepEqual(result.results.map((record) => record.resultId), ["result-one"]);
  });

  it("loads scoped run evidence before listing worker results for a tick", async () => {
    const { handler, ledger, workerStores } = runtimeFixture();
    await ledger.createRun(runFixture());
    await workerStores.results.createResult(resultFixture({ resultId: "result-one", tickIndex: 1 }));
    await workerStores.results.createResult(resultFixture({
      outputHash: "sha256:two",
      resultId: "result-two",
      tickIndex: 2
    }));

    const result = await handler.listTickResults({
      runId: "run-one",
      scope: { projectId: "project-one" },
      tickIndex: 1
    });

    assert.equal(result.runId, "run-one");
    assert.equal(result.tickIndex, 1);
    assert.deepEqual(result.results.map((record) => record.resultId), ["result-one"]);
  });

  it("loads scoped run evidence before getting one worker result", async () => {
    const { handler, ledger, workerStores } = runtimeFixture();
    await ledger.createRun(runFixture());
    await workerStores.results.createResult(resultFixture({ resultId: "result-one" }));

    const visible = await handler.getResult({
      resultId: "result-one",
      runId: "run-one",
      scope: { projectId: "project-one" }
    });
    const hidden = await handler.getResult({
      resultId: "result-one",
      runId: "run-one",
      scope: { projectId: "project-two" }
    }).catch((error: unknown) => error);

    assert.equal(visible.result?.resultId, "result-one");
    assert.ok(hidden instanceof SimulationServiceError);
    assert.equal(hidden.status, 404);
  });

  it("returns a stable not found error for missing runs", async () => {
    const { handler } = runtimeFixture();

    await assert.rejects(
      () => handler.listTickResults({ runId: "missing-run", tickIndex: 1 }),
      (error) => error instanceof SimulationServiceError
        && error.status === 404
        && error.message.includes("run not found")
    );
  });
});

function runtimeFixture() {
  const ledger = createMemorySimulationStore();
  const workerStores = createMemorySimulationWorkerStores();
  const handler = createSimulationWorkerResultQueryRuntimeHandler({
    ledger,
    queryService: createSimulationWorkerResultQueryService({
      results: workerStores.results
    })
  });
  return { handler, ledger, workerStores };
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
    outputHash: "sha256:one",
    resultId: "result-one",
    runId: "run-one",
    status: "pending_commit",
    tickIndex: 1,
    workerVersion: "worker-test",
    ...patch
  };
}
