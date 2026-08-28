import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationActionIntent,
  SimulationEvent,
  SimulationMetric,
  SimulationObjectState,
  SimulationProjectScope,
  SimulationRun,
  SimulationScenario,
  SimulationTick
} from "#shared/simulation";
import type { SimulationStore } from "./simulation_store.js";

interface SimulationStoreContractSuiteOptions {
  name: string;
  createStore: () => SimulationStore | Promise<SimulationStore>;
  resetStore?: () => Promise<void>;
  scope?: SimulationProjectScope;
  skip?: boolean | string;
}

const ISOLATION = {
  mode: "detached",
  externalWrites: "proposal_only",
  snapshotPolicy: "none"
} as const;

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:00:01.000Z";
const T2 = "2026-06-25T00:00:02.000Z";

export function runSimulationStoreContractSuite(options: SimulationStoreContractSuiteOptions): void {
  describe(`${options.name} contract`, { skip: options.skip }, () => {
    const scope = options.scope ?? {};
    const scenario = (patch: Partial<SimulationScenario> = {}) => scenarioFixture({ ...scope, ...patch });
    const run = (patch: Partial<SimulationRun> = {}) => runFixture({ ...scope, ...patch });

    async function freshStore(): Promise<SimulationStore> {
      await options.resetStore?.();
      return await options.createStore();
    }

    it("keeps scenarios and runs isolated by simulation scope", async () => {
      const store = await freshStore();

      await store.createScenario(scenario({
        scenarioId: "scenario-one",
        projectId: "project-one",
        resourceId: "resource-one"
      }));
      await store.createScenario(scenario({
        scenarioId: "scenario-two",
        projectId: "project-two",
        resourceId: "resource-two"
      }));

      assert.equal((await store.listScenarios({ ...scope, projectId: "project-one" })).length, 1);
      assert.equal((await store.listScenarios({ ...scope, projectId: "project-two" })).length, 1);
      assert.equal((await store.listScenarios({ ...scope, projectId: "project-missing" })).length, 0);
      assert.equal(await store.getScenario("scenario-one", { organizationId: "org-two" }), null);
      assert.equal(await store.getScenario("scenario-one", { ...scope, resourceId: "resource-two" }), null);

      await store.createRun(run({
        runId: "run-one",
        scenarioId: "scenario-one",
        projectId: "project-one",
        resourceId: "resource-one"
      }));
      await store.createRun(run({
        runId: "run-two",
        scenarioId: "scenario-one",
        projectId: "project-one",
        resourceId: "resource-two"
      }));

      assert.equal(await store.countRunsForScenario("scenario-one", scope), 2);
      assert.equal((await store.listRuns("scenario-one", { ...scope, resourceId: "resource-one" })).length, 1);
      assert.equal((await store.listRuns("scenario-one", { ...scope, resourceId: "resource-missing" })).length, 0);
      assert.equal(await store.getRun("run-one", { organizationId: "org-two" }), null);
    });

    it("preserves identical scenario and run ids in separate tenants", async () => {
      const store = await freshStore();
      const tenantA = { organizationId: "org-a", spaceId: "space-a" };
      const tenantB = { organizationId: "org-b", spaceId: "space-b" };

      await store.createScenario(scenario({
        ...tenantA,
        scenarioId: "shared-scenario",
        name: "Tenant A scenario"
      }));
      await store.createScenario(scenario({
        ...tenantB,
        scenarioId: "shared-scenario",
        name: "Tenant B scenario"
      }));

      assert.equal((await store.getScenario("shared-scenario", tenantA))?.name, "Tenant A scenario");
      assert.equal((await store.getScenario("shared-scenario", tenantB))?.name, "Tenant B scenario");

      const tenantARun = run({
        ...tenantA,
        runId: "shared-run",
        scenarioId: "shared-scenario",
        projectId: "project-a"
      });
      const tenantBRun = run({
        ...tenantB,
        runId: "shared-run",
        scenarioId: "shared-scenario",
        projectId: "project-b"
      });
      await store.createRun(tenantARun);
      await store.createRun(tenantBRun);

      assert.equal((await store.getRun("shared-run", tenantA))?.projectId, "project-a");
      assert.equal((await store.getRun("shared-run", tenantB))?.projectId, "project-b");

      await store.commitTick({
        expectedCurrentTick: 0,
        run: { ...tenantARun, currentTick: 1, updatedAt: T1 },
        tick: tickFixture({ runId: "shared-run" }),
        intents: [],
        events: [],
        metrics: [],
        states: []
      });

      assert.equal((await store.ledgerCounts("shared-run", tenantA)).ticks, 1);
      assert.equal((await store.ledgerCounts("shared-run", tenantB)).ticks, 0);
    });

    it("applies scenario and run list limits at the store boundary", async () => {
      const store = await freshStore();

      await store.createScenario(scenario({
        scenarioId: "scenario-old",
        updatedAt: T0
      }));
      await store.createScenario(scenario({
        scenarioId: "scenario-new",
        updatedAt: T2
      }));
      await store.createScenario(scenario({
        scenarioId: "scenario-mid",
        updatedAt: T1
      }));

      assert.deepEqual(
        (await store.listScenarios(scope, 2)).map((record) => record.scenarioId),
        ["scenario-new", "scenario-mid"]
      );

      await store.createRun(run({
        runId: "run-old",
        scenarioId: "scenario-new",
        updatedAt: T0
      }));
      await store.createRun(run({
        runId: "run-new",
        scenarioId: "scenario-new",
        updatedAt: T2
      }));
      await store.createRun(run({
        runId: "run-mid",
        scenarioId: "scenario-new",
        updatedAt: T1
      }));

      assert.deepEqual(
        (await store.listRuns("scenario-new", scope, 2)).map((record) => record.runId),
        ["run-new", "run-mid"]
      );
    });

    it("commits a tick atomically across ledger rows and run state", async () => {
      const store = await freshStore();
      await store.createScenario(scenario());
      const runRecord = run({ runId: "run-ledger" });
      await store.createRun(runRecord);

      await store.commitTick({
        expectedCurrentTick: 0,
        run: { ...runRecord, currentTick: 1, status: "running", updatedAt: T1 },
        tick: tickFixture({ runId: "run-ledger", tickId: "tick-one", tickIndex: 1 }),
        intents: [intentFixture({ runId: "run-ledger", tickIndex: 1 })],
        events: [eventFixture({ runId: "run-ledger", tickId: "tick-one", tickIndex: 1 })],
        metrics: [metricFixture({ runId: "run-ledger", tickId: "tick-one", tickIndex: 1 })],
        states: [stateFixture({ runId: "run-ledger", tickIndex: 1 })]
      });

      assert.equal((await store.getRun("run-ledger", scope))?.currentTick, 1);
      assert.deepEqual(await store.ledgerCounts("run-ledger", scope), {
        ticks: 1,
        intents: 1,
        events: 1,
        metrics: 1,
        states: 1
      });
      assert.equal(await store.hasState("run-ledger", "pipeline_node", "node-one", scope), true);
      assert.equal((await store.listEvents("run-ledger", { eventType: "throughput.backlog" }, 50, scope))[0]?.eventId, "event-one");
      assert.equal((await store.listMetrics("run-ledger", { metricKey: "queue.backlog_rows" }, 50, scope))[0]?.metricValue, 10);
      assert.equal((await store.listState("run-ledger", { objectTypeId: "pipeline_node" }, 50, scope))[0]?.objectId, "node-one");
    });

    it("rejects stale, duplicate, and backward tick commits without changing the ledger", async () => {
      const store = await freshStore();
      await store.createScenario(scenario());
      const runRecord = run({ runId: "run-conflict" });
      await store.createRun(runRecord);
      await store.commitTick({
        expectedCurrentTick: 0,
        run: { ...runRecord, currentTick: 1, status: "running", updatedAt: T1 },
        tick: tickFixture({ runId: "run-conflict", tickId: "tick-one", tickIndex: 1 }),
        intents: [],
        events: [eventFixture({ runId: "run-conflict", tickId: "tick-one", tickIndex: 1 })],
        metrics: [],
        states: []
      });

      const staleCommit = {
        expectedCurrentTick: 0,
        run: { ...runRecord, currentTick: 2, status: "running" as const, updatedAt: T2 },
        tick: tickFixture({ runId: "run-conflict", tickId: "tick-stale", tickIndex: 2 }),
        intents: [],
        events: [eventFixture({ runId: "run-conflict", tickId: "tick-stale", tickIndex: 2 })],
        metrics: [],
        states: []
      };

      await assertStoreConflict(() => store.commitTick(staleCommit));
      await assertStoreConflict(() => store.commitTick({
        ...staleCommit,
        expectedCurrentTick: 1,
        tick: tickFixture({ runId: "run-conflict", tickId: "tick-duplicate", tickIndex: 1 })
      }));
      await assertStoreConflict(() => store.commitTick({
        ...staleCommit,
        expectedCurrentTick: 1,
        tick: tickFixture({ runId: "run-conflict", tickId: "tick-backward", tickIndex: 0 })
      }));

      assert.equal((await store.getRun("run-conflict", scope))?.currentTick, 1);
      assert.deepEqual(await store.ledgerCounts("run-conflict", scope), {
        ticks: 1,
        intents: 0,
        events: 1,
        metrics: 0,
        states: 0
      });
    });

    it("applies event, metric, and state query filters consistently", async () => {
      const store = await freshStore();
      await store.createScenario(scenario());
      const runRecord = run({ runId: "run-query" });
      await store.createRun(runRecord);
      await store.commitTick({
        expectedCurrentTick: 0,
        run: { ...runRecord, currentTick: 1, status: "running", updatedAt: T1 },
        tick: tickFixture({ runId: "run-query", tickId: "tick-one", tickIndex: 1 }),
        intents: [],
        events: [
          eventFixture({ eventId: "event-one", runId: "run-query", tickId: "tick-one", tickIndex: 1, eventType: "throughput.backlog" }),
          eventFixture({ eventId: "event-two", runId: "run-query", tickId: "tick-one", tickIndex: 1, eventType: "throughput.latency" })
        ],
        metrics: [
          metricFixture({ metricId: "metric-one", runId: "run-query", tickId: "tick-one", tickIndex: 1, metricKey: "queue.backlog_rows", scopeType: "node", scopeId: "node-one" }),
          metricFixture({ metricId: "metric-two", runId: "run-query", tickId: "tick-one", tickIndex: 1, metricKey: "queue.latency_ms", scopeType: "node", scopeId: "node-one" })
        ],
        states: [stateFixture({ runId: "run-query", tickIndex: 1, objectId: "node-one", state: { backlogRows: 10 } })]
      });
      await store.commitTick({
        expectedCurrentTick: 1,
        run: { ...runRecord, currentTick: 2, status: "running", updatedAt: T2 },
        tick: tickFixture({ runId: "run-query", tickId: "tick-two", tickIndex: 2, simTime: T2 }),
        intents: [],
        events: [eventFixture({ eventId: "event-three", runId: "run-query", tickId: "tick-two", tickIndex: 2, eventType: "throughput.backlog" })],
        metrics: [
          metricFixture({ metricId: "metric-three", runId: "run-query", tickId: "tick-two", tickIndex: 2, metricKey: "queue.backlog_rows", scopeType: "node", scopeId: "node-two" })
        ],
        states: [
          stateFixture({ runId: "run-query", tickIndex: 2, objectId: "node-one", state: { backlogRows: 15 } }),
          stateFixture({ runId: "run-query", tickIndex: 2, objectId: "zone-one", objectTypeId: "city_zone", state: { population: 100 } })
        ]
      });

      assert.deepEqual((await store.listEvents("run-query", { eventType: "throughput.backlog" }, 50, scope)).map((event) => event.eventId), ["event-one", "event-three"]);
      assert.deepEqual((await store.listEvents("run-query", { fromTick: 2 }, 50, scope)).map((event) => event.eventId), ["event-three"]);
      assert.deepEqual((await store.listEvents("run-query", { toTick: 1 }, 50, scope)).map((event) => event.eventId), ["event-one", "event-two"]);
      assert.deepEqual((await store.listEvents("run-query", {}, 1, scope)).map((event) => event.eventId), ["event-three"]);

      assert.deepEqual((await store.listMetrics("run-query", { metricKey: "queue.backlog_rows" }, 50, scope)).map((metric) => metric.metricId), ["metric-one", "metric-three"]);
      assert.deepEqual((await store.listMetrics("run-query", { scopeType: "node", scopeId: "node-one" }, 50, scope)).map((metric) => metric.metricId), ["metric-one", "metric-two"]);
      assert.deepEqual((await store.listMetrics("run-query", { fromTick: 2 }, 50, scope)).map((metric) => metric.metricId), ["metric-three"]);
      assert.deepEqual((await store.listMetrics("run-query", {}, 1, scope)).map((metric) => metric.metricId), ["metric-three"]);

      assert.deepEqual((await store.listState("run-query", { objectTypeId: "pipeline_node" }, 50, scope)).map((state) => state.objectId), ["node-one"]);
      assert.deepEqual((await store.listState("run-query", { objectId: "zone-one" }, 50, scope)).map((state) => state.objectTypeId), ["city_zone"]);
      assert.equal((await store.listState("run-query", { objectId: "node-one" }, 50, scope))[0]?.state.backlogRows, 15);
      assert.equal((await store.listState("run-query", {}, 1, scope)).length, 1);
    });

    it("returns defensive copies for stored records and ledger rows", async () => {
      const store = await freshStore();
      await store.createScenario(scenario({ scenarioId: "scenario-copy", parameters: { rate: 1 } }));
      const storedScenario = await store.getScenario("scenario-copy", scope);
      assert.ok(storedScenario);
      storedScenario.name = "Mutated";
      storedScenario.parameters.rate = 2;
      assert.equal((await store.getScenario("scenario-copy", scope))?.name, "Scenario");
      assert.equal((await store.getScenario("scenario-copy", scope))?.parameters.rate, 1);

      await store.createScenario(scenario());
      const runRecord = run({ runId: "run-copy", parameters: { rate: 1 } });
      await store.createRun(runRecord);
      const storedRun = await store.getRun("run-copy", scope);
      assert.ok(storedRun);
      storedRun.parameters.rate = 2;
      assert.equal((await store.getRun("run-copy", scope))?.parameters.rate, 1);

      await store.commitTick({
        expectedCurrentTick: 0,
        run: { ...runRecord, currentTick: 1, status: "running", updatedAt: T1 },
        tick: tickFixture({ runId: "run-copy", tickId: "tick-copy", tickIndex: 1 }),
        intents: [],
        events: [eventFixture({ runId: "run-copy", tickId: "tick-copy", tickIndex: 1, payload: { backlogRows: 10 } })],
        metrics: [metricFixture({ runId: "run-copy", tickId: "tick-copy", tickIndex: 1, dimensions: { lane: "a" } })],
        states: [stateFixture({ runId: "run-copy", tickIndex: 1, state: { backlogRows: 10 }, derivedMetrics: { utilization: 0.5 } })]
      });

      const events = await store.listEvents("run-copy", {}, 50, scope);
      events[0]!.payload.backlogRows = 99;
      assert.equal((await store.listEvents("run-copy", {}, 50, scope))[0]?.payload.backlogRows, 10);

      const metrics = await store.listMetrics("run-copy", {}, 50, scope);
      metrics[0]!.dimensions.lane = "b";
      assert.equal((await store.listMetrics("run-copy", {}, 50, scope))[0]?.dimensions.lane, "a");

      const states = await store.listState("run-copy", {}, 50, scope);
      states[0]!.state.backlogRows = 99;
      states[0]!.derivedMetrics.utilization = 0.9;
      const freshState = (await store.listState("run-copy", {}, 50, scope))[0];
      assert.equal(freshState?.state.backlogRows, 10);
      assert.equal(freshState?.derivedMetrics.utilization, 0.5);
    });

    it("uses stable not-found semantics for missing scenarios, runs, and commits", async () => {
      const store = await freshStore();

      assert.equal(await store.getScenario("missing-scenario", scope), null);
      assert.equal(await store.getRun("missing-run", scope), null);
      await assert.rejects(
        () => store.commitTick({
          expectedCurrentTick: 0,
          run: run({ runId: "missing-run", currentTick: 1 }),
          tick: tickFixture({ runId: "missing-run", tickIndex: 1 }),
          intents: [],
          events: [],
          metrics: [],
          states: []
        }),
        (error: unknown) => {
          assert.equal(errorStatus(error), 404);
          return true;
        }
      );
    });
  });
}

