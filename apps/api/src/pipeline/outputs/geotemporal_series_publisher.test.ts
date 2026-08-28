import { expect, test, vi } from "vitest";
import type {
  PipelineDeploymentArtifact,
  PipelineGeotemporalSeriesSyncOutputDefinition,
  PipelineProjectBinding
} from "#shared/pipeline";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { publishPipelineGeotemporalSeriesOutputs } from "./geotemporal_series_publisher.js";

const binding: PipelineProjectBinding = { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" };
const capabilities = { geotemporalSeriesSync: { enabled: true as const } };
const definition: PipelineGeotemporalSeriesSyncOutputDefinition = {
  syncId: "vessel-positions",
  title: "Vessel positions",
  sourceOutputId: "positions",
  seriesIdColumnKey: "series",
  timestampColumnKey: "observed_at",
  positionColumnKey: "position"
};
const artifact: PipelineDeploymentArtifact = {
  targetId: "positions",
  nodeKind: "output",
  datasetResourceId: "dataset-positions",
  datasetName: "positions",
  materializedAt: "2026-08-01T00:00:00Z",
  rowCount: 1,
  columns: [
    { key: "series", label: "Series", type: "String" },
    { key: "observed_at", label: "Observed", type: "Timestamp" },
    { key: "position", label: "Position", type: "GeoPoint" }
  ],
  rows: [["vessel-1", "2026-08-01T00:00:00Z", '{"type":"Point","coordinates":[103.85,1.29]}']],
  provenance: { provider: "pipeline", sourceIds: [], syncIds: [], security: { policyId: "licensed-source", markings: ["licensed", "source:vessel"] }, diagnostics: [] }
};

test("branch deployment returns evidence without mutating project resources", async () => {
  const createResource = vi.fn();
  const publications = await publishPipelineGeotemporalSeriesOutputs({
    projects: { createResource } as unknown as PlatformProjectService,
    binding,
    definitions: [definition],
    artifacts: [artifact],
    capabilities,
    actor: "builder",
    branchName: "feature/geo"
  });
  expect(createResource).not.toHaveBeenCalled();
  expect(publications[0]).toMatchObject({ status: "branchPreview", pointCount: 1, rejectedPointCount: 0 });
});

test("main deployment creates the governed sync and a Map-readable layer", async () => {
  const requests: Array<Record<string, unknown>> = [];
  const missing = Object.assign(new Error("missing"), { status: 404 });
  const projects = {
    getResource: vi.fn(async () => { throw missing; }),
    createResource: vi.fn(async (_projectId: string, request: Record<string, unknown>) => {
      requests.push(request);
      const resourceId = String(request.resourceId);
      return {
        resource: {
          ...request,
          projectId: "project-1",
          resourceId,
          files: resourceId === definition.syncId
            ? [{ fileId: "geojson-file-1", fileName: "vessel-positions.geojson" }]
            : undefined
        }
      };
    })
  } as unknown as PlatformProjectService;
  const publications = await publishPipelineGeotemporalSeriesOutputs({
    projects,
    binding,
    definitions: [definition],
    artifacts: [artifact],
    capabilities,
    actor: "builder",
    branchName: "main"
  });
  expect(requests.map((request) => request.resourceType)).toEqual([
    "geotemporal-series-sync",
    "runtime-map-layer"
  ]);
  expect(requests[1]?.metadata).toMatchObject({
    security: { policyId: "licensed-source", markings: ["licensed", "source:vessel"] },
    mapLayer: {
      source: { type: "geojson" }
    }
  });
  expect((requests[1]?.metadata as { mapLayer: { source: { data: string } } }).mapLayer.source.data)
    .toContain("/api/pipeline/geotemporal-series/vessel-positions/query?");
  expect(publications[0]).toMatchObject({ status: "built", mapLayerResourceId: "vessel-positions.map-layer" });
});

test("fails closed when an existing sync would change inherited security markings", async () => {
  const projects = {
    getResource: vi.fn(async (_projectId: string, resourceId: string) => ({ resource: {
      resourceId,
      resourceType: resourceId === definition.syncId ? "geotemporal-series-sync" : "runtime-map-layer",
      updatedAt: "2026-08-01T00:00:00Z",
      metadata: resourceId === definition.syncId
        ? { pipelineGeotemporalSeriesOwner: "pipeline-1:positions", security: { markings: ["public"] } }
        : { pipelineGeotemporalMapLayerOwner: "pipeline-1:positions", security: { markings: ["public"] } }
    } }))
  } as unknown as PlatformProjectService;
  await expect(publishPipelineGeotemporalSeriesOutputs({
    projects,
    binding,
    definitions: [definition],
    artifacts: [artifact],
    capabilities,
    actor: "builder",
    branchName: "main"
  })).rejects.toMatchObject({ status: 409 });
});

test("preflights every output before the first project resource lookup or write", async () => {
  const getResource = vi.fn();
  const createResource = vi.fn();
  const invalidArtifact = {
    ...artifact,
    targetId: "invalid-positions",
    datasetResourceId: "dataset-invalid-positions",
    rows: [["vessel-2", "2026-08-01T00:00:00Z", '{"type":"Point","coordinates":[200,1.29]}']]
  };

  await expect(publishPipelineGeotemporalSeriesOutputs({
    projects: { getResource, createResource } as unknown as PlatformProjectService,
    binding,
    definitions: [definition, { ...definition, syncId: "invalid-position-sync", sourceOutputId: "invalid-positions" }],
    artifacts: [artifact, invalidArtifact],
    capabilities,
    actor: "builder",
    branchName: "main"
  })).rejects.toThrow(/invalid GeoPoint/);
  expect(getResource).not.toHaveBeenCalled();
  expect(createResource).not.toHaveBeenCalled();
});
