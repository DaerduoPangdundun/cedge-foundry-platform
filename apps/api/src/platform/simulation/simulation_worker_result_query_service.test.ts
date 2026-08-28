import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import { SimulationServiceError } from "./simulation_errors.js";
import {
  DEFAULT_SIMULATION_WORKER_RESULT_QUERY_LIMIT,
  MAX_SIMULATION_WORKER_RESULT_QUERY_LIMIT,
  createSimulationWorkerResultQueryService
} from "./simulation_worker_result_query_service.js";
import type { SimulationWorkerResultRecord } from "./simulation_worker_store.js";

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:01:00.000Z";

describe("simulation worker result query service", () => {
  it("gets worker results by id and hides scope mismatches", async () => {
    const stores = createMemorySimulationWorkerStores();
    await stores.results.createResult(resultFixture());
    const service = createSimulationWorkerResultQueryService({ results: stores.results });

    assert.equal((await service.getResult({ resultId: " result-one " })).result?.resultId, "result-one");
    assert.equal((await service.getResult({ resultId: "result-one", runId: "run-two" })).result, null);
    assert.equal((await service.getResult({ jobId: "job-two", resultId: "result-one" })).result, null);
    assert.equal((await service.getResult({ resultId: "missing-result" })).result, null);
  });

  it("lists bounded worker results for one job", async () => {
    const stores = createMemorySimulationWorkerStores();
    await stores.results.createResult(resultFixture({ resultId: "result-one" }));
    await stores.results.createResult(resultFixture({ createdAt: T1, outputHash: "sha256:two", resultId: "result-two" }));
    await stores.results.createResult(resultFixture({ jobId: "job-two", outputHash: "sha256:three", resultId: "result-three" }));
    const service = createSimulationWorkerResultQueryService({ results: stores.results });

    const result = await service.listJobResults({ jobId: " job-one " });

    assert.equal(result.kind, "simulation_worker_results");
    assert.equal(result.jobId, "job-one");
    assert.equal(result.limit, DEFAULT_SIMULATION_WORKER_RESULT_QUERY_LIMIT);
    assert.deepEqual(result.results.map((record) => record.resultId), ["result-one", "result-two"]);
  });

  it("lists worker results for one run tick", async () => {
    const stores = createMemorySimulationWorkerStores();
    await stores.results.createResult(resultFixture({ resultId: "result-one", tickIndex: 1 }));
    await stores.results.createResult(resultFixture({ outputHash: "sha256:two", resultId: "result-two", tickIndex: 2 }));
    const service = createSimulationWorkerResultQueryService({ results: stores.results });

    const result = await service.listTickResults({
      limit: MAX_SIMULATION_WORKER_RESULT_QUERY_LIMIT + 1,
      runId: "run-one",
      tickIndex: 1
    });

    assert.equal(result.limit, MAX_SIMULATION_WORKER_RESULT_QUERY_LIMIT);
    assert.equal(result.runId, "run-one");
    assert.equal(result.tickIndex, 1);
    assert.deepEqual(result.results.map((record) => record.resultId), ["result-one"]);
  });

  it("hides run mismatches in job result lists", async () => {
    const stores = createMemorySimulationWorkerStores();
    await stores.results.createResult(resultFixture({ resultId: "result-one", runId: "run-one" }));
    await stores.results.createResult(resultFixture({ outputHash: "sha256:two", resultId: "result-two", runId: "run-two" }));
    const service = createSimulationWorkerResultQueryService({ results: stores.results });

    const result = await service.listJobResults({
      jobId: "job-one",
      runId: "run-one"
    });

    assert.deepEqual(result.results.map((record) => record.resultId), ["result-one"]);
  });

  it("rejects invalid query input before touching the store", async () => {
    const service = createSimulationWorkerResultQueryService({
      results: createMemorySimulationWorkerStores().results
    });

    await assert.rejects(
      () => service.getResult({ resultId: "" }),
      (error) => error instanceof SimulationServiceError
        && error.status === 400
        && error.message.includes("resultId is required")
    );
    await assert.rejects(
      () => service.listJobResults({ jobId: "", limit: 1 }),
      /jobId is required/
    );
    await assert.rejects(
      () => service.listJobResults({ jobId: "job-one", limit: 0 }),
      /limit must be a positive integer/
    );
    await assert.rejects(
      () => service.listTickResults({ runId: "run-one", tickIndex: -1 }),
      /tickIndex must be a non-negative integer/
    );
  });
});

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
