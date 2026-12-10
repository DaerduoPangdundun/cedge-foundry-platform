import type {
  PlatformProjectResourceResponse,
  PlatformProjectResponse
} from "#shared";
import { apiGet, apiPatch } from "../../../shared/api";

export interface PipelineDetailsRecord {
  project: NonNullable<PlatformProjectResponse["project"]>;
  resource: PlatformProjectResourceResponse["resource"];
}

function pipelineProjectResourcePath(projectId: string, resourceId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}`;
}

export async function loadPipelineDetails(
  projectId: string,
  resourceId: string,
  signal?: AbortSignal
): Promise<PipelineDetailsRecord> {
  const [projectResponse, resourceResponse] = await Promise.all([
    apiGet<PlatformProjectResponse>(
      `/api/projects/${encodeURIComponent(projectId)}`,
      { signal }
    ),
    apiGet<PlatformProjectResourceResponse>(
      pipelineProjectResourcePath(projectId, resourceId),
      { signal }
    )
  ]);
  if (!projectResponse.project) {
    throw new Error(`project ${projectId} was not found`);
  }
  return {
    project: projectResponse.project,
    resource: resourceResponse.resource
  };
}

export function pipelineResourceDescription(metadata: Record<string, unknown> | undefined): string {
  const details = metadata?.pipelineDetails;
  if (!details || typeof details !== "object" || Array.isArray(details)) return "";
  const description = (details as { description?: unknown }).description;
  return typeof description === "string" ? description : "";
}

export function pipelineGovernedOutputMarkings(
  metadata: Record<string, unknown> | undefined
): string[] {
  const deployment = metadata?.pipelineDeployment;
  if (!deployment || typeof deployment !== "object" || Array.isArray(deployment)) return [];
  const artifacts = (deployment as { artifacts?: unknown }).artifacts;
  if (!Array.isArray(artifacts)) return [];
  return [...new Set(artifacts.flatMap((artifact) => {
    if (!artifact || typeof artifact !== "object" || Array.isArray(artifact)) return [];
    const provenance = (artifact as { provenance?: unknown }).provenance;
    if (!provenance || typeof provenance !== "object" || Array.isArray(provenance)) return [];
    const security = (provenance as { security?: unknown }).security;
    if (!security || typeof security !== "object" || Array.isArray(security)) return [];
    const markings = (security as { markings?: unknown }).markings;
    return Array.isArray(markings)
      ? markings.filter((marking): marking is string =>
        typeof marking === "string" && Boolean(marking.trim()))
      : [];
  }))].sort();
}

export function pipelineDescriptionMetadataPatch(
  metadata: Record<string, unknown> | undefined,
  description: string
): Record<string, unknown> {
  const currentDetails = metadata?.pipelineDetails;
  const details = currentDetails && typeof currentDetails === "object" && !Array.isArray(currentDetails)
    ? currentDetails as Record<string, unknown>
    : {};
  return {
    pipelineDetails: {
      ...details,
      description: description.trim().slice(0, 10_000)
    }
  };
}

export async function savePipelineDescription(
  record: PipelineDetailsRecord,
  description: string
): Promise<PipelineDetailsRecord> {
  const response = await apiPatch<PlatformProjectResourceResponse>(
    pipelineProjectResourcePath(record.project.projectId, record.resource.resourceId),
    {
      expectedUpdatedAt: record.resource.updatedAt,
      metadataPatch: pipelineDescriptionMetadataPatch(record.resource.metadata, description)
    }
  );
  return {
    ...record,
    resource: response.resource
  };
}
