import type { WorkflowLineageEdge, WorkflowLineageGraphState, WorkflowLineageNode, WorkflowLineageStatus } from "#shared/workflow-lineage";
import type { SqlStudioWorkspaceResponse as SqlStudioWorkspace } from "#shared/sql-studio";
import type { MessageKey } from "../../../../i18n";
import type { DataConnectionRegistryResponse, DataConnectionStatus, PlatformProjectResourceRecord, Selection } from "../../../../shared/types";
import { datasetPreviewTableFromSelection, type DatasetPreviewTable } from "../../../dataset-preview/domain/datasetPreviewModel";
import { sqlStudioTablePreviewTable } from "../../../sql-studio/model/sqlStudioFormatters";
import { sqlStudioTableForRouteTarget } from "../../../sql-studio/model/sqlStudioRoute";
import { emptyStats } from "../../domain/WorkflowLineageCoreModel";

export const codeLineageVertexCategories = [
  { key: "dataSources", icon: "data-connection", labelKey: "workflowLineage.codeLineage.category.dataSources" }
] as const satisfies ReadonlyArray<{ key: string; icon: string; labelKey: MessageKey }>;

export type CodeLineageVertexCategoryKey = typeof codeLineageVertexCategories[number]["key"];

export type CodeLineageDataSource = {
  endpoint?: string;
  icon: string;
  id: string;
  kind: string;
  name: string;
  owner: string;
  outputName: string;
  primary?: boolean;
  subtitle: string;
  system?: string;
};

export type CodeLineageSessionState = {
  colorNodes?: boolean;
  expanded: boolean;
  showLegend?: boolean;
  selectedVertexId: string | null;
  vertices: CodeLineageDataSource[];
};

function codeLineageSourceIcon(source: DataConnectionRegistryResponse["sources"][number]): string {
  const identity = `${source.system} ${source.runtime}`.toLowerCase();
  if (identity.includes("postgres")) return "database";
  if (identity.includes("s3") || identity.includes("object")) return "cloud";
  if (identity.includes("redis")) return "key";
  if (identity.includes("windchill")) return "cube";
  return "data-connection";
}

export function codeLineageDataSourcesFromRegistry(
  registry: DataConnectionRegistryResponse | null | undefined,
  resource: PlatformProjectResourceRecord,
  datasetName: string
): CodeLineageDataSource[] {
  if (!registry) return [];
  const metadataSourceId = typeof resource.metadata?.dataConnectionSourceId === "string"
    ? resource.metadata.dataConnectionSourceId
    : null;
  return registry.sources.map((source) => ({
    id: source.id,
    icon: codeLineageSourceIcon(source),
    kind: "data-source",
    name: source.name,
    owner: source.owner,
    outputName: datasetName,
    primary: source.id === metadataSourceId || source.projectBindings?.some((binding) => (
      binding.projectId === resource.projectId && binding.resourceId === resource.resourceId
    )),
    subtitle: source.health.summary?.trim() || source.description || source.endpoint || source.system,
    ...(source.endpoint ? { endpoint: source.endpoint } : {}),
    ...(source.system ? { system: source.system } : {})
  }));
}

export type CodeLineageSeed = {
  resource: PlatformProjectResourceRecord;
  datasetName: string;
  previewTable?: DatasetPreviewTable | null;
};

export type DataConnectionMirrorLineageSeed = {
  tableId: string;
  tableName: string;
  targetObjectRef: string;
  sourceId: string;
  sourceName: string;
  syncId: string;
  syncName: string;
  datasetId: string;
  datasetNodeId: string;
  audit: string;
};

export type DataConnectionMirrorLineageGraph = {
  seed: DataConnectionMirrorLineageSeed;
  nodes: WorkflowLineageNode[];
  edges: WorkflowLineageEdge[];
  branchResources: Array<{
    id: string;
    nodeId?: string;
    name: string;
    kind: string;
    status: WorkflowLineageStatus;
    change: string;
    owner: string;
    updatedAt: string;
    summary: string;
    payload?: unknown;
  }>;
  stats: {
    resources: number;
    changed: number;
    blocked: number;
    partial: number;
  };
};

