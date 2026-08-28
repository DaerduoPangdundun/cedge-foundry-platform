import { DATA_PIPELINE_RESOURCE_TYPE, type PipelineWorkspaceState } from "#shared/pipeline";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";

const ONTOLOGY_PIPELINE_RESOURCE_READ_CONCURRENCY = 8;

export interface OntologyPipelineResourceBinding {
  projectId: string;
  resourceId: string;
}

export interface OntologyPipelineRuntimeResource extends OntologyPipelineResourceBinding {
  workspace: PipelineWorkspaceState;
  observedAt: string;
}

export async function loadOntologyPipelineRuntimeResources(
  bindings: readonly OntologyPipelineResourceBinding[],
  projects: { getResource: NonNullable<PlatformProjectService["getResource"]> },
  access: PlatformProjectAccessOptions
): Promise<OntologyPipelineRuntimeResource[]> {
  const resources = await mapWithConcurrency(
    bindings,
    ONTOLOGY_PIPELINE_RESOURCE_READ_CONCURRENCY,
    async (binding): Promise<OntologyPipelineRuntimeResource | null> => {
      try {
        const response = await projects.getResource(binding.projectId, binding.resourceId, access);
        if (response.resource.resourceType !== DATA_PIPELINE_RESOURCE_TYPE) return null;
        const workspace = pipelineWorkspaceFromResourceMetadata(response.resource.metadata);
        if (!workspace) return null;
        return {
          ...binding,
          workspace,
          observedAt: response.resource.updatedAt
        };
      } catch {
        return null;
      }
    }
  );
  return resources.filter((resource): resource is OntologyPipelineRuntimeResource => Boolean(resource));
}

function pipelineWorkspaceFromResourceMetadata(
  metadata: Record<string, unknown> | undefined
): PipelineWorkspaceState | null {
  const workspace = metadata?.pipelineWorkspace;
  if (!workspace || typeof workspace !== "object" || Array.isArray(workspace)) return null;
  const localOutputs = (workspace as Partial<PipelineWorkspaceState>).localOutputs;
  return Array.isArray(localOutputs) ? workspace as PipelineWorkspaceState : null;
}
