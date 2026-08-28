import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import type {
  AnalysisObjectMetric,
  AnalysisRelationshipMetric,
  AnalysisScenarioMetric,
  AnalysisWorkspaceResponse
} from "#shared/analysis";
import type {
  SqlStudioBuildRecord,
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioWorksheet,
  SqlStudioWorkspaceResponse
} from "#shared/sql-studio";
import type {
  ModelStudioModelRecord,
  ModelStudioModelVersionRecord,
  ModelStudioTrainingJobRecord,
  ModelStudioWorkspaceResponse
} from "#shared/models";
import {
  PLATFORM_AGENT_LIST_ANALYSIS_TOOL,
  PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL,
  PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL
} from "./platform_core_runtime_seed.js";
import type { PlatformCoreToolRunOptions, PlatformCoreToolServiceDependencies } from "./platform_core_runtime_tool_types.js";
import {
  booleanValue,
  firstStringValue,
  localizedTextValue,
  numberLimit,
  objectAccessFromAgentInput,
  projectAccessFromAgentInput,
  projectIdFromAgentInput,
  projectIdsFromAgentInput,
  recordValue,
  resourceTypeFromAgentInput,
  stringValue,
  throwIfAborted,
  toolCall
} from "./platform_core_runtime_tool_helpers.js";
import { settlePlatformCoreCatalogFanout } from "./platform_core_runtime_concurrency.js";

interface PlatformCoreAnalysisWorkspaceRow {
  projectId?: string;
  workspace: AnalysisWorkspaceResponse;
}

function analysisObjectSetSummary(objectSet: AnalysisObjectMetric["objectSet"]) {
  if (!objectSet) return undefined;
  return {
    ...(objectSet.savedObjectSetId ? { savedObjectSetId: objectSet.savedObjectSetId } : {}),
    sourceObjectSetId: objectSet.sourceObjectSetId,
    ...(objectSet.objectTypeId ? { objectTypeId: objectSet.objectTypeId } : {}),
    total: objectSet.total,
    membershipVersion: objectSet.membershipVersion,
    ...(objectSet.savedAt ? { savedAt: objectSet.savedAt } : {}),
    ...(objectSet.updatedAt ? { updatedAt: objectSet.updatedAt } : {}),
    ...(objectSet.securityPolicyId ? { securityPolicyId: objectSet.securityPolicyId } : {})
  };
}

function analysisObjectMetricSummary(projectId: string | undefined, metric: AnalysisObjectMetric) {
  return {
    ...(projectId ? { projectId } : {}),
    objectTypeId: metric.objectTypeId,
    label: localizedTextValue(metric.label) ?? metric.objectTypeId,
    ...(localizedTextValue(metric.description) ? { description: localizedTextValue(metric.description) } : {}),
    ...(metric.category ? { category: metric.category } : {}),
    propertyCount: metric.propertyCount,
    linkCount: metric.linkCount,
    implementedLinkCount: metric.implementedLinkCount,
    sourceCount: metric.sourceCount,
    sampleCount: metric.sampleCount,
    dataSourceIds: metric.dataSourceIds.slice(0, 12),
    queryPatternIds: metric.queryPatternIds.slice(0, 12),
    scenarioIds: metric.scenarioIds.slice(0, 12),
    linkTypeIds: metric.linkTypeIds.slice(0, 12),
    ...(metric.objectSet ? { objectSet: analysisObjectSetSummary(metric.objectSet) } : {})
  };
}

function analysisRelationshipMetricSummary(projectId: string | undefined, metric: AnalysisRelationshipMetric) {
  return {
    ...(projectId ? { projectId } : {}),
    linkTypeId: metric.linkTypeId,
    label: localizedTextValue(metric.label) ?? metric.linkTypeId,
    ...(localizedTextValue(metric.description) ? { description: localizedTextValue(metric.description) } : {}),
    fromObjectTypeId: metric.fromObjectTypeId,
    toObjectTypeId: metric.toObjectTypeId,
    ...(metric.cardinality ? { cardinality: metric.cardinality } : {}),
    implemented: metric.implemented,
    sampleCount: metric.sampleCount,
    dataSourceIds: metric.dataSourceIds.slice(0, 12),
    queryPatternIds: metric.queryPatternIds.slice(0, 12),
    scenarioIds: metric.scenarioIds.slice(0, 12)
  };
}

