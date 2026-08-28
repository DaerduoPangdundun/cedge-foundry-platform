import { afterEach, describe, expect, it, vi } from "vitest";

import {
  advanceSimulationRunTick,
  advanceTownSimulationRun,
  bootstrapTownSimulationRun,
  fetchSimulationCapabilitiesSnapshot,
  fetchSimulationLedgerSnapshot,
  fetchTownResidentDetailSnapshot,
  fetchTownResidents,
  fetchTownStatusLedgerSnapshot,
  fetchTownWorldSnapshot,
  fetchSimulationWorkerEvidenceSnapshot,
  fetchTownDraftPreviewSnapshot,
  previewSimulationRunTick,
  requestTownBackgroundAdvance,
  simulationApiPath
} from "./simulationApiClient";
import type { SimulationSandboxConfig } from "./simulationSandboxConfig";

describe("simulationApiClient", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("builds scoped simulation API paths", () => {
    expect(simulationApiPath(config(), "/simulation-runs/run-one/state", { limit: "100" })).toBe(
      "/api/simulation-runs/run-one/state?projectId=project-one&resourceType=simulation-sandbox&limit=100"
    );
  });

  it("posts town bootstrap requests to the scoped API", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(townBootstrapResponse()));

    await bootstrapTownSimulationRun(config());

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulations/town-bootstrap?projectId=project-one&resourceType=simulation-sandbox",
      expect.objectContaining({
        body: "{}",
        credentials: "same-origin",
        headers: expect.objectContaining({
          "X-Requested-With": "XMLHttpRequest"
        }),
        method: "POST"
      })
    );
  });

  it("passes ontology-backed town bootstrap inputs when configured", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(townBootstrapResponse()));

    await bootstrapTownSimulationRun({
      ...config(),
      ontologyVersion: "ontology-town-v1",
      requireReady: true,
      savedObjectSetId: "saved-town-residents",
      snapshotId: "town-snapshot-one"
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulations/town-bootstrap?projectId=project-one&resourceType=simulation-sandbox",
      expect.objectContaining({
        body: JSON.stringify({
          ontologyVersion: "ontology-town-v1",
          requireReady: true,
          savedObjectSetId: "saved-town-residents",
          snapshotId: "town-snapshot-one"
        }),
        method: "POST"
      })
    );
  });

  it("previews ontology-backed town draft inputs without bootstrapping a run", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(townDraftPreviewResponse()));

    const snapshot = await fetchTownDraftPreviewSnapshot({
      ...config(),
      ontologyVersion: "ontology-town-v1",
      requireReady: true,
      savedObjectSetId: "saved-town-residents",
      snapshotId: "town-snapshot-one"
    });

    expect(snapshot.preview.draft.summary).toMatchObject({
      regionCount: 2,
      residentCount: 1,
      routeCount: 1
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulations/town-draft/preview?projectId=project-one&resourceType=simulation-sandbox",
      expect.objectContaining({
        body: JSON.stringify({
          ontologyVersion: "ontology-town-v1",
          savedObjectSetId: "saved-town-residents"
        }),
        credentials: "same-origin",
        headers: expect.objectContaining({
          "content-type": "application/json",
          "X-Requested-With": "XMLHttpRequest"
        }),
        method: "POST"
      })
    );
  });

  it("rejects mismatched town draft preview responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ kind: "simulation_town_bootstrap" }));

    await expect(fetchTownDraftPreviewSnapshot(config())).rejects.toThrow(
      "simulation API returned non-town-draft-preview response"
    );
  });

  it("rejects mismatched town bootstrap responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({
      generatedAt: "2026-06-29T00:00:00.000Z",
      kind: "simulation_town_bootstrap",
      ok: true,
      run: { run: { runId: "run-one" } },
      scenario: {}
    }));

    await expect(bootstrapTownSimulationRun(config())).rejects.toThrow(
      "simulation API returned non-town-bootstrap response"
    );
  });

  it("copies the platform CSRF cookie into mutation headers", async () => {
    vi.stubGlobal("document", {
      cookie: "other=value; platform_csrf=csrf%20token"
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(townBootstrapResponse()));

    await bootstrapTownSimulationRun(config());

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulations/town-bootstrap?projectId=project-one&resourceType=simulation-sandbox",
      expect.objectContaining({
        headers: expect.objectContaining({
          "X-Platform-CSRF-Token": "csrf token",
          "X-Requested-With": "XMLHttpRequest"
        })
      })
    );
  });

  it("includes API status and response errors in failed requests", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(errorResponse(401, {
      error: "authentication required",
      warning: "missing session"
    }));

    await expect(bootstrapTownSimulationRun(config())).rejects.toMatchObject({
      message: "simulation API request failed: /api/simulations/town-bootstrap?projectId=project-one&resourceType=simulation-sandbox (401: authentication required; missing session)",
      status: 401
    });
  });

  it("keeps town readiness issue codes in failed bootstrap requests", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(errorResponse(409, {
      error: "simulation town bootstrap draft is not ready: partial; issues=town_draft.default_source,town_draft.default_residents"
    }));

    await expect(bootstrapTownSimulationRun({ ...config(), requireReady: true })).rejects.toMatchObject({
      message: "simulation API request failed: /api/simulations/town-bootstrap?projectId=project-one&resourceType=simulation-sandbox (409: simulation town bootstrap draft is not ready: partial; issues=town_draft.default_source,town_draft.default_residents)",
      status: 409
    });
  });

  it("falls back to status-only messages when failed responses are not JSON", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      json: async () => {
        throw new Error("not json");
      },
      ok: false,
      status: 502
    } as unknown as Response);

    await expect(bootstrapTownSimulationRun(config())).rejects.toThrow(
      "simulation API request failed: /api/simulations/town-bootstrap?projectId=project-one&resourceType=simulation-sandbox (502)"
    );
  });

  it("loads proposal evidence with the run ledger snapshot", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ kind: "simulation_run", run: { runId: "run-one" } }))
      .mockResolvedValueOnce(jsonResponse({ kind: "simulation_state", states: [] }))
      .mockResolvedValueOnce(jsonResponse({ kind: "simulation_metrics", metrics: [] }))
      .mockResolvedValueOnce(jsonResponse({ events: [], kind: "simulation_events" }))
      .mockResolvedValueOnce(jsonResponse({ evidence: {}, kind: "simulation_proposal_evidence" }));

    await fetchSimulationLedgerSnapshot(config());

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/proposal-evidence?projectId=project-one&resourceType=simulation-sandbox&eventType=town.policy.recommendation&limit=20",
      expect.objectContaining({
        headers: expect.objectContaining({
          accept: "application/json"
        })
      })
    );
  });

  it("loads aggregated town status as a ledger snapshot", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(townSnapshotResponseWithWorld()));

    const snapshot = await fetchTownStatusLedgerSnapshot(config());

    expect(snapshot.run.run.runId).toBe("run-one");
    expect(snapshot.state.states).toHaveLength(2);
    expect(snapshot.metrics.metrics[0]?.metricKey).toBe("town.resource.water");
    expect(snapshot.events.events[0]?.eventType).toBe("town.bootstrap.ready");
    expect(snapshot.townResidents?.summary.residentCount).toBe(1);
    expect(snapshot.townResidents?.residents[0]?.residentId).toBe("resident-one");
    expect(snapshot.townSnapshot?.summary.ontologyCoverage).toBe(1);
    expect(snapshot.townSnapshot?.summary.workerQueue.mode).toBe("active");
    expect(snapshot.townStatus?.summary.residentCount).toBe(1);
    expect(snapshot.townWorld?.summary.districtCount).toBe(1);
    expect(snapshot.townWorld?.districts[0]?.districtId).toBe("north-homes");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/town-snapshot?projectId=project-one&resourceType=simulation-sandbox&eventLimit=50&metricLimit=200&recommendationLimit=20&residentLimit=200&stateLimit=200",
      expect.objectContaining({
        headers: expect.objectContaining({
          accept: "application/json"
        })
      })
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to standalone town-world when snapshot responses do not inline it", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(townSnapshotResponse()))
      .mockResolvedValueOnce(jsonResponse(townWorldResponse()));

    const snapshot = await fetchTownStatusLedgerSnapshot(config());

    expect(snapshot.townWorld?.summary.districtCount).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/town-world?projectId=project-one&resourceType=simulation-sandbox&eventLimit=50&metricLimit=200&recommendationLimit=20&residentLimit=200&stateLimit=200",
      expect.objectContaining({
        headers: expect.objectContaining({
          accept: "application/json"
        })
      })
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back to separate town status and residents reads when aggregated snapshot is unavailable", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(errorResponse(404, { error: "missing" }))
      .mockResolvedValueOnce(errorResponse(404, { error: "missing" }))
      .mockResolvedValueOnce(jsonResponse(townStatusResponse()))
      .mockResolvedValueOnce(jsonResponse(townResidentsResponse()));

    const snapshot = await fetchTownStatusLedgerSnapshot(config());

    expect(snapshot.townResidents?.summary.residentCount).toBe(1);
    expect(snapshot.townWorld).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/town-status?projectId=project-one&resourceType=simulation-sandbox&eventLimit=50&metricLimit=200&recommendationLimit=20&stateLimit=200",
      expect.objectContaining({
        headers: expect.objectContaining({
          accept: "application/json"
        })
      })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/town-residents?projectId=project-one&resourceType=simulation-sandbox&limit=200",
      expect.objectContaining({
        headers: expect.objectContaining({
          accept: "application/json"
        })
      })
    );
  });

  it("rejects mismatched town snapshot responses", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ kind: "simulation_town_status" }))
      .mockResolvedValueOnce(jsonResponse(townWorldResponse()));

    await expect(fetchTownStatusLedgerSnapshot(config())).rejects.toThrow(
      "simulation API returned non-town-snapshot response"
    );
  });

  it("loads backend town residents as a standalone read model", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(townResidentsResponse()));

    const residents = await fetchTownResidents(config());

    expect(residents.summary.residentCount).toBe(1);
    expect(residents.residents[0]?.residentId).toBe("resident-one");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/town-residents?projectId=project-one&resourceType=simulation-sandbox&limit=200",
      expect.objectContaining({
        headers: expect.objectContaining({
          accept: "application/json"
        })
      })
    );
  });

  it("loads backend town resident detail as a standalone read model", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(townResidentDetailResponse()));

    const snapshot = await fetchTownResidentDetailSnapshot(config(), "resident-one");

    expect(snapshot.detail.resident.residentId).toBe("resident-one");
    expect(snapshot.detail.summary.householdLinked).toBe(true);
    expect(snapshot.detail.household?.objectId).toBe("household-one");
    expect(snapshot.detail.recentEvents[0]?.eventType).toBe("town.resident.behavior.intent");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/town-residents/resident-one?projectId=project-one&resourceType=simulation-sandbox&eventLimit=20&metricLimit=200&recommendationLimit=20&residentLimit=200&stateLimit=200",
      expect.objectContaining({
        headers: expect.objectContaining({
          accept: "application/json"
        })
      })
    );
  });

  it("rejects mismatched town resident detail responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ kind: "simulation_town_residents" }));

    await expect(fetchTownResidentDetailSnapshot(config(), "resident-one")).rejects.toThrow(
      "simulation API returned non-town-resident-detail response"
    );
  });

  it("loads backend town world projection for the sandbox runtime", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(townWorldResponse()));

    const snapshot = await fetchTownWorldSnapshot(config());

    expect(snapshot.world.summary.districtCount).toBe(1);
    expect(snapshot.world.summary.residentCount).toBe(1);
    expect(snapshot.world.readiness.status).toBe("watch");
    expect(snapshot.world.districts[0]?.districtId).toBe("north-homes");
    expect(snapshot.world.facilities[0]?.facilityId).toBe("clinic");
    expect(snapshot.world.residents[0]?.residentId).toBe("resident-one");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/town-world?projectId=project-one&resourceType=simulation-sandbox&eventLimit=50&metricLimit=200&recommendationLimit=20&residentLimit=200&stateLimit=200",
      expect.objectContaining({
        headers: expect.objectContaining({
          accept: "application/json"
        })
      })
    );
  });

  it("rejects mismatched town world responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ kind: "simulation_town_status" }));

    await expect(fetchTownWorldSnapshot(config())).rejects.toThrow(
      "simulation API returned non-town-world response"
    );
  });

  it("rejects mismatched town residents responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ kind: "simulation_town_status" }));

    await expect(fetchTownResidents(config())).rejects.toThrow(
      "simulation API returned non-town-residents response"
    );
  });

  it("loads backend simulation capabilities for the sandbox runtime", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(capabilitiesResponse()));

    const snapshot = await fetchSimulationCapabilitiesSnapshot(config());

    expect(snapshot.capabilities.adapters.snapshotMaterializer).toBe("object_set");
    expect(snapshot.capabilities.adapters.ruleEngine).toBe("inline");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulations/capabilities?projectId=project-one&resourceType=simulation-sandbox",
      expect.objectContaining({
        headers: expect.objectContaining({
          accept: "application/json"
        })
      })
    );
  });

  it("rejects mismatched capabilities responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ kind: "simulation_run" }));

    await expect(fetchSimulationCapabilitiesSnapshot(config())).rejects.toThrow(
      "simulation API returned non-capabilities response"
    );
  });

  it("rejects mismatched ledger read responses while loading snapshots", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ kind: "simulation_run", run: { runId: "run-one" } }))
      .mockResolvedValueOnce(jsonResponse({ kind: "simulation_metrics", metrics: [] }))
      .mockResolvedValueOnce(jsonResponse({ kind: "simulation_metrics", metrics: [] }))
      .mockResolvedValueOnce(jsonResponse({ events: [], kind: "simulation_events" }))
      .mockResolvedValueOnce(jsonResponse({ evidence: {}, kind: "simulation_proposal_evidence" }));

    await expect(fetchSimulationLedgerSnapshot(config())).rejects.toThrow(
      "simulation API returned non-state ledger response"
    );
  });

  it("rejects mismatched run responses while loading snapshots", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ kind: "simulation_runs", runs: [] }))
      .mockResolvedValueOnce(jsonResponse({ kind: "simulation_state", states: [] }))
      .mockResolvedValueOnce(jsonResponse({ kind: "simulation_metrics", metrics: [] }))
      .mockResolvedValueOnce(jsonResponse({ events: [], kind: "simulation_events" }))
      .mockResolvedValueOnce(jsonResponse({ evidence: {}, kind: "simulation_proposal_evidence" }));

    await expect(fetchSimulationLedgerSnapshot(config())).rejects.toThrow(
      "simulation API returned non-run response"
    );
  });

  it("loads worker evidence without mutating the ledger snapshot", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({
        jobs: [{
          attempt: 1,
          createdAt: "2026-06-29T00:00:00.000Z",
          jobId: "job-one",
          maxAttempts: 3,
          runId: "run-one",
          status: "succeeded",
          tickIndex: 2,
          updatedAt: "2026-06-29T00:00:01.000Z"
        }],
        kind: "simulation_worker_jobs",
        limit: 5,
        runId: "run-one"
      }))
      .mockResolvedValueOnce(jsonResponse({
        kind: "simulation_worker_results",
        limit: 4,
        results: [{
          createdAt: "2026-06-29T00:00:01.000Z",
          decisionKind: "ready_to_commit",
          jobId: "job-one",
          outputHash: "sha256:output",
          resultId: "result-one",
          runId: "run-one",
          status: "committed",
          tickIndex: 2,
          workerVersion: "worker-test"
        }],
        runId: "run-one",
        tickIndex: 2
      }));

    const evidence = await fetchSimulationWorkerEvidenceSnapshot(config(), undefined, {
      jobsLimit: 5,
      tickIndex: 2,
      tickResultsLimit: 4
    });

    expect(evidence.jobs.jobs[0]?.jobId).toBe("job-one");
    expect(evidence.tickResults?.results[0]?.resultId).toBe("result-one");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/worker-jobs?projectId=project-one&resourceType=simulation-sandbox&limit=5",
      expect.objectContaining({
        headers: expect.objectContaining({
          accept: "application/json"
        })
      })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/ticks/2/worker-results?projectId=project-one&resourceType=simulation-sandbox&limit=4",
      expect.objectContaining({
        headers: expect.objectContaining({
          accept: "application/json"
        })
      })
    );
  });

  it("rejects mismatched worker evidence responses", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ kind: "simulation_events", events: [] }));

    await expect(fetchSimulationWorkerEvidenceSnapshot(config())).rejects.toThrow(
      "simulation API returned non-worker-jobs response"
    );
  });

  it("posts empty tick advances through the run endpoint", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({
      generatedAt: "2026-06-27T00:00:00.000Z",
      authority: "backend_ledger",
      committed: true,
      kind: "simulation_tick",
      ok: true,
      run: { runId: "run-one" },
      tick: { tickIndex: 2 }
    }));

    await advanceSimulationRunTick(config());

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/ticks?projectId=project-one&resourceType=simulation-sandbox",
      expect.objectContaining({
        body: "{}",
        credentials: "same-origin",
        headers: expect.objectContaining({
          "X-Requested-With": "XMLHttpRequest"
        }),
        method: "POST"
      })
    );
  });

  it("rejects non-committed responses from the tick advance endpoint", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({
      generatedAt: "2026-06-27T00:00:00.000Z",
      authority: "backend_preview",
      committed: false,
      kind: "simulation_tick_preview",
      ok: true,
      run: { runId: "run-one" },
      tick: { tickIndex: 2 }
    }));

    await expect(advanceSimulationRunTick(config())).rejects.toThrow(
      "simulation API returned non-committed tick response"
    );
  });

  it("posts policy intents through tick advances", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({
      generatedAt: "2026-06-27T00:00:00.000Z",
      authority: "backend_ledger",
      committed: true,
      kind: "simulation_tick",
      ok: true,
      run: { runId: "run-one" },
      tick: { tickIndex: 3 }
    }));

    await advanceSimulationRunTick(config(), undefined, {
      intents: [{
        actionTypeId: "town.policy.adjust_services",
        parameters: {
          outputMultiplier: 1.5
        },
        targetObjectIds: ["utility-ring"]
      }]
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/ticks?projectId=project-one&resourceType=simulation-sandbox",
      expect.objectContaining({
        body: JSON.stringify({
          intents: [{
            actionTypeId: "town.policy.adjust_services",
            parameters: {
              outputMultiplier: 1.5
            },
            targetObjectIds: ["utility-ring"]
          }]
        }),
        method: "POST"
      })
    );
  });

  it("posts town advances through the backend town advance endpoint", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(townAdvanceResponse()));

    const advance = await advanceTownSimulationRun(config(), undefined, {
      intents: [{
        actionTypeId: "town.policy.resident_relief",
        targetObjectIds: ["resident-one"]
      }]
    });

    expect(advance.tick.authority).toBe("backend_ledger");
    expect(advance.townSnapshot.readiness.status).toBe("watch");
    expect(advance.townSnapshot.summary.residentCount).toBe(1);
    expect(advance.townStatus.summary.residentCount).toBe(1);
    expect(advance.townResidents.summary.residentCount).toBe(1);
    expect(advance.townWorld.summary.districtCount).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/town-advance?projectId=project-one&resourceType=simulation-sandbox",
      expect.objectContaining({
        body: JSON.stringify({
          intents: [{
            actionTypeId: "town.policy.resident_relief",
            targetObjectIds: ["resident-one"]
          }]
        }),
        credentials: "same-origin",
        headers: expect.objectContaining({
          "X-Requested-With": "XMLHttpRequest"
        }),
        method: "POST"
      })
    );
  });

  it("queues town background advances through the worker enqueue wrapper", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(townBackgroundAdvanceResponse()));

    const queued = await requestTownBackgroundAdvance(config(), undefined, {
      maxAttempts: 4,
      tickIndex: 3
    });

    expect(queued.job.job.status).toBe("queued");
    expect(queued.townSnapshot.readiness.status).toBe("watch");
    expect(queued.townSnapshot.summary.workerQueue.mode).toBe("active");
    expect(queued.townStatus.summary.residentCount).toBe(1);
    expect(queued.townResidents.summary.residentCount).toBe(1);
    expect(queued.townWorld.summary.facilityCount).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/town-background-advance?projectId=project-one&resourceType=simulation-sandbox",
      expect.objectContaining({
        body: JSON.stringify({
          maxAttempts: 4,
          tickIndex: 3
        }),
        credentials: "same-origin",
        headers: expect.objectContaining({
          "X-Requested-With": "XMLHttpRequest"
        }),
        method: "POST"
      })
    );
  });

  it("rejects mismatched town background advance responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ kind: "simulation_worker_job_enqueue" }));

    await expect(requestTownBackgroundAdvance(config())).rejects.toThrow(
      "simulation API returned non-town-background-advance response"
    );
  });

  it("rejects mismatched town advance responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ kind: "simulation_tick" }));

    await expect(advanceTownSimulationRun(config())).rejects.toThrow(
      "simulation API returned non-town-advance response"
    );
  });

  it("posts preview tick requests through the backend preview endpoint", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({
      generatedAt: "2026-06-27T00:00:00.000Z",
      authority: "backend_preview",
      committed: false,
      kind: "simulation_tick_preview",
      ok: true,
      run: { runId: "run-one" },
      tick: { tickIndex: 3 }
    }));

    const preview = await previewSimulationRunTick(config(), undefined, {
      intents: [{
        actionTypeId: "town.policy.adjust_services",
        targetObjectIds: ["utility-ring"]
      }]
    });

    expect(preview.authority).toBe("backend_preview");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/simulation-runs/run-one/ticks/preview?projectId=project-one&resourceType=simulation-sandbox",
      expect.objectContaining({
        body: JSON.stringify({
          intents: [{
            actionTypeId: "town.policy.adjust_services",
            targetObjectIds: ["utility-ring"]
          }]
        }),
        method: "POST"
      })
    );
  });

  it("rejects committed responses from the preview endpoint", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({
      generatedAt: "2026-06-27T00:00:00.000Z",
      authority: "backend_ledger",
      committed: true,
      kind: "simulation_tick",
      ok: true,
      run: { runId: "run-one" },
      tick: { tickIndex: 3 }
    }));

    await expect(previewSimulationRunTick(config())).rejects.toThrow(
      "simulation API returned non-preview tick response"
    );
  });
});

