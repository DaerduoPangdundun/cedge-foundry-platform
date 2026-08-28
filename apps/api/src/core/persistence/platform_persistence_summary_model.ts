import type {
  PlatformPersistenceAssetGraphUsage,
  PlatformPersistenceEventUsage,
  PlatformPersistenceLogicDraftUsage,
  PlatformPersistenceOntologyDefinitionUsage,
  PlatformPersistenceProjectResourceUsage,
  PlatformPersistenceProjectResourceFileUsage,
  PlatformPersistenceRecordUsage,
  PlatformPersistenceSummaryResponse,
  PlatformPersistenceSchemaBaselineLifecycle,
  PlatformPersistenceValueUsage,
  PlatformPersistenceWorkflowLineageUsage
} from "./platform_persistence_summary.js";
import type { PlatformPersistenceStatus } from "./platform_persistence_primitives.js";

export interface PlatformPersistenceSummaryInput {
  ok?: boolean;
  generatedAt: string;
  status: PlatformPersistenceStatus;
  records?: PlatformPersistenceRecordUsage[];
  values?: PlatformPersistenceValueUsage[];
  events?: PlatformPersistenceEventUsage[];
  assetGraphs?: PlatformPersistenceAssetGraphUsage[];
  workflowLineage?: PlatformPersistenceWorkflowLineageUsage[];
  ontologyDefinitions?: PlatformPersistenceOntologyDefinitionUsage[];
  projectResources?: PlatformPersistenceProjectResourceUsage[];
  logicDrafts?: PlatformPersistenceLogicDraftUsage[];
  projectResourceFiles?: PlatformPersistenceProjectResourceFileUsage[];
  schemaBaseline?: string[];
  schemaBaselineLifecycle?: PlatformPersistenceSchemaBaselineLifecycle;
}

export function platformPersistenceSummary(input: PlatformPersistenceSummaryInput): PlatformPersistenceSummaryResponse {
  const records = input.records ?? [];
  const values = input.values ?? [];
  const events = input.events ?? [];
  const assetGraphs = input.assetGraphs ?? [];
  const workflowLineage = input.workflowLineage ?? [];
  const ontologyDefinitions = input.ontologyDefinitions ?? [];
  const projectResources = input.projectResources ?? [];
  const logicDrafts = input.logicDrafts ?? [];
  const projectResourceFiles = input.projectResourceFiles ?? [];
  const schemaBaseline = input.schemaBaseline ?? [];

  return {
    ok: input.ok ?? true,
    generatedAt: input.generatedAt,
    status: input.status,
    totals: {
      records: records.reduce((total, row) => total + row.records, 0),
      values: values.reduce((total, row) => total + row.values, 0),
      events: events.reduce((total, row) => total + row.events, 0),
      schemaBaselineModules: schemaBaseline.length,
      assetGraphSnapshots: assetGraphs.reduce((total, row) => total + row.snapshots, 0),
      assetGraphNodes: assetGraphs.reduce((total, row) => total + row.nodes, 0),
      assetGraphEdges: assetGraphs.reduce((total, row) => total + row.edges, 0),
      workflowLineageRelationshipRows: workflowLineage.reduce((total, row) => total + row.relationshipRows, 0),
      workflowLineageRemovedEdgeRows: workflowLineage.reduce((total, row) => total + row.removedEdgeRows, 0),
      ontologyDefinitions: ontologyDefinitions.reduce((total, row) => total + row.definitions, 0),
      projectResources: projectResources.reduce((total, row) => total + row.resources, 0),
      logicDrafts: logicDrafts.reduce((total, row) => total + row.drafts, 0),
      projectResourceFiles: projectResourceFiles.reduce((total, row) => total + row.files, 0),
      projectResourceFileBytes: projectResourceFiles.reduce((total, row) => total + row.bytes, 0)
    },
    records,
    values,
    events,
    assetGraphs,
    workflowLineage,
    ontologyDefinitions,
    projectResources,
    logicDrafts,
    projectResourceFiles,
    schemaBaseline,
    ...(input.schemaBaselineLifecycle ? { schemaBaselineLifecycle: input.schemaBaselineLifecycle } : {})
  };
}

export function emptyPlatformPersistenceSummary(
  generatedAt: string,
  status: PlatformPersistenceStatus,
  ok = false
): PlatformPersistenceSummaryResponse {
  return platformPersistenceSummary({
    ok,
    generatedAt,
    status
  });
}
