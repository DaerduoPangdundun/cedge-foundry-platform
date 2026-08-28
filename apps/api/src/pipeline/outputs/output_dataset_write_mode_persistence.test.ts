import assert from "node:assert/strict";
import test from "node:test";
import { persistPipelineOutputDatasetArtifacts } from "./output_dataset_persistence.js";
import {
  outputWriteTestArtifact,
  outputWriteTestBinding,
  outputWriteTestService
} from "./output_dataset_write_mode_test_support.js";

test("always append reads active history and commits only the new CSV transaction", async () => {
  const state = outputWriteTestService();
  const first = await persistPipelineOutputDatasetArtifacts(
    state.api,
    outputWriteTestBinding,
    [outputWriteTestArtifact([["A", "first"]])],
    "tester",
    "execution-1"
  );
  const second = await persistPipelineOutputDatasetArtifacts(
    state.api,
    outputWriteTestBinding,
    [outputWriteTestArtifact([["B", "second"]])],
    "tester",
    "execution-2"
  );

  const resourceId = first[0]!.datasetResourceId!;
  assert.equal(state.appendCount(), 1);
  assert.equal(state.listedBranchName(), undefined);
  assert.equal(state.files.get(resourceId)?.length, 2);
  assert.deepEqual(second[0]?.rows, [["A", "first"], ["B", "second"]]);
  assert.equal(second[0]?.outputContract?.writeResult?.transactionType, "APPEND");
  assert.equal(second[0]?.outputContract?.writeResult?.activeRowCount, 2);
  assert.equal(
    (state.resources.get(resourceId)?.metadata?.pipelineOutput as { rowCount?: number }).rowCount,
    2
  );
  assert.equal(state.files.get(resourceId)?.at(-1)?.content.toString("utf8"), "ID,Value\nB,second\n");
});