function analysisScenarioMetricSummary(projectId: string | undefined, metric: AnalysisScenarioMetric) {
  return {
    ...(projectId ? { projectId } : {}),
    scenarioId: metric.scenarioId,
    title: metric.title,
    ...(metric.status ? { status: metric.status } : {}),
    ...(metric.riskLevel ? { riskLevel: metric.riskLevel } : {}),
    writeCapable: metric.writeCapable === true,
    ...(metric.primaryObjectTypeId ? { primaryObjectTypeId: metric.primaryObjectTypeId } : {}),
    objectTypeIds: metric.objectTypeIds.slice(0, 12),
    linkTypeIds: metric.linkTypeIds.slice(0, 12),
    actionTypeIds: metric.actionTypeIds.slice(0, 12)
  };
}

function analysisWorkspaceCatalogSummary(
  rows: PlatformCoreAnalysisWorkspaceRow[],
  projectIds: string[],
  maxItems: number
) {
  const objects = rows
    .flatMap((row) => row.workspace.objectMetrics.map((metric) => analysisObjectMetricSummary(row.projectId, metric)))
    .sort((left, right) =>
      right.sampleCount - left.sampleCount ||
      left.label.localeCompare(right.label) ||
      left.objectTypeId.localeCompare(right.objectTypeId)
    )
    .slice(0, maxItems);
  const relationships = rows
    .flatMap((row) => row.workspace.relationshipMetrics.map((metric) => analysisRelationshipMetricSummary(row.projectId, metric)))
    .sort((left, right) =>
      right.sampleCount - left.sampleCount ||
      left.label.localeCompare(right.label) ||
      left.linkTypeId.localeCompare(right.linkTypeId)
    )
    .slice(0, maxItems);
  const scenarios = rows
    .flatMap((row) => row.workspace.scenarioMetrics.map((metric) => analysisScenarioMetricSummary(row.projectId, metric)))
    .sort((left, right) =>
      left.title.localeCompare(right.title) ||
      left.scenarioId.localeCompare(right.scenarioId)
    )
    .slice(0, maxItems);
  const warnings = Array.from(new Set(rows.flatMap((row) => row.workspace.warnings)));
  const objectMetricCount = rows.reduce((total, row) => total + row.workspace.objectMetrics.length, 0);
  const relationshipMetricCount = rows.reduce((total, row) => total + row.workspace.relationshipMetrics.length, 0);
  const scenarioMetricCount = rows.reduce((total, row) => total + row.workspace.scenarioMetrics.length, 0);
  const savedObjectSetCount = rows.reduce((total, row) => total + row.workspace.summary.savedObjectSets, 0);
  const totalSamples = rows.reduce((total, row) => total + row.workspace.summary.totalSamples, 0);
  return {
    ok: true,
    kind: "analysis_catalog",
    projectIds,
    workspaceCount: rows.length,
    objectMetricCount,
    relationshipMetricCount,
    scenarioMetricCount,
    savedObjectSetCount,
    totalSamples,
    summary: {
      objectTypes: objectMetricCount,
      links: relationshipMetricCount,
      dataSources: rows.reduce((total, row) => total + row.workspace.summary.dataSources, 0),
      queryPatterns: rows.reduce((total, row) => total + row.workspace.summary.queryPatterns, 0),
      scenarios: scenarioMetricCount,
      savedObjectSets: savedObjectSetCount,
      totalSamples,
      warnings: warnings.length
    },
    workspaces: rows.map((row) => ({
      ...(row.projectId ? { projectId: row.projectId } : {}),
      generatedAt: row.workspace.generatedAt,
      ontologyVersion: row.workspace.ontologyVersion,
      summary: row.workspace.summary,
      warningCount: row.workspace.warnings.length
    })),
    objects,
    relationships,
    scenarios,
    ...(warnings.length ? { warnings } : {})
  };
}

