import type { DataConnectionConnectorManifest } from "./data_connection_connectors.js";

export const FEM_SOURCE_TYPE = "gmsh-elmer";
export const FEM_SYNC = "sync-fem-dc";
export const FEM_OBJECT = "fem:dc-resistance";

export function gmshElmerManifest(): DataConnectionConnectorManifest {
  const operations: DataConnectionConnectorManifest["operations"] =
    ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync"];
  return {
    id: "platform.gmsh-elmer", sourceTypeId: FEM_SOURCE_TYPE, version: "1.0.0",
    name: "Gmsh / Elmer FEM", vendor: "Gmsh / CSC", family: "Engineering simulation",
    protocol: "Gmsh + ElmerGrid + ElmerSolver", status: "experimental", operations,
    capabilities: ["test_connection", "discover_sources", "inspect_schema", "preview_records", "plan_sync", "run_sync"],
    tags: ["simulation", "fem", "gmsh", "elmer", "steady-dc"],
    auth: {mode: "none", secretRefRequired: false, fields: []},
    runtime: {
      placement: "connector_service", adapterId: "platform.gmsh-elmer", serviceName: "gmsh-elmer-connector-service",
      artifactTransport: "platform_blob_ndjson_v1",
      worker: {type: "foundry_worker", isolation: "service_process"},
      network: {egress: ["direct_egress"], defaultEgress: "direct_egress"}
    },
    governance: {
      dataClassification: ["engineering"], networkPolicy: "Local approved geometry only. No external network access.",
      writebackPolicy: "Read-only source. Publish derived simulation snapshots only.",
      auditEvents: operations.map(op => "connector." + op)
    }
  };
}
