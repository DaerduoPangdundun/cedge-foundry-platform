import type { DataConnectionConnectorCatalog } from "../adapter.js";
import { MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID } from "../runtime_ontology_data_sources.js";
import { sourceTypeConfiguration } from "../../catalog/source_type_configuration.js";
import {
  MATLAB_AGENT_ID,
  MATLAB_ICON_URL,
  MATLAB_RESULTS_SYNC_ID,
  MATLAB_SOURCE_ID,
  MATLAB_SOURCE_TYPE_ID,
  MATLAB_WORKSPACE_SYNC_ID,
  type MatlabConnectorConfig
} from "./matlab_connector_config.js";

export function matlabDataConnectionConnectorCatalog(
  generatedAt: string,
  config: MatlabConnectorConfig
): DataConnectionConnectorCatalog {
  const endpoint = config.publicEndpoint ?? config.serviceEndpoint;
  const configured = Boolean(config.serviceEndpoint);
  const status = configured ? "partial" : "planned";
  const diagnostics = configured
    ? ["MATLAB connector service endpoint is configured; live engine operations stay behind the service boundary."]
    : ["Set MATLAB_CONNECTOR_SERVICE_URL after starting the MATLAB connector service."];
  return {
    sourceTypes: [{
      id: MATLAB_SOURCE_TYPE_ID,
      name: "MATLAB Engine",
      family: "Scientific computing",
      protocol: "MATLAB Engine / local service",
      status: "experimental",
      description: "Heavy connector for MATLAB desktop or engine sessions, workspace variables, scripts, controlled computations, result snapshots, and governed workspace writeback.",
      icon: "calculator",
      iconUrl: MATLAB_ICON_URL,
      capabilities: ["Workspace variables", "Workspace writeback", "Controlled computations", "Script discovery", "Simulation outputs", "Schema snapshot", "Preview", "Dry-run sync"],
      workerSupport: ["agent_worker", "local_runtime"],
      setupRequirements: ["MATLAB desktop or MATLAB Engine runtime", "MATLAB connector service URL"],
      configuration: sourceTypeConfiguration({
        id: MATLAB_SOURCE_TYPE_ID,
        name: "MATLAB Engine",
        family: "Scientific computing",
        protocol: "MATLAB Engine / local service",
        status: "experimental",
        description: "",
        icon: "calculator",
        capabilities: [],
        workerSupport: ["agent_worker", "local_runtime"],
        setupRequirements: []
      }),
      displayOrder: 3.5,
      recommended: false
    }],
    sources: [{
      id: MATLAB_SOURCE_ID,
      name: "MATLAB local session",
      kind: MATLAB_SOURCE_TYPE_ID,
      status,
      runtime: "external_http",
      system: "MATLAB",
      description: "Local heavy runtime for MATLAB workspace variables, scripts, controlled computations, simulation inputs, and generated result tables.",
      owner: "engineering",
      authMode: "local_runtime",
      iconUrl: MATLAB_ICON_URL,
      ...(endpoint ? { endpoint } : {}),
      ontologyDataSources: [MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID],
      capabilities: ["workspace discovery", "workspace writeback", "controlled computation", "script inventory", "schema snapshot", "preview", "sync dry-run"],
      syncIds: [MATLAB_WORKSPACE_SYNC_ID, MATLAB_RESULTS_SYNC_ID],
      agentIds: [MATLAB_AGENT_ID],
      webhookIds: [],
      objectRefs: ["workspace:", "computations:", "scripts:", "results:"],
      health: {
        configured,
        lastCheckedAt: generatedAt,
        summary: configured
          ? "MATLAB connector service is configured; dispatch will validate the live runtime."
          : "MATLAB connector service is not configured yet.",
        diagnostics
      }
    }],
    syncs: [
      {
        id: MATLAB_WORKSPACE_SYNC_ID,
        sourceId: MATLAB_SOURCE_ID,
        name: "MATLAB workspace snapshot",
        mode: "manual",
        status,
        target: "MATLAB workspace variables",
        description: "Captures selected workspace variables as governed Data Connection artifacts.",
        schedule: "On demand",
        tools: ["matlab.workspace", "matlab.whos", "matlab.table.preview"],
        blockers: configured ? [] : diagnostics,
        objectRefs: ["workspace:"]
      },
      {
        id: MATLAB_RESULTS_SYNC_ID,
        sourceId: MATLAB_SOURCE_ID,
        name: "MATLAB result snapshot",
        mode: "manual",
        status,
        target: "MATLAB result tables and simulation outputs",
        description: "Captures connector-produced result tables after governed MATLAB execution.",
        schedule: "On demand",
        tools: ["matlab.results", "matlab.simulation.outputs"],
        blockers: configured ? [] : diagnostics,
        objectRefs: ["results:"]
      }
    ],
    agents: [{
      id: MATLAB_AGENT_ID,
      sourceId: MATLAB_SOURCE_ID,
      name: "MATLAB connector service",
      runtime: "planned_external_agent",
      status,
      host: endpoint ?? "not configured",
      capabilities: ["local MATLAB session", "workspace inspection", "workspace writeback", "controlled computation", "script discovery", "dry-run sync"],
      diagnostics
    }],
    webhooks: [],
    governance: {
      credentialStorage: "MATLAB connector uses a local runtime boundary; platform stores only service references and never MATLAB workspace values as credentials.",
      writebackPolicy: "Dry-run workspace writeback is always available. Live workspace writes and controlled computations require the Python bridge, a connected MATLAB Engine session, and explicit MATLAB_BRIDGE_ENABLE_LIVE_EXECUTION=true.",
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
