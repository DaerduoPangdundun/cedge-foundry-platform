import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WriteProposalRecord } from "#shared/actions";
import { apiGet, apiPost } from "../../../shared/api";
import {
  executeGothamSimulationLaunch,
  restoreGothamSimulationLaunch,
  waitForGothamSimulationJob,
  type GothamSimulationLaunchTemplate
} from "./gothamSimulationLaunchClient";

vi.mock("../../../shared/api", () => ({
  ApiError: class ApiError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
  },
  apiFetch: vi.fn(),
  apiGet: vi.fn(),
  apiPost: vi.fn()
}));

describe("Gotham committed Simulation restoration", () => {
  beforeEach(() => {
    vi.mocked(apiGet).mockReset();
    vi.mocked(apiPost).mockReset();
  });

  it("does not read or create anything without a Proposal-to-Run binding", async () => {
    await expect(restoreGothamSimulationLaunch(template(), [])).resolves.toBeNull();
    expect(apiGet).not.toHaveBeenCalled();
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("restores the committed ledger and computes comparison without bootstrapping or creating a Proposal", async () => {
    mockCandidateLedger();
    vi.mocked(apiGet).mockResolvedValueOnce({ run: run("baseline-one") } as never);
    vi.mocked(apiPost).mockResolvedValueOnce({ comparisonMode: "scenario_delta", metrics: [] } as never);

    const result = await restoreGothamSimulationLaunch(template(), [proposal()]);

    expect(result).toMatchObject({
      run: { runId: "run-one" },
      proposal: { proposalId: "proposal-one" },
      reusedRun: true,
      reusedProposal: true,
      comparison: { baselineRun: { runId: "baseline-one" } }
    });
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(vi.mocked(apiPost).mock.calls[0]?.[0]).toContain("/api/simulation-runs/run-one/shadow-compare?");
    expect(vi.mocked(apiPost).mock.calls.flat().join(" ")).not.toContain("/api/simulations/domain/bootstrap");
    expect(vi.mocked(apiPost).mock.calls.flat().join(" ")).not.toContain("/api/proposals");
  });

  it("keeps the candidate ledger visible when only the persisted comparison is unavailable", async () => {
    mockCandidateLedger();
    vi.mocked(apiGet).mockRejectedValueOnce(new Error("baseline not found"));

    const result = await restoreGothamSimulationLaunch(template(), [proposal()]);

    expect(result?.run.runId).toBe("run-one");
    expect(result?.comparison).toBeUndefined();
    expect(result?.comparisonDiagnostic).toMatch(/baseline not found/);
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("restores an evidence-only shadow Run without requiring a Proposal binding", async () => {
    mockCandidateLedger();
    const evidenceOnly = {
      ...template(),
      proposal: { create: false },
      comparison: undefined,
      bootstrap: {
        path: "/api/simulations/exchanges/runs",
        body: { savedObjectSetId: "object-set-one", runId: "run-one" }
      }
    } satisfies GothamSimulationLaunchTemplate;

    const result = await restoreGothamSimulationLaunch(evidenceOnly, []);

    expect(result).toMatchObject({
      run: { runId: "run-one" },
      reusedRun: true,
      reusedProposal: false
    });
    expect(result?.proposal).toBeUndefined();
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("treats a tick-zero evidence-only Run as resumable instead of completed", async () => {
    vi.mocked(apiGet)
      .mockResolvedValueOnce({ run: { ...run("run-one"), currentTick: 0 } } as never)
      .mockResolvedValueOnce({ events: [] } as never)
      .mockResolvedValueOnce({ metrics: [] } as never)
      .mockResolvedValueOnce({ states: [] } as never)
      .mockResolvedValueOnce({ evidence: { eventIds: [], metricIds: [] } } as never);
    const evidenceOnly = {
      ...template(),
      proposal: { create: false },
      comparison: undefined
    } satisfies GothamSimulationLaunchTemplate;

    await expect(restoreGothamSimulationLaunch(evidenceOnly, [])).resolves.toBeNull();
  });

  it("submits the transport envelope, waits for its generic job, then loads the committed ledger", async () => {
    const exchange = { savedObjectSetId: "object-set-one", runId: "run-one" };
    const requestBody = {
      schemaVersion: "platform.simulation-exchange-job/v1",
      exchange,
      execution: { jobId: "job-one", maxAttempts: 3 }
    };
    const asyncLaunch = {
      ...template(),
      proposal: { create: false },
      comparison: undefined,
      bootstrap: {
        path: "/api/simulations/exchanges/jobs",
        body: exchange,
        requestBody,
        polling: { intervalMs: 1, timeoutMs: 5_000 }
      }
    } satisfies GothamSimulationLaunchTemplate;
    vi.mocked(apiPost).mockResolvedValueOnce({
      kind: "simulation_exchange_job",
      schemaVersion: "platform.simulation-exchange-job/v1",
      status: "queued",
      run: run("run-one"),
      job: workerJob("queued"),
      reused: { run: false }
    } as never);
    vi.mocked(apiGet)
      .mockResolvedValueOnce({ kind: "simulation_worker_job", job: workerJob("succeeded") } as never)
      .mockResolvedValueOnce({ run: run("run-one") } as never)
      .mockResolvedValueOnce({ events: [{ eventId: "event-one" }] } as never)
      .mockResolvedValueOnce({ metrics: [{ metricId: "metric-one" }] } as never)
      .mockResolvedValueOnce({ states: [{ objectId: "projection-one" }] } as never)
      .mockResolvedValueOnce({ evidence: { eventIds: ["event-one"], metricIds: ["metric-one"] } } as never);
    const progress: string[] = [];

    const result = await executeGothamSimulationLaunch(asyncLaunch, [], undefined, (state) => progress.push(state.phase));

    expect(result.run.runId).toBe("run-one");
    expect(progress).toEqual(["submitted", "queued"]);
    expect(vi.mocked(apiPost).mock.calls[0]?.[1]).toEqual(requestBody);
    expect(vi.mocked(apiGet).mock.calls[0]?.[0]).toBe(
      "/api/simulation-runs/run-one/worker-jobs/job-one?projectId=project-one"
    );
  });

  it("commits the verified baseline Run into Proposal evidence before creating the Proposal", async () => {
    const launch = { ...template(), proposal: { create: true, question: "Review" } };
    vi.mocked(apiPost)
      .mockResolvedValueOnce({ run: { run: run("run-one") } } as never)
      .mockResolvedValueOnce({ run: { run: run("baseline-one") } } as never)
      .mockResolvedValueOnce({
        ok: true,
        kind: "simulation_shadow_comparison",
        comparisonMode: "scenario_delta",
        runId: "run-one",
        baselineRunId: "baseline-one",
        snapshotId: "snapshot-one",
        profileBinding: proposal().simulationEvidence!.profileBinding,
        metrics: []
      } as never)
      .mockResolvedValueOnce({ proposal: proposal() } as never);
    vi.mocked(apiGet)
      .mockResolvedValueOnce({ run: run("run-one") } as never)
      .mockResolvedValueOnce({ events: [{ eventId: "event-one" }] } as never)
      .mockResolvedValueOnce({ metrics: [{ metricId: "metric-one" }] } as never)
      .mockResolvedValueOnce({ states: [] } as never)
      .mockResolvedValueOnce({
        evidence: {
          eventIds: ["event-one"],
          metricIds: ["metric-one"],
          profileBinding: proposal().simulationEvidence!.profileBinding,
          proposalActions: [{ eventId: "event-one", actionTypeId: "action-one", parameters: {} }]
        }
      } as never);

    await executeGothamSimulationLaunch(launch, []);

    const postCalls = vi.mocked(apiPost).mock.calls;
    expect(postCalls[0]?.[0]).toContain("projectId=project-one&resourceId=application-one");
    expect(postCalls[1]?.[0]).toContain("/api/simulations/domain/bootstrap?");
    expect(postCalls[1]?.[0]).toContain("projectId=project-one&resourceId=application-one");
    expect(postCalls[2]?.[0]).toContain("/shadow-compare?");
    expect(postCalls[2]?.[0]).not.toContain("resourceId=");
    expect(postCalls[3]?.[0]).toContain("/api/proposals?");
    expect(postCalls[3]?.[1]).toMatchObject({
      simulationEvidence: {
        candidateRunId: "run-one",
        baselineRunId: "baseline-one",
        eventIds: ["event-one"]
      }
    });
  });

  it("polls only the project-scoped generic worker job until it succeeds", async () => {
    vi.mocked(apiGet)
      .mockResolvedValueOnce({ kind: "simulation_worker_job", job: workerJob("leased") } as never)
      .mockResolvedValueOnce({ kind: "simulation_worker_job", job: workerJob("succeeded") } as never);
    const progress: string[] = [];
    const delay = vi.fn(async () => undefined);

    const completed = await waitForGothamSimulationJob(
      "run-one",
      workerJob("queued"),
      "project-one",
      { intervalMs: 250, timeoutMs: 5_000 },
      undefined,
      (state) => progress.push(state.phase),
      delay
    );

    expect(completed.status).toBe("succeeded");
    expect(progress).toEqual(["queued", "leased"]);
    expect(delay).toHaveBeenCalledTimes(2);
    expect(vi.mocked(apiGet).mock.calls.map(([path]) => path)).toEqual([
      "/api/simulation-runs/run-one/worker-jobs/job-one?projectId=project-one",
      "/api/simulation-runs/run-one/worker-jobs/job-one?projectId=project-one"
    ]);
  });

  it("fails closed when a generic worker job reaches a terminal failure", async () => {
    await expect(waitForGothamSimulationJob(
      "run-one",
      workerJob("failed", "solver rejected input"),
      "project-one",
      { intervalMs: 250, timeoutMs: 5_000 },
      undefined,
      undefined,
      async () => undefined
    )).rejects.toThrow(/solver rejected input/);
    expect(apiGet).not.toHaveBeenCalled();
  });
});

function workerJob(status: "queued" | "leased" | "succeeded" | "failed", lastError?: string) {
  return {
    attempt: status === "queued" ? 0 : 1,
    createdAt: "2026-07-23T00:00:00.000Z",
    jobId: "job-one",
    maxAttempts: 3,
    runId: "run-one",
    status,
    tickIndex: 1,
    updatedAt: "2026-07-23T00:00:00.000Z",
    ...(lastError ? { lastError } : {})
  };
}

function mockCandidateLedger() {
  vi.mocked(apiGet)
    .mockResolvedValueOnce({ run: run("run-one") } as never)
    .mockResolvedValueOnce({ events: [{ eventId: "event-one" }] } as never)
    .mockResolvedValueOnce({ metrics: [{ metricId: "metric-one" }] } as never)
    .mockResolvedValueOnce({ states: [{ objectId: "option-one" }] } as never)
    .mockResolvedValueOnce({ evidence: { eventIds: ["event-one"], metricIds: ["metric-one"] } } as never);
}

function run(runId: string) {
  return { runId, createdAt: "2026-07-22T00:00:00.000Z", status: "running" };
}

function template(): GothamSimulationLaunchTemplate {
  return {
    schemaVersion: "platform.simulation-launch/v1",
    launchId: "decision-v1",
    title: "Decision scenario",
    description: "Frozen facts with explicit assumptions",
    profileId: "domain.decision/v1",
    inputClassification: { facts: ["facts"], assumptions: ["assumptions"] },
    bootstrap: {
      path: "/api/simulations/domain/bootstrap",
      body: { savedObjectSetId: "object-set-one", runId: "run-one" }
    },
    comparison: {
      mode: "scenario_delta",
      label: "Scenario delta",
      disclaimer: "Not an actual outcome.",
      identityDimensionKeys: [],
      baseline: {
        path: "/api/simulations/domain/bootstrap",
        body: { savedObjectSetId: "object-set-one", runId: "baseline-one", snapshotId: "snapshot-one" }
      },
      metrics: [{ metricKey: "wait", label: "Wait", favorable: "lower" }]
    },
    provenance: {
      projectId: "project-one",
      resourceId: "application-one",
      fileId: "file-one",
      fileName: "decision.simulation-launch.json",
      sha256: "a".repeat(64),
      createdAt: "2026-07-22T00:00:00.000Z"
    }
  };
}

function proposal(): WriteProposalRecord {
  return {
    proposalId: "proposal-one",
    title: "Proposal",
    question: "Review",
    operation: "unknown",
    target: "ontology-object",
    evidencePreview: [],
    status: "draft",
    mode: "write_proposed",
    riskLevel: "medium",
    rationale: "test",
    simulationEvidence: {
      candidateRunId: "run-one",
      eventIds: ["event-one"],
      metricIds: ["metric-one"],
      profileBinding: {
        profileId: "domain.decision/v1",
        profileVersion: "1",
        inputSchemaVersion: "1",
        executionMode: "inline",
        rulePack: { id: "rules", version: "1" },
        parametersHash: "sha256:test"
      }
    },
    actions: [],
    approvalRequired: true,
    blockedReason: "",
    createdAt: "2026-07-22T00:00:00.000Z"
  };
}
