import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";

const PIPELINE_JOB_GROUP_OUTPUT_CONCURRENCY = 4;

export function materializePipelineJobGroupOutputs<T>(
  outputIds: readonly string[],
  materialize: (outputId: string, index: number) => Promise<T>
): Promise<T[]> {
  return mapWithConcurrency(
    outputIds,
    PIPELINE_JOB_GROUP_OUTPUT_CONCURRENCY,
    materialize
  );
}
