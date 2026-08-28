import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectRecord } from "#shared/objects";
import {
  downsamplePlatformObjectTimeSeries,
  projectPlatformObjectQueryTimeSeries
} from "./platform_object_time_series_projection.js";

describe("platform object time-series projection", () => {
  it("bounds each property with real samples while preserving endpoints", () => {
    const samples = Array.from({ length: 6 }, (_, index) => ({
      timestamp: `2026-07-25T00:00:0${index}.000Z`,
      value: index
    }));
    assert.deepEqual(
      downsamplePlatformObjectTimeSeries(samples, 3),
      [samples[0], samples[3], samples[5]]
    );
    assert.deepEqual(downsamplePlatformObjectTimeSeries(samples, 1), [samples[5]]);
    assert.equal(downsamplePlatformObjectTimeSeries(samples, 6), samples);
  });

  it("reports whether the requested projection truncated any property", () => {
    const record: PlatformObjectRecord = {
      objectTypeId: "Vessel",
      objectId: "vessel-1",
      properties: {},
      timeSeries: {
        properties: {
          latitude: Array.from({ length: 5 }, (_, index) => ({
            timestamp: `2026-07-25T00:00:0${index}.000Z`,
            value: index
          })),
          speed: [{
            timestamp: "2026-07-25T00:00:00.000Z",
            value: 12
          }]
        }
      }
    };
    const response = projectPlatformObjectQueryTimeSeries({
      ok: true,
      kind: "object_query",
      generatedAt: "2026-07-25T00:00:00.000Z",
      total: 1,
      items: [record], page: { limit: Math.max(1, [record].length), nextCursor: null }
    }, 3);
    assert.equal(response.timeSeriesProjection?.buckets, 3);
    assert.equal(response.timeSeriesProjection?.truncated, true);
    assert.deepEqual(
      response.items[0]?.timeSeries?.properties.latitude.map((sample) => sample.value),
      [0, 2, 4]
    );
    assert.equal(response.items[0]?.timeSeries?.properties.speed.length, 1);
  });
});
