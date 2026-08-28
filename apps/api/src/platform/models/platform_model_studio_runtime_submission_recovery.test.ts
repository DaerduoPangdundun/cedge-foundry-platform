import assert from "node:assert/strict";
import { test } from "node:test";
import { seedTrainingJob } from "./platform_model_studio_seed.js";
import { modelRuntimeDescriptor } from "./platform_model_studio_runtime.js";
import {
  refreshTrainingJobFromRuntime,
  submitTrainingJobToRuntime,
  type ModelStudioRuntimeClient
} from "./platform_model_studio_runtime_submission.js";

const runtime = modelRuntimeDescriptor({
  MODEL_RUNTIME_URL: "https://runtime.test",
  MODEL_RUNTIME_FRAMEWORKS: "sklearn",
  MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED: "true"
} as NodeJS.ProcessEnv);

test("Model Studio recovers a lost submission acknowledgement through the stable job id", async () => {
  const job = {
    ...seedTrainingJob(),
    jobId: "train-recovery",
    status: "queued" as const,
    runtimeJobRef: undefined
  };
  const lookedUp: string[] = [];
  const client: ModelStudioRuntimeClient = {
    getRuntime: async () => ({ executionMode: "training_worker", trainingExecutionSupported: true, frameworks: ["sklearn"] }),
    submitTrainingJob: async () => {
      throw new Error("connection reset after upload");
    },
    getTrainingJob: async (_endpoint, runtimeJobId) => {
      lookedUp.push(runtimeJobId);
      return {
        runtimeJobId,
        status: "running",
        diagnostics: ["Runtime confirms the job is running."]
      };
    }
  };

  const recovered = await submitTrainingJobToRuntime(
    job,
    runtime,
    client,
    "2026-07-22T08:00:00.000Z"
  );

  assert.deepEqual(lookedUp, [job.jobId]);
  assert.equal(recovered.status, "running");
  assert.equal(recovered.runtimeJobRef, job.jobId);
  assert.match(recovered.diagnostics.join("\n"), /acknowledgement was lost/);
  assert.match(recovered.diagnostics.join("\n"), /Recovered the training job/);
});

test("Model Studio rejects a runtime success that has no immutable artifact digest", async () => {
  const running = {
    ...seedTrainingJob(),
    status: "running" as const,
    runtimeJobRef: "runtime-no-digest"
  };
  const refreshed = await refreshTrainingJobFromRuntime(running, runtime, {
    getRuntime: async () => ({ executionMode: "training_worker", trainingExecutionSupported: true, frameworks: ["sklearn"] }),
    submitTrainingJob: async () => { throw new Error("must not be called"); },
    getTrainingJob: async () => ({ runtimeJobId: "runtime-no-digest", status: "succeeded" })
  }, "2026-07-22T08:30:00.000Z");

  assert.equal(refreshed.status, "failed");
  assert.match(refreshed.diagnostics.join("\n"), /without an immutable artifact digest/);
});

test("Model Studio rejects runtime Dataset evidence that does not match the training task", async () => {
  const running = {
    ...seedTrainingJob(),
    status: "running" as const,
    runtimeJobRef: "runtime-wrong-dataset"
  };
  const refreshed = await refreshTrainingJobFromRuntime(running, runtime, {
    getRuntime: async () => ({ executionMode: "training_worker", trainingExecutionSupported: true, frameworks: ["sklearn"] }),
    submitTrainingJob: async () => { throw new Error("must not be called"); },
    getTrainingJob: async () => ({
      runtimeJobId: "runtime-wrong-dataset",
      status: "succeeded",
      artifactDigest: "a".repeat(64),
      datasetEvidence: {
        input: {
          projectId: running.inputDataset.projectId!,
          resourceId: "another-training-dataset",
          fileId: "training.csv",
          sha256: "b".repeat(64)
        },
        evaluation: {
          projectId: running.evaluationDataset!.projectId!,
          resourceId: running.evaluationDataset!.resourceId!,
          fileId: "evaluation.csv",
          sha256: "c".repeat(64)
        }
      }
    })
  }, "2026-07-22T08:31:00.000Z");

  assert.equal(refreshed.status, "failed");
  assert.match(refreshed.diagnostics.join("\n"), /matching the training task input release/);
});

