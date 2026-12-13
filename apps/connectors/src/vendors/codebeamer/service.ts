import type {
  DataConnectionConnectorDiagnostic,
  DataConnectionConnectorObjectRef
} from "#shared/data-connection";
import type { DataConnectionConnectorRuntime } from "../../connector_runtime.js";
import {
  CODEBEAMER_SOURCE_ID,
  CodebeamerRestClient,
  codebeamerConnectorManifest,
  codebeamerServiceConfigFromEnv
} from "./service_core.js";
import type { CodebeamerRuntimeOptions } from "./service_core.js";
import {
  configuredTrackerIds,
  connectionSummary,
  diagnostic,
  discoveryLimit,
  errorMessage,
  filterSources,
  isCodebeamerObjectRef,
  itemValue,
  planSyncResponse,
  previewItemsForTargets,
  previewLimit,
  projectSource,
  projectSources,
  projectTrackerSources,
  runSyncStreamResponse,
  schemaFieldsForObjectRef,
  selectedFields,
  testConnectionResponse,
  trackerSource,
  trackerTargetsForObjectRef,
  writeBackRecordsResponse
} from "./service_operations.js";

export {
  CODEBEAMER_CONNECTOR_ID,
  CODEBEAMER_SOURCE_ID,
  CODEBEAMER_SOURCE_TYPE_ID,
  CODEBEAMER_SYNC_ID,
  CODEBEAMER_TRACE_SYNC_ID,
  codebeamerConnectorManifest,
  codebeamerServiceConfigFromEnv
} from "./service_core.js";
export type { CodebeamerConnectorServiceConfig } from "./service_core.js";

export function createCodebeamerConnectorServiceRuntime(
  options: CodebeamerRuntimeOptions = {}
): DataConnectionConnectorRuntime {
  const manifest = codebeamerConnectorManifest();
  const config = options.config ?? codebeamerServiceConfigFromEnv();
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const client = new CodebeamerRestClient(config, fetchImpl);

  return {
    manifest,
    testConnection: async (request) => {
      try {
        const identity = await client.probeIdentity();
        return testConnectionResponse(request, "ready", connectionSummary(config, identity), []);
      } catch (error) {
        return testConnectionResponse(request, "blocked", "Codebeamer REST is not reachable or credentials are not accepted.", [
          diagnostic("error", "codebeamer.connection_failed", errorMessage(error))
        ]);
      }
    },
    discoverSources: async (request) => {
      const sources: DataConnectionConnectorObjectRef[] = [];
      const diagnostics: DataConnectionConnectorDiagnostic[] = [];

      for (const trackerId of configuredTrackerIds(config)) {
        try {
          sources.push(trackerSource(trackerId, await client.get(`/trackers/${encodeURIComponent(trackerId)}`)));
        } catch (error) {
          diagnostics.push(diagnostic("warning", "codebeamer.tracker_discovery_failed", errorMessage(error), trackerId));
        }
      }

      if (config.projectId) {
        try {
          const project = await client.get(`/projects/${encodeURIComponent(config.projectId)}`);
          sources.push(projectSource(config.projectId, project));
          sources.push(...await projectTrackerSources(client, config.projectId, diagnostics));
        } catch (error) {
          diagnostics.push(diagnostic("warning", "codebeamer.project_discovery_failed", errorMessage(error), config.projectId));
        }
      }

      if (!sources.length) {
        try {
          const projects = projectSources(await client.get(`/projects?pageSize=${discoveryLimit(request)}`));
          sources.push(...projects);
          for (const project of projects.slice(0, 5)) {
            const projectId = project.metadata?.projectId;
            if (!projectId) continue;
            sources.push(...await projectTrackerSources(client, projectId, diagnostics));
          }
        } catch (error) {
          diagnostics.push(diagnostic("warning", "codebeamer.project_list_failed", errorMessage(error)));
        }
      }

      return {
        ok: sources.length > 0,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "discoverSources",
        diagnostics,
        sources: filterSources(request, sources)
      };
    },
    inspectSchema: async (request) => {
      const diagnostics: DataConnectionConnectorDiagnostic[] = [];
      const schema = await schemaFieldsForObjectRef(client, config, request.objectRef, diagnostics);
      return {
        ok: request.objectRef === CODEBEAMER_SOURCE_ID || isCodebeamerObjectRef(request.objectRef),
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "inspectSchema",
        diagnostics,
        schema
      };
    },
    previewRecords: async (request) => {
      const schemaDiagnostics: DataConnectionConnectorDiagnostic[] = [];
      const schema = await schemaFieldsForObjectRef(client, config, request.objectRef, schemaDiagnostics);
      const selected = selectedFields(schema, request.fieldNames);
      const targets = await trackerTargetsForObjectRef(config, client, request.objectRef, schemaDiagnostics);
      if (!targets.length) {
        return {
          ok: false,
          kind: "data_connection_connector_response",
          generatedAt: new Date().toISOString(),
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "previewRecords",
          diagnostics: [
            ...schemaDiagnostics,
            diagnostic("error", "codebeamer.tracker_or_project_required", "Set CODEBEAMER_TRACKER_ID/CODEBEAMER_PROJECT_ID or preview a tracker:<id>/project:<id> objectRef.")
          ],
          fields: selected.map(({ field }) => field),
          rows: [],
          rowCount: 0,
          masked: true
        };
      }

      try {
        const limit = previewLimit(config, request);
        const diagnostics: DataConnectionConnectorDiagnostic[] = [...schemaDiagnostics];
        const preview = await previewItemsForTargets(client, targets, limit, diagnostics);
        const rows = preview.items
          .slice(0, limit)
          .map(({ trackerId, item }) => selected.map(({ field }) => itemValue(config, trackerId, item, field)));
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: new Date().toISOString(),
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "previewRecords",
          diagnostics,
          fields: selected.map(({ field }) => field),
          rows,
          rowCount: preview.rowCount,
          masked: true
        };
      } catch (error) {
        return {
          ok: false,
          kind: "data_connection_connector_response",
          generatedAt: new Date().toISOString(),
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "previewRecords",
          diagnostics: [diagnostic("error", "codebeamer.preview_failed", errorMessage(error), request.objectRef)],
          fields: selected.map(({ field }) => field),
          rows: [],
          rowCount: 0,
          masked: true
        };
      }
    },
    planSync: (request) => planSyncResponse(config, request),
    runSyncStream: async (request, signal) => runSyncStreamResponse(config, client.withSignal(signal), request),
    writeBackRecords: async (request) => writeBackRecordsResponse(config, client, request)
  };
}
