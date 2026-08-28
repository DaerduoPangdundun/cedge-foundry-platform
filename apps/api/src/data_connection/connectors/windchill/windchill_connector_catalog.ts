import type {
  DataConnectionSync,
  DataConnectionSyncReadiness
} from "#shared/data-connection";
import type { DataConnectionConnectorCatalog } from "../adapter.js";
import type { WindchillHealthProbe } from "./windchill_connector_client.js";
import {
  WINDCHILL_AGENT_ID,
  WINDCHILL_CAD_SYNC_ID,
  WINDCHILL_CHANGE_SYNC_ID,
  WINDCHILL_CONTENT_SYNC_ID,
  WINDCHILL_DATA_ADMIN_SYNC_ID,
  WINDCHILL_ICON_URL,
  WINDCHILL_ONTOLOGY_DATA_SOURCES,
  WINDCHILL_PARTS_SYNC_ID,
  WINDCHILL_PRINCIPAL_SYNC_ID,
  WINDCHILL_SOURCE_ID,
  WINDCHILL_SYNC_ID,
  WINDCHILL_WEBHOOK_ID,
  windchillCredentialsConfigured,
  type WindchillSourceConfig
} from "./windchill_connector_config.js";

export const WINDCHILL_REQUIRED_OBJECT_REFS_BY_DOMAIN: Readonly<Record<string, readonly string[]>> = {
  DataAdmin: [
    "entityset:DataAdmin/Containers",
    "entityset:DataAdmin/Folders"
  ],
  ProdMgmt: [
    "entityset:ProdMgmt/Parts",
    "entityset:ProdMgmt/PartUses",
    "entityset:ProdMgmt/PartAlternates",
    "entityset:ProdMgmt/PartRepresentations"
  ],
  DocMgmt: [
    "entityset:DocMgmt/Documents",
    "entityset:DocMgmt/DocumentContents",
    "entityset:DocMgmt/DocumentUses"
  ],
  CADDocumentMgmt: [
    "entityset:CADDocumentMgmt/CADDocuments",
    "entityset:CADDocumentMgmt/CADDocumentUses",
    "entityset:CADDocumentMgmt/BuildRules"
  ],
  ChangeMgmt: [
    "entityset:ChangeMgmt/ChangeRequests",
    "entityset:ChangeMgmt/ChangeNotices",
    "entityset:ChangeMgmt/Changeables",
    "entityset:ChangeMgmt/ChangeTasks"
  ],
  PrincipalMgmt: [
    "entityset:PrincipalMgmt/Users",
    "entityset:PrincipalMgmt/Groups",
    "entityset:PrincipalMgmt/LicenseGroups",
    "entityset:PrincipalMgmt/Principals"
  ]
};

const WINDCHILL_DATA_ADMIN_REQUIRED_REFS = [...WINDCHILL_REQUIRED_OBJECT_REFS_BY_DOMAIN.DataAdmin];
const WINDCHILL_PARTS_REQUIRED_REFS = [...WINDCHILL_REQUIRED_OBJECT_REFS_BY_DOMAIN.ProdMgmt];
const WINDCHILL_CONTENT_REQUIRED_REFS = [...WINDCHILL_REQUIRED_OBJECT_REFS_BY_DOMAIN.DocMgmt];
const WINDCHILL_CAD_REQUIRED_REFS = [...WINDCHILL_REQUIRED_OBJECT_REFS_BY_DOMAIN.CADDocumentMgmt];
const WINDCHILL_CHANGE_REQUIRED_REFS = [...WINDCHILL_REQUIRED_OBJECT_REFS_BY_DOMAIN.ChangeMgmt];
const WINDCHILL_PRINCIPAL_REQUIRED_REFS = [...WINDCHILL_REQUIRED_OBJECT_REFS_BY_DOMAIN.PrincipalMgmt];

