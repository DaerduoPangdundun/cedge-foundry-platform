import assert from "node:assert/strict";
import test from "node:test";
import { persistPipelineOutputDatasetArtifacts } from "./output_dataset_persistence.js";
import {
  outputWriteTestArtifact,
  outputWriteTestBinding,
  outputWriteTestService
} from "./output_dataset_write_mode_test_support.js";

const primaryKeyExpectation = [{
  id: "primary-key",
  kind: "primaryKey" as const,
  columnKeys: ["id"]
}];

test("append builds validate expectations against active history before persistence", async () => {
  const state = outputWriteTestService();
  const first = await persistPipelineOutputDatasetArtifacts(
    state.api,
    outputWriteTestBinding,
    [outputWriteTestArtifact(
      [["A", "first"], ["B", "second"]],
      { expectations: primaryKeyExpectation }
    )],
    "tester",
    "execution-1"
  );
  const resourceId = first[0]!.datasetResourceId!;

  await assert.rejects(
    () => persistPipelineOutputDatasetArtifacts(
      state.api,
      outputWriteTestBinding,
      [outputWriteTestArtifact(
        [["B", "replacement"]],
        { expectations: primaryKeyExpectation }
      )],
      "tester",
      "execution-2"
    ),
    (error: unknown) => {
      assert.equal((error as { status?: number }).status, 422);
      return /duplicate primary keys/.test((error as Error).message);
    }
  );

  assert.equal(state.appendCount(), 0);
  assert.equal(state.files.get(resourceId)?.length, 1);
  assert.equal(
    (state.resources.get(resourceId)?.metadata?.pipelineOutput as { rowCount?: number }).rowCount,
    2
  );
});

test("successful persisted evidence reports the complete checked row count", async () => {
  const state = outputWriteTestService();
  const [result] = await persistPipelineOutputDatasetArtifacts(
    state.api,
    outputWriteTestBinding,
    [outputWriteTestArtifact(
      [["A", "first"], ["B", "second"]],
      {
        expectations: [
          ...primaryKeyExpectation,
          { id: "minimum", kind: "rowCountMinimum", threshold: 2 }
        ]
      }
    )],
    "tester",
    "execution-1"
  );

  assert.deepEqual(
    result?.outputContract?.expectations.map((expectation) => expectation.checkedRowCount),
    [2, 2]
  );
});
