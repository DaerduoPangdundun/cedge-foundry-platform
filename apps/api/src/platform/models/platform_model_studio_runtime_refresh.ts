import type { ModelStudioRuntimeDescriptor, ModelStudioTrainingJobRecord } from "#shared";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import {
  refreshTrainingJobFromRuntime,
  type ModelStudioRuntimeClient
} from "./platform_model_studio_runtime_submission.js";

const MODEL_STUDIO_RUNTIME_REFRESH_CONCURRENCY = 4;

export function refreshModelStudioTrainingJobsFromRuntime(
  jobs: readonly ModelStudioTrainingJobRecord[],
  runtime: ModelStudioRuntimeDescriptor,
  client: ModelStudioRuntimeClient,
  refreshedAt: string
): Promise<ModelStudioTrainingJobRecord[]> {
  return mapWithConcurrency(
    jobs,
    MODEL_STUDIO_RUNTIME_REFRESH_CONCURRENCY,
    (job) => refreshTrainingJobFromRuntime(job, runtime, client, refreshedAt)
  );
}
