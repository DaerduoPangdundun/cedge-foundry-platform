import type { DataConnectionConnectorCatalog } from "../adapter.js";
import { CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID } from "../runtime_ontology_data_sources.js";
import { sourceTypeConfiguration } from "../../catalog/source_type_configuration.js";
import {
  CREO_AGENT_ID,
  CREO_BOM_SYNC_ID,
  CREO_ICON_URL,
  CREO_MODEL_SYNC_ID,
  CREO_PARAMETER_SYNC_ID,
  CREO_RESULTS_SYNC_ID,
  CREO_SOURCE_ID,
  CREO_SOURCE_TYPE_ID,
  type CreoConnectorConfig
} from "./creo_connector_config.js";

export function creoDataConnectionConnectorCatalog(
  generatedAt: string,
  config: CreoConnectorConfig
): DataConnectionConnectorCatalog {
  const endpoint = config.publicEndpoint ?? config.serviceEndpoint;
  const configured = Boolean(config.serviceEndpoint);
  const bridgeConfigured = Boolean(config.nativeBridgePath);
  const status = configured ? "partial" : "planned";
  const diagnostics = configured
    ? [
        bridgeConfigured
          ? "Creo connector service and native bridge path are configured; live operations remain gated by connector governance."
          : "Creo connector service is configured; set CREO_NATIVE_BRIDGE_PATH to enable the C++ native bridge."
      ]
    : ["Set CREO_CONNECTOR_SERVICE_URL after starting the Creo connector service."];

  return {
    sourceTypes: [{
      id: CREO_SOURCE_TYPE_ID,
      name: "PTC Creo Parametric",
      family: "CAD / PLM",
      protocol: "Creo TOOLKIT / C++ native bridge",
      status: "experimental",
      description: "Heavy connector for Creo 9.0 sessions, active models, parameters, features, BOM, mass properties, derived result artifacts, and governed model writeback.",
      icon: "cube",
      iconUrl: CREO_ICON_URL,
      capabilities: ["Creo session", "Model structure", "Parameter read/write", "BOM extraction", "Mass properties", "Regeneration", "Artifact export", "Dry-run sync"],
      workerSupport: ["agent_worker", "local_runtime"],
      setupRequirements: ["Creo 9.0 desktop session", "Creo connector service URL", "C++ creo-native-bridge executable", "PTC TOOLKIT integration for live writeback"],
      configuration: sourceTypeConfiguration({
        id: CREO_SOURCE_TYPE_ID,
        name: "PTC Creo Parametric",
        family: "CAD / PLM",
        protocol: "Creo TOOLKIT / C++ native bridge",
        status: "experimental",
        description: "",
        icon: "cube",
        capabilities: [],
        workerSupport: ["agent_worker", "local_runtime"],
        setupRequirements: []
      }),
      displayOrder: 3.6,
      recommended: false
    }],
    sources: [{
      id: CREO_SOURCE_ID,
      name: "Creo local session",
      kind: CREO_SOURCE_TYPE_ID,
      status,
      runtime: "external_http",
      system: "PTC Creo",
      description: "Local heavy runtime for Creo sessions, active CAD models, model parameters, BOM, mass properties, generated artifacts, and governed writeback requests.",
      owner: "engineering",
      authMode: "local_runtime",
      iconUrl: CREO_ICON_URL,
      ...(endpoint ? { endpoint } : {}),
      ontologyDataSources: [CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID],
      capabilities: ["session discovery", "model schema", "parameter preview", "BOM preview", "dry-run sync", "governed writeback"],
      syncIds: [CREO_MODEL_SYNC_ID, CREO_PARAMETER_SYNC_ID, CREO_BOM_SYNC_ID, CREO_RESULTS_SYNC_ID],
      agentIds: [CREO_AGENT_ID],
      webhookIds: [],
      objectRefs: ["session:active", "model:active", "parameters:active", "features:active", "bom:active", "mass-properties:active", "exports:", "results:"],
      health: {
        configured,
        lastCheckedAt: generatedAt,
        summary: configured
          ? "Creo connector service is configured; dispatch will validate the local Creo runtime and C++ bridge."
          : "Creo connector service is not configured yet.",
        diagnostics
      }
    }],
    syncs: [
      {
        id: CREO_MODEL_SYNC_ID,
        sourceId: CREO_SOURCE_ID,
        name: "Creo model structure snapshot",
        mode: "manual",
        status,
        target: "Creo model tree",
        description: "Captures active model identity, model tree, feature outline, and CAD document context.",
        schedule: "On demand",
        tools: ["creo.session", "creo.model.tree", "creo.features"],
        blockers: configured ? [] : diagnostics,
        objectRefs: ["model:active", "features:active"]
      },
      {
        id: CREO_PARAMETER_SYNC_ID,
        sourceId: CREO_SOURCE_ID,
        name: "Creo parameter snapshot",
        mode: "manual",
        status,
        target: "Creo model parameters",
        description: "Captures model, part, assembly, and drawing parameters as governed tables.",
        schedule: "On demand",
        tools: ["creo.parameters"],
        blockers: configured ? [] : diagnostics,
        objectRefs: ["parameters:active"]
      },
      {
        id: CREO_BOM_SYNC_ID,
        sourceId: CREO_SOURCE_ID,
        name: "Creo BOM snapshot",
        mode: "manual",
        status,
        target: "Creo assembly BOM",
        description: "Captures active assembly components, quantities, material hints, and path refs.",
        schedule: "On demand",
        tools: ["creo.assembly.bom"],
        blockers: configured ? [] : diagnostics,
        objectRefs: ["bom:active"]
      },
      {
        id: CREO_RESULTS_SYNC_ID,
        sourceId: CREO_SOURCE_ID,
        name: "Creo derived result snapshot",
        mode: "manual",
        status,
        target: "Creo derived artifacts and calculation outputs",
        description: "Captures mass properties, generated exports, regeneration reports, and connector-produced calculation result references.",
        schedule: "On demand",
        tools: ["creo.mass_properties", "creo.export", "creo.regenerate"],
        blockers: configured ? [] : diagnostics,
        objectRefs: ["mass-properties:active", "exports:", "results:"]
      }
    ],
    agents: [{
      id: CREO_AGENT_ID,
      sourceId: CREO_SOURCE_ID,
      name: "Creo connector service",
      runtime: "planned_external_agent",
      status,
      host: endpoint ?? "not configured",
      capabilities: ["local Creo 9.0 session", "C++ native bridge dispatch", "model inspection", "parameter writeback", "regeneration", "artifact export", "dry-run sync"],
      diagnostics
    }],
    webhooks: [],
    governance: {
      credentialStorage: "Creo connector uses a local runtime boundary; platform stores only service references and never Creo model content as credentials.",
      writebackPolicy: "Dry-run writeback is always available. Live parameter updates, regeneration, and artifact export require the C++ bridge, PTC TOOLKIT integration, and CREO_CONNECTOR_ENABLE_WRITEBACK=true.",
      audit: [
        "connector.testConnection",
        "connector.discoverSources",
        "connector.inspectSchema",
        "connector.previewRecords",
        "connector.planSync",
        "connector.runSync",
        "connector.writeBackRecords"
      ]
    }
  };
}
