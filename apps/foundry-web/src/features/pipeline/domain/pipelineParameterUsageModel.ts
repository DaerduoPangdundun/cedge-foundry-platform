import type { PipelineLocalTransformRecord } from "#shared/pipeline";

export function pipelineParameterUsageCount(
  parameterId: string,
  localTransforms: PipelineLocalTransformRecord[]
): number {
  return localTransforms.reduce((count, transform) =>
    count + transform.steps.reduce((stepCount, step) =>
      stepCount + (step.expressionValues ?? []).filter((value) =>
        value.kind === "parameter" && value.parameterId === parameterId).length,
    0),
  0);
}
