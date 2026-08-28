import type {
  PlatformAssetEdgeKind,
  PlatformAssetEdgeKindDescriptor,
  PlatformAssetGraphSchemaResponse,
  PlatformAssetGraphSource,
  PlatformAssetGraphVisibilityLevel,
  PlatformAssetGraphVisibilityMode,
  PlatformAssetKind,
  PlatformAssetKindDescriptor
} from "#shared/asset-graph";
export const PLATFORM_ASSET_ONTOLOGY_SCHEMA_VERSION = "2026-05-18.asset-ontology.v4";

export const ASSET_KIND_DESCRIPTORS: PlatformAssetKindDescriptor[] = [
  {
    kind: "runtime_capability",
    label: "Runtime capability",
    description: "A capability installed on the active platform runtime.",
    layer: "runtime",
    owningRegistry: "runtime.capabilities",
    queryableFields: ["id", "sourceId", "label", "description", "status", "metadata.category", "metadata.service"],
    identity: { idPrefix: "runtime_capability:", sourceIdScope: "runtime capability id" }
  },
  {
    kind: "business_capability",
    label: "Business capability",
    description: "A product or workflow capability assembled from platform assets.",
    layer: "business",
    owningRegistry: "runtime.business-capabilities",
    queryableFields: ["id", "sourceId", "label", "description", "status", "metadata.domain"],
    identity: { idPrefix: "business_capability:", sourceIdScope: "business capability id" }
  },
  {
    kind: "frontend_section",
    label: "Frontend section",
    description: "A shell navigation section surfaced by the active runtime.",
    layer: "navigation",
    owningRegistry: "runtime.navigation",
    queryableFields: ["id", "sourceId", "label", "description", "metadata.category"],
    identity: { idPrefix: "frontend_section:", sourceIdScope: "section id" }
  },
  {
    kind: "scenario",
    label: "Scenario",
    description: "A scenario workflow exposed by runtime metadata.",
    layer: "business",
    owningRegistry: "runtime.scenarios",
    queryableFields: ["id", "sourceId", "label", "description", "metadata.category"],
    identity: { idPrefix: "scenario:", sourceIdScope: "scenario id" }
  },
  {
    kind: "marketplace_product",
    label: "Marketplace product",
    description: "A packaged marketplace product or installable capability.",
    layer: "control_plane",
    owningRegistry: "runtime.business-capabilities",
    queryableFields: ["id", "sourceId", "label", "description", "status"],
    identity: { idPrefix: "marketplace_product:", sourceIdScope: "marketplace product id" }
  },
  {
    kind: "ontology_object_type",
    label: "Ontology object type",
    description: "A domain object type in the active ontology registry.",
    layer: "ontology",
    owningRegistry: "ontology.registry",
    queryableFields: ["id", "sourceId", "label", "description", "metadata.category"],
    identity: { idPrefix: "ontology_object_type:", sourceIdScope: "ontology object type id" }
  },
  {
    kind: "ontology_link_type",
    label: "Ontology link type",
    description: "A relationship type between ontology object types.",
    layer: "ontology",
    owningRegistry: "ontology.registry",
    queryableFields: ["id", "sourceId", "label", "description", "status", "metadata.cardinality"],
    identity: { idPrefix: "ontology_link_type:", sourceIdScope: "ontology link id" }
  },
  {
    kind: "ontology_data_source",
    label: "Ontology data source",
    description: "A data source declared by the active ontology registry.",
    layer: "ontology",
    owningRegistry: "ontology.registry",
    queryableFields: ["id", "sourceId", "label", "description", "status", "metadata.kind"],
    identity: { idPrefix: "ontology_data_source:", sourceIdScope: "ontology data source id" }
  },
  {
    kind: "ontology_query_pattern",
    label: "Ontology query pattern",
    description: "A reusable ontology traversal or query pattern.",
    layer: "ontology",
    owningRegistry: "ontology.registry",
    queryableFields: ["id", "sourceId", "label", "description", "status"],
    identity: { idPrefix: "ontology_query_pattern:", sourceIdScope: "ontology query pattern id" }
  },
  {
    kind: "action_type",
    label: "Action type",
    description: "A governed action type bound to ontology targets.",
    layer: "execution",
    owningRegistry: "actions.registry",
    queryableFields: ["id", "sourceId", "label", "description", "status", "metadata.riskLevel"],
    identity: { idPrefix: "action_type:", sourceIdScope: "action type id" }
  },
  {
    kind: "toolbox",
    label: "Toolbox",
    description: "A group of tools with a shared permission boundary.",
    layer: "execution",
    owningRegistry: "tools.registry",
    queryableFields: ["id", "sourceId", "label", "description", "status", "metadata.permission"],
    identity: { idPrefix: "toolbox:", sourceIdScope: "toolbox id" }
  },
  {
    kind: "tool",
    label: "Tool",
    description: "A callable platform or plugin tool.",
    layer: "execution",
    owningRegistry: "tools.registry",
    queryableFields: ["id", "sourceId", "label", "description", "status", "metadata.category"],
    identity: { idPrefix: "tool:", sourceIdScope: "tool name" }
  },
  {
    kind: "data_connection_source",
    label: "Data connection source",
    description: "A source registered by the Data Connection service.",
    layer: "data_connection",
    owningRegistry: "data-connection.registry",
    queryableFields: ["id", "sourceId", "label", "description", "status", "metadata.kind", "metadata.system"],
    identity: { idPrefix: "data_connection_source:", sourceIdScope: "data connection source id" }
  },
  {
    kind: "data_connection_source_instance",
    label: "Data connection source instance",
    description: "A configured runtime instance of a Data Connection source with credential and health boundary metadata.",
    layer: "data_connection",
    owningRegistry: "data-connection.registry",
    queryableFields: [
      "id",
      "sourceId",
      "label",
      "description",
      "status",
      "metadata.sourceId",
      "metadata.system",
      "metadata.runtime",
      "metadata.authMode"
    ],
    identity: { idPrefix: "data_connection_source_instance:", sourceIdScope: "data connection source instance id" }
  },
  {
    kind: "data_connection_source_health_record",
    label: "Data connection source health record",
    description: "A source-scoped health observation linked to the configured source instance and ontology data sources.",
    layer: "data_connection",
    owningRegistry: "data-connection.registry",
    queryableFields: [
      "id",
      "sourceId",
      "label",
      "description",
      "status",
      "metadata.sourceId",
      "metadata.sourceInstanceId",
      "metadata.configured",
      "metadata.checkedAt",
      "metadata.evidence"
    ],
    identity: { idPrefix: "data_connection_source_health_record:", sourceIdScope: "data connection source health record id" }
  },
  {
    kind: "data_connection_sync",
    label: "Data connection sync",
    description: "A sync definition or run family owned by a data connection source.",
    layer: "data_connection",
    owningRegistry: "data-connection.registry",
    queryableFields: ["id", "sourceId", "label", "description", "status", "metadata.mode", "metadata.target"],
    identity: { idPrefix: "data_connection_sync:", sourceIdScope: "data connection sync id" }
  },
  {
    kind: "data_connection_sync_snapshot",
    label: "Data connection sync snapshot",
    description: "A materialized snapshot created from a Data Connection sync run and linked to ontology data sources.",
    layer: "data_connection",
    owningRegistry: "data-connection.registry",
    queryableFields: [
      "id",
      "sourceId",
      "label",
      "description",
      "status",
      "metadata.runId",
      "metadata.syncId",
      "metadata.sourceId",
      "metadata.sourceInstanceId",
      "metadata.schemaDigest",
      "metadata.contentDigest"
    ],
    identity: { idPrefix: "data_connection_sync_snapshot:", sourceIdScope: "data connection sync snapshot id" }
  },
  {
    kind: "data_connection_agent",
    label: "Data connection agent",
    description: "A runtime or host agent used by a data connection source.",
    layer: "data_connection",
    owningRegistry: "data-connection.registry",
    queryableFields: ["id", "sourceId", "label", "status", "metadata.runtime", "metadata.host"],
    identity: { idPrefix: "data_connection_agent:", sourceIdScope: "data connection agent id" }
  },
  {
    kind: "data_connection_webhook",
    label: "Data connection webhook",
    description: "A webhook endpoint policy associated with a data connection source.",
    layer: "data_connection",
    owningRegistry: "data-connection.registry",
    queryableFields: ["id", "sourceId", "label", "description", "status", "metadata.direction"],
    identity: { idPrefix: "data_connection_webhook:", sourceIdScope: "data connection webhook id" }
  },
  {
    kind: "object_provider",
    label: "Object provider",
    description: "A materialization provider that maps source rows into ontology object records.",
    layer: "control_plane",
    owningRegistry: "objects.providers",
    queryableFields: [
      "id",
      "sourceId",
      "label",
      "description",
      "status",
      "metadata.objectTypeId",
      "metadata.dataSourceId",
      "metadata.sourceInstanceId",
      "metadata.dataConnectionSourceId",
      "metadata.providerVersion"
    ],
    identity: { idPrefix: "object_provider:", sourceIdScope: "object provider id" }
  },
  {
    kind: "platform_application",
    label: "Platform application",
    description: "A published application normalized by the global application registry.",
    layer: "application",
    owningRegistry: "applications.registry",
    queryableFields: ["id", "sourceId", "label", "description", "status", "metadata.producer", "metadata.projectId"],
    identity: { idPrefix: "platform_application:", sourceIdScope: "platform application id" }
  },
  {
    kind: "saved_object_set",
    label: "Saved ObjectSet",
    description: "A saved backend ObjectSet control-plane asset.",
    layer: "control_plane",
    owningRegistry: "objects.saved-object-sets",
    queryableFields: ["id", "sourceId", "label", "description", "status", "metadata.owner"],
    identity: { idPrefix: "saved_object_set:", sourceIdScope: "saved ObjectSet id" }
  }
];

