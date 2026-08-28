import { afterEach, describe, expect, it, vi } from "vitest";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";
import {
  loadSimulationWorkerJob,
  loadSimulationWorkerJobResults,
  loadSimulationWorkerJobs,
  loadSimulationWorkerOutputReplay,
  loadSimulationWorkerResult,
  loadSimulationWorkerTickResults,
  simulationWorkerJobPath,
  simulationWorkerJobResultsPath,
  simulationWorkerJobsPath,
  simulationWorkerOutputReplayPath,
  simulationWorkerResultPath,
  simulationWorkerTickResultsPath
} from "./simulationWorkerQueryClient";

describe("simulationWorkerQueryClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds worker job query paths with encoded filters", () => {
    expect(simulationWorkerJobsPath("run one", {
      limit: 25,
      scenarioId: "scenario one",
      status: ["queued", "retry_wait"],
      tickIndex: 4
    })).toBe(
      "/api/simulation-runs/run%20one/worker-jobs?scenarioId=scenario+one&status=queued&status=retry_wait&tickIndex=4&limit=25"
    );
  });

  it("builds worker job and result detail paths", () => {
    expect(simulationWorkerJobPath("run one", "job one")).toBe(
      "/api/simulation-runs/run%20one/worker-jobs/job%20one"
    );
    expect(simulationWorkerResultPath("run one", "result one")).toBe(
      "/api/simulation-runs/run%20one/worker-results/result%20one"
    );
    expect(simulationWorkerOutputReplayPath("run one", "result one")).toBe(
      "/api/simulation-runs/run%20one/worker-results/result%20one/output-replay"
    );
  });

  it("builds worker result list paths", () => {
    expect(simulationWorkerJobResultsPath("run one", "job one", { limit: 10 })).toBe(
      "/api/simulation-runs/run%20one/worker-jobs/job%20one/results?limit=10"
    );
    expect(simulationWorkerTickResultsPath("run one", 3, { limit: 10 })).toBe(
      "/api/simulation-runs/run%20one/ticks/3/worker-results?limit=10"
    );
  });

  it("loads worker jobs through apiGet", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      jobs: [{
        attempt: 0,
        createdAt: "2026-06-26T00:00:00.000Z",
        jobId: "job-one",
        maxAttempts: 3,
        runId: "run-one",
        status: "queued",
        tickIndex: 1,
        updatedAt: "2026-06-26T00:00:00.000Z"
      }],
      kind: "simulation_worker_jobs",
      limit: 50,
      runId: "run-one"
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await loadSimulationWorkerJobs(
      createProjectScopedSimulationUrl("project-one"),
      "run-one",
      { status: "queued" }
    );

    expect(result.jobs[0]?.jobId).toBe("job-one");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulation-runs/run-one/worker-jobs?status=queued&projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("loads worker job detail, result lists, result detail, and replay evidence", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/worker-jobs/job-one/results")) {
        return jsonResponse(workerResultsBody({ jobId: "job-one" }));
      }
      if (url.includes("/ticks/1/worker-results")) {
        return jsonResponse(workerResultsBody({ tickIndex: 1 }));
      }
      if (url.includes("/worker-results/result-one/output-replay")) {
        return jsonResponse({
          kind: "simulation_worker_output_replay",
          outcome: { attempts: [], kind: "ready" },
          resultId: "result-one",
          runId: "run-one"
        });
      }
      if (url.includes("/worker-results/result-one")) {
        return jsonResponse({
          kind: "simulation_worker_result",
          result: workerResultRecord()
        });
      }
      return jsonResponse({
        job: {
          attempt: 1,
          createdAt: "2026-06-26T00:00:00.000Z",
          jobId: "job-one",
          maxAttempts: 3,
          runId: "run-one",
          status: "leased",
          tickIndex: 1,
          updatedAt: "2026-06-26T00:00:00.000Z"
        },
        kind: "simulation_worker_job"
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const scopedUrl = createProjectScopedSimulationUrl("project-one");
    const job = await loadSimulationWorkerJob(scopedUrl, "run-one", "job-one");
    const jobResults = await loadSimulationWorkerJobResults(scopedUrl, "run-one", "job-one", { limit: 5 });
    const tickResults = await loadSimulationWorkerTickResults(scopedUrl, "run-one", 1);
    const result = await loadSimulationWorkerResult(scopedUrl, "run-one", "result-one");
    const replay = await loadSimulationWorkerOutputReplay(scopedUrl, "run-one", "result-one");

    expect(job.job?.status).toBe("leased");
    expect(jobResults.jobId).toBe("job-one");
    expect(tickResults.tickIndex).toBe(1);
    expect(result.result?.status).toBe("pending_commit");
    expect(replay.outcome).toEqual({ attempts: [], kind: "ready" });
  });

  it("rejects mismatched worker query responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      kind: "simulation_worker_result",
      result: null
    })));

    await expect(loadSimulationWorkerJobs(
      createProjectScopedSimulationUrl("project-one"),
      "run-one"
    )).rejects.toThrow("simulation worker query client received non-job-list response");
  });

  it("rejects malformed worker replay responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      kind: "simulation_worker_output_replay",
      outcome: {}
    })));

    await expect(loadSimulationWorkerOutputReplay(
      createProjectScopedSimulationUrl("project-one"),
      "run-one",
      "result-one"
    )).rejects.toThrow("simulation worker query client received non-output-replay response");
  });
});

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body
  } as Response;
}

function workerResultsBody(extra: { jobId?: string; tickIndex?: number }) {
  return {
    ...extra,
    kind: "simulation_worker_results",
    limit: 50,
    results: [workerResultRecord()],
    runId: "run-one"
  };
}

function workerResultRecord() {
  return {
    createdAt: "2026-06-26T00:00:00.000Z",
    decisionKind: "ready_to_commit",
    jobId: "job-one",
    outputHash: "hash-one",
    resultId: "result-one",
    runId: "run-one",
    status: "pending_commit",
    tickIndex: 1,
    workerVersion: "worker-test"
  };
}
