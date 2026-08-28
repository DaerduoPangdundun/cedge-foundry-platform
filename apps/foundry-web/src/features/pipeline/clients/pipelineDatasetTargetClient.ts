import type { PlatformProjectResourceRecord } from "#shared/projects";
import { loadAllProjectResources } from "../../../shared/projectResourcePagination";

export async function loadPipelineOverwriteDatasetCandidates(
  projectId: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceRecord[]> {
  const resources = await loadAllProjectResources({
    context: "Pipeline overwrite Dataset candidates",
    filters: { resourceType: "dataset", status: "active" },
    projectId,
    signal
  });
  return resources.filter((resource) => resource.resourceType === "dataset" && resource.status === "active");
}