export const EDGE_KIND_DESCRIPTORS: PlatformAssetEdgeKindDescriptor[] = [
  {
    kind: "contains",
    label: "Contains",
    description: "The source asset contains or groups the target asset.",
    directed: true,
    constraints: [{ from: "*", to: "*" }]
  },
  {
    kind: "depends_on",
    label: "Depends on",
    description: "The source asset depends on the target asset.",
    directed: true,
    constraints: [{ from: "*", to: "*" }]
  },
  {
    kind: "references",
    label: "References",
    description: "The source asset references the target asset without owning it.",
    directed: true,
    constraints: [{ from: "*", to: "*" }]
  },
  {
    kind: "uses",
    label: "Uses",
    description: "The source asset invokes or relies on a tool or toolbox.",
    directed: true,
    constraints: [
      { from: "*", to: "tool" },
      { from: "*", to: "toolbox" }
    ]
  },
  {
    kind: "backs",
    label: "Backs",
    description: "The target data source backs the source asset.",
    directed: true,
    constraints: [{ from: "*", to: "ontology_data_source" }]
  },
  {
    kind: "binds",
    label: "Binds",
    description: "The source asset is bound to an ontology object type.",
    directed: true,
    constraints: [
      { from: "action_type", to: "ontology_object_type" },
      { from: "ontology_query_pattern", to: "ontology_object_type" },
      { from: "saved_object_set", to: "ontology_object_type" }
    ]
  },
  {
    kind: "connects",
    label: "Connects",
    description: "The source link asset connects ontology object types.",
    directed: true,
    constraints: [{ from: "ontology_link_type", to: "ontology_object_type" }]
  },
  {
    kind: "traverses",
    label: "Traverses",
    description: "The source asset traverses an ontology link type.",
    directed: true,
    constraints: [{ from: "ontology_query_pattern", to: "ontology_link_type" }]
  },
  {
    kind: "triggers",
    label: "Triggers",
    description: "The source asset triggers a governed action type.",
    directed: true,
    constraints: [{ from: "data_connection_webhook", to: "action_type" }]
  },
  {
    kind: "surfaces",
    label: "Surfaces",
    description: "The source asset exposes the target asset to a user or workflow surface.",
    directed: true,
    constraints: [{ from: "*", to: "*" }]
  },
  {
    kind: "publishes",
    label: "Publishes",
    description: "The source asset publishes or packages the target asset.",
    directed: true,
    constraints: [{ from: "business_capability", to: "marketplace_product" }]
  },
  {
    kind: "produces",
    label: "Produces",
    description: "The source asset produces the target ontology object type or outcome.",
    directed: true,
    constraints: [{ from: "action_type", to: "ontology_object_type" }]
  }
];

