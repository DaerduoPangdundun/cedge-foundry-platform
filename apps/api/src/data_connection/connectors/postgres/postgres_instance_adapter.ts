import type {
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorRunSyncResponse,
  DataConnectionSyncArtifact,
  DataConnectionConnectorTestConnectionResponse
} from "#shared/data-connection";
import type {
  DataConnectionConnectorAdapter,
  DataConnectionConnectorSyncRuntime
} from "../adapter.js";
import {
  connectorInspectSchemaResponse,
  connectorManifest,
  connectorPreviewRecordsResponse,
  sourceCapabilitiesWithSyncExecution,
  sourceOperationsWithSyncExecution
} from "../connector_adapter_helpers.js";
import {
  listPostgresTables,
  postgresHealth,
  withPostgresClient,
  type PostgresTableRef
} from "./postgres_connector_client.js";
import type { PostgresSourceConfig } from "./postgres_connector_config.js";
import {
  postgresTablePreviewSnapshot,
  postgresTableSchemaSnapshot
} from "./postgres_connector_snapshots.js";
import { writePostgresTableReferenceSnapshot } from "./postgres_bulk_snapshot.js";

const POSTGRES_INCREMENTAL_UNSUPPORTED_MESSAGE =
  "PostgreSQL mirror ingestion accepts SNAPSHOT transactions only; incremental changes require the dedicated immutable append log, which is not available yet.";

