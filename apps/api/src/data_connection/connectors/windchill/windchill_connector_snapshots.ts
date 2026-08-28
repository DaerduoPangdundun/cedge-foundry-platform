import { createHash } from "node:crypto";
import type {
  DataConnectionSchemaField,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse,
  DataConnectionStatus
} from "#shared/data-connection";
import type { WindchillHealthProbe } from "./windchill_connector_client.js";
import { WINDCHILL_REQUIRED_OBJECT_REFS_BY_DOMAIN } from "./windchill_connector_catalog.js";
import {
  WINDCHILL_CAD_SYNC_ID,
  WINDCHILL_CHANGE_SYNC_ID,
  WINDCHILL_DATA_ADMIN_SYNC_ID,
  WINDCHILL_DOCUMENTS_SYNC_ID,
  WINDCHILL_ONTOLOGY_DATA_SOURCES,
  WINDCHILL_PARTS_SYNC_ID,
  WINDCHILL_PRINCIPAL_SYNC_ID,
  WINDCHILL_SOURCE_ID,
  WINDCHILL_SYNC_ID,
  windchillCredentialsConfigured,
  type WindchillSourceConfig
} from "./windchill_connector_config.js";

interface WindchillSurfaceRow {
  domain: string;
  entitySets: string;
  objectCoverage: string;
  operations: string;
  status: DataConnectionStatus;
  endpoint: string;
  credentialScope: string;
  syncTarget: string;
  notes: string;
}

const WINDCHILL_FIELDS: DataConnectionSchemaField[] = [
  { name: "Domain", type: "CHAR", origin: "Windchill WRS/OData", linked: 4, sourceField: "domain" },
  { name: "Entity Sets", type: "TEXT", origin: "Windchill WRS/OData", linked: 4, sourceField: "entitySets" },
  { name: "Object Coverage", type: "TEXT", origin: "Windchill WRS/OData", linked: 3, sourceField: "objectCoverage" },
  { name: "Operations", type: "TEXT", origin: "Windchill WRS/OData", linked: 2, sourceField: "operations" },
  { name: "Status", type: "CHAR", origin: "Windchill WRS/OData", linked: 2, sourceField: "status" },
  { name: "Endpoint", type: "URI", origin: "Windchill WRS/OData", linked: 2, sourceField: "endpoint" },
  { name: "Credential Scope", type: "CHAR", origin: "Windchill WRS/OData", linked: 2, sourceField: "credentialScope" },
  { name: "Sync Target", type: "CHAR", origin: "Windchill WRS/OData", linked: 2, sourceField: "syncTarget" },
  { name: "Notes", type: "TEXT", origin: "Windchill WRS/OData", linked: 1, nullable: true, sourceField: "notes" }
];

const WINDCHILL_SYNC_IDS = [
  WINDCHILL_SYNC_ID,
  WINDCHILL_DATA_ADMIN_SYNC_ID,
  WINDCHILL_PARTS_SYNC_ID,
  WINDCHILL_DOCUMENTS_SYNC_ID,
  WINDCHILL_CAD_SYNC_ID,
  WINDCHILL_CHANGE_SYNC_ID,
  WINDCHILL_PRINCIPAL_SYNC_ID
];

const DEFAULT_DOMAIN_SURFACES: Record<string, Omit<WindchillSurfaceRow, "domain" | "status" | "endpoint" | "credentialScope">> = {
  DataAdmin: {
    entitySets: "Containers, Folders, LifecycleStates, TypeDefinitions",
    objectCoverage: "Container and metadata discovery",
    operations: "read metadata, resolve containers, inspect type definitions",
    syncTarget: "Windchill metadata coverage",
    notes: "Used before object syncs to anchor container and type context."
  },
  DocMgmt: {
    entitySets: "Documents, DocumentContents, DocumentUses",
    objectCoverage: "WTDocument and primary content references",
    operations: "document lookup, content download readiness, document history",
    syncTarget: "Document object and content index",
    notes: "Content extraction remains governed by the document-content index pipeline."
  },
  ProdMgmt: {
    entitySets: "Parts, PartUses, PartAlternates, PartRepresentations",
    objectCoverage: "WTPart, BOM, and product structure",
    operations: "part lookup, BOM read, usage-link traversal",
    syncTarget: "Part and BOM graph snapshots",
    notes: "BOM writes remain outside this read-only connector."
  },
  ChangeMgmt: {
    entitySets: "ChangeRequests, ChangeNotices, ChangeTasks, Changeables",
    objectCoverage: "Change objects and affected/resulting links",
    operations: "change lookup, affected object traversal, lifecycle audit",
    syncTarget: "Change impact traceability",
    notes: "Change traceability is available only when every required WRS surface is exposed."
  },
  CADDocumentMgmt: {
    entitySets: "CADDocuments, CADDocumentUses, BuildRules",
    objectCoverage: "CAD documents and CAD-to-part relationships",
    operations: "CAD lookup, CAD/part link traversal",
    syncTarget: "CAD relationship coverage",
    notes: "Native CAD extraction is not exposed by this Data Connection connector."
  },
  PrincipalMgmt: {
    entitySets: "Users, Groups, Organizations",
    objectCoverage: "Principals for owner and responsibility resolution",
    operations: "principal lookup, owner mapping",
    syncTarget: "Identity enrichment for Windchill objects",
    notes: "Permission evaluation stays in the source system."
  }
};

function selectedFields(request: DataConnectionSourcePreviewRequest): Array<{ field: DataConnectionSchemaField; index: number }> {
  const requested = new Set((request.fieldNames ?? []).map((field) => field.trim()).filter(Boolean));
  return WINDCHILL_FIELDS
    .map((field, index) => ({ field, index }))
    .filter(({ field }) => !requested.size || requested.has(field.name))
    .slice(0, 25);
}