function config(): SimulationSandboxConfig {
  return {
    apiBasePath: "/api",
    pollIntervalMs: 1500,
    projectId: "project-one",
    resourceId: undefined,
    resourceType: "simulation-sandbox",
    runId: "run-one"
  };
}

function jsonResponse(body: unknown): Response {
  return {
    json: async () => body,
    ok: true
  } as Response;
}

function errorResponse(status: number, body: unknown): Response {
  return {
    json: async () => body,
    ok: false,
    status
  } as Response;
}

function townBootstrapResponse() {
  return {
    generatedAt: "2026-06-29T00:00:00.000Z",
    kind: "simulation_town_bootstrap",
    ok: true,
    run: {
      generatedAt: "2026-06-29T00:00:00.000Z",
      kind: "simulation_run",
      ok: true,
      run: { runId: "run-one" }
    },
    scenario: {
      generatedAt: "2026-06-29T00:00:00.000Z",
      kind: "simulation_scenario",
      ok: true,
      scenario: { scenarioId: "scenario-one" }
    },
    tick: {
      authority: "backend_ledger",
      committed: true,
      generatedAt: "2026-06-29T00:00:00.000Z",
      kind: "simulation_tick",
      ok: true,
      run: { runId: "run-one" },
      tick: { tickIndex: 0 }
    },
    townSnapshot: townSnapshotResponseWithWorld(),
    townResidents: townResidentsResponse(),
    townStatus: townStatusResponse(),
    townWorld: townWorldResponse()
  };
}

