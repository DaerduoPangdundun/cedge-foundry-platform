import type { PipelineWorkspaceState } from "#shared/pipeline";
import { DATA_PIPELINE_RESOURCE_TYPE } from "../../../shared/project-resource-types";
import { modelStudioPipelineBootstrapState } from "./pipelineModelStudioBootstrapState";
export type {
  ModelStudioPipelineBootstrap,
  ModelStudioPipelineBootstrapState
} from "./pipelineModelStudioBootstrapTypes";
import type { ModelStudioPipelineBootstrap } from "./pipelineModelStudioBootstrapTypes";

export { modelStudioPipelineBootstrapState } from "./pipelineModelStudioBootstrapState";

export function modelStudioPipelineWorkspaceState(
  bootstrap: ModelStudioPipelineBootstrap
): PipelineWorkspaceState | null {
  if (!bootstrap.projectId || !bootstrap.resourceId) return null;
  if (bootstrap.resourceType && bootstrap.resourceType !== DATA_PIPELINE_RESOURCE_TYPE) return null;
  const state = modelStudioPipelineBootstrapState(bootstrap);
  return {
    version: 1,
    projectBinding: {
      projectId: bootstrap.projectId,
      resourceId: bootstrap.resourceId,
      resourceType: DATA_PIPELINE_RESOURCE_TYPE,
      ...(bootstrap.resourceName ? { resourceName: bootstrap.resourceName } : {})
    },
    layout: state.layout,
    localUploads: state.localUploads,
    localTransforms: state.localTransforms,
    localJoins: [],
    localOutputs: [],
    deployment: {
      status: "idle"
    }
  };
}