export const ASSET_KIND_BY_ID = new Map(ASSET_KIND_DESCRIPTORS.map((descriptor) => [descriptor.kind, descriptor]));
export const EDGE_KIND_BY_ID = new Map(EDGE_KIND_DESCRIPTORS.map((descriptor) => [descriptor.kind, descriptor]));
export const ASSET_SOURCES = new Set<PlatformAssetGraphSource>([
  "platform.asset-graph",
  "runtime.capabilities",
  "runtime.business-capabilities",
  "runtime.navigation",
  "runtime.scenarios",
  "ontology.registry",
  "actions.registry",
  "tools.registry",
  "data-connection.registry",
  "applications.registry",
  "objects.providers",
  "objects.saved-object-sets"
]);

export const emptyNodeCounts: Record<PlatformAssetKind, number> = Object.fromEntries(
  ASSET_KIND_DESCRIPTORS.map((descriptor) => [descriptor.kind, 0])
) as Record<PlatformAssetKind, number>;

export const emptyEdgeCounts: Record<PlatformAssetEdgeKind, number> = Object.fromEntries(
  EDGE_KIND_DESCRIPTORS.map((descriptor) => [descriptor.kind, 0])
) as Record<PlatformAssetEdgeKind, number>;

export const VISIBILITY_LEVELS: PlatformAssetGraphVisibilityLevel[] = ["public", "internal", "restricted"];
export const VISIBILITY_MODES: PlatformAssetGraphVisibilityMode[] = ["full", "internal", "public"];

export const emptyHiddenVisibilityCounts: Record<PlatformAssetGraphVisibilityLevel, number> = {
  public: 0,
  internal: 0,
  restricted: 0
};

export function platformAssetGraphSchema(): PlatformAssetGraphSchemaResponse {
  return {
    ok: true,
    kind: "platform_asset_graph_schema",
    schemaVersion: PLATFORM_ASSET_ONTOLOGY_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    nodeKinds: ASSET_KIND_DESCRIPTORS,
    edgeKinds: EDGE_KIND_DESCRIPTORS,
    visibility: {
      defaultMode: "full",
      modes: VISIBILITY_MODES,
      levels: VISIBILITY_LEVELS
    }
  };
}