function scenarioFixture(patch: Partial<SimulationScenario> = {}): SimulationScenario {
  return {
    scenarioId: "scenario",
    name: "Scenario",
    profile: "throughput",
    status: "draft",
    allowedActionTypeIds: [],
    parameters: {},
    isolation: ISOLATION,
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "simulation-sandbox",
    organizationId: "org-one",
    spaceId: "space-one",
    createdAt: T0,
    updatedAt: T0,
    ...patch
  };
}

function runFixture(patch: Partial<SimulationRun> = {}): SimulationRun {
  return {
    runId: "run",
    scenarioId: "scenario",
    status: "created",
    clockMode: "manual",
    currentTick: 0,
    snapshot: {},
    parameters: {},
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "simulation-sandbox",
    organizationId: "org-one",
    spaceId: "space-one",
    createdAt: T0,
    updatedAt: T0,
    ...patch
  };
}

function tickFixture(patch: Partial<SimulationTick> = {}): SimulationTick {
  return {
    tickId: "tick",
    runId: "run",
    tickIndex: 1,
    simTime: T1,
    status: "completed",
    inputCount: 1,
    eventCount: 1,
    metricCount: 1,
    statePatchCount: 1,
    startedAt: T1,
    completedAt: T1,
    durationMs: 0,
    ...patch
  };
}

