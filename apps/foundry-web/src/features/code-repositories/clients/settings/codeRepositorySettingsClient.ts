import { apiGet } from "../../../../shared/api";
import type {
  PlatformProjectMemberListResponse,
  PlatformProjectPrincipalDirectoryResponse
} from "../../../../shared/types";

export async function loadCodeRepositoryReviewerDirectory(projectId: string, search: string) {
  const query = new URLSearchParams({ projectId, limit: "100", status: "active" });
  if (search.trim()) query.set("search", search.trim());
  const [directory, membership] = await Promise.all([
    apiGet<PlatformProjectPrincipalDirectoryResponse>(`/api/projects/principals?${query.toString()}`),
    apiGet<PlatformProjectMemberListResponse>(`/api/projects/${encodeURIComponent(projectId)}/members`)
  ]);
  return { directory, membership };
}
