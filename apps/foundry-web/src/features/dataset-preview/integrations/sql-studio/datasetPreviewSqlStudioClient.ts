import type { SqlStudioTable, SqlStudioWorkspaceResponse } from "#shared/sql-studio";
import { apiGet } from "../../../../shared/api";
import { withProjectIdQuery } from "../../../../shared/project-query";
import type { PlatformProjectResourceRecord } from "../../../../shared/types";
import { sqlStudioTablePreviewTable } from "../../../sql-studio/model/sqlStudioFormatters";
import { isDatasetPreviewComparisonCandidate, type DatasetPreviewTable } from "../../domain/datasetPreviewModel";
import { metadataString } from "../../domain/datasetPreviewMetadata";

export function loadDatasetPreviewSqlWorkspace(projectId: string | undefined) {
  return apiGet<SqlStudioWorkspaceResponse>(withProjectIdQuery("/api/sql-studio", projectId));
}

export async function loadDatasetComparisonCandidates(
  resource: PlatformProjectResourceRecord,
  table: DatasetPreviewTable
): Promise<SqlStudioTable[]> {
  const response = await loadDatasetPreviewSqlWorkspace(resource.projectId);
  const currentRid = metadataString(resource.metadata, "datasetRid");
  return response.folders
    .flatMap((folder) => folder.tables)
    .filter((candidate) => candidate.id !== resource.resourceId && candidate.rid !== currentRid)
    .filter((candidate) => isDatasetPreviewComparisonCandidate(table, sqlStudioTablePreviewTable(candidate)));
}