function intentFixture(patch: Partial<SimulationActionIntent> = {}): SimulationActionIntent {
  return {
    intentId: "intent-one",
    runId: "run",
    tickIndex: 1,
    actorType: "user",
    actorId: "user-one",
    actionTypeId: "pipeline.scale-worker",
    targetObjectIds: ["node-one"],
    parameters: {},
    status: "accepted",
    createdAt: T1,
    ...patch
  };
}

function eventFixture(patch: Partial<SimulationEvent> = {}): SimulationEvent {
  return {
    eventId: "event-one",
    runId: "run",
    tickId: "tick",
    tickIndex: 1,
    eventIndex: 0,
    eventType: "throughput.backlog",
    subjectObjectTypeId: "pipeline_node",
    subjectObjectId: "node-one",
    payload: { backlogRows: 10 },
    createdAt: T1,
    ...patch
  };
}

function metricFixture(patch: Partial<SimulationMetric> = {}): SimulationMetric {
  return {
    metricId: "metric-one",
    runId: "run",
    tickId: "tick",
    tickIndex: 1,
    simTime: T1,
    scopeType: "node",
    scopeId: "node-one",
    metricKey: "queue.backlog_rows",
    metricValue: 10,
    unit: "rows",
    dimensions: {},
    createdAt: T1,
    ...patch
  };
}

function stateFixture(patch: Partial<SimulationObjectState> = {}): SimulationObjectState {
  return {
    runId: "run",
    objectId: "node-one",
    objectTypeId: "pipeline_node",
    tickIndex: 1,
    state: { backlogRows: 10 },
    derivedMetrics: {},
    updatedAt: T1,
    ...patch
  };
}

async function assertStoreConflict(action: () => Promise<void>): Promise<void> {
  await assert.rejects(action, (error: unknown) => {
    assert.equal(errorStatus(error), 409);
    return true;
  });
}

function errorStatus(error: unknown): number | undefined {
  return error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status as number | undefined
    : undefined;
}
