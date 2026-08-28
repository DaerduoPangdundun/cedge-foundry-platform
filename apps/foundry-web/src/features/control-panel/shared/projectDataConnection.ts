import { apiGet } from "../../../shared/api";
import { withProjectIdQuery } from "../../../shared/project-query";
import type { DataConnectionRegistryResponse } from "../../../shared/types";

export async function loadProjectDataConnectionRegistry(
  projectId: string | null | undefined
): Promise<DataConnectionRegistryResponse | null> {
  if (!projectId) return null;
  return apiGet<DataConnectionRegistryResponse>(withProjectIdQuery("/api/data-connection", projectId));
}
