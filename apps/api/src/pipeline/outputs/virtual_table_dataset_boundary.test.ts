import { describe, expect, it, vi } from "vitest";
import type { PipelineDeploymentArtifact } from "#shared/pipeline";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { applyPipelineOutputContracts } from "./output_contract.js";
import { persistPipelineOutputDatasetArtifacts } from "./output_dataset_persistence.js";

describe("Pipeline Virtual Table Dataset boundary", () => {
  it("never applies Dataset settings or writes a Dataset resource", async () => {
    const artifact = virtualTableArtifact();
    expect(applyPipelineOutputContracts([artifact], {
      [artifact.targetId]: { schema: { mode: "configured", columns: [] }, writeFormat: "csv" }
    })).toEqual([artifact]);

    const projects = new Proxy({}, {
      get: () => vi.fn(() => { throw new Error("Dataset persistence must not be called"); })
    }) as PlatformProjectService;
    await expect(persistPipelineOutputDatasetArtifacts(
      projects,
      { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" },
      [artifact],
      "operator",
      "execution-1"
    )).resolves.toEqual([artifact]);
  });
});

function virtualTableArtifact(): PipelineDeploymentArtifact {
  return {
    targetId: "local-output:orders",
    nodeKind: "localOutput",
    datasetName: "External orders",
    materializedAt: "2026-08-01T00:00:00.000Z",
    rowCount: 0,
    columns: [],
    rows: [],
    virtualTableOutput: {
      virtualTableId: "external-orders",
      title: "External orders",
      sourceId: "source-snowflake",
      locator: { kind: "database_table", database: "OPS", schema: "PUBLIC", table: "ORDERS" }
    },
    provenance: { provider: "test", sourceIds: [], syncIds: [], security: { markings: [] }, diagnostics: [] }
  };
}