export function createPostgresInstanceConnectorAdapter(options: {
  sourceId: string;
  sourceName: string;
  config: PostgresSourceConfig;
  snapshotLoader?: typeof postgresTablePreviewSnapshot;
}): DataConnectionConnectorAdapter {
  const connectorId = `platform.postgresql.instance.${options.sourceId}`;
  const snapshotLoader = options.snapshotLoader ?? postgresTablePreviewSnapshot;
  return {
    manifest: connectorManifest({
      id: connectorId,
      sourceTypeId: "postgresql",
      name: `${options.sourceName} PostgreSQL runtime`,
      vendor: "PostgreSQL",
      family: "JDBC databases",
      protocol: "SQL",
      status: "beta",
      authMode: "platform_secret",
      tags: ["database", "sql", "project-scoped"],
      networkPolicy: "Runtime may reach only the endpoint saved for this project source.",
      writebackPolicy: "Read-only; mutating SQL is not exposed by Data Connection.",
      operations: sourceOperationsWithSyncExecution(),
      capabilities: sourceCapabilitiesWithSyncExecution(),
      runtime: {
        placement: "api_adapter",
        adapterId: connectorId,
        worker: {
          type: "foundry_worker",
          isolation: "shared_process"
        },
        network: {
          egress: ["direct_egress", "agent_proxy"],
          defaultEgress: "direct_egress",
          agentProxyRole: "network_only"
        }
      }
    }),
    sourceIds: [options.sourceId],
    catalog: () => ({
      sourceTypes: [],
      sources: [],
      syncs: [],
      agents: [],
      webhooks: [],
      governance: {
        credentialStorage: "Project-scoped platform secret reference.",
        writebackPolicy: "Read-only PostgreSQL instance adapter.",
        audit: ["Instance adapter is materialized only for the scoped request."]
      }
    }),
    testConnection: async (request): Promise<DataConnectionConnectorTestConnectionResponse> => {
      const checkedAt = new Date().toISOString();
      const health = await postgresHealth(options.config);
      return {
        ok: health.status !== "blocked",
        kind: "data_connection_connector_response",
        generatedAt: checkedAt,
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "testConnection",
        status: health.status,
        summary: health.summary,
        diagnostics: health.diagnostics.map((message) => ({
          severity: health.status === "blocked" ? "error" : "info",
          code: "postgres.instance.test_connection",
          message
        })),
        healthEvidence: {
          checkedAt,
          sourceTypeId: "postgresql",
          connectorSourceId: options.sourceId,
          source: {
            status: health.status,
            configured: health.configured,
            summary: health.summary,
            diagnostics: health.diagnostics
          },
          syncs: [],
          agents: []
        }
      };
    },
    discoverSources: async (request): Promise<DataConnectionConnectorDiscoverSourcesResponse> => {
      const tables = await withPostgresClient(options.config, (client) =>
        listPostgresTables(client, options.config.schema ?? "public")
      );
      const query = request.query?.trim().toLowerCase();
      const limit = Math.max(1, Math.min(request.limit ?? 50, 200));
      const sources = tables
        .map((table) => postgresTableObjectRef(table, options.sourceId))
        .filter((source) => !query || `${source.name} ${source.path} ${source.objectRef}`.toLowerCase().includes(query))
        .slice(0, limit);
      return {
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "discoverSources",
        diagnostics: [],
        sources
      };
    },
    inspectSchema: async (request) => {
      const table = postgresTableFromObjectRef(request.objectRef);
      return connectorInspectSchemaResponse(
        request,
        table ? await postgresTableSchemaSnapshot(new Date().toISOString(), options.config, table, options.sourceId) : null
      );
    },
    previewRecords: async (request) => {
      const table = postgresTableFromObjectRef(request.objectRef);
      return connectorPreviewRecordsResponse(
        request,
        table
          ? await snapshotLoader(new Date().toISOString(), options.config, table, options.sourceId, {
              fieldNames: request.fieldNames,
              limit: request.limit
            })
          : null
      );
    },
    sync: {
      plan: async (request): Promise<DataConnectionConnectorPlanSyncResponse> => {
      const tables = request.objectRefs.map(postgresTableFromObjectRef).filter((table): table is PostgresTableRef => Boolean(table));
      const transactionType = request.transactionType ?? "snapshot";
      const transactionBlockers = transactionType === "snapshot"
        ? []
        : [POSTGRES_INCREMENTAL_UNSUPPORTED_MESSAGE];
      const plans = tables.map((table) => ({
        syncId: postgresInstanceSyncId(options.sourceId),
        sourceId: options.sourceId,
        name: `${table.schema}.${table.table}`,
        mode: request.mode ?? "batch" as const,
        transactionType,
        target: request.targetFolder ?? `PostgreSQL ${table.schema}.${table.table}`,
        objectRefs: [postgresTableRef(table)],
        blockers: transactionBlockers
      }));
      return {
        ok: plans.length > 0 && transactionBlockers.length === 0,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "planSync",
        diagnostics: transactionBlockers.length ? [{
          severity: "error",
          code: "postgres.instance.incremental_unsupported",
          message: transactionBlockers.join(" ")
        }] : plans.length ? [] : [{
          severity: "error",
          code: "postgres.instance.sync_scope_required",
          message: "Select at least one discovered PostgreSQL table."
        }],
        plans
      };
      },
      run: async (request, execution): Promise<DataConnectionConnectorRunSyncResponse> => {
      const startedAt = new Date().toISOString();
      const transactionType = request.transactionType ?? "snapshot";
      const syncId = request.syncIds[0] ?? postgresInstanceSyncId(options.sourceId);
      const tables = (request.objectRefs ?? [])
        .map(postgresTableFromObjectRef)
        .filter((table): table is PostgresTableRef => Boolean(table));
      if (transactionType !== "snapshot") {
        return postgresIncrementalUnsupportedResponse(request, {
          connectorId,
          sourceId: options.sourceId,
          sourceName: options.sourceName,
          startedAt,
          syncId,
          transactionType
        });
      }
      if (!execution?.artifactStore) {
        throw new Error("PostgreSQL snapshot sync requires the governed streaming connector artifact store.");
      }
      const artifacts: DataConnectionSyncArtifact[] = [];
      for (const table of tables) {
        const snapshot = await writePostgresTableReferenceSnapshot({
          config: options.config,
          table,
          sourceId: options.sourceId,
          generatedAt: new Date().toISOString(),
          artifactStore: execution.artifactStore,
          signal: execution.signal
        });
        artifacts.push(snapshot.artifact);
      }
      const finishedAt = new Date().toISOString();
      const rows = artifacts.reduce((total, artifact) => total + (artifact.rowDataReference?.rowCount ?? 0), 0);
      const incompleteArtifacts = artifacts.filter((artifact) => artifact.truncated);
      const complete = artifacts.length > 0 && incompleteArtifacts.length === 0;
      return {
        ok: complete,
        kind: "data_connection_connector_response",
        generatedAt: finishedAt,
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "runSync",
        diagnostics: incompleteArtifacts.length ? [{
          severity: "error",
          code: "postgres.instance.snapshot_truncated",
          message: `${incompleteArtifacts.length} PostgreSQL table snapshot(s) exceeded the bounded adapter response and were retained only as samples.`
        }] : artifacts.length ? [] : [{
          severity: "error",
          code: "postgres.instance.sync_scope_required",
          message: "Select at least one discovered PostgreSQL table."
        }],
        runs: [{
          runId: `${options.sourceId}:${Date.now()}`,
          syncId,
          syncName: `${options.sourceName} table snapshot`,
          sourceId: options.sourceId,
          sourceName: options.sourceName,
          status: complete ? "completed" : "blocked",
          mode: "batch",
          transactionType,
          target: "Governed PostgreSQL table snapshots",
          dryRun: request.dryRun ?? false,
          rows,
          startedAt,
          finishedAt,
          detail: complete
            ? `Materialized ${artifacts.length} complete PostgreSQL table snapshot(s).`
            : artifacts.length
              ? `Read ${artifacts.length} bounded PostgreSQL table sample(s), but did not publish incomplete data as full snapshots.`
            : "No PostgreSQL table scope was selected.",
          blockers: complete
            ? []
            : artifacts.length
              ? ["PostgreSQL snapshot is incomplete; retry with a resumable reference-backed bulk extraction."]
              : ["Select at least one PostgreSQL table."],
          toolNames: ["postgres.copy", "platform_blob.stream"],
          artifacts
        }]
      };
      }
    }
  };
}

