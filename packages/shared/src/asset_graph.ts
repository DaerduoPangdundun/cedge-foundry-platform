import type { PlatformPrincipal } from "./identity.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelLineageReadModel,
  PlatformDatasetKernelMetadata,
  PlatformDatasetKernelProjectionPublishReceipt,
  PlatformDatasetKernelTransactionProjectionReadModel,
} from "./platform_dataset_kernel.js";
import type {
  PlatformStorageKernelReadSurfaceContract
} from "./platform_storage_kernel.js";

export type PlatformAssetKind =
  | "runtime_capability"
  | "business_capability"
  | "frontend_section"
  | "scenario"
  | "marketplace_product"
  | "ontology_object_type"
  | "ontology_link_type"
  | "ontology_data_source"
  | "ontology_query_pattern"
  | "action_type"
  | "toolbox"
  | "tool"
  | "data_connection_source"
  | "data_connection_source_health_record"
  | "data_connection_source_instance"
  | "data_connection_sync"
  | "data_connection_sync_snapshot"
  | "data_connection_agent"
  | "data_connection_webhook"
  | "object_provider"
  | "platform_application"
  | "saved_object_set";

export type PlatformAssetEdgeKind =
  | "contains"
  | "depends_on"
  | "references"
  | "uses"
  | "backs"
  | "binds"
  | "connects"
  | "traverses"
  | "triggers"
  | "surfaces"
  | "publishes"
  | "produces";

export type PlatformAssetGraphSource =
  | "platform.asset-graph"
  | "runtime.capabilities"
  | "runtime.business-capabilities"
  | "runtime.navigation"
  | "runtime.scenarios"
  | "ontology.registry"
  | "actions.registry"
  | "tools.registry"
  | "data-connection.registry"
  | "applications.registry"
  | "objects.providers"
  | "objects.saved-object-sets";

export type PlatformAssetOntologyLayer =
  | "runtime"
  | "navigation"
  | "business"
  | "ontology"
  | "application"
  | "data_connection"
  | "execution"
  | "control_plane";

export type PlatformAssetKindSelector = PlatformAssetKind | "*";
export type PlatformAssetGraphVisibilityLevel = "public" | "internal" | "restricted";
export type PlatformAssetGraphVisibilityMode = "full" | "internal" | "public";

export interface PlatformAssetGraphPrincipal extends PlatformPrincipal {}

export interface PlatformAssetGraphVisibilityRequest {
  mode?: PlatformAssetGraphVisibilityMode;
  principal?: PlatformAssetGraphPrincipal;
}

export interface PlatformAssetGraphVisibilitySummary {
  mode: PlatformAssetGraphVisibilityMode;
  principal?: PlatformAssetGraphPrincipal;
  nodes: number;
  edges: number;
  hiddenNodes: number;
  hiddenEdges: number;
  hiddenByLevel: Record<PlatformAssetGraphVisibilityLevel, number>;
  hiddenReasons: Record<string, number>;
}

export interface PlatformAssetKindDescriptor {
  kind: PlatformAssetKind;
  label: string;
  description: string;
  layer: PlatformAssetOntologyLayer;
  owningRegistry: PlatformAssetGraphSource;
  queryableFields: string[];
  identity: {
    idPrefix: string;
    sourceIdScope: string;
  };
}

export interface PlatformAssetEdgeConstraint {
  from: PlatformAssetKindSelector;
  to: PlatformAssetKindSelector;
}

export interface PlatformAssetEdgeKindDescriptor {
  kind: PlatformAssetEdgeKind;
  label: string;
  description: string;
  directed: boolean;
  constraints: PlatformAssetEdgeConstraint[];
}

export interface PlatformAssetGraphNode {
  id: string;
  kind: PlatformAssetKind;
  sourceId: string;
  label: string;
  description?: string;
  status?: string;
  icon?: string;
  route?: string;
  source: PlatformAssetGraphSource;
  visibility?: PlatformAssetGraphVisibilityLevel;
  metadata?: Record<string, string | number | boolean | string[]>;
  kernel?: PlatformDatasetKernelMetadata;
}

export interface PlatformAssetGraphEdge {
  id: string;
  from: string;
  to: string;
  kind: PlatformAssetEdgeKind;
  label?: string;
  required?: boolean;
  source: PlatformAssetGraphSource;
  visibility?: PlatformAssetGraphVisibilityLevel;
  metadata?: Record<string, string | number | boolean | string[]>;
}

