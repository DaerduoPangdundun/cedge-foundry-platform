import assert from "node:assert/strict";
import test from "node:test";
import { persistPipelineOutputDatasetArtifacts } from "./output_dataset_persistence.js";
import {
  outputWriteTestArtifact,
  outputWriteTestBinding,
  outputWriteTestService
} from "./output_dataset_write_mode_test_support.js";

test("changing from CSV to Parquet on the next deployment preserves governed append history", async () => {
  const state = outputWriteTestService();
  const first = outputWriteTestArtifact([["A", "first"]], {
    writeFormat: "csv",
    writeMode: "alwaysAppend"
  });
  const second = outputWriteTestArtifact([["B", "second"]], {
    writeFormat: "parquet",
    writeMode: "alwaysAppend"
  });
  second.materializedAt = "2026-08-01T01:00:00.000Z";

  await persistPipelineOutputDatasetArtifacts(
    state.api,
    outputWriteTestBinding,
    [first],
    "builder",
    "execution-parquet-1"
  );
  const [persisted] = await persistPipelineOutputDatasetArtifacts(
    state.api,
    outputWriteTestBinding,
    [second],
    "builder",
    "execution-parquet-2"
  );

  const storedFiles = [...state.files.values()][0] ?? [];
  assert.equal(storedFiles.length, 2);
  assert.ok(storedFiles[0]?.fileName.endsWith(".csv"));
  assert.ok(storedFiles[1]?.fileName.endsWith(".parquet"));
  assert.equal(storedFiles[1]?.content.subarray(0, 4).toString("ascii"), "PAR1");
  assert.deepEqual(persisted?.rows, [["A", "first"], ["B", "second"]]);
  assert.equal(persisted?.outputContract?.writeResult?.transactionType, "APPEND");
  assert.equal(persisted?.outputContract?.writeResult?.previousRowCount, 1);
});