function townStatusResponse() {
  return {
    ok: true,
    kind: "simulation_town_status",
    generatedAt: "2026-06-29T00:00:00.000Z",
    run: {
      ok: true,
      kind: "simulation_run",
      generatedAt: "2026-06-29T00:00:00.000Z",
      run: {
        currentTick: 1,
        ledger: {
          authority: "backend_ledger",
          committedTicks: 1
        },
        parameters: {},
        runId: "run-one",
        scenarioId: "scenario-one"
      }
    },
    state: {
      ok: true,
      kind: "simulation_state",
      generatedAt: "2026-06-29T00:00:00.000Z",
      runId: "run-one",
      states: [{
        derivedMetrics: {},
        objectId: "resident-one",
        objectTypeId: "town_resident",
        runId: "run-one",
        state: {
          identityReadiness: "unlinked",
          serviceNeed: 0.74,
          stress: 0.68
        },
        tickIndex: 1,
        updatedAt: "2026-06-29T00:00:00.000Z"
      }, {
        derivedMetrics: {},
        objectId: "north-homes",
        objectTypeId: "town_district",
        runId: "run-one",
        state: { name: "North Homes" },
        tickIndex: 1,
        updatedAt: "2026-06-29T00:00:00.000Z"
      }]
    },
    metrics: {
      ok: true,
      kind: "simulation_metrics",
      generatedAt: "2026-06-29T00:00:00.000Z",
      runId: "run-one",
      metrics: [{
        createdAt: "2026-06-29T00:00:00.000Z",
        dimensions: {
          capacity: 260,
          resourceKind: "water"
        },
        metricId: "metric-water",
        metricKey: "town.resource.water",
        metricValue: 204,
        runId: "run-one",
        scopeType: "run",
        simTime: "2026-06-29T00:00:00.000Z",
        tickId: "tick-one",
        tickIndex: 1,
        unit: "m3/h"
      }]
    },
    events: {
      ok: true,
      kind: "simulation_events",
      generatedAt: "2026-06-29T00:00:00.000Z",
      runId: "run-one",
      events: [{
        createdAt: "2026-06-29T00:00:00.000Z",
        eventId: "event-ready",
        eventIndex: 0,
        eventType: "town.bootstrap.ready",
        payload: {},
        runId: "run-one",
        tickId: "tick-one",
        tickIndex: 1
      }]
    },
    proposalEvidence: {
      evidence: {
        eventIds: [],
        generatedAt: "2026-06-29T00:00:00.000Z",
        metricIds: [],
        objectStateRefs: [],
        proposalActions: [],
        runId: "run-one",
        scenarioId: "scenario-one"
      },
      kind: "simulation_proposal_evidence",
      limit: 20,
      runId: "run-one"
    },
    summary: {
      currentTick: 1,
      districtCount: 1,
      eventCount: 1,
      facilityCount: 0,
      metricCount: 1,
      policyEffectCount: 0,
      recommendationCount: 0,
      residentCount: 1,
      resourceMetrics: [{
        capacity: 260,
        metricKey: "town.resource.water",
        metricValue: 204,
        resourceKind: "water",
        tickIndex: 1,
        unit: "m3/h"
      }],
      residentRisk: {
        averageServiceNeed: 0.74,
        averageStress: 0.68,
        identityUnlinkedCount: 1,
        serviceNeedWatchCount: 1,
        stressWatchCount: 1
      },
      runId: "run-one",
      stateCount: 2,
      workerQueue: {
        activeJobCount: 1,
        latestJobId: "job-one",
        latestJobStatus: "queued",
        mode: "active",
        nextTickIndex: 2
      }
    }
  };
}

