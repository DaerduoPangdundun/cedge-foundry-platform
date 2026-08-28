import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { PipelineTransformStep } from "../core/pipelineTypes";

export type PipelineTransformEditorCommit = {
  sourceNodeId: string;
  label: string;
  steps: PipelineTransformStep[];
  columns: PipelinePreviewColumn[];
  rows: string[][];
  rowCount: number;
  parameterDigest?: string;
  customFunctionDigest?: string;
};