export interface PlatformAssetGraphSummary {
  nodes: number;
  edges: number;
  byKind: Record<PlatformAssetKind, number>;
  byEdgeKind: Record<PlatformAssetEdgeKind, number>;
}

export type PlatformAssetGraphKernelReadModel = PlatformDatasetKernelLineageReadModel;

export type PlatformAssetGraphStorageReadSurfaceSource =
  | "asset_graph_materialized_graph"
  | "asset_graph_query"
  | "asset_graph_lineage"
  | "asset_graph_impact";

export interface PlatformAssetGraphStorageReadSurfaceContract extends PlatformStorageKernelReadSurfaceContract {
  source: PlatformAssetGraphStorageReadSurfaceSource;
  snapshotId?: string;
}

export interface PlatformAssetGraphStorageKernelMetadata {
  readSurface: PlatformAssetGraphStorageReadSurfaceContract;
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead?: PlatformAssetGraphDatasetKernelReadDiagnostic;
}

export interface PlatformAssetGraphDatasetKernelReadDiagnostic {
  kind: "platform_asset_graph_dataset_kernel_read_diagnostic";
  datasetId: string;
  planId: string;
  status: string;
  recommendedAction: string;
  failedProofStep?: string;
  activeViewTransactionId?: string;
  ledgerTransactionId?: string;
}

export type PlatformAssetGraphValidationSeverity = "error" | "warning";
export type PlatformAssetGraphValidationField =
  | "node.kind"
  | "node.source"
  | "node.identity"
  | "edge.kind"
  | "edge.source"
  | "edge.endpoint"
  | "edge.constraint";

export interface PlatformAssetGraphValidationIssue {
  severity: PlatformAssetGraphValidationSeverity;
  field: PlatformAssetGraphValidationField;
  message: string;
  nodeId?: string;
  edgeId?: string;
  value?: string;
}

export interface PlatformAssetGraphValidationResult {
  ok: boolean;
  generatedAt: string;
  summary: {
    nodes: number;
    edges: number;
    errors: number;
    warnings: number;
  };
  issues: PlatformAssetGraphValidationIssue[];
}

export type PlatformAssetGraphPersistenceState = "disabled" | "persisted" | "error" | "skipped";

export interface PlatformAssetGraphPersistenceProvenance {
  state: PlatformAssetGraphPersistenceState;
  backend?: "postgres" | "memory";
  snapshotId?: string;
  persistedAt?: string;
  nodes?: number;
  edges?: number;
  error?: string;
}

export interface PlatformAssetGraphResponse {
  ok: true;
  kind: "platform_asset_graph";
  schemaVersion?: string;
  generatedAt: string;
  nodes: PlatformAssetGraphNode[];
  edges: PlatformAssetGraphEdge[];
  summary: PlatformAssetGraphSummary;
  kernel?: PlatformAssetGraphKernelReadModel;
  storage?: PlatformAssetGraphStorageKernelMetadata;
  validation?: PlatformAssetGraphValidationResult;
  writeProjection?: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt?: PlatformDatasetKernelProjectionPublishReceipt;
  activeView?: PlatformDatasetKernelActiveView;
  provenance: {
    source: "platform.asset-graph";
    runtimeId: string;
    diagnostics: string[];
    persistence?: PlatformAssetGraphPersistenceProvenance;
    visibility?: PlatformAssetGraphVisibilitySummary;
  };
}

export interface PlatformAssetGraphMaterializedResponse extends PlatformAssetGraphResponse {
  storage: PlatformAssetGraphStorageKernelMetadata & {
    activeView: PlatformDatasetKernelActiveView;
  };
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
}

export interface PlatformAssetGraphSchemaResponse {
  ok: true;
  kind: "platform_asset_graph_schema";
  schemaVersion: string;
  generatedAt: string;
  nodeKinds: PlatformAssetKindDescriptor[];
  edgeKinds: PlatformAssetEdgeKindDescriptor[];
  visibility: {
    defaultMode: PlatformAssetGraphVisibilityMode;
    modes: PlatformAssetGraphVisibilityMode[];
    levels: PlatformAssetGraphVisibilityLevel[];
  };
}

export type PlatformAssetGraphQueryScope = "live" | "latest_persisted";

export interface PlatformAssetGraphQueryRequest {
  scope?: PlatformAssetGraphQueryScope;
  q?: string;
  nodeIds?: string[];
  nodeKinds?: PlatformAssetKind[];
  edgeKinds?: PlatformAssetEdgeKind[];
  sources?: PlatformAssetGraphSource[];
  sourceIds?: string[];
  from?: string;
  to?: string;
  includeNeighbors?: boolean;
  visibility?: PlatformAssetGraphVisibilityRequest;
  limit?: number;
}