function townResidentsResponse() {
  return {
    ok: true,
    kind: "simulation_town_residents",
    generatedAt: "2026-06-29T00:00:00.000Z",
    run: {
      ok: true,
      kind: "simulation_run",
      generatedAt: "2026-06-29T00:00:00.000Z",
      run: {
        currentTick: 1,
        parameters: {},
        runId: "run-one",
        scenarioId: "scenario-one"
      }
    },
    residents: [{
      behaviorIntent: "seek_care",
      householdId: "household-one",
      identityReadiness: "unlinked",
      ontologyTypeId: "ontology:town.elder",
      residentId: "resident-one",
      routinePhase: "service",
      serviceNeed: 0.74,
      status: "risk",
      stress: 0.68,
      traits: {
        behaviorSeed: 101,
        tags: ["elder"]
      },
      updatedTickIndex: 1
    }],
    summary: {
      averageServiceNeed: 0.74,
      averageStress: 0.68,
      currentTick: 1,
      householdLinkedCount: 1,
      linkedOntologyCount: 1,
      residentCount: 1,
      riskCount: 1,
      runId: "run-one",
      traitReadyCount: 1,
      watchCount: 0
    }
  };
}

function townSnapshotResponse() {
  const townStatus = townStatusResponse();
  return {
    ok: true,
    kind: "simulation_town_snapshot",
    generatedAt: "2026-06-29T00:00:00.000Z",
    readiness: {
      status: "watch",
      issues: [{
        code: "town_snapshot.residents_at_risk",
        severity: "warning",
        message: "1 resident(s) are in risk state."
      }],
      nextActions: ["Review resident risk records before committing another policy tick."]
    },
    run: townStatus.run,
    summary: {
      averageServiceNeed: 0.74,
      averageStress: 0.68,
      currentTick: 1,
      eventCount: 1,
      householdCoverage: 1,
      metricCount: 1,
      ontologyCoverage: 1,
      residentCount: 1,
      riskCount: 1,
      runId: "run-one",
      stateCount: 2,
      traitCoverage: 1,
      watchCount: 0,
      workerQueue: townStatus.summary.workerQueue
    },
    townResidents: townResidentsResponse(),
    townStatus
  };
}

