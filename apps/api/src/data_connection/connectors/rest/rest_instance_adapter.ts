import type {
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorRunSyncRequest,
  DataConnectionConnectorRunSyncResponse,
  DataConnectionConnectorTestConnectionResponse
} from "#shared/data-connection";
import { randomUUID } from "node:crypto";
import type { DataConnectionConnectorAdapter } from "../adapter.js";
import {
  connectorDiscoverObjectRefsResponse,
  connectorInspectSchemaResponse,
  connectorManifest,
  connectorPreviewRecordsResponse,
  sourceCapabilitiesWithSyncExecution,
  sourceOperationsWithSyncExecution
} from "../connector_adapter_helpers.js";
import { loadBoundedRestApiRecordSample } from "./rest_connector_client.js";
import { DataConnectionSourceNetworkError } from "../../egress/source_network_fetch.js";
import type { RestApiSourceConfig } from "./rest_connector_config.js";
import {
  REST_API_RECORDS_REF,
  restApiPreviewSnapshot,
  restApiObservationFreshness,
  restApiSchemaSnapshot,
  restApiSyncId
} from "./rest_connector_snapshots.js";
import { writeRestApiReferenceSnapshot } from "./rest_bulk_snapshot.js";

export function createRestApiInstanceConnectorAdapter(options: {
  sourceId: string;
  sourceName: string;
  config: RestApiSourceConfig;
  fetchImpl?: typeof fetch;
  sourceTypeId?: string;
  vendor?: string;
}): DataConnectionConnectorAdapter {
  const connectorId = `platform.rest-api.instance.${options.sourceId}`;
  const sourceTypeId = options.sourceTypeId ?? "rest-api";
  const sourceLabel = sourceTypeId === "oceans-x-weather"
    ? "OCEANS-X Weather"
    : sourceTypeId === "oceans-x-vessel"
      ? "OCEANS-X Vessel"
      : "REST API";
  const responseFormatLabel = options.config.responseFormat.toUpperCase();
  const responseFormatTool = restResponseTool(options.config.responseFormat);
  const specializedTags = sourceTypeId === "oceans-x-weather"
    ? ["oceans-x", "weather", "oauth2"]
    : sourceTypeId === "oceans-x-vessel"
      ? ["oceans-x", "vessel", "api-key"]
      : [];
  const selectedObject = (value: string) => value === REST_API_RECORDS_REF
    || value === options.sourceId
    || value === options.config.targetObjectTypeId;
  return {
    manifest: connectorManifest({
      id: connectorId,
      sourceTypeId,
      name: `${options.sourceName} ${sourceLabel} runtime`,
      vendor: options.vendor ?? "Generic",
      family: "APIs and web services",
      protocol: "REST",
      status: "beta",
      authMode: Object.keys(options.config.headers).length || options.config.oauth2 ? "platform_secret" : "none",
      tags: ["api", "http", options.config.responseFormat, "project-scoped", "read-only", ...specializedTags],
      networkPolicy: "GET requests are restricted to the exact project-approved host, protocol, and port; redirects are rejected.",
      writebackPolicy: "Read-only; REST mutations and webhooks are not exposed by this runtime.",
      operations: sourceOperationsWithSyncExecution(),
      capabilities: sourceCapabilitiesWithSyncExecution(),
      runtime: {
        placement: "api_adapter",
        adapterId: connectorId,
        worker: { type: "foundry_worker", isolation: "shared_process" },
        network: {
          egress: ["direct_egress", "agent_proxy"],
          defaultEgress: options.config.networkRoute?.policy.mode ?? "direct_egress",
          agentProxyRole: "network_only"
        }
      }
    }),
    sourceIds: [options.sourceId],
    catalog: () => ({
      sourceTypes: [], sources: [], syncs: [], agents: [], webhooks: [],
      governance: {
        credentialStorage: "Optional API keys use a project-scoped platform secret reference.",
        writebackPolicy: "Read-only REST API snapshots.",
        audit: ["Instance adapter is materialized only for the scoped request."]
      }
    }),
    sourceSchema: async (sourceId) => selectedObject(sourceId)
      ? restApiSchemaSnapshot(new Date().toISOString(), options.config, { fetchImpl: options.fetchImpl })
      : null,
    sourcePreview: async (sourceId, request) => selectedObject(sourceId)
      ? restApiPreviewSnapshot(new Date().toISOString(), options.config, request, { fetchImpl: options.fetchImpl })
      : null,
    testConnection: async (request, execution): Promise<DataConnectionConnectorTestConnectionResponse> => {
      const checkedAt = new Date().toISOString();
      try {
        const loaded = await loadBoundedRestApiRecordSample(options.config, {
          limit: 1,
          maxPages: 1,
          signal: execution?.signal,
          fetchImpl: options.fetchImpl
        });
        const freshness = restApiObservationFreshness(loaded.records, options.config.maxObservationAgeMinutes, checkedAt);
        const status = freshness.stale ? "partial" as const : "ready" as const;
        const freshnessMessage = freshness.stale
          ? ` Latest observation ${freshness.latestObservedAt} exceeds the configured ${options.config.maxObservationAgeMinutes}-minute freshness threshold.`
          : "";
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: checkedAt,
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "testConnection",
          status,
          summary: `Connected to the governed REST API endpoint and read ${loaded.records.length} sample record(s).${freshnessMessage}`,
          diagnostics: [{
            severity: freshness.stale ? "warning" : "info",
            code: freshness.stale ? "rest.instance.observation_stale" : "rest.instance.test_connection",
            message: freshness.stale
              ? freshnessMessage.trim()
              : `HTTP ${responseFormatLabel} response matched the configured records path across ${loaded.pages} page(s).`
          }],
          healthEvidence: {
            checkedAt,
            sourceTypeId,
            connectorSourceId: options.sourceId,
            source: {
              status,
              configured: true,
              summary: freshness.stale
                ? "REST API endpoint is reachable, but its latest observation is stale."
                : "REST API endpoint is reachable through its exact-destination egress route.",
              diagnostics: freshness.stale ? [freshnessMessage.trim()] : []
            },
            syncs: [],
            agents: []
          }
        };
      } catch (error) {
        const diagnostic = errorDiagnostic(error, "rest.instance.test_connection");
        const message = diagnostic.message;
        return {
          ok: false,
          kind: "data_connection_connector_response",
          generatedAt: checkedAt,
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "testConnection",
          status: "blocked",
          summary: "REST API connection test failed.",
          diagnostics: [{ severity: "error", code: diagnostic.code, message }],
          healthEvidence: {
            checkedAt,
            sourceTypeId,
            connectorSourceId: options.sourceId,
            source: { status: "blocked", configured: false, summary: "REST API connection test failed.", diagnostics: [message] },
            syncs: [],
            agents: []
          }
        };
      }
    },
    discoverSources: async (request) => connectorDiscoverObjectRefsResponse(request, [{
      objectRef: REST_API_RECORDS_REF,
      syncId: restApiSyncId(options.sourceId),
      name: `${options.sourceName} records`,
      type: `${options.config.responseFormat}_records`,
      path: options.config.publicEndpoint ?? options.sourceName,
      description: `Read-only ${responseFormatLabel} records exposed by the configured REST API response path.`,
      metadata: {
        paginationMode: options.config.paginationMode,
        recordsPath: options.config.recordsPath ?? "auto",
        recordFilterCount: String(options.config.recordFilters.length),
        ...(options.config.recordFieldsPath ? { recordFieldsPath: options.config.recordFieldsPath } : {})
      }
    }]),
    inspectSchema: async (request, execution) => connectorInspectSchemaResponse(
      request,
      selectedObject(request.objectRef)
        ? await restApiSchemaSnapshot(new Date().toISOString(), options.config, {
            signal: execution?.signal,
            fetchImpl: options.fetchImpl
          })
        : null
    ),
    previewRecords: async (request, execution) => connectorPreviewRecordsResponse(
      request,
      selectedObject(request.objectRef)
        ? await restApiPreviewSnapshot(new Date().toISOString(), options.config, request, {
            signal: execution?.signal,
            fetchImpl: options.fetchImpl
          })
        : null
    ),
    sync: {
      plan: async (request): Promise<DataConnectionConnectorPlanSyncResponse> => {
        const validScope = request.objectRefs.length === 0 || request.objectRefs.some(selectedObject);
        const transactionType = request.transactionType ?? "snapshot";
        const blockers = [
          ...(!validScope ? ["Select the configured REST API records object."] : []),
          ...(transactionType !== "snapshot" ? ["Generic REST API runtime supports snapshot syncs only."] : []),
          ...options.config.diagnostics
        ];
        const identityDiagnostics = options.config.primaryKeyPaths.length
          ? []
          : [{
              severity: "warning" as const,
              code: "rest.instance.content_addressed_identity",
              message: "No stable primary key paths are configured. Raw SNAPSHOT ingestion is allowed, but row identities will change whenever record content changes and cannot be promoted as Ontology object identity."
            }];
        return {
          ok: blockers.length === 0,
          kind: "data_connection_connector_response",
          generatedAt: new Date().toISOString(),
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "planSync",
          diagnostics: [
            ...blockers.map((message) => ({ severity: "error" as const, code: "rest.instance.sync_blocked", message })),
            ...identityDiagnostics
          ],
          plans: [{
            syncId: restApiSyncId(options.sourceId),
            sourceId: options.sourceId,
            name: `${options.sourceName} REST API snapshot`,
            mode: "batch",
            transactionType,
            target: request.targetFolder ?? `Governed REST API ${responseFormatLabel} snapshot`,
            objectRefs: [REST_API_RECORDS_REF],
            blockers
          }]
        };
      },
      run: async (request, execution): Promise<DataConnectionConnectorRunSyncResponse> => {
        const startedAt = new Date().toISOString();
        const runId = `${options.sourceId}:${randomUUID()}`;
        const syncId = request.syncIds[0] ?? restApiSyncId(options.sourceId);
        const transactionType = request.transactionType ?? "snapshot";
        if (transactionType !== "snapshot") return blockedRun(request, options, startedAt, syncId, "Generic REST API runtime supports snapshot syncs only.");
        try {
          if (!execution?.artifactStore) {
            throw new Error("REST API snapshot sync requires the governed streaming connector artifact store.");
          }
          const referenceSnapshot = await writeRestApiReferenceSnapshot({
            config: options.config,
            sourceId: options.sourceId,
            sourceName: options.sourceName,
            snapshotId: runId,
            generatedAt: startedAt,
            entityRef: options.config.targetObjectTypeId ?? REST_API_RECORDS_REF,
            artifactStore: execution.artifactStore,
            signal: execution.signal,
            fetchImpl: options.fetchImpl
          });
          const artifact = referenceSnapshot.artifact;
          const rowCount = artifact.rowDataReference!.rowCount;
          const complete = !artifact.truncated;
          const identityMode = artifact.metadata?.identityMode;
          const finishedAt = new Date().toISOString();
          return {
            ok: complete,
            kind: "data_connection_connector_response",
            generatedAt: finishedAt,
            connectorId: request.connectorId,
            sourceTypeId: request.sourceTypeId,
            operation: "runSync",
            diagnostics: [
              ...referenceSnapshot.diagnostics.map((message) => ({
                severity: "warning" as const,
                code: "rest.instance.snapshot_diagnostic",
                message
              })),
              ...(!complete
                ? [{
                  severity: "error" as const,
                  code: "rest.instance.snapshot_truncated",
                  message: "REST API synchronization reached a configured page or record boundary; the bounded sample was not published as a complete snapshot."
                }]
                : []),
              ...(identityMode === "content_addressed"
                ? [{
                  severity: "warning" as const,
                  code: "rest.instance.content_addressed_identity",
                  message: "Raw SNAPSHOT rows use content-addressed identity; configure stable primary key paths before Ontology promotion."
                }]
                : []),
              ...(referenceSnapshot.skippedRecords
                ? [{
                  severity: "warning" as const,
                  code: "rest.instance.skipped_missing_identity",
                  message: `Skipped ${referenceSnapshot.skippedRecords} source record(s) missing configured primary key paths under the explicit skip policy.`
                }]
                : [])
            ],
            runs: [{
              runId,
              syncId,
              syncName: `${options.sourceName} REST API snapshot`,
              sourceId: options.sourceId,
              sourceName: options.sourceName,
              status: complete ? "completed" : "blocked",
              mode: "batch",
              transactionType: "snapshot",
              target: `Governed REST API ${responseFormatLabel} snapshot`,
              dryRun: request.dryRun ?? false,
              rows: rowCount,
              startedAt,
              finishedAt,
              detail: complete
                ? `Materialized ${rowCount} REST API record(s) into a governed streaming artifact.`
                : `Read a bounded ${rowCount}-record sample, but did not publish it as a complete REST API snapshot.`,
              blockers: complete
                ? []
                : ["REST API snapshot is incomplete; increase the governed page/record window or use a resumable reference-backed extraction."],
              toolNames: [responseFormatTool, "platform_blob.stream"],
              artifacts: [artifact]
            }]
          };
        } catch (error) {
          const diagnostic = errorDiagnostic(error, "rest.instance.sync_blocked");
          return blockedRun(request, options, startedAt, syncId, diagnostic.message, diagnostic.code);
        }
      }
    }
  };
}

