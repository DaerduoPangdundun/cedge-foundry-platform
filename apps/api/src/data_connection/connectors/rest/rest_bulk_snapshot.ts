import type { DataConnectionSyncArtifact } from "#shared/data-connection";
import type { DataConnectionConnectorArtifactStore } from "../connector_artifact_store.js";
import {
  createRestApiRecordStreamState,
  streamRestApiRecords
} from "./rest_connector_client.js";
import type { RestApiSourceConfig } from "./rest_connector_config.js";
import { createRestApiInferredFieldAccumulator } from "./rest_connector_snapshots.js";
import { restApiRecordRowIdentity } from "./rest_record_identity.js";

export interface RestApiReferenceSnapshotResult {
  artifact: DataConnectionSyncArtifact;
  diagnostics: string[];
  skippedRecords: number;
}

export async function writeRestApiReferenceSnapshot(options: {
  config: RestApiSourceConfig;
  sourceId: string;
  sourceName: string;
  snapshotId: string;
  generatedAt: string;
  entityRef: string;
  artifactStore: DataConnectionConnectorArtifactStore;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<RestApiReferenceSnapshotResult> {
  const state = createRestApiRecordStreamState();
  const fields = createRestApiInferredFieldAccumulator(options.config.responseFormat);
  let skippedRecords = 0;
  let sourceOrdinal = 0;
  const rows = async function* () {
    for await (const sourceRecord of streamRestApiRecords(options.config, {
      limit: options.config.maxRecords,
      maxPages: options.config.maxPages,
      signal: options.signal,
      fetchImpl: options.fetchImpl
    }, state)) {
      const identity = restApiRecordRowIdentity(
        [sourceRecord],
        options.config.primaryKeyPaths,
        options.config.missingIdentityPolicy
      );
      if (!identity.records.length) {
        skippedRecords += 1;
        continue;
      }
      sourceOrdinal += 1;
      let rowKey = identity.rowKeys[0]!;
      if (identity.mode !== "configured_primary_key") rowKey = `${rowKey}:row:${sourceOrdinal}`;
      const record = options.config.recordIdentityField
        ? { ...sourceRecord, [options.config.recordIdentityField]: rowKey }
        : sourceRecord;
      fields.add(record);
      yield { payload: record, rowKey };
    }
  };
  const artifactId = `${options.sourceId}:rest-records:${options.snapshotId}`;
  const reference = await options.artifactStore.writeRows({
    artifactId,
    rows: rows(),
    signal: options.signal
  });
  const complete = !state.truncated;
  return {
    artifact: {
      artifactId,
      kind: complete ? "snapshot_table" : "sample_table",
      name: `${options.sourceName} records`,
      entityRef: options.entityRef,
      fields: fields.fields(),
      rowDataReference: reference,
      rowCount: reference.rowCount,
      truncated: state.truncated,
      generatedAt: options.generatedAt,
      metadata: {
        completeArtifactWritten: String(complete),
        storage: "platform_blob_ndjson_rows",
        digestAlgorithm: "sha256",
        identityMode: options.config.primaryKeyPaths.length ? "configured_primary_key" : "content_addressed",
        semanticIdentity: options.config.primaryKeyPaths.length ? "stable" : "raw_snapshot_only",
        pages: String(state.pages),
        responseBytes: String(state.totalResponseBytes),
        ...(options.config.primaryKeyPaths.length
          ? { primaryKeyPaths: options.config.primaryKeyPaths.join(",") }
          : {}),
        ...(skippedRecords ? { skippedRecords: String(skippedRecords) } : {}),
        ...(options.config.recordFilters.length
          ? { governedRecordFilterCount: String(options.config.recordFilters.length) }
          : {})
      }
    },
    diagnostics: state.diagnostics,
    skippedRecords
  };
}
