import assert from "node:assert/strict";
import test from "node:test";
import { persistPipelineOutputDatasetArtifacts } from "./output_dataset_persistence.js";
import { PIPELINE_OUTPUT_HISTORY_FILE_READ_CONCURRENCY } from "./output_dataset_history.js";
import {
  outputWriteTestArtifact,
  outputWriteTestBinding,
  outputWriteTestService
} from "./output_dataset_write_mode_test_support.js";

test("eligible Default writes persist only the incremental CSV transaction", async () => {
  const state = outputWriteTestService();
  const first = await persistPipelineOutputDatasetArtifacts(
    state.api,
    outputWriteTestBinding,
    [outputWriteTestArtifact([["A", "first"]], { writeMode: "default" })],
    "tester",
    "execution-1"
  );
  const evidence = {
    previousBuildAt: "2026-07-31T00:00:00.000Z",
    incrementalSyncIds: ["sync-parts"],
    runs: [],
    appendEligible: true,
    deltaMaterialized: true,
    reasons: ["complete APPEND evidence"]
  };
  const second = await persistPipelineOutputDatasetArtifacts(
    state.api,
    outputWriteTestBinding,
    [outputWriteTestArtifact([["B", "second"]], {
      writeMode: "default",
      defaultWriteModeEvidence: evidence
    })],
    "tester",
    "execution-2"
  );

  const resourceId = first[0]!.datasetResourceId!;
  assert.equal(state.appendCount(), 1);
  assert.equal(state.files.get(resourceId)?.length, 2);
  assert.deepEqual(second[0]?.rows, [["A", "first"], ["B", "second"]]);
  assert.equal(second[0]?.outputContract?.writeResult?.transactionType, "APPEND");
  const metadata = state.resources.get(resourceId)?.metadata?.pipelineOutput as {
    defaultWriteModeEvidence?: { appendEligible?: boolean };
  };
  assert.equal(metadata.defaultWriteModeEvidence?.appendEligible, true);
  assert.equal(state.files.get(resourceId)?.at(-1)?.content.toString("utf8"), "ID,Value\nB,second\n");
});

test("eligible Default writes bound historical file reads and preserve file order", async () => {
  let activeReads = 0;
  let peakReads = 0;
  const state = outputWriteTestService({
    onReadResourceFile: async () => {
      activeReads += 1;
      peakReads = Math.max(peakReads, activeReads);
      await Promise.resolve();
      activeReads -= 1;
    }
  });
  const first = await persistPipelineOutputDatasetArtifacts(
    state.api,
    outputWriteTestBinding,
    [outputWriteTestArtifact([["A", "first"]], { writeMode: "default" })],
    "tester",
    "execution-1"
  );
  const resourceId = first[0]!.datasetResourceId!;
  for (let index = 0; index < PIPELINE_OUTPUT_HISTORY_FILE_READ_CONCURRENCY + 2; index += 1) {
    await state.api.appendResourceFiles!("project-1", resourceId, {
      files: [{
        fileName: `history-${index}.csv`,
        contentBase64: Buffer.from(`ID,Value\n${index},history-${index}\n`).toString("base64")
      }]
    });
  }
  peakReads = 0;
  const evidence = {
    previousBuildAt: "2026-07-31T00:00:00.000Z",
    incrementalSyncIds: ["sync-parts"],
    runs: [],
    appendEligible: true,
    deltaMaterialized: true,
    reasons: ["complete APPEND evidence"]
  };
  const persisted = await persistPipelineOutputDatasetArtifacts(
    state.api,
    outputWriteTestBinding,
    [outputWriteTestArtifact([["Z", "latest"]], {
      writeMode: "default",
      defaultWriteModeEvidence: evidence
    })],
    "tester",
    "execution-2"
  );

  assert.equal(peakReads, PIPELINE_OUTPUT_HISTORY_FILE_READ_CONCURRENCY);
  assert.equal(persisted[0]?.rows.length, PIPELINE_OUTPUT_HISTORY_FILE_READ_CONCURRENCY + 4);
  assert.deepEqual(persisted[0]?.rows.slice(0, 3), [
    ["A", "first"],
    ["0", "history-0"],
    ["1", "history-1"]
  ]);
});
