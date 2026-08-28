import { afterEach, describe, expect, it, vi } from "vitest";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";
import {
  claimSimulationWorkerJob,
  enqueueSimulationWorkerJob,
  simulationWorkerCallbackPath,
  simulationWorkerClaimPath,
  simulationWorkerJobEnqueuePath,
  submitSimulationWorkerCallback
} from "./simulationWorkerWriteClient";
import type { SimulationWorkerResultEnvelope } from "#shared/simulation";
import {
  SIMULATION_WORKER_OWNER_HEADER,
  SIMULATION_WORKER_TOKEN_HEADER
} from "#shared/simulation";

describe("simulationWorkerWriteClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds worker write paths", () => {
    expect(simulationWorkerJobEnqueuePath("run one")).toBe(
      "/api/simulation-runs/run%20one/worker-jobs/enqueue"
    );
    expect(simulationWorkerClaimPath()).toBe("/api/simulation-workers/jobs/claim");
    expect(simulationWorkerCallbackPath("run one", "job one", 3)).toBe(
      "/api/simulation-runs/run%20one/worker-jobs/job%20one/ticks/3/result"
    );
  });

  it("enqueues worker jobs through apiPost and validates the response", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({
      created: true,
      job: workerJobRecord({ status: "queued" }),
      kind: "simulation_worker_job_enqueue"
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await enqueueSimulationWorkerJob(
      createProjectScopedSimulationUrl("project-one"),
      "run-one",
      {
        inputHash: "sha256:input",
        jobId: "job-one",
        rulePackId: "rule-pack-one",
        tickIndex: 2
      }
    );

    expect(result.job.status).toBe("queued");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulation-runs/run-one/worker-jobs/enqueue?projectId=project-one",
      expect.objectContaining({
        body: JSON.stringify({
          inputHash: "sha256:input",
          jobId: "job-one",
          rulePackId: "rule-pack-one",
          tickIndex: 2
        }),
        credentials: "same-origin",
        method: "POST"
      })
    );
  });

  it("claims worker jobs with worker owner headers", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({
      claimed: true,
      job: workerJobRecord({ status: "leased" }),
      kind: "simulation_worker_claim",
      leaseExpiresAt: "2026-06-29T00:01:00.000Z",
      leaseOwner: "worker-one",
      leaseToken: "lease-token"
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await claimSimulationWorkerJob(
      createProjectScopedSimulationUrl("project-one"),
      {
        leaseMs: 60000,
        runId: "run-one",
        tickIndex: 2,
        workerId: "worker-one"
      },
      { leaseOwner: "worker-one" }
    );

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(result.claimed).toBe(true);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/simulation-workers/jobs/claim?projectId=project-one");
    expect(JSON.parse(String(init.body))).toEqual({
      leaseMs: 60000,
      runId: "run-one",
      tickIndex: 2,
      workerId: "worker-one"
    });
    expect((init.headers as Headers).get(SIMULATION_WORKER_OWNER_HEADER)).toBe("worker-one");
  });

  it("submits worker callbacks with lease headers", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({
      decision: { kind: "ready_to_commit" },
      job: workerJobRecord({ status: "succeeded" }),
      kind: "committed",
      result: workerResultRecord({ status: "committed" })
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await submitSimulationWorkerCallback(
      createProjectScopedSimulationUrl("project-one"),
      "run-one",
      "job-one",
      2,
      workerResultEnvelope(),
      {
        leaseOwner: "worker-one",
        leaseToken: "lease-token"
      }
    );

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(result.kind).toBe("committed");
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/v1/simulation-runs/run-one/worker-jobs/job-one/ticks/2/result?projectId=project-one"
    );
    expect((init.headers as Headers).get(SIMULATION_WORKER_OWNER_HEADER)).toBe("worker-one");
    expect((init.headers as Headers).get(SIMULATION_WORKER_TOKEN_HEADER)).toBe("lease-token");
    expect(JSON.parse(String(init.body))).toMatchObject({
      jobId: "job-one",
      runId: "run-one",
      status: "completed",
      tickIndex: 2
    });
  });

  it("rejects mismatched worker write responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      kind: "simulation_worker_jobs",
      jobs: []
    })));

    await expect(enqueueSimulationWorkerJob(
      createProjectScopedSimulationUrl("project-one"),
      "run-one"
    )).rejects.toThrow("simulation worker write client received non-enqueue response");
  });
});

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body
  } as Response;
}

function workerJobRecord(patch: Partial<{
  status: string;
}> = {}) {
  return {
    attempt: 1,
    createdAt: "2026-06-29T00:00:00.000Z",
    jobId: "job-one",
    maxAttempts: 3,
    runId: "run-one",
    status: patch.status ?? "queued",
    tickIndex: 2,
    updatedAt: "2026-06-29T00:00:01.000Z"
  };
}

function workerResultRecord(patch: Partial<{
  status: string;
}> = {}) {
  return {
    createdAt: "2026-06-29T00:00:01.000Z",
    decisionKind: "ready_to_commit",
    jobId: "job-one",
    outputHash: "sha256:output",
    resultId: "result-one",
    runId: "run-one",
    status: patch.status ?? "pending_commit",
    tickIndex: 2,
    workerVersion: "worker-test"
  };
}

function workerResultEnvelope(): SimulationWorkerResultEnvelope {
  return {
    diagnostics: [],
    events: [],
    jobId: "job-one",
    metrics: [],
    runId: "run-one",
    statePatches: [],
    status: "completed",
    tickIndex: 2,
    workerVersion: "worker-test"
  };
}