function boundedPreviewLimit(config: WindchillSourceConfig, request: DataConnectionSourcePreviewRequest): number {
  const requested = typeof request.limit === "number" && Number.isFinite(request.limit)
    ? request.limit
    : config.previewLimit;
  return Math.max(1, Math.min(50, requested));
}

function windchillSurfaceRows(config: WindchillSourceConfig, health: WindchillHealthProbe): WindchillSurfaceRow[] {
  const availability = health.entitySetAvailability;
  const availableObjectRefs = new Set(availability?.availableObjectRefs ?? []);
  const unknownDomains = new Set(availability?.unknownDomains ?? []);
  return config.domains.map((domain) => {
    const surface = DEFAULT_DOMAIN_SURFACES[domain] ?? {
      entitySets: "Configured by WINDCHILL_WRS_DOMAINS",
      objectCoverage: "Custom WRS domain",
      operations: "metadata probe and object reads",
      syncTarget: "Custom Windchill source snapshot",
      notes: "Custom domain coverage should be reviewed before production promotion."
    };
    const domainPrefix = `entityset:${domain}/`;
    const liveEntitySets = [...availableObjectRefs]
      .filter((objectRef) => objectRef.startsWith(domainPrefix))
      .map((objectRef) => objectRef.slice(domainPrefix.length))
      .sort();
    const requiredObjectRefs = WINDCHILL_REQUIRED_OBJECT_REFS_BY_DOMAIN[domain] ?? [];
    const missingRequiredSurfaces = requiredObjectRefs
      .filter((objectRef) => !availableObjectRefs.has(objectRef))
      .map((objectRef) => objectRef.split("/").at(-1) ?? objectRef);
    const metadataUnknown = Boolean(availability) && unknownDomains.has(domain);
    const status = !availability || metadataUnknown
      ? "blocked"
      : missingRequiredSurfaces.length
        ? liveEntitySets.length ? "partial" : "blocked"
        : "ready";
    const entitySets = availability
      ? metadataUnknown
        ? "Metadata unavailable"
        : liveEntitySets.length
          ? liveEntitySets.join(", ")
          : "No entity sets exposed"
      : "Metadata unavailable";
    const coverageNote = availability
      ? metadataUnknown
        ? `Live WRS metadata coverage is unavailable for ${domain}.`
        : `Live WRS metadata exposed: ${liveEntitySets.join(", ") || "none"}.`
      : `Live WRS metadata coverage is unavailable for ${domain}.`;
    const missingNote = missingRequiredSurfaces.length
      ? `Required WRS surfaces not exposed: ${missingRequiredSurfaces.join(", ")}.`
      : "";
    return {
      domain,
      ...surface,
      entitySets,
      status,
      endpoint: config.baseUrl ? `${config.baseUrl}${config.apiRoot}/${domain}` : "Configured through WINDCHILL_BASE_URL",
      credentialScope: windchillCredentialsConfigured(config) ? "runtime service account" : "not configured",
      notes: [surface.notes, coverageNote, missingNote].filter(Boolean).join(" ")
    };
  });
}

function rowValues(row: WindchillSurfaceRow): string[] {
  return [
    row.domain,
    row.entitySets,
    row.objectCoverage,
    row.operations,
    row.status,
    row.endpoint,
    row.credentialScope,
    row.syncTarget,
    row.notes
  ];
}

function snapshotId(kind: "schema" | "preview", sampledAt: string): string {
  return `${WINDCHILL_SOURCE_ID}:${kind}:${sampledAt}`;
}

function digestValue(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

export function windchillSourceSchemaSnapshot(
  generatedAt: string,
  config: WindchillSourceConfig,
  health: WindchillHealthProbe
): DataConnectionSourceSchemaResponse {
  return {
    ok: true,
    kind: "data_connection_source_schema",
    generatedAt,
    sourceId: WINDCHILL_SOURCE_ID,
    sourceName: "Windchill WRS/OData",
    sampledAt: generatedAt,
    fields: WINDCHILL_FIELDS,
    rowCount: health.rowCount ?? config.domains.length,
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      snapshotId: snapshotId("schema", generatedAt),
      syncIds: WINDCHILL_SYNC_IDS,
      ontologyDataSources: WINDCHILL_ONTOLOGY_DATA_SOURCES,
      diagnostics: health.diagnostics
    }
  };
}

export function windchillSourcePreviewSnapshot(
  generatedAt: string,
  config: WindchillSourceConfig,
  health: WindchillHealthProbe,
  request: DataConnectionSourcePreviewRequest = {}
): DataConnectionSourcePreviewResponse {
  const selected = selectedFields(request);
  const rows = windchillSurfaceRows(config, health)
    .slice(0, boundedPreviewLimit(config, request))
    .map(rowValues)
    .map((row) => selected.map(({ index }) => row[index] ?? ""));
  return {
    ok: true,
    kind: "data_connection_source_preview",
    generatedAt,
    sourceId: WINDCHILL_SOURCE_ID,
    sourceName: "Windchill WRS/OData",
    sampledAt: generatedAt,
    fields: selected.map(({ field }) => field),
    rows,
    rowCount: config.domains.length,
    masked: true,
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      snapshotId: `${snapshotId("preview", generatedAt)}:${digestValue(JSON.stringify(request))}`,
      syncIds: WINDCHILL_SYNC_IDS,
      ontologyDataSources: WINDCHILL_ONTOLOGY_DATA_SOURCES,
      diagnostics: [
        `WRS API root: ${config.apiRoot}`,
        `Domains: ${config.domains.join(", ")}`,
        ...health.diagnostics
      ]
    }
  };
}
