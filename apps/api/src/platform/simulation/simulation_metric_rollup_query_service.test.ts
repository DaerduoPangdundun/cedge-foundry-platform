import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationMetric } from "#shared/simulation";
import { SimulationServiceError } from "./simulation_errors.js";
import {
  createSimulationMetricRollupQueryService,
  MAX_SIMULATION_METRIC_ROLLUP_SOURCE_LIMIT
} from "./simulation_metric_rollup_query_service.js";

describe("simulation metric rollup query service", () => {
  it("builds deterministic bucketed rollups from bounded raw metrics", async () => {
    const store = metricStoreFixture([
      metricFixture({ metricId: "m1", metricValue: 2, tickIndex: 1 }),
      metricFixture({ metricId: "m2", metricValue: 4, tickIndex: 2 }),
      metricFixture({ metricId: "m3", metricValue: 8, tickIndex: 3 }),
      metricFixture({ metricId: "m4", metricValue: 16, tickIndex: 4 })
    ]);
    const service = createSimulationMetricRollupQueryService({ metrics: store });

    const result = await service.rollup({
      aggregation: "sum",
      bucketSizeTicks: 2,
      limit: 50000,
      metricKey: "queue.backlog",
      runId: "run-one"
    });

    assert.equal(store.calls[0]?.limit, MAX_SIMULATION_METRIC_ROLLUP_SOURCE_LIMIT + 1);
    assert.equal(result.sourceLimit, MAX_SIMULATION_METRIC_ROLLUP_SOURCE_LIMIT);
    assert.equal(result.sourceMetricCount, 4);
    assert.equal(result.sourceTruncated, false);
    assert.deepEqual(result.points.map((point) => ({
      bucketStartTick: point.bucketStartTick,
      bucketEndTick: point.bucketEndTick,
      count: point.count,
      value: point.value
    })), [
      { bucketStartTick: 1, bucketEndTick: 2, count: 2, value: 6 },
      { bucketStartTick: 3, bucketEndTick: 4, count: 2, value: 24 }
    ]);
  });

  it("reports source truncation without aggregating the sentinel metric", async () => {
    const store = metricStoreFixture([
      metricFixture({ metricId: "m1", metricValue: 2, tickIndex: 1 }),
      metricFixture({ metricId: "m2", metricValue: 4, tickIndex: 2 }),
      metricFixture({ metricId: "m3", metricValue: 8, tickIndex: 3 })
    ]);
    const service = createSimulationMetricRollupQueryService({ metrics: store });

    const result = await service.rollup({
      aggregation: "sum",
      bucketSizeTicks: 5,
      limit: 2,
      metricKey: "queue.backlog",
      runId: "run-one"
    });

    assert.equal(store.calls[0]?.limit, 3);
    assert.equal(result.sourceLimit, 2);
    assert.equal(result.sourceMetricCount, 2);
    assert.equal(result.sourceTruncated, true);
    assert.deepEqual(result.points.map((point) => ({
      count: point.count,
      value: point.value
    })), [
      { count: 2, value: 6 }
    ]);
  });

  it("builds metric series results through the same bounded raw metric query contract", async () => {
    const store = metricStoreFixture([
      metricFixture({ metricId: "m1", metricValue: 2, tickIndex: 1 }),
      metricFixture({ metricId: "m2", metricValue: 4, tickIndex: 2 })
    ]);
    const service = createSimulationMetricRollupQueryService({ metrics: store });

    const result = await service.series({
      aggregation: "avg",
      bucketSizeTicks: 2,
      metricKey: "queue.backlog",
      runId: "run-one"
    });

    assert.equal(result.kind, "simulation_metric_series");
    assert.equal(result.sourceMetricCount, 2);
    assert.equal(result.sourceTruncated, false);
    assert.deepEqual(result.points.map((point) => ({
      bucketStartTick: point.bucketStartTick,
      bucketEndTick: point.bucketEndTick,
      count: point.count,
      value: point.value
    })), [
      { bucketStartTick: 1, bucketEndTick: 2, count: 2, value: 3 }
    ]);
  });

  it("supports count, avg, min, max, and latest aggregations", async () => {
    const metrics = [
      metricFixture({ createdAt: "2026-06-26T00:00:01.000Z", metricId: "m1", metricValue: 9, tickIndex: 1 }),
      metricFixture({ createdAt: "2026-06-26T00:00:02.000Z", metricId: "m2", metricValue: 3, tickIndex: 1 }),
      metricFixture({ createdAt: "2026-06-26T00:00:03.000Z", metricId: "m3", metricValue: 6, tickIndex: 2 })
    ];
    const service = createSimulationMetricRollupQueryService({ metrics: metricStoreFixture(metrics) });

    for (const [aggregation, value] of [
      ["count", 3],
      ["avg", 6],
      ["min", 3],
      ["max", 9],
      ["latest", 6]
    ] as const) {
      const result = await service.rollup({
        aggregation,
        bucketSizeTicks: 2,
        metricKey: "queue.backlog",
        runId: "run-one"
      });
      assert.equal(result.points[0]?.value, value);
    }
  });

  it("passes raw metric filters through without mutating returned metrics", async () => {
    const metric = metricFixture({
      dimensions: { lane: "a" },
      metricId: "m1",
      scopeId: "node-one",
      scopeType: "node"
    });
    const store = metricStoreFixture([metric]);
    const service = createSimulationMetricRollupQueryService({ metrics: store });

    await service.rollup({
      aggregation: "latest",
      bucketSizeTicks: 5,
      fromTick: 1,
      metricKey: "queue.backlog",
      runId: "run-one",
      scope: { projectId: "project-one" },
      scopeId: " node-one ",
      scopeType: " node ",
      toTick: 5
    });

    assert.deepEqual(store.calls[0]?.query, {
      fromTick: 1,
      metricKey: "queue.backlog",
      scopeId: "node-one",
      scopeType: "node",
      toTick: 5
    });
    assert.deepEqual(metric.dimensions, { lane: "a" });
  });

  it("rejects invalid input before reading raw metrics", async () => {
    const store = metricStoreFixture([]);
    const service = createSimulationMetricRollupQueryService({ metrics: store });

    await assert.rejects(
      () => service.rollup({
        aggregation: "sum",
        bucketSizeTicks: 0,
        metricKey: "queue.backlog",
        runId: "run-one"
      }),
      (error) => error instanceof SimulationServiceError && error.status === 400
    );
    await assert.rejects(
      () => service.rollup({
        aggregation: "sum",
        bucketSizeTicks: 1,
        fromTick: 5,
        metricKey: "queue.backlog",
        runId: "run-one",
        toTick: 1
      }),
      (error) => error instanceof SimulationServiceError && error.status === 400
    );
    await assert.rejects(
      () => service.rollup({
        aggregation: "sum",
        bucketSizeTicks: 1,
        metricKey: "queue.backlog",
        runId: "run-one",
        scopeId: "node-one"
      }),
      (error) => error instanceof SimulationServiceError
        && error.status === 400
        && error.message === "simulation metric rollup scopeType is required when scopeId is provided"
    );
    await assert.rejects(
      () => service.series({
        aggregation: "sum",
        bucketSizeTicks: 1,
        metricKey: "queue.backlog",
        runId: "run-one",
        scopeId: "node-one"
      }),
      (error) => error instanceof SimulationServiceError
        && error.status === 400
        && error.message === "simulation metric series scopeType is required when scopeId is provided"
    );
    assert.equal(store.calls.length, 0);
  });
});

function metricStoreFixture(metrics: SimulationMetric[]) {
  const calls: Array<{ limit: number; query: unknown; runId: string; scope: unknown }> = [];
  return {
    calls,
    async listMetrics(runId: string, query: unknown, limit: number, scope: unknown) {
      calls.push({ limit, query, runId, scope });
      return metrics.slice(0, limit).map((metric) => JSON.parse(JSON.stringify(metric)) as SimulationMetric);
    }
  };
}

function metricFixture(patch: Partial<SimulationMetric> = {}): SimulationMetric {
  return {
    createdAt: "2026-06-26T00:00:00.000Z",
    dimensions: {},
    metricId: "metric-one",
    metricKey: "queue.backlog",
    metricValue: 1,
    runId: "run-one",
    scopeType: "run",
    simTime: "2026-06-26T00:00:00.000Z",
    tickId: "tick-one",
    tickIndex: 1,
    ...patch
  };
}
