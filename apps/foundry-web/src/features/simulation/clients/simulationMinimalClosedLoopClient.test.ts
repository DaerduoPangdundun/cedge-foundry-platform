import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  SimulationCapabilitiesResponse,
  SimulationReadinessStatus,
  SimulationWorkerResultEnvelope
} from "#shared/simulation";
import {
  SIMULATION_WORKER_OWNER_HEADER,
  SIMULATION_WORKER_TOKEN_HEADER
} from "#shared/simulation";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";
import {
  loadSimulationMinimalClosedLoopReadiness,
  runSimulationMinimalClosedLoop,
  SimulationMinimalClosedLoopReadinessError,
  simulationMinimalClosedLoopPlan,
  simulationMinimalClosedLoopReadiness,
  simulationMinimalClosedLoopRequestIssues,
  simulationMinimalClosedLoopRequiredSurfaces
} from "./simulationMinimalClosedLoopClient";

describe("simulationMinimalClosedLoopClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("orchestrates a detached minimal closed loop through the typed simulation clients", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(minimalCapabilities()))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_scenario",
        scenario: {
          name: "Sandbox",
          scenarioId: "scenario-one"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_run",
        run: {
          currentTick: 0,
          runId: "run-one",
          scenarioId: "scenario-one"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        authority: "backend_ledger",
        committed: true,
        events: [],
        intents: [],
        kind: "simulation_tick",
        metrics: [],
        run: {
          currentTick: 1,
          runId: "run-one"
        },
        states: [],
        tick: {
          runId: "run-one",
          tickIndex: 1
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        items: [{ eventType: "queue.changed" }],
        kind: "simulation_events",
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-one"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_metrics",
        items: [{ metricKey: "queue.depth", metricValue: 42 }],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-one"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_state",
        items: [{ objectId: "node-one", objectTypeId: "pipeline_node" }],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-one",
      }))
      .mockResolvedValueOnce(jsonResponse({
        aggregation: "sum",
        bucketSizeTicks: 1,
        kind: "simulation_metric_rollup",
        metricKey: "queue.depth",
        points: [{ bucketEndTick: 1, bucketStartTick: 1, count: 1, value: 42 }],
        runId: "run-one",
        sourceLimit: 1000,
        sourceMetricCount: 1,
        sourceTruncated: false
      }))
      .mockResolvedValueOnce(jsonResponse({
        aggregation: "latest",
        bucketSizeTicks: 1,
        kind: "simulation_metric_series",
        metricKey: "queue.depth",
        points: [{ bucketEndTick: 1, bucketStartTick: 1, count: 1, value: 42 }],
        runId: "run-one",
        sourceLimit: 1000,
        sourceMetricCount: 1,
        sourceTruncated: false
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_spatial_region_membership",
        members: [{ objectId: "node-one", objectTypeId: "pipeline_node", regionId: "north" }],
        regionId: "north",
        runId: "run-one",
        sourceStateCount: 1,
        sourceTruncated: false
      }))
      .mockResolvedValueOnce(jsonResponse({
        evidence: {
          eventIds: ["event-one"],
          metricIds: ["metric-one"],
          objectStateRefs: [{ objectId: "node-one", objectTypeId: "pipeline_node", tickIndex: 1 }],
          runId: "run-one",
          scenarioId: "scenario-one"
        },
        kind: "simulation_proposal_evidence",
        runId: "run-one"
      }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await runSimulationMinimalClosedLoop(
      createProjectScopedSimulationUrl("project-one"),
      {
        eventQuery: { eventType: "queue.changed" },
        metricQuery: { metricKey: "queue.depth" },
        proposalEvidenceQuery: {
          eventType: "queue.changed",
          metricKey: "queue.depth",
          objectTypeId: "pipeline_node"
        },
        rollupQuery: {
          aggregation: "sum",
          bucketSizeTicks: 1,
          metricKey: "queue.depth"
        },
        seriesQuery: {
          aggregation: "latest",
          bucketSizeTicks: 1,
          metricKey: "queue.depth"
        },
        scenario: {
          name: "Sandbox",
          scenarioId: "scenario-one"
        },
        spatialQuery: {
          query: { objectTypeId: "pipeline_node" },
          regionId: "north"
        },
        stateQuery: { objectTypeId: "pipeline_node" },
        tick: {
          events: [{ eventType: "queue.changed" }],
          metrics: [{ metricKey: "queue.depth", metricValue: 42 }],
          statePatches: [{
            objectId: "node-one",
            objectTypeId: "pipeline_node",
            state: { queueDepth: 42 }
          }]
        }
      }
    );

    expect(result.capabilities.kind).toBe("simulation_capabilities");
    expect(result.scenario.scenario.scenarioId).toBe("scenario-one");
    expect(result.run.run.runId).toBe("run-one");
    expect(result.tick.tick.tickIndex).toBe(1);
    expect(result.events.items[0]?.eventType).toBe("queue.changed");
    expect(result.metrics.items[0]?.metricValue).toBe(42);
    expect(result.plan.map((step) => step.id)).toEqual([
      "load_capabilities",
      "create_scenario",
      "create_run",
      "advance_tick",
      "load_events",
      "load_metrics",
      "load_state",
      "load_rollup",
      "load_metric_series",
      "load_spatial_region_membership",
      "load_proposal_evidence"
    ]);
    expect(result.readiness).toEqual({
      blockers: [],
      canRun: true,
      requestIssues: [],
      requiredSurfaces: ["runtime", "store", "rollups", "spatial", "proposal_evidence"],
      warnings: []
    });
    expect(result.state.items[0]?.objectId).toBe("node-one");
    expect(result.rollup?.points[0]?.value).toBe(42);
    expect(result.series?.points[0]?.value).toBe(42);
    expect(result.spatialRegionMembership?.members[0]?.regionId).toBe("north");
    expect(result.proposalEvidence?.evidence.eventIds).toEqual(["event-one"]);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/simulations/capabilities",
      expect.objectContaining({ credentials: "same-origin" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/simulations/scenarios?projectId=project-one",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/v1/simulations/scenarios/scenario-one/runs?projectId=project-one",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      4,
      "/api/v1/simulation-runs/run-one/ticks?projectId=project-one",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      5,
      "/api/v1/simulation-runs/run-one/events?eventType=queue.changed&projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      6,
      "/api/v1/simulation-runs/run-one/metrics?metricKey=queue.depth&projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      7,
      "/api/v1/simulation-runs/run-one/state?objectTypeId=pipeline_node&projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      8,
      "/api/v1/simulation-runs/run-one/metrics/rollup?metricKey=queue.depth&aggregation=sum&bucketSizeTicks=1&projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      9,
      "/api/v1/simulation-runs/run-one/metric-series?metricKey=queue.depth&aggregation=latest&bucketSizeTicks=1&projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      10,
      "/api/v1/simulation-runs/run-one/spatial/regions/north/members?objectTypeId=pipeline_node&projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      11,
      "/api/v1/simulation-runs/run-one/proposal-evidence?eventType=queue.changed&metricKey=queue.depth&objectTypeId=pipeline_node&projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("reports minimal closed-loop readiness from runtime capabilities and requested derived surfaces", () => {
    const ready = simulationMinimalClosedLoopReadiness(minimalCapabilities(), {
      proposalEvidenceQuery: { metricKey: "queue.depth" },
      rollupQuery: {
        aggregation: "sum",
        bucketSizeTicks: 1,
        metricKey: "queue.depth"
      },
      scenario: {
        name: "Sandbox"
      },
      spatialQuery: {
        regionId: "north"
      },
      tick: {}
    });

    expect(ready.canRun).toBe(true);
    expect(ready.blockers).toEqual([]);
    expect(ready.requiredSurfaces).toEqual(["runtime", "store", "rollups", "spatial", "proposal_evidence"]);
  });

  it("can attach read-only worker and replay evidence reads after the tick", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(minimalCapabilities()))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_scenario",
        scenario: {
          name: "Worker Sandbox",
          scenarioId: "scenario-worker"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_run",
        run: {
          currentTick: 0,
          runId: "run-worker",
          scenarioId: "scenario-worker"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        authority: "backend_ledger",
        committed: true,
        events: [],
        intents: [],
        kind: "simulation_tick",
        metrics: [],
        run: {
          currentTick: 1,
          runId: "run-worker"
        },
        states: [],
        tick: {
          runId: "run-worker",
          tickIndex: 1
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        items: [],
        kind: "simulation_events",
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-worker"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_metrics",
        items: [],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-worker"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_state",
        items: [],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-worker",
      }))
      .mockResolvedValueOnce(jsonResponse({
        jobs: [workerJobRecord()],
        kind: "simulation_worker_jobs",
        limit: 20,
        runId: "run-worker"
      }))
      .mockResolvedValueOnce(jsonResponse({
        job: workerJobRecord(),
        kind: "simulation_worker_job"
      }))
      .mockResolvedValueOnce(jsonResponse({
        jobId: "job-one",
        kind: "simulation_worker_results",
        limit: 5,
        results: [workerResultRecord()],
        runId: "run-worker"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_worker_results",
        limit: 50,
        results: [workerResultRecord()],
        runId: "run-worker",
        tickIndex: 1
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_worker_result",
        result: workerResultRecord()
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_worker_output_replay",
        outcome: { attempts: [{ kind: "ready", sourceId: "memory" }], kind: "ready" },
        resultId: "result-one",
        runId: "run-worker"
      }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await runSimulationMinimalClosedLoop(
      createProjectScopedSimulationUrl("project-one"),
      {
        scenario: {
          name: "Worker Sandbox",
          scenarioId: "scenario-worker"
        },
        tick: {},
        workerQuery: {
          job: { jobId: "job-one" },
          jobResults: { jobId: "job-one", query: { limit: 5 } },
          jobs: { limit: 20, status: ["queued", "leased"] },
          outputReplay: { resultId: "result-one" },
          result: { resultId: "result-one" },
          tickResults: {}
        }
      }
    );

    expect(result.readiness.requiredSurfaces).toEqual(["runtime", "store", "workers", "replay_evidence"]);
    expect(result.workerJobs?.jobs[0]?.jobId).toBe("job-one");
    expect(result.workerJob?.job?.status).toBe("queued");
    expect(result.workerJobResults?.results[0]?.resultId).toBe("result-one");
    expect(result.workerTickResults?.tickIndex).toBe(1);
    expect(result.workerResult?.result?.status).toBe("pending_commit");
    expect(result.workerOutputReplay?.outcome).toEqual({
      attempts: [{ kind: "ready", sourceId: "memory" }],
      kind: "ready"
    });
    expect(result.plan.slice(-6).map((step) => step.id)).toEqual([
      "load_worker_jobs",
      "load_worker_job",
      "load_worker_job_results",
      "load_worker_tick_results",
      "load_worker_result",
      "load_worker_output_replay"
    ]);
    expect(fetchMock).toHaveBeenNthCalledWith(
      8,
      "/api/v1/simulation-runs/run-worker/worker-jobs?status=queued&status=leased&limit=20&projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      13,
      "/api/v1/simulation-runs/run-worker/worker-results/result-one/output-replay?projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("can drive worker enqueue, claim, callback, and readback in one closed loop", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(minimalCapabilities()))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_scenario",
        scenario: {
          name: "Worker Write Sandbox",
          scenarioId: "scenario-worker"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_run",
        run: {
          currentTick: 0,
          runId: "run-worker",
          scenarioId: "scenario-worker"
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        authority: "backend_ledger",
        committed: true,
        events: [],
        intents: [],
        kind: "simulation_tick",
        metrics: [],
        run: {
          currentTick: 1,
          runId: "run-worker"
        },
        states: [],
        tick: {
          runId: "run-worker",
          tickIndex: 1
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        created: true,
        job: workerJobRecord({ status: "queued" }),
        kind: "simulation_worker_job_enqueue"
      }))
      .mockResolvedValueOnce(jsonResponse({
        claimed: true,
        job: workerJobRecord({ status: "leased" }),
        kind: "simulation_worker_claim",
        leaseExpiresAt: "2026-06-29T00:01:00.000Z",
        leaseOwner: "worker-one",
        leaseToken: "lease-token"
      }))
      .mockResolvedValueOnce(jsonResponse({
        decision: { kind: "ready_to_commit" },
        job: workerJobRecord({ status: "succeeded" }),
        kind: "committed",
        result: workerResultRecord({ status: "committed" })
      }))
      .mockResolvedValueOnce(jsonResponse({
        items: [],
        kind: "simulation_events",
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-worker"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_metrics",
        items: [],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-worker"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_state",
        items: [],
        page: { limit: 100, nextCursor: null, truncated: false },
        runId: "run-worker",
      }))
      .mockResolvedValueOnce(jsonResponse({
        jobs: [workerJobRecord({ status: "succeeded" })],
        kind: "simulation_worker_jobs",
        limit: 20,
        runId: "run-worker"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_worker_results",
        limit: 50,
        results: [workerResultRecord({ status: "committed" })],
        runId: "run-worker",
        tickIndex: 1
      }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await runSimulationMinimalClosedLoop(
      createProjectScopedSimulationUrl("project-one"),
      {
        scenario: {
          name: "Worker Write Sandbox",
          scenarioId: "scenario-worker"
        },
        tick: {},
        workerQuery: {
          jobs: { limit: 20, status: "succeeded" },
          tickResults: {}
        },
        workerWrite: {
          callback: {
            headers: {
              leaseOwner: "worker-one",
              leaseToken: "lease-token"
            },
            result: workerResultEnvelope()
          },
          claim: {
            headers: {
              leaseOwner: "worker-one"
            },
            request: {
              leaseMs: 60000,
              workerId: "worker-one"
            }
          },
          enqueue: {
            inputHash: "sha256:input",
            jobId: "job-one",
            rulePackId: "rule-pack-one"
          }
        }
      }
    );

    expect(result.readiness.requiredSurfaces).toEqual(["runtime", "store", "workers"]);
    expect(result.workerJobEnqueue?.job.status).toBe("queued");
    expect(result.workerClaim?.claimed).toBe(true);
    expect(result.workerCallback?.kind).toBe("committed");
    expect(result.workerJobs?.jobs[0]?.status).toBe("succeeded");
    expect(result.workerTickResults?.results[0]?.status).toBe("committed");
    expect(result.plan.slice(-5).map((step) => step.id)).toEqual([
      "enqueue_worker_job",
      "claim_worker_job",
      "submit_worker_callback",
      "load_worker_jobs",
      "load_worker_tick_results"
    ]);
    expect(fetchMock).toHaveBeenNthCalledWith(
      5,
      "/api/v1/simulation-runs/run-worker/worker-jobs/enqueue?projectId=project-one",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      6,
      "/api/v1/simulation-workers/jobs/claim?projectId=project-one",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      7,
      "/api/v1/simulation-runs/run-worker/worker-jobs/job-one/ticks/1/result?projectId=project-one",
      expect.objectContaining({ method: "POST" })
    );

    const claimInit = fetchMock.mock.calls[5]?.[1] as RequestInit;
    const callbackInit = fetchMock.mock.calls[6]?.[1] as RequestInit;
    expect(JSON.parse(String(claimInit.body))).toEqual({
      leaseMs: 60000,
      runId: "run-worker",
      tickIndex: 1,
      workerId: "worker-one"
    });
    expect((claimInit.headers as Headers).get(SIMULATION_WORKER_OWNER_HEADER)).toBe("worker-one");
    expect((callbackInit.headers as Headers).get(SIMULATION_WORKER_OWNER_HEADER)).toBe("worker-one");
    expect((callbackInit.headers as Headers).get(SIMULATION_WORKER_TOKEN_HEADER)).toBe("lease-token");
  });

  it("describes required capability surfaces from request shape", () => {
    expect(simulationMinimalClosedLoopRequiredSurfaces({
      scenario: {
        name: "Base"
      },
      tick: {}
    })).toEqual(["runtime", "store"]);
    expect(simulationMinimalClosedLoopRequiredSurfaces({
      proposalEvidenceQuery: { eventType: "queue.changed" },
      rollupQuery: {
        aggregation: "sum",
        bucketSizeTicks: 1,
        metricKey: "queue.depth"
      },
      scenario: {
        name: "Derived"
      },
      spatialQuery: {
        regionId: "north"
      },
      tick: {}
    })).toEqual(["runtime", "store", "rollups", "spatial", "proposal_evidence"]);
    expect(simulationMinimalClosedLoopRequiredSurfaces({
      scenario: {
        name: "Series"
      },
      seriesQuery: {
        aggregation: "latest",
        bucketSizeTicks: 1,
        metricKey: "queue.depth"
      },
      tick: {}
    })).toEqual(["runtime", "store", "rollups"]);
    expect(simulationMinimalClosedLoopRequiredSurfaces({
      scenario: {
        name: "Workers"
      },
      tick: {},
      workerQuery: {
        outputReplay: { resultId: "result-one" },
        tickResults: {}
      }
    })).toEqual(["runtime", "store", "workers", "replay_evidence"]);
    expect(simulationMinimalClosedLoopRequiredSurfaces({
      scenario: {
        name: "Worker Writes"
      },
      tick: {},
      workerQuery: {
        jobs: {}
      },
      workerWrite: {
        enqueue: {
          jobId: "job-one"
        }
      }
    })).toEqual(["runtime", "store", "workers"]);
  });

  it("reports request-shape issues before a closed loop is executed", () => {
    const request = {
      proposalEvidenceQuery: { eventType: "queue.changed" },
      rollupQuery: {
        aggregation: "sum" as const,
        bucketSizeTicks: 1,
        metricKey: " "
      },
      seriesQuery: {
        aggregation: "latest" as const,
        bucketSizeTicks: 1,
        metricKey: " "
      },
      scenario: {
        name: " "
      },
      spatialQuery: {
        regionId: " "
      },
      tick: {},
      workerQuery: {
        job: { jobId: " " },
        jobResults: { jobId: " " },
        outputReplay: { resultId: " " },
        result: { resultId: " " }
      },
      workerWrite: {
        callback: {
          jobId: " ",
          result: workerResultEnvelope()
        }
      }
    };

    expect(simulationMinimalClosedLoopRequestIssues(request)).toEqual([
      "simulation scenario name is required",
      "simulation rollup metricKey is required",
      "simulation metric series metricKey is required",
      "simulation spatial regionId is required",
      "simulation worker jobId is required",
      "simulation worker job results jobId is required",
      "simulation worker resultId is required",
      "simulation worker output replay resultId is required",
      "simulation worker callback jobId is required when no enqueue or claim step can provide it"
    ]);
    expect(simulationMinimalClosedLoopReadiness(minimalCapabilities(), request).blockers).toEqual([
      "simulation scenario name is required",
      "simulation rollup metricKey is required",
      "simulation metric series metricKey is required",
      "simulation spatial regionId is required",
      "simulation worker jobId is required",
      "simulation worker job results jobId is required",
      "simulation worker resultId is required",
      "simulation worker output replay resultId is required",
      "simulation worker callback jobId is required when no enqueue or claim step can provide it"
    ]);
  });

  it("describes the minimal closed-loop execution plan before any request is sent", () => {
    const basePlan = simulationMinimalClosedLoopPlan({
      scenario: {
        name: "Base"
      },
      tick: {}
    });

    expect(basePlan.map((step) => step.id)).toEqual([
      "load_capabilities",
      "create_scenario",
      "create_run",
      "advance_tick",
      "load_events",
      "load_metrics",
      "load_state"
    ]);
    expect(basePlan.filter((step) => step.mutatesLedger).map((step) => step.id)).toEqual([
      "create_scenario",
      "create_run",
      "advance_tick"
    ]);

    const derivedPlan = simulationMinimalClosedLoopPlan({
      proposalEvidenceQuery: { eventType: "queue.changed" },
      rollupQuery: {
        aggregation: "sum",
        bucketSizeTicks: 1,
        metricKey: "queue.depth"
      },
      seriesQuery: {
        aggregation: "latest",
        bucketSizeTicks: 1,
        metricKey: "queue.depth"
      },
      scenario: {
        name: "Derived"
      },
      spatialQuery: {
        regionId: "north"
      },
      tick: {}
    });

    expect(derivedPlan.slice(-4)).toEqual([
      { id: "load_rollup", mutatesLedger: false, requiredSurface: "rollups" },
      { id: "load_metric_series", mutatesLedger: false, requiredSurface: "rollups" },
      { id: "load_spatial_region_membership", mutatesLedger: false, requiredSurface: "spatial" },
      { id: "load_proposal_evidence", mutatesLedger: false, requiredSurface: "proposal_evidence" }
    ]);

    const workerPlan = simulationMinimalClosedLoopPlan({
      scenario: {
        name: "Worker"
      },
      tick: {},
      workerQuery: {
        jobs: {},
        outputReplay: { resultId: "result-one" }
      }
    });

    expect(workerPlan.slice(-2)).toEqual([
      { id: "load_worker_jobs", mutatesLedger: false, requiredSurface: "workers" },
      { id: "load_worker_output_replay", mutatesLedger: false, requiredSurface: "replay_evidence" }
    ]);

    const workerWritePlan = simulationMinimalClosedLoopPlan({
      scenario: {
        name: "Worker Write"
      },
      tick: {},
      workerWrite: {
        callback: {
          result: workerResultEnvelope()
        },
        claim: {},
        enqueue: {}
      }
    });

    expect(workerWritePlan.slice(-3)).toEqual([
      { id: "enqueue_worker_job", mutatesLedger: true, requiredSurface: "workers" },
      { id: "claim_worker_job", mutatesLedger: true, requiredSurface: "workers" },
      { id: "submit_worker_callback", mutatesLedger: true, requiredSurface: "workers" }
    ]);
  });

  it("loads minimal closed-loop readiness without mutating simulation ledgers", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(minimalCapabilities({
      spatial: "not_ready"
    })));
    vi.stubGlobal("fetch", fetchMock);

    const result = await loadSimulationMinimalClosedLoopReadiness({
      scenario: {
        name: "Sandbox"
      },
      spatialQuery: {
        regionId: "north"
      },
      tick: {}
    });

    expect(result.capabilities.kind).toBe("simulation_capabilities");
    expect(result.plan.map((step) => step.id)).toEqual([
      "load_capabilities",
      "create_scenario",
      "create_run",
      "advance_tick",
      "load_events",
      "load_metrics",
      "load_state",
      "load_spatial_region_membership"
    ]);
    expect(result.readiness.canRun).toBe(false);
    expect(result.readiness.blockers).toEqual(["simulation spatial is not_ready"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulations/capabilities",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("does not mutate ledgers when readiness blocks a requested derived surface", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(minimalCapabilities({
      rollups: "not_ready"
    })));
    vi.stubGlobal("fetch", fetchMock);

    await expect(runSimulationMinimalClosedLoop(
      createProjectScopedSimulationUrl("project-one"),
      {
        rollupQuery: {
          aggregation: "sum",
          bucketSizeTicks: 1,
          metricKey: "queue.depth"
        },
        scenario: {
          name: "Sandbox"
        },
        tick: {}
      }
    )).rejects.toBeInstanceOf(SimulationMinimalClosedLoopReadinessError);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulations/capabilities",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("does not mutate ledgers when the request shape is invalid", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(minimalCapabilities()));
    vi.stubGlobal("fetch", fetchMock);

    await expect(runSimulationMinimalClosedLoop(
      createProjectScopedSimulationUrl("project-one"),
      {
        scenario: {
          name: " "
        },
        tick: {}
      }
    )).rejects.toBeInstanceOf(SimulationMinimalClosedLoopReadinessError);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulations/capabilities",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("blocks optional derived reads when their capability surfaces are not ready", () => {
    const capabilities = minimalCapabilities({
      proposals: "not_configured",
      replayEvidence: "unknown",
      rollups: "unknown",
      spatial: "not_ready",
      workers: "not_ready"
    });

    const readiness = simulationMinimalClosedLoopReadiness(capabilities, {
      proposalEvidenceQuery: { eventType: "queue.changed" },
      rollupQuery: {
        aggregation: "sum",
        bucketSizeTicks: 1,
        metricKey: "queue.depth"
      },
      scenario: {
        name: "Sandbox"
      },
      spatialQuery: {
        regionId: "north"
      },
      tick: {},
      workerQuery: {
        outputReplay: { resultId: "result-one" },
        tickResults: {}
      }
    });

    expect(readiness.canRun).toBe(false);
    expect(readiness.blockers).toEqual([
      "simulation rollups is unknown",
      "simulation spatial is not_ready",
      "simulation proposal evidence is not_configured",
      "simulation workers is not_ready",
      "simulation replay evidence is unknown"
    ]);
  });

  it("preserves capability descriptor warnings for the caller", () => {
    const readiness = simulationMinimalClosedLoopReadiness({
      ...minimalCapabilities(),
      warnings: ["capability descriptor warning"]
    }, {
      scenario: {
        name: "Sandbox"
      },
      tick: {}
    });

    expect(readiness.canRun).toBe(true);
    expect(readiness.warnings).toEqual(["capability descriptor warning"]);
  });
});

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body
  } as Response;
}