export async function createListAnalysisToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const analysis = dependencies.analysis?.();
  const projects = dependencies.projects?.();
  const requestedScope = stringValue(record.scope);
  const requestedProjectId = projectIdFromAgentInput(input);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const locale = stringValue(record.locale) ?? "en-US";
  const persistObjectSets = booleanValue(record.persistObjectSets, false);
  const objectSetLimit = numberLimit(record.objectSetLimit, 50, 100);
  const limit = numberLimit(record.limit, 10, 40);
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  const resourceId = firstStringValue(record.resourceId, recordValue(record.projectBinding).resourceId);
  const resourceType = resourceTypeFromAgentInput(input);
  let projectIds = accountScope ? projectIdsFromAgentInput(input) : [requestedProjectId].filter((value): value is string => Boolean(value));

  if (!analysis) {
    return {
      tool: PLATFORM_AGENT_LIST_ANALYSIS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_ANALYSIS_TOOL, input, "Analysis workspace service is unavailable for this runtime."),
      result: {
        ok: false,
        kind: "analysis_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.analysis unavailable"
      }
    };
  }

  try {
    if (accountScope && !projectIds.length && projects) {
      const visibleProjects = await projects.listProjects({
        limit: projectLimit,
        status: "active",
        ...projectAccessFromAgentInput(input)
      });
      projectIds = visibleProjects.items.map((project) => project.projectId).slice(0, projectLimit);
    }
    const workspaceScopes = projectIds.length
      ? projectIds.map((projectId) => ({
          ...objectAccessFromAgentInput(
            input,
            projectId,
            !accountScope ? resourceId : undefined,
            !accountScope ? resourceType : undefined
          ),
          locale,
          objectSetLimit,
          persistObjectSets
        }))
      : [{ ...objectAccessFromAgentInput(input, undefined, undefined, undefined), locale, objectSetLimit, persistObjectSets }];
    const workspaceResults = await settlePlatformCoreCatalogFanout(
      workspaceScopes,
      (scope) => analysis.workspace(scope)
    );
    throwIfAborted(runOptions.signal);
    const rows: PlatformCoreAnalysisWorkspaceRow[] = [];
    const errors: string[] = [];
    for (let index = 0; index < workspaceResults.length; index += 1) {
      const result = workspaceResults[index];
      const scope = workspaceScopes[index];
      if (result?.status === "fulfilled") {
        rows.push({ projectId: scope && "projectId" in scope ? scope.projectId : undefined, workspace: result.value });
      } else if (result?.status === "rejected") {
        errors.push(`workspace: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
      }
    }
    const summary = analysisWorkspaceCatalogSummary(rows, projectIds, limit);
    return {
      tool: PLATFORM_AGENT_LIST_ANALYSIS_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_ANALYSIS_TOOL,
        input,
        `Listed ${summary.workspaceCount} Analysis workspace(s), ${summary.objectMetricCount} object metric(s), ${summary.relationshipMetricCount} relationship metric(s), and ${summary.scenarioMetricCount} scenario metric(s).`
      ),
      result: {
        ...summary,
        ok: errors.length === 0,
        scope: scopeLabel,
        ...(requestedProjectId ? { projectId: requestedProjectId } : {}),
        ...(accountScope && projectIds.length ? { projectIds } : {}),
        ...(!accountScope && resourceId ? { resourceId } : {}),
        ...(!accountScope && resourceType ? { resourceType } : {}),
        locale,
        persistObjectSets,
        objectSetLimit,
        ...((errors.length || summary.warnings?.length) ? { warnings: [...(summary.warnings ?? []), ...errors] } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_ANALYSIS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_ANALYSIS_TOOL, input, `Analysis workspace catalog failed: ${message}`),
      result: {
        ok: false,
        kind: "analysis_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}

interface PlatformCoreSqlStudioWorkspaceRow {
  projectId?: string;
  workspace: SqlStudioWorkspaceResponse;
}

function sqlStudioTableSummary(
  projectId: string | undefined,
  folderId: string,
  table: SqlStudioTable,
  options: { includeSampleRows: boolean; sampleRowLimit: number }
) {
  return {
    ...(projectId ? { projectId } : {}),
    tableId: table.id,
    name: table.name,
    folder: table.folder,
    folderId,
    path: table.path,
    rid: table.rid,
    columnCount: table.columns.length,
    rowCount: table.rowCount,
    sizeLabel: table.sizeLabel,
    updatedAt: table.updatedAt,
    ...(table.inputs?.length ? { inputs: table.inputs.slice(0, 12) } : {}),
    ...(table.updatedVia ? { updatedVia: table.updatedVia } : {}),
    columns: table.columns.slice(0, 16).map((column) => ({
      id: column.id,
      label: column.label,
      type: column.type
    })),
    ...(options.includeSampleRows ? { sampleRows: table.rows.slice(0, options.sampleRowLimit) } : {})
  };
}

function sqlStudioWorksheetSummary(projectId: string | undefined, worksheet: SqlStudioWorksheet) {
  return {
    ...(projectId ? { projectId } : {}),
    worksheetId: worksheet.id,
    name: worksheet.name,
    scope: worksheet.scope,
    location: worksheet.location,
    version: worksheet.version,
    savedAt: worksheet.savedAt,
    sqlPreview: worksheet.sql.slice(0, 500)
  };
}

function sqlStudioHistorySummary(projectId: string | undefined, history: SqlStudioHistoryItem) {
  return {
    ...(projectId ? { projectId } : {}),
    historyId: history.id,
    label: history.label,
    status: history.status,
    durationMs: history.durationMs,
    startedAt: history.startedAt,
    ...(history.completedAt ? { completedAt: history.completedAt } : {}),
    ...(history.worksheetId ? { worksheetId: history.worksheetId } : {}),
    ...(history.sourceTableId ? { sourceTableId: history.sourceTableId } : {}),
    ...(history.resultTableId ? { resultTableId: history.resultTableId } : {}),
    ...(history.buildId ? { buildId: history.buildId } : {})
  };
}

function sqlStudioBuildSummary(projectId: string | undefined, build: SqlStudioBuildRecord) {
  return {
    ...(projectId ? { projectId } : {}),
    buildId: build.id,
    datasetId: build.datasetId,
    datasetName: build.datasetName,
    status: build.status,
    startedAt: build.startedAt,
    completedAt: build.completedAt,
    durationMs: build.durationMs,
    stageCount: build.stages.length,
    stages: build.stages.slice(0, 8)
  };
}

function sqlStudioWorkspaceCatalogSummary(
  rows: PlatformCoreSqlStudioWorkspaceRow[],
  projectIds: string[],
  options: { limit: number; includeSampleRows: boolean; sampleRowLimit: number }
) {
  const tableRows = rows.flatMap((row) => row.workspace.folders.flatMap((folder) =>
    folder.tables.map((table) => sqlStudioTableSummary(row.projectId, folder.id, table, options))
  ));
  const worksheets = rows
    .flatMap((row) => row.workspace.worksheets.map((worksheet) => sqlStudioWorksheetSummary(row.projectId, worksheet)))
    .sort((left, right) => right.savedAt.localeCompare(left.savedAt) || left.name.localeCompare(right.name))
    .slice(0, options.limit);
  const history = rows
    .flatMap((row) => row.workspace.history.map((item) => sqlStudioHistorySummary(row.projectId, item)))
    .sort((left, right) => right.startedAt.localeCompare(left.startedAt) || left.historyId.localeCompare(right.historyId))
    .slice(0, options.limit);
  const builds = rows
    .flatMap((row) => row.workspace.builds.map((build) => sqlStudioBuildSummary(row.projectId, build)))
    .sort((left, right) => right.startedAt.localeCompare(left.startedAt) || left.buildId.localeCompare(right.buildId))
    .slice(0, options.limit);
  const lineageNodes = rows.flatMap((row) => row.workspace.lineage.nodes.map((node) => ({
    ...(row.projectId ? { projectId: row.projectId } : {}),
    ...node
  }))).slice(0, options.limit);
  const lineageEdges = rows.flatMap((row) => row.workspace.lineage.edges.map((edge) => ({
    ...(row.projectId ? { projectId: row.projectId } : {}),
    ...edge
  }))).slice(0, options.limit);
  const sortedTables = tableRows
    .sort((left, right) =>
      left.folder.localeCompare(right.folder) ||
      left.name.localeCompare(right.name) ||
      left.tableId.localeCompare(right.tableId)
    )
    .slice(0, options.limit);
  return {
    ok: true,
    kind: "sql_studio_catalog",
    projectIds,
    workspaceCount: rows.length,
    tableCount: tableRows.length,
    rawTableCount: tableRows.filter((table) => table.folder === "raw_data").length,
    analyticsTableCount: tableRows.filter((table) => table.folder === "analytics_tables").length,
    worksheetCount: rows.reduce((total, row) => total + row.workspace.worksheets.length, 0),
    historyCount: rows.reduce((total, row) => total + row.workspace.history.length, 0),
    buildCount: rows.reduce((total, row) => total + row.workspace.builds.length, 0),
    lineageNodeCount: rows.reduce((total, row) => total + row.workspace.lineage.nodes.length, 0),
    lineageEdgeCount: rows.reduce((total, row) => total + row.workspace.lineage.edges.length, 0),
    summary: {
      tables: tableRows.length,
      rawTables: tableRows.filter((table) => table.folder === "raw_data").length,
      analyticsTables: tableRows.filter((table) => table.folder === "analytics_tables").length,
      worksheets: rows.reduce((total, row) => total + row.workspace.worksheets.length, 0),
      history: rows.reduce((total, row) => total + row.workspace.history.length, 0),
      builds: rows.reduce((total, row) => total + row.workspace.builds.length, 0),
      lineageNodes: rows.reduce((total, row) => total + row.workspace.lineage.nodes.length, 0),
      lineageEdges: rows.reduce((total, row) => total + row.workspace.lineage.edges.length, 0)
    },
    workspaces: rows.map((row) => ({
      ...(row.projectId ? { projectId: row.projectId } : {}),
      generatedAt: row.workspace.generatedAt,
      project: row.workspace.project,
      folderCount: row.workspace.folders.length,
      tableCount: row.workspace.folders.reduce((total, folder) => total + folder.tables.length, 0),
      worksheetCount: row.workspace.worksheets.length,
      historyCount: row.workspace.history.length,
      buildCount: row.workspace.builds.length,
      lineageNodeCount: row.workspace.lineage.nodes.length,
      lineageEdgeCount: row.workspace.lineage.edges.length
    })),
    tables: sortedTables,
    worksheets,
    history,
    builds,
    lineage: {
      nodes: lineageNodes,
      edges: lineageEdges
    }
  };
}

export async function createListSqlStudioToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const sqlStudio = dependencies.sqlStudio?.();
  const projects = dependencies.projects?.();
  const requestedScope = stringValue(record.scope);
  const requestedProjectId = projectIdFromAgentInput(input);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const limit = numberLimit(record.limit, 12, 60);
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  const includeSampleRows = booleanValue(record.includeSampleRows, false);
  const sampleRowLimit = numberLimit(record.sampleRowLimit, 2, 5);
  let projectIds = accountScope ? projectIdsFromAgentInput(input) : [requestedProjectId].filter((value): value is string => Boolean(value));

  if (!sqlStudio) {
    return {
      tool: PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL, input, "SQL Studio workspace service is unavailable for this runtime."),
      result: {
        ok: false,
        kind: "sql_studio_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.sqlStudio unavailable"
      }
    };
  }

  try {
    if (accountScope && !projectIds.length && projects) {
      const visibleProjects = await projects.listProjects({
        limit: projectLimit,
        status: "active",
        ...projectAccessFromAgentInput(input)
      });
      projectIds = visibleProjects.items.map((project) => project.projectId).slice(0, projectLimit);
    }
    if (!projectIds.length && requestedProjectId) {
      projectIds = [requestedProjectId];
    }
    if (!projectIds.length) {
      return {
        tool: PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL,
        call: toolCall(PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL, input, "SQL Studio workspace listing requires a visible project scope."),
        result: {
          ok: false,
          kind: "sql_studio_catalog",
          scope: scopeLabel,
          error: "projectId required"
        }
      };
    }
    const access = projectAccessFromAgentInput(input);
    const workspaceResults = await settlePlatformCoreCatalogFanout(
      projectIds,
      (projectId) => sqlStudio.workspace({
        ...access,
        projectId
      })
    );
    throwIfAborted(runOptions.signal);
    const rows: PlatformCoreSqlStudioWorkspaceRow[] = [];
    const errors: string[] = [];
    for (let index = 0; index < workspaceResults.length; index += 1) {
      const result = workspaceResults[index];
      const projectId = projectIds[index];
      if (result?.status === "fulfilled") {
        rows.push({ projectId, workspace: result.value });
      } else if (result?.status === "rejected") {
        errors.push(`${projectId}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
      }
    }
    const summary = sqlStudioWorkspaceCatalogSummary(rows, projectIds, {
      limit,
      includeSampleRows,
      sampleRowLimit
    });
    return {
      tool: PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL,
        input,
        `Listed ${summary.workspaceCount} SQL Studio workspace(s), ${summary.tableCount} table(s), ${summary.worksheetCount} worksheet(s), and ${summary.buildCount} build(s).`
      ),
      result: {
        ...summary,
        ok: errors.length === 0,
        scope: scopeLabel,
        ...(requestedProjectId ? { projectId: requestedProjectId } : {}),
        ...(accountScope && projectIds.length ? { projectIds } : {}),
        includeSampleRows,
        sampleRowLimit,
        ...(errors.length ? { errors } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL, input, `SQL Studio workspace catalog failed: ${message}`),
      result: {
        ok: false,
        kind: "sql_studio_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}

interface PlatformCoreModelStudioWorkspaceRow {
  projectId?: string;
  workspace: ModelStudioWorkspaceResponse;
}

function modelStudioMetricsSummary(metrics: ModelStudioTrainingJobRecord["metrics"]) {
  return metrics.slice(0, 8).map((metric) => ({
    id: metric.id,
    label: metric.label,
    value: metric.value,
    ...(metric.unit ? { unit: metric.unit } : {}),
    ...(metric.direction ? { direction: metric.direction } : {})
  }));
}

function modelStudioModelSummary(projectId: string | undefined, model: ModelStudioModelRecord) {
  const latestVersion = model.versions.find((version) => version.versionId === model.latestVersionId) ?? model.versions[0];
  return {
    ...(projectId ? { projectId } : {}),
    modelId: model.modelId,
    name: model.name,
    ...(model.description ? { description: model.description } : {}),
    status: model.status,
    taskType: model.taskType,
    createdAt: model.createdAt,
    updatedAt: model.updatedAt,
    createdBy: model.createdBy,
    ...(model.projectBinding ? { projectBinding: model.projectBinding } : {}),
    ...(model.latestVersionId ? { latestVersionId: model.latestVersionId } : {}),
    versionCount: model.versions.length,
    consumerCount: model.consumers.length,
    consumers: model.consumers.slice(0, 8),
    ...(latestVersion ? {
      latestVersionStatus: latestVersion.status,
      latestFramework: latestVersion.framework,
      latestMetricCount: latestVersion.metrics.length,
      latestMetrics: modelStudioMetricsSummary(latestVersion.metrics)
    } : {})
  };
}

function modelStudioVersionSummary(
  projectId: string | undefined,
  model: ModelStudioModelRecord,
  version: ModelStudioModelVersionRecord
) {
  return {
    ...(projectId ? { projectId } : {}),
    modelId: model.modelId,
    modelName: model.name,
    versionId: version.versionId,
    status: version.status,
    framework: version.framework,
    createdAt: version.createdAt,
    createdBy: version.createdBy,
    artifactUri: version.artifactUri,
    adapter: version.adapter,
    inputFieldCount: version.inputSchema.length,
    outputFieldCount: version.outputSchema.length,
    metricCount: version.metrics.length,
    metrics: modelStudioMetricsSummary(version.metrics),
    ...(version.trainingJobId ? { trainingJobId: version.trainingJobId } : {})
  };
}

function modelStudioTrainingJobSummary(projectId: string | undefined, job: ModelStudioTrainingJobRecord) {
  return {
    ...(projectId ? { projectId } : {}),
    jobId: job.jobId,
    name: job.name,
    status: job.status,
    taskType: job.taskType,
    framework: job.framework,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    createdBy: job.createdBy,
    ...(job.projectBinding ? { projectBinding: job.projectBinding } : {}),
    inputDataset: {
      datasetId: job.inputDataset.datasetId,
      name: job.inputDataset.name,
      path: job.inputDataset.path,
      ...(job.inputDataset.projectId ? { projectId: job.inputDataset.projectId } : {}),
      ...(job.inputDataset.resourceId ? { resourceId: job.inputDataset.resourceId } : {}),
      ...(typeof job.inputDataset.rowCount === "number" ? { rowCount: job.inputDataset.rowCount } : {}),
      fieldCount: job.inputDataset.schema.length
    },
    ...(job.evaluationDataset ? {
      evaluationDataset: {
        datasetId: job.evaluationDataset.datasetId,
        name: job.evaluationDataset.name,
        path: job.evaluationDataset.path,
        ...(typeof job.evaluationDataset.rowCount === "number" ? { rowCount: job.evaluationDataset.rowCount } : {}),
        fieldCount: job.evaluationDataset.schema.length
      }
    } : {}),
    targetColumn: job.targetColumn,
    featureCount: job.featureColumns.length,
    featureColumns: job.featureColumns.slice(0, 12),
    trainSplit: job.trainSplit,
    validationSplit: job.validationSplit,
    metricCount: job.metrics.length,
    metrics: modelStudioMetricsSummary(job.metrics),
    ...(job.outputModelId ? { outputModelId: job.outputModelId } : {}),
    ...(job.outputVersionId ? { outputVersionId: job.outputVersionId } : {}),
    ...(job.runtimeJobRef ? { runtimeJobRef: job.runtimeJobRef } : {}),
    ...(job.runtimeArtifactUri ? { runtimeArtifactUri: job.runtimeArtifactUri } : {}),
    diagnostics: job.diagnostics.slice(0, 8)
  };
}

function modelStudioWorkspaceCatalogSummary(
  rows: PlatformCoreModelStudioWorkspaceRow[],
  projectIds: string[],
  limit: number
) {
  const models = rows
    .flatMap((row) => row.workspace.models.map((model) => modelStudioModelSummary(row.projectId, model)))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.name.localeCompare(right.name));
  const versions = rows
    .flatMap((row) => row.workspace.models.flatMap((model) =>
      model.versions.map((version) => modelStudioVersionSummary(row.projectId, model, version))
    ))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || left.versionId.localeCompare(right.versionId));
  const trainingJobs = rows
    .flatMap((row) => row.workspace.trainingJobs.map((job) => modelStudioTrainingJobSummary(row.projectId, job)))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.jobId.localeCompare(right.jobId));
  const runtimeStatusCounts = rows.reduce<Record<string, number>>((counts, row) => {
    counts[row.workspace.runtime.status] = (counts[row.workspace.runtime.status] ?? 0) + 1;
    return counts;
  }, {});
  const trainingStatusCounts = trainingJobs.reduce<Record<string, number>>((counts, job) => {
    counts[job.status] = (counts[job.status] ?? 0) + 1;
    return counts;
  }, {});
  const modelStatusCounts = models.reduce<Record<string, number>>((counts, model) => {
    counts[model.status] = (counts[model.status] ?? 0) + 1;
    return counts;
  }, {});
  const nextActions = Array.from(new Set(rows.flatMap((row) => row.workspace.nextActions)));
  return {
    ok: true,
    kind: "model_studio_catalog",
    projectIds,
    workspaceCount: rows.length,
    modelCount: models.length,
    publishedModelCount: models.filter((model) => model.status === "published").length,
    versionCount: versions.length,
    trainingJobCount: trainingJobs.length,
    runningJobCount: trainingJobs.filter((job) => job.status === "running").length,
    failedJobCount: trainingJobs.filter((job) => job.status === "failed").length,
    runtimeStatusCounts,
    modelStatusCounts,
    trainingStatusCounts,
    summary: {
      models: models.length,
      publishedModels: models.filter((model) => model.status === "published").length,
      versions: versions.length,
      trainingJobs: trainingJobs.length,
      runningJobs: trainingJobs.filter((job) => job.status === "running").length,
      failedJobs: trainingJobs.filter((job) => job.status === "failed").length,
      runtimeConfigured: rows.filter((row) => row.workspace.runtime.status === "configured").length
    },
    workspaces: rows.map((row) => ({
      ...(row.projectId ? { projectId: row.projectId } : {}),
      generatedAt: row.workspace.generatedAt,
      runtime: {
        status: row.workspace.runtime.status,
        ...(row.workspace.runtime.endpoint ? { endpoint: row.workspace.runtime.endpoint } : {}),
        isolation: row.workspace.runtime.isolation,
        defaultFrameworks: row.workspace.runtime.defaultFrameworks,
        artifactRoot: row.workspace.runtime.artifactRoot,
        diagnostics: row.workspace.runtime.diagnostics.slice(0, 8)
      },
      summary: row.workspace.summary,
      nextActions: row.workspace.nextActions.slice(0, 8)
    })),
    models: models.slice(0, limit),
    versions: versions.slice(0, limit),
    trainingJobs: trainingJobs.slice(0, limit),
    ...(nextActions.length ? { nextActions: nextActions.slice(0, limit) } : {})
  };
}

export async function createListModelStudioToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const modelStudio = dependencies.modelStudio?.();
  const projects = dependencies.projects?.();
  const requestedScope = stringValue(record.scope);
  const requestedProjectId = projectIdFromAgentInput(input);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const limit = numberLimit(record.limit, 10, 50);
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  let projectIds = accountScope ? projectIdsFromAgentInput(input) : [requestedProjectId].filter((value): value is string => Boolean(value));

  if (!modelStudio) {
    return {
      tool: PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL, input, "Model Studio workspace service is unavailable for this runtime."),
      result: {
        ok: false,
        kind: "model_studio_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.modelStudio unavailable"
      }
    };
  }

  try {
    if (accountScope && !projectIds.length && projects) {
      const visibleProjects = await projects.listProjects({
        limit: projectLimit,
        status: "active",
        ...projectAccessFromAgentInput(input)
      });
      projectIds = visibleProjects.items.map((project) => project.projectId).slice(0, projectLimit);
    }
    if (!projectIds.length && requestedProjectId) {
      projectIds = [requestedProjectId];
    }
    if (!projectIds.length) {
      return {
        tool: PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL,
        call: toolCall(PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL, input, "Model Studio workspace listing requires a visible project scope."),
        result: {
          ok: false,
          kind: "model_studio_catalog",
          scope: scopeLabel,
          error: "projectId required"
        }
      };
    }
    const access = projectAccessFromAgentInput(input);
    const workspaceResults = await settlePlatformCoreCatalogFanout(
      projectIds,
      (projectId) => modelStudio.workspace({
        ...access,
        projectId
      })
    );
    throwIfAborted(runOptions.signal);
    const rows: PlatformCoreModelStudioWorkspaceRow[] = [];
    const errors: string[] = [];
    for (let index = 0; index < workspaceResults.length; index += 1) {
      const result = workspaceResults[index];
      const projectId = projectIds[index];
      if (result?.status === "fulfilled") {
        rows.push({ projectId, workspace: result.value });
      } else if (result?.status === "rejected") {
        errors.push(`${projectId}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
      }
    }
    const summary = modelStudioWorkspaceCatalogSummary(rows, projectIds, limit);
    return {
      tool: PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL,
        input,
        `Listed ${summary.workspaceCount} Model Studio workspace(s), ${summary.modelCount} model(s), ${summary.versionCount} version(s), and ${summary.trainingJobCount} training job(s).`
      ),
      result: {
        ...summary,
        ok: errors.length === 0,
        scope: scopeLabel,
        ...(requestedProjectId ? { projectId: requestedProjectId } : {}),
        ...(accountScope && projectIds.length ? { projectIds } : {}),
        ...(errors.length ? { errors } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL, input, `Model Studio workspace catalog failed: ${message}`),
      result: {
        ok: false,
        kind: "model_studio_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}