export function windchillDataConnectionConnectorCatalog(
  generatedAt: string,
  config: WindchillSourceConfig,
  health: WindchillHealthProbe
): DataConnectionConnectorCatalog {
  const blockers = health.status === "ready" ? [] : health.diagnostics;
  const dataAdminState = windchillSyncCatalogState(health, WINDCHILL_DATA_ADMIN_REQUIRED_REFS);
  const partsState = windchillSyncCatalogState(health, WINDCHILL_PARTS_REQUIRED_REFS);
  const contentState = windchillSyncCatalogState(health, WINDCHILL_CONTENT_REQUIRED_REFS);
  const cadState = windchillSyncCatalogState(health, WINDCHILL_CAD_REQUIRED_REFS);
  const changeState = windchillSyncCatalogState(health, WINDCHILL_CHANGE_REQUIRED_REFS);
  const principalState = windchillSyncCatalogState(health, WINDCHILL_PRINCIPAL_REQUIRED_REFS);
  return {
    sourceTypes: [],
    sources: [
      {
        id: WINDCHILL_SOURCE_ID,
        name: "Windchill WRS/OData",
        kind: "windchill-wrs",
        status: health.status,
        runtime: "live_wrs_client",
        system: "PTC Windchill",
        description: "Windchill REST Services connector for object, BOM, document, content-readiness, lifecycle, and relationship coverage.",
        owner: "platform",
        authMode: windchillCredentialsConfigured(config) ? "basic" : "planned",
        endpoint: config.publicEndpoint,
        iconUrl: WINDCHILL_ICON_URL,
        ontologyDataSources: WINDCHILL_ONTOLOGY_DATA_SOURCES,
        capabilities: ["object lookup", "BOM read", "document metadata", "content readiness", "relationship discovery", "write readiness"],
        syncIds: [
          WINDCHILL_SYNC_ID,
          WINDCHILL_DATA_ADMIN_SYNC_ID,
          WINDCHILL_PARTS_SYNC_ID,
          WINDCHILL_CONTENT_SYNC_ID,
          WINDCHILL_CAD_SYNC_ID,
          WINDCHILL_CHANGE_SYNC_ID,
          WINDCHILL_PRINCIPAL_SYNC_ID
        ],
        agentIds: [WINDCHILL_AGENT_ID],
        webhookIds: [WINDCHILL_WEBHOOK_ID],
        health: {
          configured: health.configured,
          lastCheckedAt: health.checkedAt ?? generatedAt,
          summary: health.summary,
          diagnostics: health.diagnostics
        }
      }
    ],
    syncs: [
      {
        id: WINDCHILL_SYNC_ID,
        sourceId: WINDCHILL_SOURCE_ID,
        name: "Windchill WRS coverage preview",
        mode: "batch",
        transactionType: "snapshot",
        status: health.status,
        target: "Windchill WRS metadata and relationship coverage",
        description: "Read-only WRS domain coverage for DataAdmin, DocMgmt, ProdMgmt, ChangeMgmt, CADDocumentMgmt, and PrincipalMgmt surfaces.",
        schedule: "On demand",
        objectRefs: [WINDCHILL_SOURCE_ID],
        rows: health.rowCount,
        lastRunAt: health.status === "ready" || health.status === "partial" ? generatedAt : undefined,
        tools: ["windchill.wrs.metadata", "windchill.coverage", "windchill.relationship_discovery"],
        blockers
      },
      {
        id: WINDCHILL_DATA_ADMIN_SYNC_ID,
        sourceId: WINDCHILL_SOURCE_ID,
        name: "Windchill data administration metadata",
        mode: "batch",
        transactionType: "snapshot",
        ...dataAdminState,
        target: "Containers and folder-scope metadata",
        description: "Reads DataAdmin containers and metadata anchors used to scope downstream Windchill objects.",
        schedule: "On demand",
        objectRefs: windchillRunnableObjectRefs(dataAdminState),
        rows: health.rowCount,
        tools: ["windchill.data_admin", "windchill.metadata", "windchill.connector_service"]
      },
      {
        id: WINDCHILL_PARTS_SYNC_ID,
        sourceId: WINDCHILL_SOURCE_ID,
        name: "Windchill parts and BOM",
        mode: "batch",
        transactionType: "snapshot",
        ...partsState,
        target: "WTPart, part usage, and product structure snapshots",
        description: "Read-only complete WTPart and PartUses snapshots for object and BOM materialization.",
        schedule: "On demand",
        objectRefs: windchillRunnableObjectRefs(partsState),
        rows: health.rowCount,
        tools: ["windchill.parts", "windchill.bom", "windchill.connector_service"]
      },
      {
        id: WINDCHILL_CONTENT_SYNC_ID,
        sourceId: WINDCHILL_SOURCE_ID,
        name: "Windchill documents and content readiness",
        mode: "batch",
        transactionType: "snapshot",
        ...contentState,
        target: "WTDocument metadata and primary-content readiness",
        description: "Identifies document metadata and primary-content readiness before governed content indexing; downstream OCR, native CAD extraction, and vector retrieval remain outside this connector.",
        schedule: "On demand",
        objectRefs: windchillRunnableObjectRefs(contentState),
        rows: health.rowCount,
        tools: ["windchill.documents", "windchill.content_readiness", "windchill.connector_service"]
      },
      {
        id: WINDCHILL_CAD_SYNC_ID,
        sourceId: WINDCHILL_SOURCE_ID,
        name: "Windchill CAD relationships",
        mode: "batch",
        transactionType: "snapshot",
        ...cadState,
        target: "CAD document and CAD-to-part relationship snapshots",
        description: "Reads complete CAD document and CAD relationship snapshots for downstream lineage.",
        schedule: "On demand",
        objectRefs: windchillRunnableObjectRefs(cadState),
        rows: health.rowCount,
        tools: ["windchill.cad", "windchill.cad_part_links", "windchill.connector_service"]
      },
      {
        id: WINDCHILL_CHANGE_SYNC_ID,
        sourceId: WINDCHILL_SOURCE_ID,
        name: "Windchill change traceability",
        mode: "batch",
        transactionType: "snapshot",
        ...changeState,
        target: "Change requests, notices, tasks, and affected object traceability",
        description: "Reads complete change management snapshots for traceability object projections.",
        schedule: "On demand",
        objectRefs: windchillRunnableObjectRefs(changeState),
        rows: health.rowCount,
        tools: ["windchill.change", "windchill.traceability", "windchill.connector_service"]
      },
      {
        id: WINDCHILL_PRINCIPAL_SYNC_ID,
        sourceId: WINDCHILL_SOURCE_ID,
        name: "Windchill principal directory",
        mode: "batch",
        transactionType: "snapshot",
        ...principalState,
        target: "Users, groups, license groups, and principals",
        description: "Reads PrincipalMgmt users, groups, and directory rows for owner and responsibility enrichment.",
        schedule: "On demand",
        objectRefs: windchillRunnableObjectRefs(principalState),
        rows: health.rowCount,
        tools: ["windchill.principals", "windchill.identity_enrichment", "windchill.connector_service"]
      }
    ],
    agents: [
      {
        id: WINDCHILL_AGENT_ID,
        sourceId: WINDCHILL_SOURCE_ID,
        name: "Windchill WRS client",
        runtime: "wrs_client",
        status: health.status,
        host: config.publicEndpoint ?? "not configured",
        capabilities: ["basic auth", "OData metadata", "read-only object access", "coverage preview", "CSRF readiness probe"],
        diagnostics: health.diagnostics
      }
    ],
    webhooks: [
      {
        id: WINDCHILL_WEBHOOK_ID,
        sourceId: WINDCHILL_SOURCE_ID,
        name: "Governed Windchill writeback",
        direction: "outbound",
        status: "planned",
        endpointPolicy: "Only through approved write proposals, dry-run validation, and explicit real-write enablement.",
        actionTypes: [],
        guardrails: ["proposal required", "approval required", "dry run required", "real writes disabled by default"],
        description: "Planned Data Connection writeback bridge; installed Windchill action plugins publish the governed action types."
      }
    ],
    governance: {
      credentialStorage: "Windchill credentials must stay in runtime environment variables; registry responses only expose endpoint and WRS domain metadata.",
      writebackPolicy: "Windchill connector is read-only in Data Connection. Writes require governed Windchill action proposals.",
      audit: ["Data Connection sync runs and snapshots", "Windchill WRS metadata coverage diagnostics"]
    }
  };
}

