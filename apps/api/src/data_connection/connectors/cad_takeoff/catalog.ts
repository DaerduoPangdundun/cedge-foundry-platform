import type { DataConnectionConnectorCatalog } from "../adapter.js";
import { sourceTypeConfiguration } from "../../catalog/source_type_configuration.js";
import { CAD_TAKEOFF_RUNTIME_ONTOLOGY_DATA_SOURCE_ID } from "../runtime_ontology_data_sources.js";
import {
  CAD_TAKEOFF_AGENT_ID,
  CAD_TAKEOFF_SOURCE_ID,
  CAD_TAKEOFF_SOURCE_TYPE_ID,
  CAD_TAKEOFF_SUMMARY_SYNC_ID,
  CAD_TAKEOFF_SYNC_ID,
  type CadTakeoffConnectorConfig
} from "./config.js";

export function cadTakeoffConnectorCatalog(
  generatedAt: string,
  config: CadTakeoffConnectorConfig
): DataConnectionConnectorCatalog {
  const endpoint = config.publicEndpoint ?? config.serviceEndpoint;
  const configured = Boolean(config.serviceEndpoint);
  const status = configured ? "partial" : "planned";
  const diagnostics = configured
    ? [
        config.dwgreadConfigured
          ? "CAD connector service is configured for native DXF and DWG parsing. Live health validates the C++ runtime and LibreDWG process."
          : "CAD connector service is configured. DXF parsing may be ready; DWG remains conditional until GNU LibreDWG dwgread is configured."
      ]
    : ["Start the CAD connector service and set CAD_CONNECTOR_SERVICE_URL."];

  const sourceTypeSeed = {
    id: CAD_TAKEOFF_SOURCE_TYPE_ID,
    name: "Open-source CAD drawings",
    family: "CAD / Engineering Cost",
    protocol: "Local filesystem + native C++ runtime + external LibreDWG",
    status: "experimental" as const,
    description: "Read-only extraction of DWG and DXF drawings into governed, versioned CAD tables and reference-backed artifacts.",
    icon: "cube" as const,
    capabilities: ["DWG/DXF discovery", "Layer/block/entity extraction", "Text and dimension extraction", "Door/window opening schedules", "Spatial evidence association", "Native C++ DXF header evidence", "Native C++ geometry and topology", "Parser-contract-bound cache", "Symbol candidates", "Unit-normalized quantity primitives", "Read-only sync", "Reference-backed JSONL artifacts"],
    workerSupport: ["local_runtime" as const],
    setupRequirements: ["Approved CAD source root", "Foundry native C++ CAD runtime", "GNU LibreDWG dwgread for DWG input", "Writable governed artifact root"]
  };
  return {
    sourceTypes: [{
      ...sourceTypeSeed,
      configuration: sourceTypeConfiguration(sourceTypeSeed),
      capabilityContracts: [
        {
          kind: "batch_sync",
          availability: configured ? "available" : "conditional",
          operations: ["inspectSchema", "previewRecords", "planSync", "runSync"],
          workerTypes: ["local_runtime"],
          targetKinds: ["dataset", "external_export", "connector_snapshot"],
          transactionTypes: ["snapshot"],
          prerequisites: ["Configured connector service and approved source/artifact roots"],
          limitations: ["Full extraction is reference-backed; connector responses carry only manifests and bounded previews"]
        },
        {
          kind: "media_sync",
          availability: config.dwgreadConfigured ? "available" : "conditional",
          operations: ["runSync"],
          workerTypes: ["local_runtime"],
          targetKinds: ["media_set", "virtual_media"],
          transactionTypes: ["snapshot"],
          prerequisites: ["GNU LibreDWG dwgread for DWG normalization"],
          limitations: ["Source drawings remain immutable; normalized DXF is a derived artifact"]
        }
      ],
      displayOrder: 3.55,
      recommended: true
    }],
    sources: [{
      id: CAD_TAKEOFF_SOURCE_ID,
      name: "Open-source CAD drawing folder",
      kind: CAD_TAKEOFF_SOURCE_TYPE_ID,
      status,
      runtime: "external_http",
      system: "Local CAD filesystem",
      description: "Approved read-only folder source for DWG/DXF discovery, previews, schemas, and normalized extraction artifacts.",
      owner: "engineering-cost",
      authMode: "local_runtime",
      ...(endpoint ? { endpoint } : {}),
      ontologyDataSources: [CAD_TAKEOFF_RUNTIME_ONTOLOGY_DATA_SOURCE_ID],
      capabilities: ["DWG/DXF discovery", "CAD schema", "C++ v2 units/extents evidence", "bounded preview", "snapshot extraction", "artifact manifest", "platform-ready takeoff summary"],
      syncIds: [CAD_TAKEOFF_SYNC_ID, CAD_TAKEOFF_SUMMARY_SYNC_ID],
      agentIds: [CAD_TAKEOFF_AGENT_ID],
      webhookIds: [],
      objectRefs: [],
      health: {
        configured,
        lastCheckedAt: generatedAt,
        summary: configured ? "CAD connector service is configured; run a source test to verify parser readiness." : "CAD connector service is not configured.",
        diagnostics
      }
    }],
    syncs: [{
      id: CAD_TAKEOFF_SYNC_ID,
      sourceId: CAD_TAKEOFF_SOURCE_ID,
      name: "Open-source CAD extraction",
      mode: "manual",
      transactionType: "snapshot",
      status,
      target: "Partitioned CAD datasets and drawing media",
      materializationTarget: {
        kind: "dataset",
        displayName: "Normalized CAD tables"
      },
      description: "Extracts drawing metadata, layers, blocks, entities, texts, dimensions, geometric tolerance source fields, inserts, XREFs, door/window opening schedules, spatial evidence, symbol candidates, quantity primitives, and summaries into partitioned JSONL artifacts with SHA-256 lineage.",
      schedule: "On demand or project folder cadence",
      tools: ["cad.native_cpp.parse", "cad.libredwg.convert", "cad.native_cpp.extract"],
      blockers: configured ? [] : diagnostics,
      objectRefs: []
    }, {
      id: CAD_TAKEOFF_SUMMARY_SYNC_ID,
      sourceId: CAD_TAKEOFF_SOURCE_ID,
      name: "CAD takeoff summary",
      mode: "manual",
      transactionType: "snapshot",
      status,
      target: "Governed CAD takeoff summary dataset",
      materializationTarget: {
        kind: "dataset",
        displayName: "CAD takeoff summaries"
      },
      description: "Publishes bounded, unit-normalized layer/entity quantity summaries with deterministic identities and evidence references for lightweight platform pipelines.",
      schedule: "After drawing extraction",
      tools: ["cad.native_cpp.parse", "cad.spatial.associate", "cad.quantity.normalize", "cad.takeoff.summarize"],
      blockers: configured ? [] : diagnostics,
      objectRefs: []
    }],
    agents: [{
      id: CAD_TAKEOFF_AGENT_ID,
      sourceId: CAD_TAKEOFF_SOURCE_ID,
      name: "Open-source CAD connector service",
      runtime: "planned_external_agent",
      status,
      host: endpoint ?? "not configured",
      capabilities: ["Read-only filesystem discovery", "Native C++ CAD runtime", "Optional external LibreDWG process", "Fail-closed native routing", "Version-bound parser cache", "Reference-backed extraction", "Spatial evidence and quantity summaries"],
      diagnostics
    }],
    webhooks: [],
    governance: {
      credentialStorage: "The local CAD connector does not require credentials; configured roots and executable paths remain server-side settings.",
      writebackPolicy: "Read-only. The connector never overwrites source DWG/DXF files.",
      audit: [
        "connector.testConnection",
        "connector.discoverSources",
        "connector.inspectSchema",
        "connector.previewRecords",
        "connector.planSync",
        "connector.runSync"
      ]
    }
  };
}
