import type {PlatformProjectResourceRecord} from "../../../shared/types";
import {loadAnalysisProjectResource} from "../services/analysisService";
export async function loadSourceDatasetResource({
  projectId,
  resourceId
}: {
  projectId?: string | null;
  resourceId?: string | null;
}): Promise<PlatformProjectResourceRecord | null> {
  if (!projectId || !resourceId) return null;
  try {
    const response = await loadAnalysisProjectResource(projectId, resourceId);
    return response.resource.resourceType === "upload-files" && response.resource.status !== "archived"
      ? response.resource
      : null;
  } catch {
    return null;
  }
}

export function contourJoinResultPathName(sourceName: string, targetName: string): string {
  const source = titleCaseContourPathName(sourceName);
  const target = titleCaseContourPathName(targetName);
  return `${source} and ${target} Join`;
}

export function titleCaseContourPathName(value: string): string {
  return value
    .trim()
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
    || "Result";
}