type WindchillSyncCatalogState = Pick<DataConnectionSync, "status" | "blockers"> & {
  readiness?: DataConnectionSyncReadiness;
};

function windchillSyncCatalogState(
  health: WindchillHealthProbe,
  requiredObjectRefs: readonly string[]
): WindchillSyncCatalogState {
  if (health.status === "blocked" && !health.entitySetAvailability) {
    return { status: "blocked", blockers: [...health.diagnostics] };
  }

  const availability = health.entitySetAvailability;
  const requiredDomains = uniqueDomains(requiredObjectRefs);
  const unknownDomainSet = new Set(
    availability?.unknownDomains.filter((domain) => requiredDomains.includes(domain))
      ?? requiredDomains
  );
  const availableSet = new Set(availability?.availableObjectRefs ?? []);
  const availableObjectRefs = requiredObjectRefs.filter((objectRef) => availableSet.has(objectRef));
  const missingObjectRefs = requiredObjectRefs.filter((objectRef) => {
    if (availableSet.has(objectRef)) return false;
    const domain = objectRefDomain(objectRef);
    return !domain || !unknownDomainSet.has(domain);
  });
  const readiness: DataConnectionSyncReadiness = {
    requiredObjectRefs: [...requiredObjectRefs],
    availableObjectRefs,
    missingObjectRefs,
    unknownDomains: Array.from(unknownDomainSet).sort()
  };

  if (!availability) {
    return {
      status: "blocked",
      blockers: ["Live Windchill WRS metadata coverage must be fully verified before this sync can run."],
      readiness
    };
  }
  if (missingObjectRefs.length || unknownDomainSet.size) {
    if (availableObjectRefs.length) {
      return {
        status: "partial",
        blockers: [],
        readiness
      };
    }
    return {
      status: "blocked",
      blockers: [
        `Required Windchill WRS entity sets are unavailable or unverified: ${[
          ...missingObjectRefs,
          ...Array.from(unknownDomainSet).map((domain) => `domain:${domain}`)
        ].join(", ")}.`
      ],
      readiness
    };
  }
  return {
    status: "ready",
    blockers: [],
    readiness
  };
}

function windchillRunnableObjectRefs(state: WindchillSyncCatalogState): string[] {
  if (state.status === "ready") return [...(state.readiness?.requiredObjectRefs ?? [])];
  if (state.status === "partial") return [...(state.readiness?.availableObjectRefs ?? [])];
  return [];
}

function objectRefDomain(objectRef: string): string | undefined {
  const match = /^(?:entityset|navigation):([^/]+)\//.exec(objectRef);
  return match?.[1];
}

function uniqueDomains(objectRefs: readonly string[]): string[] {
  return Array.from(new Set(objectRefs.map(objectRefDomain).filter((domain): domain is string => Boolean(domain))));
}
