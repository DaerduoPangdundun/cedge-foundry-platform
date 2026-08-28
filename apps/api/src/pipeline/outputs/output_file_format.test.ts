import assert from "node:assert/strict";
import test from "node:test";
import { outputWriteTestArtifact } from "./output_dataset_write_mode_test_support.js";
import {
  pipelineOutputArtifactBuffer,
  pipelineOutputArtifactFile,
  pipelineOutputFileRows,
  validatePipelineOutputArtifactFormat
} from "./output_file_format.js";

test("Pipeline Dataset output serializes and reads a real Parquet file", async () => {
  const artifact = outputWriteTestArtifact([], { writeFormat: "parquet" });
  artifact.columns = [
    { key: "part", label: "Part", type: "String" },
    { key: "quantity", label: "Quantity", type: "Long" },
    { key: "cost", label: "Cost", type: "Double" },
    { key: "released", label: "Released", type: "Boolean" },
    { key: "business_date", label: "Business date", type: "Date" },
    { key: "updated_at", label: "Updated at", type: "Timestamp" }
  ];
  artifact.rows = [["P-100", "42", "12.5", "true", "2026-08-01", "2026-08-01T08:15:30.000Z"]];
  artifact.rowCount = artifact.rows.length;

  const file = await pipelineOutputArtifactFile(artifact, "output");
  const content = Buffer.from(file.contentBase64, "base64");
  const directContent = await pipelineOutputArtifactBuffer(artifact, "parquet");

  assert.equal(file.fileName, "Parts.parquet");
  assert.equal(file.mimeType, "application/vnd.apache.parquet");
  assert.equal(content.subarray(0, 4).toString("ascii"), "PAR1");
  assert.equal(content.subarray(-4).toString("ascii"), "PAR1");
  assert.deepEqual(directContent, content);
  assert.deepEqual(await pipelineOutputFileRows(content, file.fileName, artifact.columns), [[
    "P-100", "42", "12.5", "true", "2026-08-01T00:00:00.000Z", "2026-08-01T08:15:30.000Z"
  ]]);
});

test("Pipeline Dataset output preserves UTF-8 CSV as the backwards-compatible default", async () => {
  const artifact = outputWriteTestArtifact([["P-100", "quoted, value"]]);
  const file = await pipelineOutputArtifactFile(artifact, "output");

  assert.equal(file.fileName, "Parts.csv");
  assert.equal(file.mimeType, "text/csv");
  assert.equal(Buffer.from(file.contentBase64, "base64").toString("utf8"), "ID,Value\nP-100,\"quoted, value\"\n");
});

test("Pipeline Dataset output rejects unsupported Parquet column contracts before persistence", async () => {
  const artifact = outputWriteTestArtifact([["{}"]], { writeFormat: "parquet" });
  artifact.columns = [{ key: "payload", label: "Payload", type: "struct" }];

  await assert.rejects(
    pipelineOutputArtifactFile(artifact, "output"),
    /does not support column payload type struct/
  );
  assert.throws(
    () => validatePipelineOutputArtifactFormat(artifact, "parquet"),
    /does not support column payload type struct/
  );
});
