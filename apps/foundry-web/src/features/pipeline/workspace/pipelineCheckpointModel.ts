import type {
  PipelineCheckpointStrategy,
  PipelineLocalTransformRecord
} from "../core/pipelineTypes";

export const defaultPipelineCheckpointStrategy: PipelineCheckpointStrategy = "shortTermDisk";

export function pipelineTransformsWithCheckpointStrategy(
  transforms: PipelineLocalTransformRecord[],
  transformId: string,
  strategy: PipelineCheckpointStrategy | null
): PipelineLocalTransformRecord[] {
  return transforms.map((transform) => {
    if (transform.id !== transformId) return transform;
    if (!strategy) {
      const next = { ...transform };
      delete next.checkpoint;
      return next;
    }
    return {
      ...transform,
      checkpoint: { strategy }
    };
  });
}
