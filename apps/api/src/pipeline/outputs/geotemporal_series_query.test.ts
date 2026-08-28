import { expect, test } from "vitest";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { queryPipelineGeotemporalSeries } from "./geotemporal_series_query.js";

const features = [
  feature("vessel-1", "2026-08-01T00:00:00Z", 103.8, 1.2),
  feature("vessel-1", "2026-08-01T01:00:00Z", 103.9, 1.3),
  feature("vessel-2", "2026-08-01T00:30:00Z", 120, 10)
];

function feature(seriesId: string, timestamp: string, longitude: number, latitude: number) {
  return {
    type: "Feature",
    id: `${seriesId}:${timestamp}`,
    geometry: { type: "Point", coordinates: [longitude, latitude] },
    properties: { seriesId, timestamp }
  };
}

function projects(
  owner = "pipeline-1:positions",
  queryFeatures = features,
  metadata: Record<string, unknown> = {}
) {
  return {
    getResource: async () => ({ resource: {
      resourceId: "vessel-positions",
      resourceType: "geotemporal-series-sync",
      metadata: { pipelineGeotemporalSeriesOwner: owner, ...metadata }
    } }),
    listResourceFiles: async () => ({
      items: [{ fileId: "file-1", fileName: "vessel-positions.geojson" }],
      page: { limit: 100, nextCursor: null },
    }),
    readResourceFile: async () => ({ content: Buffer.from(JSON.stringify({ type: "FeatureCollection", features: queryFeatures })) })
  } as unknown as PlatformProjectService;
}

test("queries a Pipeline-owned geotemporal index by bbox and latest series point", async () => {
  const result = await queryPipelineGeotemporalSeries({
    projects: projects(),
    projectId: "project-1",
    pipelineResourceId: "pipeline-1",
    syncId: "vessel-positions",
    query: new URLSearchParams({ bbox: "103,1,104,2", latest: "true" })
  });
  expect(result).toMatchObject({ matched: 1, returned: 1, truncated: false });
  expect(result.data.features[0]?.properties.timestamp).toBe("2026-08-01T01:00:00Z");
});

test("fails closed when the sync is owned by another Pipeline", async () => {
  await expect(queryPipelineGeotemporalSeries({
    projects: projects("pipeline-2:positions"),
    projectId: "project-1",
    pipelineResourceId: "pipeline-1",
    syncId: "vessel-positions",
    query: new URLSearchParams()
  })).rejects.toMatchObject({ status: 403 });
});

test("applies latest and TTL semantics to long timestamps using the published unit", async () => {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const longFeatures = [
    feature("vessel-1", String(nowSeconds - 3600), 103.8, 1.2),
    feature("vessel-1", String(nowSeconds - 60), 103.9, 1.3)
  ];
  const result = await queryPipelineGeotemporalSeries({
    projects: projects("pipeline-1:positions", longFeatures, {
      mapping: { timestampUnit: "seconds" },
      ttlSeconds: 7200
    }),
    projectId: "project-1",
    pipelineResourceId: "pipeline-1",
    syncId: "vessel-positions",
    query: new URLSearchParams({ latest: "true", from: new Date((nowSeconds - 1800) * 1000).toISOString() })
  });
  expect(result.data.features).toHaveLength(1);
  expect(result.data.features[0]?.properties.timestamp).toBe(String(nowSeconds - 60));
});
