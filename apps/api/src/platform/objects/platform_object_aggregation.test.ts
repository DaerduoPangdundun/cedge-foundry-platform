import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectRecord } from "#shared/objects";
import { aggregatePlatformObjectRecords } from "./platform_object_query.js";

const records: PlatformObjectRecord[] = [
  record("one", "A", 2, "x"),
  record("two", "A", 4, "x"),
  record("three", "B", 8, "y"),
  record("four", "B", "invalid", null),
  record("five", "C", 20, "z")
];

describe("generic object aggregation", () => {
  it("aggregates the latest published time-series value inside the selected window", () => {
    const sensorRecords: PlatformObjectRecord[] = [
      {
        objectTypeId: "Sensor",
        objectId: "pond-a",
        properties: {},
        timeSeries: { properties: { oxygen: [
          { timestamp: "2026-08-01T00:00:00.000Z", value: 4 },
          { timestamp: "2026-08-01T01:00:00.000Z", value: 7 }
        ] } }
      },
      {
        objectTypeId: "Sensor",
        objectId: "pond-b",
        properties: {},
        timeSeries: { properties: { oxygen: [
          { timestamp: "2026-08-01T00:30:00.000Z", value: 5 },
          { timestamp: "2026-08-01T02:00:00.000Z", value: 9 }
        ] } }
      }
    ];
    const selection = {
      selectedTime: "2026-08-01T01:30:00.000Z",
      rangeStart: "2026-08-01T00:15:00.000Z",
      rangeEnd: "2026-08-01T01:30:00.000Z"
    };
    const response = aggregatePlatformObjectRecords(sensorRecords, {
      objectTypeId: "Sensor",
      groupBy: { kind: "values", propertyId: "oxygen", selection: "exact", timeSeries: selection },
      metric: { operation: "average", propertyId: "oxygen", timeSeries: selection },
      filterExpression: {
        kind: "time_series",
        propertyId: "oxygen",
        operator: "gte",
        value: 5,
        ...selection
      }
    });
    assert.equal(response.totalObjects, 2);
    assert.deepEqual(response.buckets.map((bucket) => [bucket.key, bucket.objectCount]), [
      [5, 1],
      [7, 1]
    ]);
  });

  it("computes every indexed metric without a domain-specific branch", () => {
    const expected: Record<string, Array<number | null>> = {
      count: [2, 2, 1],
      sum: [6, 8, 20],
      average: [3, 8, 20],
      median: [3, 8, 20],
      min: [2, 8, 20],
      max: [4, 8, 20],
      cardinality: [1, 1, 1]
    };
    for (const [operation, metricValues] of Object.entries(expected)) {
      const response = aggregatePlatformObjectRecords(records, {
        objectTypeId: "Measurement",
        groupBy: { kind: "values", propertyId: "group", selection: "exact" },
        metric: operation === "count"
          ? { operation }
          : {
              operation: operation as "sum" | "average" | "median" | "min" | "max" | "cardinality",
              propertyId: operation === "cardinality" ? "tag" : "value"
            },
        limit: 20
      });
      assert.equal(response.totalObjects, 5);
      assert.deepEqual(response.buckets.map((bucket) => bucket.metricValue), metricValues);
    }
  });

  it("computes ungrouped ObjectSet metrics as scalar values", () => {
    const expected: Record<string, number | null> = {
      count: 5,
      sum: 34,
      average: 8.5,
      median: 6,
      min: 2,
      max: 20,
      cardinality: 3
    };
    for (const [operation, value] of Object.entries(expected)) {
      const response = aggregatePlatformObjectRecords(records, {
        objectTypeId: "Measurement",
        metric: operation === "count"
          ? { operation }
          : {
              operation: operation as "sum" | "average" | "median" | "min" | "max" | "cardinality",
              propertyId: operation === "cardinality" ? "tag" : "value"
            }
      });
      assert.equal(response.totalObjects, 5);
      assert.equal(response.value, value);
      assert.deepEqual(response.buckets, []);
      assert.equal(response.groupBy, undefined);
    }
  });

  it("applies exact ObjectSet identity membership before aggregation", () => {
    const response = aggregatePlatformObjectRecords(records, {
      objectTypeId: "Measurement",
      filterExpression: {
        kind: "object_ids",
        objectIds: ["two", "five"]
      },
      metric: { operation: "sum", propertyId: "value" }
    });
    assert.equal(response.totalObjects, 2);
    assert.equal(response.value, 24);

    const excluded = aggregatePlatformObjectRecords(records, {
      objectTypeId: "Measurement",
      filterExpression: {
        kind: "not",
        clause: { kind: "object_ids", objectIds: ["two", "five"] }
      },
      metric: { operation: "count" }
    });
    assert.equal(excluded.totalObjects, 3);
    assert.equal(excluded.value, 3);
  });

  it("computes typed date and timestamp reducers without inferring from property names", () => {
    const temporalRecords: PlatformObjectRecord[] = [
      {
        objectTypeId: "Observation",
        objectId: "first",
        properties: {
          group: "A",
          observedDate: "2026-07-01",
          observedAt: "2026-07-01T00:00:00.000Z"
        }
      },
      {
        objectTypeId: "Observation",
        objectId: "second",
        properties: {
          group: "A",
          observedDate: "2026-07-03",
          observedAt: "2026-07-01T02:00:00.000Z"
        }
      },
      {
        objectTypeId: "Observation",
        objectId: "invalid",
        properties: {
          group: "B",
          observedDate: "not-a-date",
          observedAt: "not-a-timestamp"
        }
      }
    ];
    const dateAverage = aggregatePlatformObjectRecords(temporalRecords, {
      objectTypeId: "Observation",
      metric: {
        operation: "average",
        propertyId: "observedDate",
        valueType: "date"
      }
    });
    const timestampAverage = aggregatePlatformObjectRecords(temporalRecords, {
      objectTypeId: "Observation",
      metric: {
        operation: "average",
        propertyId: "observedAt",
        valueType: "timestamp"
      }
    });
    const groupedMinimum = aggregatePlatformObjectRecords(temporalRecords, {
      objectTypeId: "Observation",
      groupBy: { kind: "values", propertyId: "group", selection: "exact" },
      metric: {
        operation: "min",
        propertyId: "observedAt",
        valueType: "timestamp"
      }
    });

    assert.equal(dateAverage.value, "2026-07-02");
    assert.equal(timestampAverage.value, "2026-07-01T01:00:00.000Z");
    assert.deepEqual(groupedMinimum.buckets.map((bucket) => bucket.metricValue), [
      "2026-07-01T00:00:00.000Z",
      null
    ]);
  });

  it("uses min-inclusive max-exclusive ranges and keeps empty buckets", () => {
    const response = aggregatePlatformObjectRecords(records, {
      objectTypeId: "Measurement",
      groupBy: {
        kind: "ranges",
        propertyId: "value",
        ranges: [
          { min: 0, max: 5, label: "low" },
          { min: 5, max: 10, label: "medium" },
          { min: 10, max: 20, label: "high" },
          { min: 20, max: 30, label: "very-high" }
        ]
      },
      metric: { operation: "average", propertyId: "value" },
      limit: 20
    });
    assert.equal(response.totalObjects, 5);
    assert.deepEqual(response.buckets, [
      {
        key: { min: 0, max: 5, label: "low" },
        objectCount: 2,
        metricValue: 3
      },
      {
        key: { min: 5, max: 10, label: "medium" },
        objectCount: 1,
        metricValue: 8
      },
      {
        key: { min: 10, max: 20, label: "high" },
        objectCount: 0,
        metricValue: null
      },
      {
        key: { min: 20, max: 30, label: "very-high" },
        objectCount: 1,
        metricValue: 20
      }
    ]);
  });

  it("groups numeric properties into zero-anchored fixed-width buckets", () => {
    const response = aggregatePlatformObjectRecords(records, {
      objectTypeId: "Measurement",
      groupBy: { kind: "fixed_width", propertyId: "value", width: 5 },
      metric: { operation: "count" },
      limit: 20
    });

    assert.deepEqual(response.buckets, [
      { key: { min: 0, max: 5 }, objectCount: 2, metricValue: 2 },
      { key: { min: 5, max: 10 }, objectCount: 1, metricValue: 1 },
      { key: { min: 20, max: 25 }, objectCount: 1, metricValue: 1 }
    ]);
  });

  it("uses the shared UTC calendar kernel for date and timestamp buckets", () => {
    const temporalRecords: PlatformObjectRecord[] = [
      {
        objectTypeId: "Observation",
        objectId: "first",
        properties: {
          observedDate: "2026-07-31",
          observedAt: "2026-07-31T23:30:00.000-02:00"
        }
      },
      {
        objectTypeId: "Observation",
        objectId: "second",
        properties: {
          observedDate: "2026-08-01",
          observedAt: "2026-08-01T02:10:00.000Z"
        }
      },
      {
        objectTypeId: "Observation",
        objectId: "invalid",
        properties: {
          observedDate: "2026-02-30",
          observedAt: "not-a-timestamp"
        }
      }
    ];
    const dates = aggregatePlatformObjectRecords(temporalRecords, {
      objectTypeId: "Observation",
      groupBy: {
        kind: "temporal",
        propertyId: "observedDate",
        valueType: "date",
        unit: "month"
      },
      metric: { operation: "count" },
      limit: 20
    });
    const timestamps = aggregatePlatformObjectRecords(temporalRecords, {
      objectTypeId: "Observation",
      groupBy: {
        kind: "temporal",
        propertyId: "observedAt",
        valueType: "timestamp",
        unit: "hour",
        size: 2
      },
      metric: { operation: "count" },
      limit: 20
    });

    assert.deepEqual(dates.buckets, [
      {
        key: { min: "2026-07-01", max: "2026-08-01" },
        objectCount: 1,
        metricValue: 1
      },
      {
        key: { min: "2026-08-01", max: "2026-09-01" },
        objectCount: 1,
        metricValue: 1
      }
    ]);
    assert.deepEqual(timestamps.buckets, [
      {
        key: {
          min: "2026-08-01T00:00:00.000Z",
          max: "2026-08-01T02:00:00.000Z"
        },
        objectCount: 1,
        metricValue: 1
      },
      {
        key: {
          min: "2026-08-01T02:00:00.000Z",
          max: "2026-08-01T04:00:00.000Z"
        },
        objectCount: 1,
        metricValue: 1
      }
    ]);
  });

  it("distinguishes the 1,000 top-values cap from exact values", () => {
    const highCardinality = Array.from({ length: 1_002 }, (_, index) =>
      record(`record-${index}`, `group-${String(index).padStart(4, "0")}`, index, `tag-${index}`));
    const top = aggregatePlatformObjectRecords(highCardinality, {
      objectTypeId: "Measurement",
      groupBy: { kind: "values", propertyId: "group", selection: "top" },
      metric: { operation: "count" },
      limit: 2_000
    });
    const exact = aggregatePlatformObjectRecords(highCardinality, {
      objectTypeId: "Measurement",
      groupBy: { kind: "values", propertyId: "group", selection: "exact" },
      metric: { operation: "count" },
      limit: 2_000
    });
    assert.equal(top.buckets.length, 1_000);
    assert.equal(exact.buckets.length, 1_002);
  });

  it("segments every primary bucket by a second searchable property", () => {
    const response = aggregatePlatformObjectRecords(records, {
      objectTypeId: "Measurement",
      groupBy: { kind: "values", propertyId: "group", selection: "exact" },
      segmentBy: { kind: "values", propertyId: "tag", selection: "top" },
      metric: { operation: "count" },
      limit: 20
    });
    assert.deepEqual(response.buckets, [
      {
        key: "A",
        objectCount: 2,
        metricValue: null,
        segments: [{ key: "x", objectCount: 2, metricValue: 2 }]
      },
      {
        key: "B",
        objectCount: 1,
        metricValue: null,
        segments: [{ key: "y", objectCount: 1, metricValue: 1 }]
      },
      {
        key: "C",
        objectCount: 1,
        metricValue: null,
        segments: [{ key: "z", objectCount: 1, metricValue: 1 }]
      }
    ]);
  });

  it("buckets array properties by distinct elements and deduplicates segmented object counts", () => {
    const arrayRecords: PlatformObjectRecord[] = [
      {
        objectTypeId: "Measurement",
        objectId: "array-one",
        properties: {
          groups: ["A", "B", "A"],
          tags: ["x", "y", "x"]
        }
      },
      {
        objectTypeId: "Measurement",
        objectId: "array-two",
        properties: {
          groups: ["A"],
          tags: ["y"]
        }
      },
      {
        objectTypeId: "Measurement",
        objectId: "array-empty",
        properties: {
          groups: [],
          tags: ["z"]
        }
      }
    ];
    const response = aggregatePlatformObjectRecords(arrayRecords, {
      objectTypeId: "Measurement",
      groupBy: { kind: "values", propertyId: "groups", selection: "exact" },
      segmentBy: { kind: "values", propertyId: "tags", selection: "exact" },
      metric: { operation: "count" },
      limit: 20
    });

    assert.equal(response.totalObjects, 3);
    assert.deepEqual(response.buckets, [
      {
        key: "A",
        objectCount: 2,
        metricValue: null,
        segments: [
          { key: "y", objectCount: 2, metricValue: 2 },
          { key: "x", objectCount: 1, metricValue: 1 }
        ]
      },
      {
        key: "B",
        objectCount: 1,
        metricValue: null,
        segments: [
          { key: "x", objectCount: 1, metricValue: 1 },
          { key: "y", objectCount: 1, metricValue: 1 }
        ]
      }
    ]);
  });
});

function record(
  objectId: string,
  group: string,
  value: number | string,
  tag: string | null
): PlatformObjectRecord {
  return {
    objectTypeId: "Measurement",
    objectId,
    properties: { group, value, tag }
  };
}
