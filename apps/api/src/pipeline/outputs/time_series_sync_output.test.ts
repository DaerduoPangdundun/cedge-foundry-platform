import assert from "node:assert/strict";
import test from "node:test";
import type {
  PipelineDeploymentArtifact,
  PipelineProjectBinding,
  PipelineTimeSeriesSyncOutputDefinition
} from "#shared/pipeline";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  publishPipelineTimeSeriesSyncOutputs,
  validatePipelineTimeSeriesSyncOutputs
} from "./time_series_sync_output.js";

const binding: PipelineProjectBinding = { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" };

function artifact(rows: string[][] = [["engine-1", "2026-08-01T00:00:00Z", "42.5"]]): PipelineDeploymentArtifact {
  return {
    targetId: "measurements",
    nodeKind: "output",
    datasetResourceId: "dataset-measurements",
    datasetName: "measurements",
    materializedAt: "2026-08-01T00:00:00.000Z",
    rowCount: rows.length,
    columns: [
      { key: "series", label: "Series", type: "String" },
      { key: "observed_at", label: "Observed at", type: "Timestamp" },
      { key: "reading", label: "Reading", type: "Double" }
    ],
    rows,
    provenance: { provider: "pipeline", sourceIds: [], syncIds: [], security: { markings: [] }, diagnostics: [] }
  };
}

function definition(): PipelineTimeSeriesSyncOutputDefinition {
  return {
    syncId: "engine-temperature-sync",
    title: "Engine temperature",
    sourceOutputId: "measurements",
    seriesIdColumnKey: "series",
    timestampColumnKey: "observed_at",
    valueColumnKey: "reading",
    optimizedBuild: true
  };
}

test("branch deployment validates a time series contract without creating a resource", async () => {
  let created = false;
  const projects = { createResource: async () => { created = true; return {} as never; } } as unknown as PlatformProjectService;
  const [publication] = await publishPipelineTimeSeriesSyncOutputs({
    projects,
    binding,
    branchName: "feature/time-series",
    definitions: [definition()],
    artifacts: [artifact()],
    actor: "builder"
  });
  assert.equal(created, false);
  assert.equal(publication?.status, "branchPreview");
  assert.equal(publication?.seriesCount, 1);
  assert.equal(publication?.pointCount, 1);
});

test("main deployment creates a governed sync resource and optimized projection", async () => {
  let request: Record<string, unknown> | undefined;
  const missing = Object.assign(new Error("missing"), { status: 404 });
  const projects = {
    getResource: async () => { throw missing; },
    createResource: async (_projectId: string, value: Record<string, unknown>) => {
      request = value;
      return {} as never;
    }
  } as unknown as PlatformProjectService;
  const [publication] = await publishPipelineTimeSeriesSyncOutputs({
    projects,
    binding,
    branchName: "main",
    definitions: [definition()],
    artifacts: [artifact([
      ["engine-2", "2026-08-01T00:00:02Z", "12"],
      ["engine-1", "2026-08-01T00:00:01Z", "42"]
    ])],
    actor: "builder"
  });
  assert.equal(request?.resourceId, "engine-temperature-sync");
  assert.equal(request?.resourceType, "time-series-sync");
  assert.deepEqual(request?.tags, ["time-series", "pipeline-output"]);
  const metadata = request?.metadata as Record<string, unknown>;
  assert.equal(metadata.sourceDatasetResourceId, "dataset-measurements");
  assert.equal(metadata.seriesCount, 2);
  assert.equal(publication?.status, "built");
  assert.equal(publication?.pointCount, 2);
  const files = request?.files as Array<{ contentBase64: string }>;
  assert.match(Buffer.from(files[0]!.contentBase64, "base64").toString("utf8"), /^Series ID,Timestamp,Value\nengine-1,/);
});

test("sync validation rejects duplicate points and long timestamps without units", () => {
  assert.throws(
    () => validatePipelineTimeSeriesSyncOutputs(binding, [definition()], [artifact([
      ["engine-1", "2026-08-01T00:00:00Z", "1"],
      ["engine-1", "2026-08-01T00:00:00Z", "2"]
    ])]),
    /duplicate point/
  );
  const longArtifact = artifact();
  longArtifact.columns[1] = { key: "observed_at", label: "Observed at", type: "Long" };
  longArtifact.rows = [["engine-1", "1722470400000", "1"]];
  assert.throws(
    () => validatePipelineTimeSeriesSyncOutputs(binding, [definition()], [longArtifact]),
    /requires a unit/
  );
});