export function codeLineageSeedFromSelection(selection: Selection): CodeLineageSeed | null {
  if (selection?.type !== "codeLineageDataset" || !selection.payload || typeof selection.payload !== "object") return null;
  const payload = selection.payload as { resource?: unknown };
  const resource = payload.resource;
  if (!resource || typeof resource !== "object" || Array.isArray(resource)) return null;
  const candidate = resource as Partial<PlatformProjectResourceRecord>;
  if (typeof candidate.resourceId !== "string" || typeof candidate.projectId !== "string" || typeof candidate.name !== "string") return null;
  const previewTable = datasetPreviewTableFromSelection(selection);
  return {
    resource: candidate as PlatformProjectResourceRecord,
    datasetName: candidate.name.replace(/\.[^.]+$/, ""),
    previewTable
  };
}

export function dataConnectionLineagePreviewTableForRoute({
  graph,
  routeTarget,
  selectedSeed,
  workspace
}: {
  graph: DataConnectionMirrorLineageGraph | null | undefined;
  routeTarget: string | null | undefined;
  selectedSeed: CodeLineageSeed | null | undefined;
  workspace: Pick<SqlStudioWorkspace, "folders"> | null | undefined;
}): DatasetPreviewTable | null {
  if (!graph) return null;
  if (selectedSeed?.resource.resourceId === graph.seed.tableId && selectedSeed.previewTable) {
    return selectedSeed.previewTable;
  }
  if (!routeTarget || !workspace) return null;
  const table = sqlStudioTableForRouteTarget(workspace, routeTarget);
  if (!table || table.id !== graph.seed.tableId) return null;
  return sqlStudioTablePreviewTable(table);
}

function sqlIdentifier(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "dataset";
}

function mirroredSqlTableId(sourceId: string, target: string): string {
  const source = sourceId.replace(/^source-/u, "");
  return sqlIdentifier(`${source}-${target}`);
}

function workflowStatusFromDataConnectionStatus(status: DataConnectionStatus): WorkflowLineageStatus {
  if (status === "ready") return "ready";
  if (status === "blocked") return "blocked";
  if (status === "partial") return "partial";
  return "draft";
}

function targetDisplayName(targetObjectRef: string): string {
  const [, target = targetObjectRef] = targetObjectRef.split(":");
  const segments = target.split(/[/.]/u).filter(Boolean);
  const leaf = segments[segments.length - 1] ?? targetObjectRef;
  return leaf.replace(/([a-z])([A-Z])/gu, "$1 $2").trim();
}