function townSnapshotResponseWithWorld() {
  return {
    ...townSnapshotResponse(),
    townWorld: townWorldResponse()
  };
}

function townResidentDetailResponse() {
  return {
    ok: true,
    kind: "simulation_town_resident_detail",
    generatedAt: "2026-06-29T00:00:00.000Z",
    run: townStatusResponse().run,
    readiness: townSnapshotResponse().readiness,
    resident: townResidentsResponse().residents[0],
    summary: {
      cohortLinked: false,
      currentTick: 1,
      eventCount: 1,
      householdLinked: true,
      ontologyLinked: true,
      policyEffectCount: 0,
      residentId: "resident-one",
      runId: "run-one",
      status: "risk"
    },
    household: {
      objectId: "household-one",
      objectTypeId: "town_resident_household",
      state: { residentIds: ["resident-one"] },
      updatedTickIndex: 1
    },
    policyEffects: [],
    recentEvents: [{
      eventId: "event-resident-one",
      eventType: "town.resident.behavior.intent",
      subjectObjectId: "resident-one",
      subjectObjectTypeId: "town_resident",
      tickIndex: 1,
      title: "Resident intent"
    }]
  };
}

function townWorldResponse() {
  const townStatus = townStatusResponse();
  const townResidents = townResidentsResponse();
  return {
    ok: true,
    kind: "simulation_town_world",
    generatedAt: "2026-06-29T00:00:00.000Z",
    run: townStatus.run,
    readiness: townSnapshotResponse().readiness,
    summary: {
      currentTick: 1,
      districtCount: 1,
      facilityCount: 1,
      policyEffectCount: 0,
      recommendationCount: 0,
      residentCount: 1,
      resourceCount: 1,
      riskCount: 1,
      runId: "run-one",
      stateCount: 3,
      watchCount: 0
    },
    districts: [{
      districtId: "north-homes",
      label: "North Homes",
      position: { x: 10, y: 20 },
      size: { height: 50, width: 70 },
      state: { name: "North Homes" },
      updatedTickIndex: 1
    }],
    facilities: [{
      facilityId: "clinic",
      kind: "clinic",
      label: "Clinic",
      load: 0.46,
      position: { x: 30, y: 40 },
      state: { name: "Clinic" },
      updatedTickIndex: 1
    }],
    policyEffects: [],
    recommendations: [],
    residents: townResidents.residents,
    resources: townStatus.summary.resourceMetrics
  };
}