function minimalCapabilities(overrides: {
  proposals?: SimulationReadinessStatus;
  replayEvidence?: SimulationReadinessStatus;
  rollups?: SimulationReadinessStatus;
  spatial?: SimulationReadinessStatus;
  workers?: SimulationReadinessStatus;
} = {}): SimulationCapabilitiesResponse {
  return {
    adapters: {
      metricStore: "memory",
      persistence: "memory",
      proposalBridge: "none",
      ruleEngine: "none",
      snapshotMaterializer: "none",
      spatial: "none"
    },
    capabilityId: "core.simulation",
    generatedAt: "2026-06-26T00:00:00.000Z",
    isolation: {
      externalWrites: "proposal_only",
      mode: "detached",
      snapshotPolicy: "none"
    },
    kind: "simulation_capabilities",
    limits: {
      defaultListLimit: 50,
      maxEventsPerRun: 1000,
      maxEventsPerTick: 100,
      maxListLimit: 1000,
      maxMetricsPerRun: 1000,
      maxMetricsPerTick: 100,
      maxObjectStatesPerRun: 1000,
      maxRunnerDiagnosticMessageLength: 1000,
      maxRunnerDiagnosticsPerTick: 20,
      maxRunsPerScenario: 20,
      maxStatePatchesPerTick: 100
    },
    ok: true,
    readiness: {
      migrations: readinessSignal("not_configured"),
      runtime: readinessSignal("ready"),
      schema: readinessSignal("not_configured"),
      store: readinessSignal("ready")
    },
    surfaces: {
      proposals: readinessSignal(overrides.proposals ?? "ready"),
      replayEvidence: readinessSignal(overrides.replayEvidence ?? "ready"),
      rollups: readinessSignal(overrides.rollups ?? "ready"),
      spatial: readinessSignal(overrides.spatial ?? "ready"),
      workers: readinessSignal(overrides.workers ?? "ready")
    },
    warnings: []
  };
}

