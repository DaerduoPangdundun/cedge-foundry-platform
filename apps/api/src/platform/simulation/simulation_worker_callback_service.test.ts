import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationLimits,
  SimulationRun,
  SimulationTick,
  SimulationWorkerResultEnvelope
} from "#shared/simulation";
import { DEFAULT_SIMULATION_LIMITS } from "./simulation_limits.js";
import { SimulationServiceError } from "./simulation_errors.js";
import { normalizeSimulationWorkerCallbackRequest } from "./simulation_worker_callback_contract.js";
import { simulationWorkerCommittedOutputHashDiagnostic } from "./simulation_worker_coordinator.js";
import type { SimulationWorkerJobRecord } from "./simulation_worker_job_lifecycle.js";
import type { SimulationWorkerResultRecord } from "./simulation_worker_store.js";
import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import {
  handleSimulationWorkerCallback,
  type SimulationWorkerCallbackOutputReplayWriter,
  type SimulationWorkerCallbackServiceStores
} from "./simulation_worker_callback_service.js";
import type { SimulationWorkerServiceCommitLedgerStore } from "./simulation_worker_service_commit.js";

describe("simulation worker callback service flow", () => {
  it("commits a ready worker callback and marks the result committed", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const ledger = ledgerStoreFixture();
    const outputReplays = outputReplayWriterFixture({
      onPut: () => assert.equal(ledger.commits.length, 0)
    });

    const outcome = await handleSimulationWorkerCallback(inputFixture({
      callback: callbackFixture(),
      stores: {
        jobs: workerStores.jobs,
        ledger,
        outputReplays,
        results: workerStores.results
      }
    }));

    assert.equal(outcome.kind, "committed");
    assert.equal(outcome.decision.kind, "ready_to_commit");
    assert.equal(outcome.result.status, "committed");
    assert.equal(outcome.serviceCommit?.tick.diagnostics?.[0]?.outputHash, outcome.result.outputHash);
    assert.equal(ledger.commits.length, 1);
    assert.equal(outputReplays.calls.length, 1);
    assert.equal(outputReplays.calls[0]?.resultId, "result-one");
    assert.equal(outputReplays.calls[0]?.replayedResult.outputHash, outcome.result.outputHash);
    assert.equal((await workerStores.jobs.getJob("job-one"))?.status, "succeeded");
  });

  it("records failed worker callbacks without committing the ledger", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const ledger = ledgerStoreFixture();
    const outputReplays = outputReplayWriterFixture();

    const outcome = await handleSimulationWorkerCallback(inputFixture({
      callback: callbackFixture({
        body: workerResult({
          diagnostics: ["worker failed"],
          events: [],
          metrics: [],
          statePatches: [],
          status: "failed"
        })
      }),
      stores: {
        jobs: workerStores.jobs,
        ledger,
        outputReplays,
        results: workerStores.results
      }
    }));

    assert.equal(outcome.kind, "recorded");
    assert.equal(outcome.decision.kind, "failed_result");
    assert.equal(outcome.result.status, "failed");
    assert.equal(ledger.commits.length, 0);
    assert.equal(outputReplays.calls.length, 1);
    assert.equal((await workerStores.jobs.getJob("job-one"))?.status, "retry_wait");
  });

  it("records already committed callbacks as duplicates without committing again", async () => {
    const callback = callbackFixture();
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const ledger = ledgerStoreFixture();

    const outcome = await handleSimulationWorkerCallback(inputFixture({
      callback,
      committedTick: committedTickFixture(callback.result.outputHash),
      run: runFixture({ currentTick: 1 }),
      stores: {
        jobs: workerStores.jobs,
        ledger,
        results: workerStores.results
      }
    }));

    assert.equal(outcome.kind, "recorded");
    assert.equal(outcome.decision.kind, "already_committed");
    assert.equal(outcome.result.status, "duplicate");
    assert.equal(ledger.commits.length, 0);
    assert.equal((await workerStores.jobs.getJob("job-one"))?.status, "succeeded");
  });

  it("fails missing jobs before creating a result or committing", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    const ledger = ledgerStoreFixture();

    await assert.rejects(
      () => handleSimulationWorkerCallback(inputFixture({
        stores: {
          jobs: workerStores.jobs,
          ledger,
          results: workerStores.results
        }
      })),
      /simulation worker callback job not found/
    );

    assert.equal(ledger.commits.length, 0);
    assert.equal((await workerStores.results.listResultsForTick("run-one", 1, 10)).length, 0);
  });

  it("fails job mismatches before creating a result or committing", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture({ tickIndex: 2 }));
    const ledger = ledgerStoreFixture();

    await assert.rejects(
      () => handleSimulationWorkerCallback(inputFixture({
        stores: {
          jobs: workerStores.jobs,
          ledger,
          results: workerStores.results
        }
      })),
      /simulation worker callback job mismatch/
    );

    assert.equal(ledger.commits.length, 0);
    assert.equal((await workerStores.results.listResultsForTick("run-one", 1, 10)).length, 0);
  });

  it("rejects missing callback lease tokens before result, replay, or ledger side effects", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const ledger = ledgerStoreFixture();
    const outputReplays = outputReplayWriterFixture();

    await assert.rejects(
      () => handleSimulationWorkerCallback(inputFixture({
        callback: callbackFixture({ leaseOwner: null, leaseToken: null }),
        stores: {
          jobs: workerStores.jobs,
          ledger,
          outputReplays,
          results: workerStores.results
        }
      })),
      /simulation worker callback lease token is required/
    );

    assert.equal(outputReplays.calls.length, 0);
    assert.equal(ledger.commits.length, 0);
    assert.equal((await workerStores.results.listResultsForTick("run-one", 1, 10)).length, 0);
  });

  it("rejects mismatched callback lease owners before result, replay, or ledger side effects", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const ledger = ledgerStoreFixture();
    const outputReplays = outputReplayWriterFixture();

    await assert.rejects(
      () => handleSimulationWorkerCallback(inputFixture({
        callback: callbackFixture({ leaseOwner: "worker-two" }),
        stores: {
          jobs: workerStores.jobs,
          ledger,
          outputReplays,
          results: workerStores.results
        }
      })),
      /simulation worker callback lease owner mismatch/
    );

    assert.equal(outputReplays.calls.length, 0);
    assert.equal(ledger.commits.length, 0);
    assert.equal((await workerStores.results.listResultsForTick("run-one", 1, 10)).length, 0);
  });

  it("rejects mismatched callback lease tokens before result, replay, or ledger side effects", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const ledger = ledgerStoreFixture();
    const outputReplays = outputReplayWriterFixture();

    await assert.rejects(
      () => handleSimulationWorkerCallback(inputFixture({
        callback: callbackFixture({ leaseToken: "wrong-token" }),
        stores: {
          jobs: workerStores.jobs,
          ledger,
          outputReplays,
          results: workerStores.results
        }
      })),
      /simulation worker callback lease token mismatch/
    );

    assert.equal(outputReplays.calls.length, 0);
    assert.equal(ledger.commits.length, 0);
    assert.equal((await workerStores.results.listResultsForTick("run-one", 1, 10)).length, 0);
  });

  it("rejects stale callbacks before new result, replay, or ledger side effects", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture({ leaseExpiresAt: T2 }));
    const ledger = ledgerStoreFixture();
    const outputReplays = outputReplayWriterFixture();

    await assert.rejects(
      () => handleSimulationWorkerCallback(inputFixture({
        callback: callbackFixture({ receivedAt: T3 }),
        stores: {
          jobs: workerStores.jobs,
          ledger,
          outputReplays,
          results: workerStores.results
        }
      })),
      /simulation worker callback lease expired/
    );

    assert.equal(outputReplays.calls.length, 0);
    assert.equal(ledger.commits.length, 0);
    assert.equal((await workerStores.results.listResultsForTick("run-one", 1, 10)).length, 0);
    assert.equal((await workerStores.jobs.getJob("job-one"))?.status, "leased");
  });

  it("keeps draft jobs without lease expiry compatible", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture({ leaseExpiresAt: undefined }));
    const ledger = ledgerStoreFixture();

    const outcome = await handleSimulationWorkerCallback(inputFixture({
      callback: callbackFixture({ receivedAt: T3 }),
      stores: {
        jobs: workerStores.jobs,
        ledger,
        results: workerStores.results
      }
    }));

    assert.equal(outcome.kind, "committed");
    assert.equal(ledger.commits.length, 1);
  });

  it("leaves a pending result when ledger commit fails", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const ledger = ledgerStoreFixture({ failCommit: true });

    await assert.rejects(
      () => handleSimulationWorkerCallback(inputFixture({
        stores: {
          jobs: workerStores.jobs,
          ledger,
          results: workerStores.results
        }
      })),
      /commit failed/
    );

    assert.equal(ledger.commits.length, 1);
    assert.equal((await workerStores.results.getResult("result-one"))?.status, "pending_commit");
    assert.equal((await workerStores.jobs.getJob("job-one"))?.status, "succeeded");
  });

  it("does not commit when replay persistence fails after result creation", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const ledger = ledgerStoreFixture();
    const outputReplays = outputReplayWriterFixture({ failPut: true });

    await assert.rejects(
      () => handleSimulationWorkerCallback(inputFixture({
        stores: {
          jobs: workerStores.jobs,
          ledger,
          outputReplays,
          results: workerStores.results
        }
      })),
      /replay write failed/
    );

    assert.equal(outputReplays.calls.length, 1);
    assert.equal(ledger.commits.length, 0);
    assert.equal((await workerStores.results.getResult("result-one"))?.status, "pending_commit");
  });

  it("reuses an existing pending result to repair replay and commit a retried callback", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const ledger = ledgerStoreFixture();

    await assert.rejects(
      () => handleSimulationWorkerCallback(inputFixture({
        resultId: "result-one",
        stores: {
          jobs: workerStores.jobs,
          ledger,
          outputReplays: outputReplayWriterFixture({ failPut: true }),
          results: workerStores.results
        }
      })),
      /replay write failed/
    );

    const outputReplays = outputReplayWriterFixture();
    const outcome = await handleSimulationWorkerCallback(inputFixture({
      resultId: "result-two",
      stores: {
        jobs: workerStores.jobs,
        ledger,
        outputReplays,
        results: workerStores.results
      }
    }));

    assert.equal(outcome.kind, "committed");
    assert.equal(outcome.result.resultId, "result-one");
    assert.equal(outcome.result.status, "committed");
    assert.equal(outputReplays.calls.length, 1);
    assert.equal(outputReplays.calls[0]?.resultId, "result-one");
    assert.equal(ledger.commits.length, 1);
    assert.equal((await workerStores.results.getResult("result-two")), null);
  });

  it("repairs a valid pending result after the lease expires", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture({ leaseExpiresAt: T2 }));
    const ledger = ledgerStoreFixture();

    await assert.rejects(
      () => handleSimulationWorkerCallback(inputFixture({
        callback: callbackFixture({ receivedAt: T1 }),
        stores: {
          jobs: workerStores.jobs,
          ledger,
          outputReplays: outputReplayWriterFixture({ failPut: true }),
          results: workerStores.results
        }
      })),
      /replay write failed/
    );

    const outputReplays = outputReplayWriterFixture();
    const outcome = await handleSimulationWorkerCallback(inputFixture({
      callback: callbackFixture({ receivedAt: T3 }),
      resultId: "result-two",
      stores: {
        jobs: workerStores.jobs,
        ledger,
        outputReplays,
        results: workerStores.results
      }
    }));

    assert.equal(outcome.kind, "committed");
    assert.equal(outcome.result.resultId, "result-one");
    assert.equal(outputReplays.calls[0]?.resultId, "result-one");
    assert.equal(ledger.commits.length, 1);
  });

  it("replays an already committed callback without mutating job, result, replay, or ledger", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const ledger = ledgerStoreFixture();
    const firstReplay = outputReplayWriterFixture();
    const first = await handleSimulationWorkerCallback(inputFixture({
      stores: {
        jobs: workerStores.jobs,
        ledger,
        outputReplays: firstReplay,
        results: workerStores.results
      }
    }));
    const retryReplay = outputReplayWriterFixture();

    const replayed = await handleSimulationWorkerCallback(inputFixture({
      resultId: "result-two",
      run: runFixture({ currentTick: 1 }),
      stores: {
        jobs: workerStores.jobs,
        ledger,
        outputReplays: retryReplay,
        results: workerStores.results
      }
    }));

    assert.equal(replayed.kind, "replayed");
    assert.equal(replayed.decision.kind, "already_committed");
    assert.equal(replayed.result.resultId, first.result.resultId);
    assert.equal(retryReplay.calls.length, 0);
    assert.equal(ledger.commits.length, 1);
    assert.equal((await workerStores.results.getResult("result-two")), null);
  });

  it("does not let duplicate callback replay bypass lease token validation", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const ledger = ledgerStoreFixture();
    await handleSimulationWorkerCallback(inputFixture({
      stores: {
        jobs: workerStores.jobs,
        ledger,
        outputReplays: outputReplayWriterFixture(),
        results: workerStores.results
      }
    }));

    await assert.rejects(
      () => handleSimulationWorkerCallback(inputFixture({
        callback: callbackFixture({ leaseOwner: null, leaseToken: null }),
        resultId: "result-two",
        run: runFixture({ currentTick: 1 }),
        stores: {
          jobs: workerStores.jobs,
          ledger,
          outputReplays: outputReplayWriterFixture(),
          results: workerStores.results
        }
      })),
      /simulation worker callback lease token is required/
    );

    assert.equal(ledger.commits.length, 1);
    assert.equal((await workerStores.results.getResult("result-two")), null);
  });

  it("does not commit when result creation fails", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const ledger = ledgerStoreFixture();
    const outputReplays = outputReplayWriterFixture();

    await assert.rejects(
      () => handleSimulationWorkerCallback(inputFixture({
        stores: {
          jobs: workerStores.jobs,
          ledger,
          outputReplays,
          results: failingResultStore()
        }
      })),
      /result create failed/
    );

    assert.equal(ledger.commits.length, 0);
    assert.equal(outputReplays.calls.length, 0);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:01:00.000Z";
const T2 = "2026-06-25T00:02:00.000Z";
const T3 = "2026-06-25T00:03:00.000Z";

function inputFixture(patch: Partial<Parameters<typeof handleSimulationWorkerCallback>[0]> = {}) {
  return {
    callback: callbackFixture(),
    committedAt: T3,
    completedAt: T2,
    decisionAt: T1,
    limits: limitsFixture(),
    resultId: "result-one",
    run: runFixture(),
    simTime: T1,
    startedAt: T1,
    stores: {
      jobs: createMemorySimulationWorkerStores().jobs,
      ledger: ledgerStoreFixture(),
      results: createMemorySimulationWorkerStores().results
    },
    tickId: "tick-one",
    ...patch
  };
}

function callbackFixture(patch: Partial<{
  body: SimulationWorkerResultEnvelope;
  leaseOwner: string | null;
  leaseToken: string | null;
  receivedAt: string;
}> = {}) {
  return normalizeSimulationWorkerCallbackRequest({
    body: patch.body ?? workerResult(),
    ...(patch.leaseOwner === null ? {} : { leaseOwner: patch.leaseOwner ?? "worker-one" }),
    ...(patch.leaseToken === null ? {} : { leaseToken: patch.leaseToken ?? "lease-token" }),
    params: {
      jobId: "job-one",
      runId: "run-one",
      tickIndex: 1
    },
    receivedAt: patch.receivedAt ?? T1
  });
}

function workerResult(patch: Partial<SimulationWorkerResultEnvelope> = {}): SimulationWorkerResultEnvelope {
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

function jobFixture(patch: Partial<SimulationWorkerJobRecord> = {}): SimulationWorkerJobRecord {
  return {
    attempt: 1,
    createdAt: T0,
    jobId: "job-one",
    leaseExpiresAt: T3,
    leaseOwner: "worker-one",
    leaseToken: "lease-token",
    maxAttempts: 2,
    runId: "run-one",
    scenarioId: "scenario-one",
    status: "leased",
    tickIndex: 1,
    updatedAt: T1,
    ...patch
  };
}

function runFixture(patch: Partial<SimulationRun> = {}): SimulationRun {
  return {
    clockMode: "manual",
    createdAt: T0,
    currentTick: 0,
    parameters: {},
    runId: "run-one",
    scenarioId: "scenario-one",
    snapshot: { frozenAt: T0 },
    status: "running",
    updatedAt: T0,
    ...patch
  };
}

function committedTickFixture(outputHash: string): Pick<SimulationTick, "diagnostics" | "runId" | "tickIndex"> {
  return {
    diagnostics: [simulationWorkerCommittedOutputHashDiagnostic(outputHash)],
    runId: "run-one",
    tickIndex: 1
  };
}

function limitsFixture(patch: Partial<SimulationLimits> = {}): SimulationLimits {
  return {
    ...DEFAULT_SIMULATION_LIMITS,
    ...patch
  };
}

function ledgerStoreFixture(options: Partial<{ failCommit: boolean }> = {}) {
  const commits: unknown[] = [];
  const store: SimulationWorkerServiceCommitLedgerStore & { commits: unknown[] } = {
    async commitTick(commit) {
      commits.push(commit);
      if (options.failCommit) throw new SimulationServiceError("commit failed", 409);
    },
    commits,
    async hasState() {
      return false;
    },
    async ledgerCounts() {
      return {
        events: 0,
        intents: 0,
        metrics: 0,
        states: 0,
        ticks: 0
      };
    }
  };
  return store;
}

function outputReplayWriterFixture(options: Partial<{
  failPut: boolean;
  onPut: () => void;
}> = {}) {
  const calls: Array<Parameters<SimulationWorkerCallbackOutputReplayWriter["putWorkerOutputReplay"]>[0]> = [];
  const writer: SimulationWorkerCallbackOutputReplayWriter & { calls: typeof calls } = {
    calls,
    async putWorkerOutputReplay(input) {
      calls.push(input);
      options.onPut?.();
      if (options.failPut) {
        throw new SimulationServiceError("replay write failed", 409);
      }
      return input.replayedResult;
    }
  };
  return writer;
}

function failingResultStore(): SimulationWorkerCallbackServiceStores["results"] {
  return {
    async createResult() {
      throw new SimulationServiceError("result create failed", 409);
    },
    async getResultByOutputHash() {
      return null;
    },
    async markResultCommitted(resultId, now) {
      return {
        committedAt: now,
        createdAt: T1,
        decisionKind: "ready_to_commit",
        diagnostics: [],
        jobId: "job-one",
        outputHash: "sha256:unused",
        resultId,
        runId: "run-one",
        status: "committed",
        tickIndex: 1,
        workerVersion: "worker-test"
      } satisfies SimulationWorkerResultRecord;
    }
  };
}