function townAdvanceResponse() {
  return {
    ok: true,
    kind: "simulation_town_advance",
    generatedAt: "2026-06-29T00:00:01.000Z",
    tick: {
      authority: "backend_ledger",
      committed: true,
      generatedAt: "2026-06-29T00:00:01.000Z",
      kind: "simulation_tick",
      ok: true,
      run: {
        currentTick: 2,
        runId: "run-one"
      },
      tick: {
        tickIndex: 2
      }
    },
    townSnapshot: townSnapshotResponse(),
    townResidents: townResidentsResponse(),
    townStatus: townStatusResponse(),
    townWorld: townWorldResponse()
  };
}

function townBackgroundAdvanceResponse() {
  return {
    ok: true,
    kind: "simulation_town_background_advance",
    generatedAt: "2026-06-29T00:00:02.000Z",
    job: {
      created: true,
      kind: "simulation_worker_job_enqueue",
      job: {
        attempt: 0,
        createdAt: "2026-06-29T00:00:02.000Z",
        jobId: "job-one",
        maxAttempts: 4,
        runId: "run-one",
        scenarioId: "scenario-one",
        status: "queued",
        tickIndex: 3,
        updatedAt: "2026-06-29T00:00:02.000Z"
      }
    },
    townSnapshot: townSnapshotResponse(),
    townResidents: townResidentsResponse(),
    townStatus: townStatusResponse(),
    townWorld: townWorldResponse()
  };
}

