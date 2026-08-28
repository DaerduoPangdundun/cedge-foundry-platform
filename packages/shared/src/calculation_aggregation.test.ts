import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateCalculationAggregation } from "./calculation_aggregation.js";

describe("calculation aggregations", () => {
  const items = [
    { port: "SGSIN", status: "berthed", tonnage: 12_000, weather: { risk: "high" } },
    { port: "SGSIN", status: "berthed", tonnage: 8_000, weather: { risk: "low" } },
    { port: "SGSIN", status: "waiting", tonnage: 5_000, weather: { risk: "high" } },
    { port: "MYTPP", status: "waiting", tonnage: 7_000, weather: { risk: "low" } }
  ];

  it("builds a deterministic official two-dimensional aggregation shape", () => {
    const result = evaluateCalculationAggregation({
      id: "tonnage-by-status",
      dimensions: [{ id: "status", path: "status" }],
      reducer: "sum",
      valuePath: "tonnage"
    }, items);

    assert.equal(result.ok, true);
    assert.deepEqual(result.value, {
      buckets: [
        { key: "berthed", value: 20_000 },
        { key: "waiting", value: 12_000 }
      ]
    });
  });

  it("builds a deterministic official three-dimensional aggregation shape", () => {
    const result = evaluateCalculationAggregation({
      id: "count-by-port-and-status",
      dimensions: [
        { id: "port", path: "port" },
        { id: "status", path: "status" }
      ],
      reducer: "count"
    }, items);

    assert.equal(result.ok, true);
    assert.deepEqual(result.value, {
      buckets: [
        {
          key: "MYTPP",
          value: [{ key: "waiting", value: 1 }]
        },
        {
          key: "SGSIN",
          value: [
            { key: "berthed", value: 2 },
            { key: "waiting", value: 1 }
          ]
        }
      ]
    });
  });

  it("supports average, min, max, nested paths, and explicit missing-value skipping", () => {
    const average = evaluateCalculationAggregation({
      id: "average-tonnage-by-risk",
      dimensions: [{ id: "risk", path: "weather.risk" }],
      reducer: "average",
      valuePath: "tonnage"
    }, items);
    assert.deepEqual(average.value, {
      buckets: [
        { key: "high", value: 8_500 },
        { key: "low", value: 7_500 }
      ]
    });

    const minimum = evaluateCalculationAggregation({
      id: "minimum",
      dimensions: [{ id: "status", path: "status" }],
      reducer: "min",
      valuePath: "tonnage"
    }, items);
    assert.equal(groupedBuckets(minimum)[0]?.value, 8_000);
    const maximum = evaluateCalculationAggregation({
      id: "maximum",
      dimensions: [{ id: "status", path: "status" }],
      reducer: "max",
      valuePath: "tonnage"
    }, items);
    assert.equal(groupedBuckets(maximum)[0]?.value, 12_000);

    const skipped = evaluateCalculationAggregation({
      id: "skip-missing",
      dimensions: [{ id: "status", path: "status" }],
      reducer: "sum",
      valuePath: "missing",
      missingValuePolicy: "skip"
    }, items);
    assert.deepEqual(skipped.value, { buckets: [] });
  });

  it("fails closed for missing values, unsafe paths, invalid values, and limits", () => {
    assert.equal(evaluateCalculationAggregation({
      id: "missing",
      dimensions: [{ id: "status", path: "missing" }],
      reducer: "count"
    }, items).problems[0]?.code, "calculation_input_missing");
    assert.equal(evaluateCalculationAggregation({
      id: "unsafe",
      dimensions: [{ id: "status", path: "__proto__.status" }],
      reducer: "count"
    }, items).problems[0]?.code, "calculation_invalid_definition");
    assert.equal(evaluateCalculationAggregation({
      id: "invalid-number",
      dimensions: [{ id: "status", path: "status" }],
      reducer: "sum",
      valuePath: "port"
    }, items).problems[0]?.code, "calculation_invalid_number");
    assert.equal(evaluateCalculationAggregation({
      id: "limited",
      dimensions: [{ id: "status", path: "status" }],
      reducer: "count"
    }, items, { maxItems: 2 }).problems[0]?.code, "calculation_collection_limit_exceeded");
    assert.equal(evaluateCalculationAggregation({
      id: "limited-buckets",
      dimensions: [{ id: "status", path: "status" }],
      reducer: "count"
    }, items, { maxBuckets: 1 }).problems[0]?.code, "calculation_bucket_limit_exceeded");
    assert.equal(evaluateCalculationAggregation({
      id: "invalid-range",
      dimensions: [{ id: "range", path: "range" }],
      reducer: "count"
    }, [{ range: { min: 20, max: 10 } }]).problems[0]?.code, "calculation_input_type_mismatch");
  });

  it("orders string buckets by a locale-independent code-unit comparator", () => {
    const result = evaluateCalculationAggregation({
      id: "stable-string-order",
      dimensions: [{ id: "key", path: "key" }],
      reducer: "count"
    }, [{ key: "ä" }, { key: "z" }, { key: "A" }]);

    assert.deepEqual(groupedBuckets(result).map((bucket) => bucket.key), ["A", "z", "ä"]);
  });

  it("computes ungrouped scalar aggregations without a synthetic bucket", () => {
    assert.equal(evaluateCalculationAggregation({
      id: "total-tonnage",
      dimensions: [],
      reducer: "sum",
      valuePath: "tonnage"
    }, items).value, 32_000);
    assert.equal(evaluateCalculationAggregation({
      id: "vessel-count",
      dimensions: [],
      reducer: "count"
    }, items).value, 4);
    assert.equal(evaluateCalculationAggregation({
      id: "average-tonnage",
      dimensions: [],
      reducer: "average",
      valuePath: "tonnage"
    }, items).value, 8_000);
  });

  it("computes type-stable cardinality for scalar values", () => {
    const distinct = evaluateCalculationAggregation({
      id: "distinct-values",
      dimensions: [],
      reducer: "cardinality",
      valuePath: "value"
    }, [
      { value: "1" },
      { value: 1 },
      { value: true },
      { value: true },
      { value: "1" }
    ]);
    assert.equal(distinct.value, 3);

    const grouped = evaluateCalculationAggregation({
      id: "distinct-vessels-by-port",
      dimensions: [{ id: "port", path: "port" }],
      reducer: "cardinality",
      valuePath: "vesselId"
    }, [
      { port: "SGSIN", vesselId: "A" },
      { port: "SGSIN", vesselId: "A" },
      { port: "SGSIN", vesselId: "B" }
    ]);
    assert.deepEqual(grouped.value, {
      buckets: [{ key: "SGSIN", value: 2 }]
    });
  });

  it("computes deterministic custom statistical aggregations", () => {
    const values = [1, 2, 3, 4].map((value) => ({ value }));
    assert.equal(evaluateCalculationAggregation({
      id: "median",
      dimensions: [],
      reducer: "median",
      valuePath: "value"
    }, values).value, 2.5);
    assert.equal(evaluateCalculationAggregation({
      id: "p75",
      dimensions: [],
      reducer: "percentile",
      percentile: 75,
      valuePath: "value"
    }, values).value, 3.25);
    assert.equal(evaluateCalculationAggregation({
      id: "population-variance",
      dimensions: [],
      reducer: "variance_population",
      valuePath: "value"
    }, values).value, 1.25);
    assert.equal(evaluateCalculationAggregation({
      id: "sample-variance",
      dimensions: [],
      reducer: "variance_sample",
      valuePath: "value"
    }, values).value, 5 / 3);
    assert.equal(evaluateCalculationAggregation({
      id: "population-standard-deviation",
      dimensions: [],
      reducer: "standard_deviation_population",
      valuePath: "value"
    }, values).value, Math.sqrt(1.25));
    assert.equal(evaluateCalculationAggregation({
      id: "sample-standard-deviation",
      dimensions: [],
      reducer: "standard_deviation_sample",
      valuePath: "value"
    }, values).value, Math.sqrt(5 / 3));
  });

  it("applies custom statistics per deterministic bucket", () => {
    const result = evaluateCalculationAggregation({
      id: "median-by-zone",
      dimensions: [{ id: "zone", path: "zone" }],
      reducer: "median",
      valuePath: "wind"
    }, [
      { zone: "west", wind: 10 },
      { zone: "east", wind: 12 },
      { zone: "west", wind: 20 },
      { zone: "east", wind: 8 }
    ]);
    assert.deepEqual(result.value, {
      buckets: [
        { key: "east", value: 10 },
        { key: "west", value: 15 }
      ]
    });
  });

  it("fails invalid percentile and insufficient sample statistics", () => {
    assert.equal(evaluateCalculationAggregation({
      id: "invalid-percentile",
      dimensions: [],
      reducer: "percentile",
      percentile: 101,
      valuePath: "value"
    }, []).problems[0]?.code, "calculation_invalid_definition");
    assert.equal(evaluateCalculationAggregation({
      id: "missing-percentile",
      dimensions: [],
      reducer: "percentile",
      valuePath: "value"
    }, []).problems[0]?.code, "calculation_invalid_definition");
    assert.equal(evaluateCalculationAggregation({
      id: "sample-needs-two",
      dimensions: [],
      reducer: "variance_sample",
      valuePath: "value"
    }, [{ value: 1 }]).problems[0]?.code, "calculation_invalid_number");
  });

  it("fails closed for unsupported cardinality values and empty scalar extrema", () => {
    assert.equal(evaluateCalculationAggregation({
      id: "invalid-cardinality",
      dimensions: [],
      reducer: "cardinality",
      valuePath: "value"
    }, [{ value: { nested: true } }]).problems[0]?.code, "calculation_input_type_mismatch");
    assert.equal(evaluateCalculationAggregation({
      id: "empty-minimum",
      dimensions: [],
      reducer: "min",
      valuePath: "value"
    }, []).problems[0]?.code, "calculation_invalid_number");
  });

  it("buckets numbers, dates, and timestamps with deterministic ranges", () => {
    const numeric = evaluateCalculationAggregation({
      id: "numeric-buckets",
      dimensions: [{
        id: "speed",
        path: "speed",
        bucket: { kind: "number", method: "fixed_width", width: 5 }
      }],
      reducer: "count"
    }, [{ speed: 1 }, { speed: 4.9 }, { speed: 5 }, { speed: 12 }]);
    assert.deepEqual(numeric.value, {
      buckets: [
        { key: { min: 0, max: 5 }, value: 2 },
        { key: { min: 5, max: 10 }, value: 1 },
        { key: { min: 10, max: 15 }, value: 1 }
      ]
    });

    const dates = evaluateCalculationAggregation({
      id: "monthly-dates",
      dimensions: [{
        id: "serviceMonth",
        path: "serviceDate",
        bucket: { kind: "date", unit: "month" }
      }],
      reducer: "count"
    }, [
      { serviceDate: "2026-07-01" },
      { serviceDate: "2026-07-31" },
      { serviceDate: "2026-08-01" }
    ]);
    assert.deepEqual(dates.value, {
      buckets: [
        { key: { min: "2026-07-01", max: "2026-08-01" }, value: 2 },
        { key: { min: "2026-08-01", max: "2026-09-01" }, value: 1 }
      ]
    });

    const timestamps = evaluateCalculationAggregation({
      id: "hourly-observations",
      dimensions: [{
        id: "hour",
        path: "observedAt",
        bucket: { kind: "timestamp", unit: "hour", size: 2 }
      }],
      reducer: "count"
    }, [
      { observedAt: "2026-07-27T08:15:00.000Z" },
      { observedAt: "2026-07-27T09:59:59.000Z" },
      { observedAt: "2026-07-27T10:00:00.000Z" }
    ]);
    assert.deepEqual(timestamps.value, {
      buckets: [
        {
          key: {
            min: "2026-07-27T08:00:00.000Z",
            max: "2026-07-27T10:00:00.000Z"
          },
          value: 2
        },
        {
          key: {
            min: "2026-07-27T10:00:00.000Z",
            max: "2026-07-27T12:00:00.000Z"
          },
          value: 1
        }
      ]
    });
  });

  it("rejects invalid bucket definitions and temporal values", () => {
    assert.equal(evaluateCalculationAggregation({
      id: "bad-width",
      dimensions: [{
        id: "value",
        path: "value",
        bucket: { kind: "number", method: "fixed_width", width: 0 }
      }],
      reducer: "count"
    }, []).problems[0]?.code, "calculation_invalid_definition");
    assert.equal(evaluateCalculationAggregation({
      id: "bad-date",
      dimensions: [{
        id: "date",
        path: "date",
        bucket: { kind: "date", unit: "month" }
      }],
      reducer: "count"
    }, [{ date: "07/27/2026" }]).problems[0]?.code, "calculation_input_type_mismatch");
  });

  it("aggregates date and timestamp values with typed min, max, and average metrics", () => {
    assert.equal(evaluateCalculationAggregation({
      id: "latest-date",
      dimensions: [],
      reducer: "max",
      valuePath: "date",
      valueType: "date"
    }, [
      { date: "2026-07-27" },
      { date: "2026-07-29" }
    ]).value, "2026-07-29");
    assert.equal(evaluateCalculationAggregation({
      id: "average-date",
      dimensions: [],
      reducer: "average",
      valuePath: "date",
      valueType: "date"
    }, [
      { date: "2026-07-27" },
      { date: "2026-07-28" }
    ]).value, "2026-07-28");
    assert.equal(evaluateCalculationAggregation({
      id: "earliest-observation",
      dimensions: [],
      reducer: "min",
      valuePath: "observedAt",
      valueType: "timestamp"
    }, [
      { observedAt: "2026-07-27T09:00:00.000Z" },
      { observedAt: "2026-07-27T08:00:00.000Z" }
    ]).value, "2026-07-27T08:00:00.000Z");

    const grouped = evaluateCalculationAggregation({
      id: "latest-by-status",
      dimensions: [{ id: "status", path: "status" }],
      reducer: "max",
      valuePath: "observedAt",
      valueType: "timestamp"
    }, [
      { status: "active", observedAt: "2026-07-27T08:00:00.000Z" },
      { status: "active", observedAt: "2026-07-27T09:00:00.000Z" }
    ]);
    assert.deepEqual(grouped.value, {
      buckets: [{ key: "active", value: "2026-07-27T09:00:00.000Z" }]
    });
  });

  it("rejects invalid temporal aggregation values and unsupported reducer combinations", () => {
    assert.equal(evaluateCalculationAggregation({
      id: "invalid-timestamp",
      dimensions: [],
      reducer: "max",
      valuePath: "observedAt",
      valueType: "timestamp"
    }, [{ observedAt: "2026-07-27T08:00:00" }]).problems[0]?.code, "calculation_invalid_timestamp");
    assert.equal(evaluateCalculationAggregation({
      id: "invalid-temporal-sum",
      dimensions: [],
      reducer: "sum",
      valuePath: "date",
      valueType: "date"
    }, []).problems[0]?.code, "calculation_invalid_definition");
  });
});

function groupedBuckets(
  result: ReturnType<typeof evaluateCalculationAggregation>
): Array<{ key: unknown; value: number }> {
  assert.equal(result.ok, true);
  assert.equal(typeof result.value, "object");
  return (result.value as { buckets: Array<{ key: unknown; value: number }> }).buckets;
}
