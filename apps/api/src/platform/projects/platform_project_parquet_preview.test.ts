import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformProjectService } from "./platform_project_contract.js";
import { outputWriteTestArtifact } from "../../pipeline/outputs/output_dataset_write_mode_test_support.js";
import { pipelineOutputArtifactFile } from "../../pipeline/outputs/output_file_format.js";
import { readPlatformProjectParquetPreview } from "./platform_project_parquet_preview.js";

test("project Dataset preview returns bounded rows and typed columns from Parquet", async () => {
  const artifact = outputWriteTestArtifact([], { writeFormat: "parquet" });
  artifact.columns = [
    { key: "part", label: "Part", type: "String" },
    { key: "quantity", label: "Quantity", type: "Integer" },
    { key: "released", label: "Released", type: "Boolean" }
  ];
  artifact.rows = [["P-1", "10", "true"], ["P-2", "20", "false"]];
  const encoded = await pipelineOutputArtifactFile(artifact, "output");
  const projects = {
    readResourceFile: async () => ({
      file: {
        fileName: encoded.fileName,
        mimeType: encoded.mimeType
      },
      content: Buffer.from(encoded.contentBase64, "base64")
    })
  } as unknown as PlatformProjectService;

  const preview = await readPlatformProjectParquetPreview({
    projects,
    projectId: "project-1",
    resourceId: "dataset-1",
    fileId: "file-1",
    access: { actor: "builder", organizationId: "org-1", spaceId: "space-1" },
    limit: 1
  });

  assert.deepEqual(preview.columns, [
    { id: "part", label: "part", type: "string" },
    { id: "quantity", label: "quantity", type: "integer" },
    { id: "released", label: "released", type: "boolean" }
  ]);
  assert.deepEqual(preview.rows, [{ part: "P-1", quantity: "10", released: "true" }]);
  assert.equal(preview.totalRows, 2);
});