function capabilitiesResponse() {
  return {
    adapters: {
      metricStore: "memory",
      persistence: "memory",
      proposalBridge: "none",
      ruleEngine: "inline",
      snapshotMaterializer: "object_set",
      spatial: "semantic"
    },
    capabilityId: "core.simulation",
    generatedAt: "2026-06-29T00:00:00.000Z",
    isolation: {
      externalWrites: "proposal_only",
      mode: "detached",
      snapshotPolicy: "none"
    },
    kind: "simulation_capabilities",
    limits: {
      maxEventsPerTick: 10,
      maxIntentsPerTick: 5,
      maxMetricsPerTick: 10,
      maxStatePatchesPerTick: 20,
      maxTicksPerRun: 100
    },
    ok: true,
    readiness: {
      migrations: { status: "not_configured", mode: "none", details: "test" },
      runtime: { status: "ready", mode: "detached", details: "test" },
      schema: { status: "not_configured", mode: "none", details: "test" },
      store: { status: "ready", mode: "memory", details: "test" }
    },
    surfaces: {
      proposals: { status: "ready", mode: "read_only_evidence_bundle", details: "test" },
      replayEvidence: { status: "ready", mode: "read_only_source_chain", details: "test" },
      rollups: { status: "ready", mode: "read_only_raw_metric_query", details: "test" },
      spatial: { status: "ready", mode: "semantic_state_query", details: "test" },
      workers: { status: "ready", mode: "minimal_closed_loop", details: "test" }
    },
    warnings: []
  };
}