export interface PlatformAssetGraphQueryResponse {
  ok: true;
  kind: "platform_asset_graph_query";
  generatedAt: string;
  query: PlatformAssetGraphQueryRequest;
  nodes: PlatformAssetGraphNode[];
  edges: PlatformAssetGraphEdge[];
  summary: PlatformAssetGraphSummary;
  kernel?: PlatformAssetGraphKernelReadModel;
  storage?: PlatformAssetGraphStorageKernelMetadata;
  validation: PlatformAssetGraphValidationResult;
  provenance: {
    source: "platform.asset-graph";
    runtimeId: string;
    scope: PlatformAssetGraphQueryScope;
    snapshotId?: string;
    persistedAt?: string;
    diagnostics: string[];
    visibility?: PlatformAssetGraphVisibilitySummary;
  };
}

export type PlatformAssetGraphTraversalDirection = "upstream" | "downstream" | "both";
export type PlatformAssetGraphTraversalNodeDirection = "self" | "upstream" | "downstream" | "both";

export interface PlatformAssetGraphLineageRequest {
  scope?: PlatformAssetGraphQueryScope;
  nodeId: string;
  direction?: PlatformAssetGraphTraversalDirection;
  depth?: number;
  edgeKinds?: PlatformAssetEdgeKind[];
  includeRoot?: boolean;
  visibility?: PlatformAssetGraphVisibilityRequest;
  limit?: number;
}

export interface PlatformAssetGraphLineageNode {
  node: PlatformAssetGraphNode;
  depth: number;
  direction: PlatformAssetGraphTraversalNodeDirection;
  viaEdgeIds: string[];
}

export interface PlatformAssetGraphLineageResponse {
  ok: true;
  kind: "platform_asset_graph_lineage";
  generatedAt: string;
  query: PlatformAssetGraphLineageRequest;
  root: PlatformAssetGraphNode | null;
  lineage: PlatformAssetGraphLineageNode[];
  nodes: PlatformAssetGraphNode[];
  edges: PlatformAssetGraphEdge[];
  summary: PlatformAssetGraphSummary & {
    rootFound: boolean;
    maxDepth: number;
    frontier: number;
  };
  kernel?: PlatformAssetGraphKernelReadModel;
  storage?: PlatformAssetGraphStorageKernelMetadata;
  validation: PlatformAssetGraphValidationResult;
  provenance: {
    source: "platform.asset-graph";
    runtimeId: string;
    scope: PlatformAssetGraphQueryScope;
    snapshotId?: string;
    persistedAt?: string;
    diagnostics: string[];
    visibility?: PlatformAssetGraphVisibilitySummary;
  };
}

export type PlatformAssetImpactSeverity = "high" | "medium" | "low";

export interface PlatformAssetImpactRequest {
  scope?: PlatformAssetGraphQueryScope;
  nodeId: string;
  direction?: PlatformAssetGraphTraversalDirection;
  depth?: number;
  edgeKinds?: PlatformAssetEdgeKind[];
  visibility?: PlatformAssetGraphVisibilityRequest;
  limit?: number;
}

export interface PlatformAssetImpactItem {
  node: PlatformAssetGraphNode;
  distance: number;
  severity: PlatformAssetImpactSeverity;
  viaEdgeIds: string[];
  reasons: string[];
}

export interface PlatformAssetImpactResponse {
  ok: true;
  kind: "platform_asset_impact";
  generatedAt: string;
  query: PlatformAssetImpactRequest;
  root: PlatformAssetGraphNode | null;
  impacted: PlatformAssetImpactItem[];
  edges: PlatformAssetGraphEdge[];
  summary: {
    rootFound: boolean;
    impacted: number;
    edges: number;
    maxDepth: number;
    byKind: Record<PlatformAssetKind, number>;
    bySeverity: Record<PlatformAssetImpactSeverity, number>;
  };
  kernel?: PlatformAssetGraphKernelReadModel;
  storage?: PlatformAssetGraphStorageKernelMetadata;
  validation: PlatformAssetGraphValidationResult;
  provenance: {
    source: "platform.asset-graph";
    runtimeId: string;
    scope: PlatformAssetGraphQueryScope;
    snapshotId?: string;
    persistedAt?: string;
    diagnostics: string[];
    visibility?: PlatformAssetGraphVisibilitySummary;
  };
}