function blockedRun(
  request: DataConnectionConnectorRunSyncRequest,
  options: { sourceId: string; sourceName: string; config: Pick<RestApiSourceConfig, "responseFormat"> },
  startedAt: string,
  syncId: string,
  message: string,
  diagnosticCode = "rest.instance.sync_blocked"
): DataConnectionConnectorRunSyncResponse {
  return {
    ok: false,
    kind: "data_connection_connector_response",
    generatedAt: startedAt,
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "runSync",
    diagnostics: [{ severity: "error", code: diagnosticCode, message }],
    runs: [{
      runId: `${options.sourceId}:${Date.now()}`,
      syncId,
      syncName: `${options.sourceName} REST API snapshot`,
      sourceId: options.sourceId,
      sourceName: options.sourceName,
      status: "blocked",
      mode: "batch",
      transactionType: request.transactionType ?? "snapshot",
      target: `Governed REST API ${options.config.responseFormat.toUpperCase()} snapshot`,
      dryRun: request.dryRun ?? false,
      rows: 0,
      startedAt,
      finishedAt: startedAt,
      detail: message,
      blockers: [message],
      toolNames: [restResponseTool(options.config.responseFormat), "rest.snapshot"],
      artifacts: []
    }]
  };
}

function restResponseTool(responseFormat: RestApiSourceConfig["responseFormat"]): string {
  if (responseFormat === "csv") return "rest.get_csv";
  if (responseFormat === "xml") return "rest.get_xml";
  return "rest.get_json";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function errorDiagnostic(error: unknown, fallbackCode: string): { code: string; message: string } {
  if (error instanceof DataConnectionSourceNetworkError) {
    return { code: error.diagnosticCode, message: error.message };
  }
  return { code: fallbackCode, message: errorMessage(error) };
}