function townDraftPreviewResponse() {
  return {
    ok: true,
    kind: "simulation_town_draft_preview",
    generatedAt: "2026-06-29T00:00:00.000Z",
    draft: {
      kind: "town_ontology_simulation_draft",
      lineage: {
        source: "saved_object_set",
        residentSource: "saved_object_set",
        resourceNetworkSource: "saved_object_set",
        sourceSavedObjectSetId: "saved-town-residents"
      },
      summary: {
        demandCount: 1,
        regionCount: 2,
        residentCount: 1,
        routeCount: 1,
        sourceObjectCount: 4
      },
      mapping: {
        demandCandidateCount: 0,
        demandDroppedCount: 0,
        demandMappedCount: 0,
        regionCandidateCount: 2,
        regionDroppedCount: 0,
        regionMappedCount: 2,
        residentCandidateCount: 1,
        residentDroppedCount: 0,
        residentMappedCount: 1,
        routeCandidateCount: 1,
        routeDroppedCount: 0,
        routeMappedCount: 1,
        sourceObjectCount: 4
      },
      readiness: {
        status: "ready",
        canBootstrap: true,
        issues: []
      },
      residents: [{
        currentRegionId: "harbor",
        id: "resident-preview",
        kind: "worker",
        label: "Preview Worker"
      }],
      resourceNetwork: {
        regions: [{
          activityCount: 0,
          demandCount: 0,
          id: "harbor",
          label: "Harbor District",
          resourceIds: ["food", "water"]
        }, {
          activityCount: 0,
          demandCount: 1,
          id: "hills",
          label: "Hill District",
          resourceIds: []
        }],
        routes: [{
          capacity: 5,
          fromRegionId: "harbor",
          id: "harbor-hills-food",
          resourceId: "food",
          toRegionId: "hills"
        }]
      }
    }
  };
}
