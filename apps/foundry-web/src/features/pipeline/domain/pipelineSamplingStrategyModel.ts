import type { MessageKey } from "../../../i18n";
import type { PipelinePreviewRequest } from "#shared/pipeline";
import { PIPELINE_PREVIEW_DEFAULT_ROW_LIMIT } from "#shared/pipeline";
import { defaultPipelineSamplingStrategy, type PipelineSamplingStrategy } from "../core/pipelineTypes";
import type { PipelineNode } from "../core/pipelineTypes";

export const pipelineSamplingStrategyOptions: PipelineSamplingStrategy[] = [
  "none",
  "firstRows",
  "profiledRows"
];

export const pipelineSamplingPercentagePresets = [10, 25, 50] as const;

export function percentageSamplingStrategy(percentage: number): PipelineSamplingStrategy {
  const normalized = Math.min(100, Math.max(1, Math.round(percentage)));
  return `percentage:${normalized}`;
}

export function samplingPercentage(strategy: PipelineSamplingStrategy): number | null {
  const match = strategy.match(/^percentage:(\d{1,3})$/);
  if (!match) return null;
  const percentage = Number(match[1]);
  return percentage >= 1 && percentage <= 100 ? percentage : null;
}

export function isPipelineSamplingStrategy(value: unknown): value is PipelineSamplingStrategy {
  return typeof value === "string"
    && (pipelineSamplingStrategyOptions.includes(value as PipelineSamplingStrategy) || samplingPercentage(value as PipelineSamplingStrategy) !== null);
}

export function pipelineSamplingStrategyLabelKey(strategy: PipelineSamplingStrategy): MessageKey {
  if (strategy === "firstRows") return "pipeline.context.sampling.firstRows";
  if (strategy === "profiledRows") return "pipeline.context.sampling.profiledRows";
  if (samplingPercentage(strategy) !== null) return "pipeline.context.sampling.percentage";
  return "pipeline.preview.noInputSampling";
}

export function pipelineSamplingStrategyNodeId(node: PipelineNode): string {
  return node.syncId ?? node.sourceId ?? node.id;
}

export function pipelineSamplingPreviewLimit(
  strategy: PipelineSamplingStrategy,
  fallbackLimit = PIPELINE_PREVIEW_DEFAULT_ROW_LIMIT
): number {
  if (strategy === "firstRows") return 5;
  if (strategy === "profiledRows") return 12;
  return fallbackLimit;
}

export function pipelinePreviewRequestWithSamplingStrategy(
  request: PipelinePreviewRequest,
  strategy: PipelineSamplingStrategy
): PipelinePreviewRequest {
  return {
    ...request,
    limit: pipelineSamplingPreviewLimit(strategy, request.limit),
    samplingStrategy: strategy
  };
}

export function setPipelineSamplingStrategy(
  strategies: Record<string, PipelineSamplingStrategy>,
  nodeId: string,
  strategy: PipelineSamplingStrategy
): Record<string, PipelineSamplingStrategy> {
  if (!nodeId) return strategies;
  const { [nodeId]: _removed, ...rest } = strategies;
  return strategy === defaultPipelineSamplingStrategy ? rest : { ...rest, [nodeId]: strategy };
}