function postgresIncrementalUnsupportedResponse(
  request: Parameters<NonNullable<DataConnectionConnectorSyncRuntime["run"]>>[0],
  context: {
    connectorId: string;
    sourceId: string;
    sourceName: string;
    startedAt: string;
    syncId: string;
    transactionType: "append" | "update";
    message?: string;
  }
): DataConnectionConnectorRunSyncResponse {
  return {
    ok: false,
    kind: "data_connection_connector_response",
    generatedAt: context.startedAt,
    connectorId: context.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "runSync",
    diagnostics: [{
      severity: "error",
      code: "postgres.instance.incremental_unsupported",
      message: context.message ?? POSTGRES_INCREMENTAL_UNSUPPORTED_MESSAGE,
      target: context.syncId
    }],
    runs: [{
      runId: `${context.sourceId}:${Date.now()}`,
      syncId: context.syncId,
      syncName: `${context.sourceName} table snapshot`,
      sourceId: context.sourceId,
      sourceName: context.sourceName,
      status: "blocked",
      mode: "batch",
      transactionType: context.transactionType,
      ...(request.checkpointBefore ? { checkpointBefore: request.checkpointBefore } : {}),
      target: "Governed PostgreSQL table snapshots",
      dryRun: request.dryRun ?? false,
      rows: 0,
      startedAt: context.startedAt,
      finishedAt: context.startedAt,
      detail: context.message ?? POSTGRES_INCREMENTAL_UNSUPPORTED_MESSAGE,
      blockers: [context.message ?? POSTGRES_INCREMENTAL_UNSUPPORTED_MESSAGE],
      toolNames: ["postgres.snapshot"],
      artifacts: []
    }]
  };
}

export function postgresTableRef(table: PostgresTableRef): string {
  return `table:${table.schema}.${table.table}`;
}

export function postgresTableFromObjectRef(objectRef: string): PostgresTableRef | null {
  const match = /^table:([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(objectRef.trim());
  return match ? { schema: match[1]!, table: match[2]! } : null;
}

function postgresTableObjectRef(table: PostgresTableRef, sourceId: string) {
  return {
    objectRef: postgresTableRef(table),
    syncId: postgresInstanceSyncId(sourceId),
    name: table.table,
    type: "table",
    path: `${table.schema}.${table.table}`,
    description: `PostgreSQL base table in schema ${table.schema}.`,
    metadata: { schema: table.schema, table: table.table }
  };
}

function postgresInstanceSyncId(sourceId: string): string {
  return `${sourceId}:sync-postgresql-tables`;
}