function sourcePrefix(sourceName: string): string {
  return sourceName
    .replace(/\s+WRS\/OData.*$/u, "")
    .replace(/\s+\(.*$/u, "")
    .trim() || sourceName;
}

function edgeProvenance(): WorkflowLineageEdge["provenance"] {
  return {
    sourceContract: "data_connection.mirror",
    confidence: "derived"
  };
}

function nodeProvenance(diagnostics: string[] = []): WorkflowLineageNode["provenance"] {
  return {
    sourceContract: "data_connection.mirror",
    confidence: "derived",
    diagnostics
  };
}

export function dataConnectionMirrorLineageGraphFromRegistry(
  registry: DataConnectionRegistryResponse | null | undefined,
  tableTarget: string | null | undefined
): DataConnectionMirrorLineageGraph | null {
  const normalizedTarget = tableTarget?.trim().toLowerCase();
  if (!registry || !normalizedTarget) return null;

  for (const sync of registry.syncs) {
    const source = registry.sources.find((candidate) => candidate.id === sync.sourceId);
    if (!source) continue;
    const targetObjectRefs = (sync.objectRefs?.length ? sync.objectRefs : [sync.target])
      .map((value) => value.trim())
      .filter(Boolean);
    for (const targetObjectRef of targetObjectRefs) {
      const tableId = mirroredSqlTableId(source.id, targetObjectRef);
      const matchesTable = [
        tableId,
        targetObjectRef,
        sync.id,
        sync.name
      ].some((value) => value.trim().toLowerCase() === normalizedTarget);
      if (!matchesTable) continue;

      const status = workflowStatusFromDataConnectionStatus(
        sync.status === "blocked" || source.status === "blocked"
          ? "blocked"
          : sync.status === "partial" || source.status === "partial"
            ? "partial"
            : sync.status
      );
      const datasetId = source.ontologyDataSources[0] ?? "Data Connection mirror";
      const tableName = `${sourcePrefix(source.name)} ${targetDisplayName(targetObjectRef)}`;
      const datasetNodeId = `data-connection-dataset-${tableId}`;
      const datasetRid = `ri.foundry.main.dataset.${tableId}`;
      const syncMode = sync.transactionType ? sync.transactionType.toUpperCase() : sync.mode;
      const updatedAt = source.health.lastCheckedAt ?? new Date(0).toISOString();

      const nodes: WorkflowLineageNode[] = [
        {
          id: `data-connection-source-${source.id}`,
          kind: "source",
          label: source.name,
          subtitle: source.endpoint ?? source.system,
          status: workflowStatusFromDataConnectionStatus(source.status),
          x: 54,
          y: 190,
          icon: source.system === "windchill" ? "cube" : "data-connection",
          branchState: "live",
          resourceId: source.id,
          payload: source,
          provenance: nodeProvenance(source.health.diagnostics)
        },
        {
          id: `data-connection-sync-${sync.id}`,
          kind: "sync",
          label: sync.name,
          subtitle: `${targetObjectRef} · ${syncMode}`,
          status,
          x: 350,
          y: 190,
          icon: "flows",
          branchState: "live",
          resourceId: sync.id,
          payload: sync,
          provenance: nodeProvenance(sync.blockers)
        },
        {
          id: datasetNodeId,
          kind: "output",
          label: tableName,
          subtitle: `${datasetId} · ${tableId}`,
          status,
          x: 680,
          y: 190,
          icon: "database",
          branchState: "live",
          resourceId: tableId,
          payload: { tableId, datasetId, datasetRid, targetObjectRef, sourceId: source.id, syncId: sync.id },
          provenance: nodeProvenance([
            `SQL table ${tableId}`,
            `Mirror target ${targetObjectRef}`
          ])
        }
      ];

      const edges: WorkflowLineageEdge[] = [
        {
          id: `edge-${source.id}-${sync.id}`,
          from: nodes[0].id,
          to: nodes[1].id,
          label: "sync contract",
          relationType: "data_connection_source_sync",
          branchState: "live",
          provenance: edgeProvenance()
        },
        {
          id: `edge-${sync.id}-${tableId}`,
          from: nodes[1].id,
          to: nodes[2].id,
          label: sync.transactionType ? sync.transactionType.toUpperCase() : "mirror",
          relationType: "data_connection_mirror_output",
          branchState: "live",
          provenance: edgeProvenance()
        }
      ];

      const branchResources = [
        {
          id: source.id,
          nodeId: nodes[0].id,
          name: source.name,
          kind: "Data Connection source",
          status: workflowStatusFromDataConnectionStatus(source.status),
          change: source.status,
          owner: source.owner,
          updatedAt,
          summary: source.health.summary ?? source.description,
          payload: source
        },
        {
          id: sync.id,
          nodeId: nodes[1].id,
          name: sync.name,
          kind: "Data Connection sync",
          status,
          change: sync.transactionType ? sync.transactionType.toUpperCase() : sync.mode,
          owner: source.owner,
          updatedAt,
          summary: sync.description,
          payload: sync
        },
        {
          id: tableId,
          nodeId: datasetNodeId,
          name: tableName,
          kind: "Mirrored SQL table",
          status,
          change: datasetId,
          owner: source.owner,
          updatedAt,
          summary: `${targetObjectRef} mirrored into ${datasetId}.`,
          payload: { tableId, datasetId, datasetRid, targetObjectRef }
        }
      ];

      return {
        seed: {
          tableId,
          tableName,
          targetObjectRef,
          sourceId: source.id,
          sourceName: source.name,
          syncId: sync.id,
          syncName: sync.name,
          datasetId,
          datasetNodeId,
          audit: `${source.name} -> ${sync.name} -> ${datasetId}`
        },
        nodes,
        edges,
        branchResources,
        stats: {
          resources: branchResources.length,
          changed: 0,
          blocked: nodes.filter((node) => node.status === "blocked").length,
          partial: nodes.filter((node) => node.status === "partial").length
        }
      };
    }
  }

  return null;
}