function readinessSignal(status: SimulationReadinessStatus) {
  return {
    details: `${status} details`,
    mode: status === "ready" ? "ready_mode" : "none",
    status
  };
}

function workerJobRecord(patch: Partial<{
  status: string;
}> = {}) {
  return {
    attempt: 0,
    createdAt: "2026-06-26T00:00:00.000Z",
    jobId: "job-one",
    maxAttempts: 3,
    runId: "run-worker",
    status: patch.status ?? "queued",
    tickIndex: 1,
    updatedAt: "2026-06-26T00:00:00.000Z"
  };
}

function workerResultRecord(patch: Partial<{
  status: string;
}> = {}) {
  return {
    createdAt: "2026-06-26T00:00:00.000Z",
    decisionKind: "ready_to_commit",
    jobId: "job-one",
    outputHash: "hash-one",
    resultId: "result-one",
    runId: "run-worker",
    status: patch.status ?? "pending_commit",
    tickIndex: 1,
    workerVersion: "worker-test"
  };
}

function workerResultEnvelope(): SimulationWorkerResultEnvelope {
  return {
    diagnostics: [],
    events: [],
    jobId: "job-one",
    metrics: [],
    runId: "run-worker",
    statePatches: [],
    status: "completed",
    tickIndex: 1,
    workerVersion: "worker-test"
  };
}
