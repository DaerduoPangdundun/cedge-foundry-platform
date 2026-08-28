import type { DATA_PIPELINE_RESOURCE_TYPE } from "../../../shared/project-resource-types";
import type {
  NodePosition,
  PipelineDatasetReference,
  PipelineLayoutStorage,
  PipelineLocalTransformRecord,
  PipelineLocalUploadRecord,
  PipelineTransformStep
} from "../core/pipelineTypes";

export type ModelStudioPipelineBootstrap = {
  source: "model-studio";
  modelId: string;
  modelName: string;
  modelVersionId: string;
  pipelineName: string;
  inputDatasetName: string;
  outputDatasetName: string;
  createdAt: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: typeof DATA_PIPELINE_RESOURCE_TYPE;
  resourceName?: string;
  modelResource?: NonNullable<PipelineTransformStep["modelResource"]>;
  modelArtifactUri?: string;
  modelInputSchema?: NonNullable<PipelineTransformStep["modelInputSchema"]>;
  modelOutputSchema?: NonNullable<PipelineTransformStep["modelOutputSchema"]>;
  inputDataset?: PipelineDatasetReference;
};

export type ModelStudioPipelineBootstrapState = {
  activeNodeId: string;
  localUploads: PipelineLocalUploadRecord[];
  localTransforms: PipelineLocalTransformRecord[];
  nodePositions: Record<string, NodePosition>;
  layout: PipelineLayoutStorage;
};
