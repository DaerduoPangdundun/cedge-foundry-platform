import type { SqlStudioTable } from "#shared/sql-studio";
import type { SectionId, Selection } from "../shared/types";
import { contourAnalysisSessionSelection } from "../shared/contour-analysis-session";
import { datasetPreviewPipelineHandoffSelection } from "../features/pipeline/integrations/pipelineContourHandoff";
import { sqlStudioTablePreviewTable, tableToProjectResource } from "../features/sql-studio/model/sqlStudioFormatters";

export function workspaceSqlTableRouteSelection({
  now = () => new Date().toISOString(),
  projectId,
  section,
  table
}: {
  now?: () => string;
  projectId: string;
  section: SectionId;
  table: SqlStudioTable;
}): Selection {
  const previewTable = sqlStudioTablePreviewTable(table);
  const resource = tableToProjectResource(table, projectId);

  if (section === "analysis") {
    return contourAnalysisSessionSelection({
      previewTable,
      requestedAt: now(),
      resource,
      source: "sql-table-route"
    });
  }

  if (section === "pipeline") {
    return datasetPreviewPipelineHandoffSelection({
      source: "dataset-preview",
      createdAt: now(),
      dataConnectionSourceId: table.sourceId,
      dataConnectionTargetDatasetId: table.targetDatasetId,
      dataConnectionTargetObjectTypeId: table.targetObjectTypeId,
      datasetName: table.name,
      datasetRid: table.rid,
      location: table.path,
      projectId,
      resourceType: "Dataset",
      sourceResourceId: table.id,
      sourceTitle: table.name,
      table: previewTable
    });
  }

  return null;
}
