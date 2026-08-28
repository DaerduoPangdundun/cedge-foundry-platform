import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createPlatformSimulationService, SimulationServiceError } from "./platform_simulation.js";
import { createMemorySimulationStore, type SimulationStore } from "./simulation_store.js";

describe("platform simulation service", () => {
  it("runs a detached scenario ledger without object or action dependencies", async () => {
    const simulation = createPlatformSimulationService();
    const capabilities = simulation.capabilities();

    assert.equal(capabilities.capabilityId, "core.simulation");
    assert.equal(capabilities.adapters.persistence, "memory");
    assert.equal(capabilities.adapters.snapshotMaterializer, "none");
    assert.equal(capabilities.adapters.ruleEngine, "none");
    assert.equal(capabilities.adapters.proposalBridge, "none");
    assert.equal(capabilities.readiness.runtime.status, "ready");
    assert.equal(capabilities.readiness.store.status, "ready");
    assert.equal(capabilities.readiness.store.mode, "memory");
    assert.equal(capabilities.readiness.schema.status, "not_configured");
    assert.equal(capabilities.readiness.migrations.status, "not_configured");
    assert.equal(capabilities.surfaces.workers.status, "ready");
    assert.equal(capabilities.surfaces.workers.mode, "minimal_closed_loop");
    assert.equal(capabilities.surfaces.replayEvidence.status, "ready");
    assert.equal(capabilities.surfaces.replayEvidence.mode, "read_only_source_chain");
    assert.equal(capabilities.surfaces.rollups.status, "ready");
    assert.equal(capabilities.surfaces.rollups.mode, "read_only_raw_metric_query");
    assert.equal(capabilities.surfaces.spatial.status, "ready");
    assert.equal(capabilities.surfaces.spatial.mode, "semantic_state_query");
    assert.equal(capabilities.surfaces.proposals.status, "ready");
    assert.equal(capabilities.surfaces.proposals.mode, "read_only_evidence_bundle");
    assert.match(
      capabilities.surfaces.proposals.details,
      /governed proposal drafting, dry-run, execution, and real-world writes remain unattached/
    );
    assert.equal(capabilities.isolation.externalWrites, "proposal_only");

    const scope = {
      projectId: "project-sim",
      organizationId: "org-one",
      spaceId: "space-one"
    };
    const scenarioResponse = await simulation.createScenario({
      scenarioId: "scenario-throughput",
      name: "Pipeline throughput sandbox",
      profile: "throughput",
      parameters: {
        inputRatePerSecond: 1000
      },
      allowedActionTypeIds: ["pipeline.scale-worker"],
      createdBy: "user-one"
    }, scope);

    assert.equal(scenarioResponse.scenario.isolation.mode, "detached");
    assert.equal(scenarioResponse.scenario.projectId, "project-sim");

    const hiddenFromOtherProject = await simulation.listScenarios(20, {
      projectId: "other-project",
      organizationId: "org-one",
      spaceId: "space-one"
    });
    assert.equal(hiddenFromOtherProject.scenarios.length, 0);

    const runResponse = await simulation.createRun("scenario-throughput", {
      runId: "run-one",
      clockMode: "manual",
      snapshot: {
        objectCount: 3,
        linkCount: 2,
        frozenAt: "2026-06-25T00:00:00.000Z"
      }
    }, scope);
    assert.equal(runResponse.run.currentTick, 0);
    assert.deepEqual(runResponse.run.ledger, {
      authority: "backend_ledger",
      committedTicks: 0,
      updatedAt: runResponse.run.createdAt
    });

    const tickResponse = await simulation.advanceRunTick("run-one", {
      simTime: "2026-06-25T00:00:01.000Z",
      events: [{
        eventType: "pipeline.queue.backlog_changed",
        subjectObjectTypeId: "pipeline_node",
        subjectObjectId: "embedding-node",
        payload: {
          backlogRows: 25000
        }
      }],
      metrics: [{
        metricKey: "queue.backlog_rows",
        metricValue: 25000,
        scopeType: "node",
        scopeId: "embedding-node",
        unit: "rows"
      }],
      statePatches: [{
        objectTypeId: "pipeline_node",
        objectId: "embedding-node",
        state: {
          queueDepth: 25000
        },
        derivedMetrics: {
          utilization: 0.98
        }
      }]
    }, scope);

    assert.equal(tickResponse.run.currentTick, 1);
    assert.equal(tickResponse.run.ledger?.authority, "backend_ledger");
    assert.equal(tickResponse.run.ledger?.committedTicks, 1);
    assert.equal(tickResponse.run.ledger?.lastCommittedTick, 1);
    assert.equal(tickResponse.events[0]?.eventType, "pipeline.queue.backlog_changed");
    assert.equal(tickResponse.metrics[0]?.metricKey, "queue.backlog_rows");
    assert.equal(tickResponse.states[0]?.objectId, "embedding-node");

    const events = await simulation.listEvents("run-one", { eventType: "pipeline.queue.backlog_changed" }, scope);
    const metrics = await simulation.listMetrics("run-one", { metricKey: "queue.backlog_rows" }, scope);
    const state = await simulation.listState("run-one", { objectTypeId: "pipeline_node" }, scope);

    assert.equal(events.items.length, 1);
    assert.equal(metrics.items[0]?.metricValue, 25000);
    assert.equal(state.items[0]?.derivedMetrics.utilization, 0.98);
  });

  it("pushes scenario and run list limits into the simulation store", async () => {
    const store = createMemorySimulationStore();
    const calls: Array<{ method: "scenarios" | "runs"; limit?: number }> = [];
    const originalListScenarios = store.listScenarios.bind(store);
    const originalListRuns = store.listRuns.bind(store);
    store.listScenarios = async (scope, limit) => {
      calls.push({ method: "scenarios", limit });
      return originalListScenarios(scope, limit);
    };
    store.listRuns = async (scenarioId, scope, limit) => {
      calls.push({ method: "runs", limit });
      return originalListRuns(scenarioId, scope, limit);
    };
    const simulation = createPlatformSimulationService({ store: store as SimulationStore });
    const scope = { projectId: "project-sim" };

    await simulation.createScenario({ scenarioId: "scenario-limit", name: "Limit" }, scope);
    await simulation.createRun("scenario-limit", { runId: "run-limit" }, scope);

    await simulation.listScenarios(7, scope);
    await simulation.listRuns("scenario-limit", 9, scope);

    assert.deepEqual(calls, [
      { method: "scenarios", limit: 7 },
      { method: "runs", limit: 9 }
    ]);
  });

  it("hardens raw metric queries before reaching the store", async () => {
    const simulation = createPlatformSimulationService();
    const scope = { projectId: "project-sim" };

    await simulation.createScenario({
      scenarioId: "scenario-raw-metrics",
      name: "Raw metrics"
    }, scope);
    await simulation.createRun("scenario-raw-metrics", {
      runId: "run-raw-metrics"
    }, scope);
    await simulation.advanceRunTick("run-raw-metrics", {
      metrics: [{
        metricKey: "city.population",
        metricValue: 10,
        scopeType: "district",
        scopeId: "north"
      }]
    }, scope);

    const metrics = await simulation.listMetrics("run-raw-metrics", {
      metricKey: "  city.population  ",
      scopeId: " north ",
      scopeType: " district "
    }, scope);
    assert.equal(metrics.items.length, 1);

    await assert.rejects(
      simulation.listMetrics("run-raw-metrics", { fromTick: 4, toTick: 2 }, scope),
      (error: unknown) => error instanceof SimulationServiceError
        && error.status === 400
        && error.message === "simulation metrics fromTick cannot be greater than toTick"
    );
    await assert.rejects(
      simulation.listMetrics("run-raw-metrics", { scopeId: "north" }, scope),
      (error: unknown) => error instanceof SimulationServiceError
        && error.status === 400
        && error.message === "simulation metrics scopeType is required when scopeId is provided"
    );
  });

  it("rolls up metrics committed through the platform service ledger path", async () => {
    const simulation = createPlatformSimulationService();
    const scope = { projectId: "project-sim" };

    await simulation.createScenario({
      scenarioId: "scenario-rollup",
      name: "Rollup"
    }, scope);
    await simulation.createRun("scenario-rollup", {
      runId: "run-rollup"
    }, scope);
    await simulation.advanceRunTick("run-rollup", {
      metrics: [{
        metricKey: "city.population",
        metricValue: 10,
        scopeType: "district",
        scopeId: "north"
      }]
    }, scope);
    await simulation.advanceRunTick("run-rollup", {
      metrics: [{
        metricKey: "city.population",
        metricValue: 14,
        scopeType: "district",
        scopeId: "north"
      }]
    }, scope);
    await simulation.advanceRunTick("run-rollup", {
      metrics: [{
        metricKey: "city.population",
        metricValue: 30,
        scopeType: "district",
        scopeId: "south"
      }]
    }, scope);

    const rollup = await simulation.rollupMetrics({
      aggregation: "avg",
      bucketSizeTicks: 2,
      metricKey: "city.population",
      runId: "run-rollup",
      scopeId: "north",
      scopeType: "district"
    }, scope);

    assert.equal(rollup.kind, "simulation_metric_rollup");
    assert.equal(rollup.sourceMetricCount, 2);
    assert.equal(rollup.sourceTruncated, false);
    assert.deepEqual(rollup.points.map((point) => ({
      bucketStartTick: point.bucketStartTick,
      bucketEndTick: point.bucketEndTick,
      count: point.count,
      scopeId: point.scopeId,
      value: point.value
    })), [
      { bucketStartTick: 1, bucketEndTick: 2, count: 2, scopeId: "north", value: 12 }
    ]);

    const series = await simulation.metricSeries({
      aggregation: "latest",
      bucketSizeTicks: 2,
      metricKey: "city.population",
      runId: "run-rollup",
      scopeId: "north",
      scopeType: "district"
    }, scope);

    assert.equal(series.kind, "simulation_metric_series");
    assert.equal(series.sourceMetricCount, 2);
    assert.equal(series.sourceTruncated, false);
    assert.deepEqual(series.points.map((point) => ({
      bucketStartTick: point.bucketStartTick,
      bucketEndTick: point.bucketEndTick,
      count: point.count,
      scopeId: point.scopeId,
      value: point.value
    })), [
      { bucketStartTick: 1, bucketEndTick: 2, count: 2, scopeId: "north", value: 14 }
    ]);

    await assert.rejects(
      simulation.rollupMetrics({
        aggregation: "avg",
        bucketSizeTicks: 2,
        metricKey: "city.population",
        runId: "run-rollup",
        scopeId: "north"
      }, scope),
      (error: unknown) => error instanceof SimulationServiceError
        && error.status === 400
        && error.message === "simulation metric rollup scopeType is required when scopeId is provided"
    );
  });

  it("derives semantic spatial region membership from committed state", async () => {
    const simulation = createPlatformSimulationService();
    const scope = { projectId: "project-sim" };

    await simulation.createScenario({
      scenarioId: "scenario-spatial",
      name: "Spatial"
    }, scope);
    await simulation.createRun("scenario-spatial", {
      runId: "run-spatial"
    }, scope);
    await simulation.advanceRunTick("run-spatial", {
      statePatches: [{
        objectId: "zone-north",
        objectTypeId: "city_zone",
        state: {
          population: 100,
          regionId: "north",
          zoneId: "n-1"
        }
      }, {
        objectId: "zone-south",
        objectTypeId: "city_zone",
        state: {
          population: 50,
          regionId: "south"
        }
      }]
    }, scope);

    const membership = await simulation.spatialRegionMembership({
      objectTypeId: "city_zone",
      regionId: "north",
      runId: "run-spatial"
    }, scope);

    assert.equal(membership.kind, "simulation_spatial_region_membership");
    assert.equal(membership.sourceStateCount, 2);
    assert.equal(membership.sourceTruncated, false);
    assert.deepEqual(membership.members.map((member) => ({
      objectId: member.objectId,
      regionId: member.regionId,
      zoneId: member.zoneId
    })), [
      { objectId: "zone-north", regionId: "north", zoneId: "n-1" }
    ]);

    const regions = await simulation.spatialRegions({
      objectTypeId: "city_zone",
      runId: "run-spatial"
    }, scope);

    assert.equal(regions.kind, "simulation_spatial_regions");
    assert.equal(regions.sourceStateCount, 2);
    assert.equal(regions.sourceTruncated, false);
    assert.deepEqual(regions.regions.map((region) => ({
      memberCount: region.memberCount,
      regionId: region.regionId,
      zoneIds: region.zoneIds
    })), [
      { memberCount: 1, regionId: "north", zoneIds: ["n-1"] },
      { memberCount: 1, regionId: "south", zoneIds: [] }
    ]);
  });

  it("builds proposal evidence from committed run ledger rows without drafting proposals", async () => {
    const simulation = createPlatformSimulationService();
    const scope = { projectId: "project-sim" };

    await simulation.createScenario({
      scenarioId: "scenario-proposal-evidence",
      name: "Proposal evidence"
    }, scope);
    await simulation.createRun("scenario-proposal-evidence", {
      runId: "run-proposal-evidence",
      snapshot: {
        ontologyVersion: "ontology-v1",
        snapshotId: "snapshot-one"
      }
    }, scope);
    await simulation.advanceRunTick("run-proposal-evidence", {
      events: [{ eventType: "city.zone.updated" }],
      metrics: [{
        metricKey: "city.population",
        metricValue: 100,
        scopeType: "region",
        scopeId: "north"
      }],
      statePatches: [{
        objectId: "zone-north",
        objectTypeId: "city_zone",
        state: { regionId: "north" }
      }]
    }, scope);

    const evidence = await simulation.proposalEvidence({
      eventType: "city.zone.updated",
      metricKey: "city.population",
      objectTypeId: "city_zone",
      runId: "run-proposal-evidence"
    }, scope);

    assert.equal(evidence.kind, "simulation_proposal_evidence");
    assert.equal(evidence.evidence.runId, "run-proposal-evidence");
    assert.equal(evidence.evidence.scenarioId, "scenario-proposal-evidence");
    assert.equal(evidence.evidence.snapshotId, "snapshot-one");
    assert.equal(evidence.evidence.ontologyVersion, "ontology-v1");
    assert.equal(evidence.evidence.eventIds.length, 1);
    assert.equal(evidence.evidence.metricIds.length, 1);
    assert.deepEqual(evidence.evidence.objectStateRefs.map((ref) => ({
      objectId: ref.objectId,
      objectTypeId: ref.objectTypeId
    })), [
      { objectId: "zone-north", objectTypeId: "city_zone" }
    ]);
    assert.equal(simulation.capabilities().adapters.proposalBridge, "none");
  });

  it("keeps externally supplied stores readiness-neutral unless a gate supplies proof", () => {
    const simulation = createPlatformSimulationService({
      store: createMemorySimulationStore()
    });
    const capabilities = simulation.capabilities();

    assert.equal(capabilities.adapters.persistence, "external");
    assert.equal(capabilities.readiness.store.status, "unknown");
    assert.equal(capabilities.readiness.store.mode, "external");
    assert.equal(capabilities.readiness.schema.status, "unknown");
    assert.equal(capabilities.readiness.migrations.status, "unknown");
  });

  it("accepts explicit readiness evidence without changing the default persistence adapter", () => {
    const simulation = createPlatformSimulationService({
      readiness: {
        store: {
          status: "ready",
          evidence: ["memory store contract suite"]
        },
        schema: {
          status: "unknown",
          warnings: ["PostgreSQL gate not executed in this runtime"]
        }
      }
    });
    const capabilities = simulation.capabilities();

    assert.equal(capabilities.adapters.persistence, "memory");
    assert.equal(capabilities.readiness.store.status, "ready");
    assert.deepEqual(capabilities.readiness.store.evidence, ["memory store contract suite"]);
    assert.equal(capabilities.readiness.schema.status, "unknown");
    assert.deepEqual(capabilities.readiness.schema.warnings, ["PostgreSQL gate not executed in this runtime"]);
    assert.equal(capabilities.surfaces.workers.status, "ready");
  });

  it("rejects tick payloads beyond the configured foundation limits", async () => {
    const simulation = createPlatformSimulationService({
      limits: {
        maxEventsPerTick: 1
      }
    });
    const scope = { projectId: "project-sim" };

    await simulation.createScenario({
      scenarioId: "scenario-limits",
      name: "Limit check"
    }, scope);
    await simulation.createRun("scenario-limits", {
      runId: "run-limits"
    }, scope);

    await assert.rejects(
      () => simulation.advanceRunTick("run-limits", {
        events: [
          { eventType: "one" },
          { eventType: "two" }
        ]
      }, scope),
      (error: unknown) => {
        assert.ok(error instanceof SimulationServiceError);
        assert.equal(error.status, 409);
        assert.equal(error.message, "simulation tick event limit exceeded");
        return true;
      }
    );
  });

  it("uses an attached snapshot materializer without coupling the service to objects", async () => {
    const calls: string[] = [];
    const simulation = createPlatformSimulationService({
      adapters: {
        snapshotMaterializer: {
          mode: "manual",
          async materialize(input) {
            calls.push(`${input.scenario.scenarioId}:${input.runId}:${input.actor ?? "unknown"}`);
            return {
              snapshotId: "snapshot-one",
              objectCount: 2,
              linkCount: 1,
              lineage: {
                source: "test-adapter"
              }
            };
          }
        }
      }
    });

    assert.equal(simulation.capabilities().adapters.snapshotMaterializer, "manual");

    await simulation.createScenario({
      scenarioId: "scenario-snapshot",
      name: "Snapshot adapter",
      savedObjectSetId: "object-set-one",
      ontologyVersion: "ontology-v1"
    }, { projectId: "project-sim" });
    const run = await simulation.createRun("scenario-snapshot", {
      runId: "run-snapshot",
      createdBy: "user-one"
    }, { projectId: "project-sim" });

    assert.deepEqual(calls, ["scenario-snapshot:run-snapshot:user-one"]);
    assert.equal(run.run.snapshot.snapshotId, "snapshot-one");
    assert.equal(run.run.snapshot.sourceSavedObjectSetId, "object-set-one");
    assert.equal(run.run.snapshot.ontologyVersion, "ontology-v1");
    assert.equal(run.run.snapshot.objectCount, 2);
  });

  it("commits inline runner output through the service ledger path", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: {
          mode: "inline",
          async advance() {
            return {
              diagnostics: ["inline-runner-v1"],
              events: [{
                eventType: "runner.queue.predicted",
                payload: {
                  backlogRows: 20
                }
              }],
              metrics: [{
                metricKey: "runner.backlog_rows",
                metricValue: 20,
                scopeType: "run"
              }],
              statePatches: [{
                objectId: "runner-node",
                objectTypeId: "pipeline_node",
                state: {
                  backlogRows: 20
                }
              }]
            };
          }
        }
      }
    });
    const scope = { projectId: "project-sim" };

    await simulation.createScenario({
      scenarioId: "scenario-runner",
      name: "Runner"
    }, scope);
    await simulation.createRun("scenario-runner", {
      runId: "run-runner"
    }, scope);

    const tick = await simulation.advanceRunTick("run-runner", {
      events: [{
        eventType: "manual.event"
      }]
    }, scope);

    assert.equal(tick.authority, "backend_ledger");
    assert.equal(tick.committed, true);
    assert.equal(tick.run.currentTick, 1);
    assert.equal(tick.run.ledger?.committedTicks, 1);
    assert.equal(tick.run.ledger?.lastCommittedTick, 1);
    assert.equal(tick.tick.diagnostics?.[0]?.message, "inline-runner-v1");
    assert.equal(tick.tick.diagnostics?.[0]?.resourceUsage?.outputEventCount, 1);
    assert.deepEqual(tick.events.map((event) => event.eventType), ["manual.event", "runner.queue.predicted"]);
    assert.equal((await simulation.listMetrics("run-runner", { metricKey: "runner.backlog_rows" }, scope)).items.length, 1);
    assert.equal((await simulation.listState("run-runner", { objectId: "runner-node" }, scope)).items.length, 1);
  });

  it("previews inline runner output without committing ledger rows", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: {
          mode: "inline",
          async advance() {
            return {
              diagnostics: ["preview-runner"],
              events: [{ eventType: "runner.preview" }],
              metrics: [{
                metricKey: "runner.preview_score",
                metricValue: 7
              }],
              statePatches: [{
                objectId: "preview-node",
                objectTypeId: "pipeline_node",
                state: {
                  preview: true
                }
              }]
            };
          }
        }
      }
    });
    const scope = { projectId: "project-sim" };

    await simulation.createScenario({
      scenarioId: "scenario-preview",
      name: "Preview"
    }, scope);
    await simulation.createRun("scenario-preview", {
      runId: "run-preview"
    }, scope);

    const preview = await simulation.previewRunTick("run-preview", {}, scope);

    assert.equal(preview.kind, "simulation_tick_preview");
    assert.equal(preview.authority, "backend_preview");
    assert.equal(preview.committed, false);
    assert.equal(preview.run.currentTick, 1);
    assert.equal(preview.run.ledger?.committedTicks, 0);
    assert.equal(preview.run.ledger?.lastCommittedTick, undefined);
    assert.equal(preview.events[0]?.eventType, "runner.preview");
    assert.equal(preview.metrics[0]?.metricKey, "runner.preview_score");
    assert.equal(preview.states[0]?.objectId, "preview-node");
    assert.equal((await simulation.getRun("run-preview", scope))?.run.currentTick, 0);
    assert.equal((await simulation.getRun("run-preview", scope))?.run.ledger?.committedTicks, 0);
    assert.equal((await simulation.listEvents("run-preview", {}, scope)).items.length, 0);
    assert.equal((await simulation.listMetrics("run-preview", {}, scope)).items.length, 0);
    assert.equal((await simulation.listState("run-preview", {}, scope)).items.length, 0);
  });

  it("does not commit partial ticks when inline runner output exceeds limits", async () => {
    const simulation = createPlatformSimulationService({
      limits: {
        maxEventsPerTick: 1
      },
      adapters: {
        tickRunner: {
          mode: "inline",
          async advance() {
            return {
              diagnostics: ["too many events"],
              events: [
                { eventType: "runner.one" },
                { eventType: "runner.two" }
              ],
              metrics: [],
              statePatches: []
            };
          }
        }
      }
    });
    const scope = { projectId: "project-sim" };

    await simulation.createScenario({
      scenarioId: "scenario-runner-limit",
      name: "Runner limit"
    }, scope);
    await simulation.createRun("scenario-runner-limit", {
      runId: "run-runner-limit"
    }, scope);

    await assert.rejects(
      () => simulation.advanceRunTick("run-runner-limit", {}, scope),
      (error: unknown) => {
        assert.ok(error instanceof SimulationServiceError);
        assert.equal(error.status, 409);
        assert.equal(error.message, "simulation tick event limit exceeded");
        return true;
      }
    );

    assert.equal((await simulation.getRun("run-runner-limit", scope))?.run.currentTick, 0);
    assert.equal((await simulation.listEvents("run-runner-limit", {}, scope)).items.length, 0);
  });

  it("does not commit partial ticks when inline runner diagnostics exceed budget", async () => {
    const simulation = createPlatformSimulationService({
      limits: {
        maxRunnerDiagnosticsPerTick: 1
      },
      adapters: {
        tickRunner: {
          mode: "inline",
          async advance() {
            return {
              diagnostics: ["one", "two"],
              events: [{ eventType: "runner.would_commit" }],
              metrics: [],
              statePatches: []
            };
          }
        }
      }
    });
    const scope = { projectId: "project-sim" };

    await simulation.createScenario({
      scenarioId: "scenario-runner-diagnostic-limit",
      name: "Runner diagnostic limit"
    }, scope);
    await simulation.createRun("scenario-runner-diagnostic-limit", {
      runId: "run-runner-diagnostic-limit"
    }, scope);

    await assert.rejects(
      () => simulation.advanceRunTick("run-runner-diagnostic-limit", {}, scope),
      (error: unknown) => {
        assert.ok(error instanceof SimulationServiceError);
        assert.equal(error.status, 409);
        assert.equal(error.message, "simulation runner diagnostic limit exceeded");
        return true;
      }
    );

    assert.equal((await simulation.getRun("run-runner-diagnostic-limit", scope))?.run.currentTick, 0);
    assert.equal((await simulation.listEvents("run-runner-diagnostic-limit", {}, scope)).items.length, 0);
  });
});