test("Model Studio rejects runtime release bytes that differ from the API-verified handoff", async () => {
  const running = {
    ...seedTrainingJob(),
    status: "running" as const,
    runtimeJobRef: "runtime-tampered-release",
    runtimeDatasetEvidence: {
      input: {
        projectId: seedTrainingJob().inputDataset.projectId!,
        resourceId: seedTrainingJob().inputDataset.resourceId!,
        fileId: "training.csv",
        sha256: "b".repeat(64)
      },
      evaluation: {
        projectId: seedTrainingJob().evaluationDataset!.projectId!,
        resourceId: seedTrainingJob().evaluationDataset!.resourceId!,
        fileId: "evaluation.csv",
        sha256: "c".repeat(64)
      }
    }
  };
  const refreshed = await refreshTrainingJobFromRuntime(running, runtime, {
    getRuntime: async () => ({ executionMode: "training_worker", trainingExecutionSupported: true, frameworks: ["sklearn"] }),
    submitTrainingJob: async () => { throw new Error("must not be called"); },
    getTrainingJob: async () => ({
      runtimeJobId: "runtime-tampered-release",
      status: "succeeded",
      artifactDigest: "a".repeat(64),
      datasetEvidence: {
        input: { ...running.runtimeDatasetEvidence.input, sha256: "d".repeat(64) },
        evaluation: running.runtimeDatasetEvidence.evaluation
      }
    })
  }, "2026-07-22T08:32:00.000Z");

  assert.equal(refreshed.status, "failed");
  assert.match(refreshed.diagnostics.join("\n"), /API-verified training release file and digest/);
});

test("Model Studio marks submission failed only after stable-id recovery also fails", async () => {
  const job = {
    ...seedTrainingJob(),
    jobId: "train-recovery-failed",
    status: "queued" as const,
    runtimeJobRef: undefined
  };
  const client: ModelStudioRuntimeClient = {
    getRuntime: async () => ({ executionMode: "training_worker", trainingExecutionSupported: true, frameworks: ["sklearn"] }),
    submitTrainingJob: async () => {
      throw new Error("runtime timeout");
    },
    getTrainingJob: async () => {
      throw new Error("job not found");
    }
  };

  const failed = await submitTrainingJobToRuntime(
    job,
    runtime,
    client,
    "2026-07-22T08:00:00.000Z"
  );

  assert.equal(failed.status, "failed");
  assert.match(failed.diagnostics.join("\n"), /submission failed: runtime timeout/);
  assert.match(failed.diagnostics.join("\n"), /recovery failed: job not found/);
});

test("Model Studio never submits a queued job to an acceptance scaffold", async () => {
  let submissions = 0;
  const scaffold = modelRuntimeDescriptor({ MODEL_RUNTIME_URL: "https://runtime.test" } as NodeJS.ProcessEnv);
  const queued = await submitTrainingJobToRuntime({ ...seedTrainingJob(), status: "queued" }, scaffold, {
    getRuntime: async () => ({ executionMode: "acceptance_scaffold", trainingExecutionSupported: false, frameworks: ["sklearn"] }),
    submitTrainingJob: async () => {
      submissions += 1;
      throw new Error("must not be called");
    },
    getTrainingJob: async () => {
      throw new Error("must not be called");
    }
  }, "2026-07-22T08:00:00.000Z");

  assert.equal(submissions, 0);
  assert.equal(queued.status, "queued");
  assert.match(queued.diagnostics.join("\n"), /acceptance scaffold/);
});

test("Model Studio requires the worker's live training attestation even when the API environment claims support", async () => {
  let submissions = 0;
  const queued = await submitTrainingJobToRuntime({ ...seedTrainingJob(), status: "queued" }, runtime, {
    getRuntime: async () => ({ executionMode: "acceptance_scaffold", trainingExecutionSupported: false, frameworks: ["sklearn"] }),
    submitTrainingJob: async () => {
      submissions += 1;
      throw new Error("must not be called");
    },
    getTrainingJob: async () => {
      throw new Error("must not be called");
    }
  }, "2026-07-22T08:00:00.000Z");

  assert.equal(submissions, 0);
  assert.equal(queued.status, "queued");
  assert.match(queued.diagnostics.join("\n"), /runtime attests that it is an acceptance scaffold/);
});
