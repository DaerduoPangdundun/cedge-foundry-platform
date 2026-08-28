import assert from "node:assert/strict";
import test from "node:test";
import { modelRuntimeDescriptor } from "./platform_model_studio_runtime.js";
import { refreshModelStudioTrainingJobsFromRuntime } from "./platform_model_studio_runtime_refresh.js";
import { seedTrainingJob } from "./platform_model_studio_seed.js";
import type { ModelStudioRuntimeClient } from "./platform_model_studio_runtime_submission.js";

test("bounds Model Studio runtime status refreshes and preserves job order", async () => {
  let active = 0;
  let peak = 0;
  const jobs = Array.from({ length: 24 }, (_, index) => ({
    ...seedTrainingJob(),
    jobId: `job-${index}`,
    status: "running" as const,
    runtimeJobRef: `runtime-${index}`
  }));
  const client: ModelStudioRuntimeClient = {
    getRuntime: async () => ({
      executionMode: "training_worker",
      trainingExecutionSupported: true,
      frameworks: ["sklearn"]
    }),
    submitTrainingJob: async () => {
      throw new Error("submission is not part of status refresh");
    },
    getTrainingJob: async (_endpoint, runtimeJobId) => {
      active += 1;
      peak = Math.max(peak, active);
      const index = Number(runtimeJobId.replace("runtime-", ""));
      await new Promise<void>((resolve) => setTimeout(resolve, index % 3 === 0 ? 6 : 2));
      active -= 1;
      return { runtimeJobId, status: "running" as const };
    }
  };
  const runtime = modelRuntimeDescriptor({
    MODEL_RUNTIME_URL: "https://runtime.test",
    MODEL_RUNTIME_FRAMEWORKS: "sklearn",
    MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED: "true"
  } as NodeJS.ProcessEnv);

  const refreshed = await refreshModelStudioTrainingJobsFromRuntime(
    jobs,
    runtime,
    client,
    "2026-08-13T00:00:00.000Z"
  );

  assert.equal(peak, 4);
  assert.deepEqual(refreshed.map((job) => job.jobId), jobs.map((job) => job.jobId));
});
