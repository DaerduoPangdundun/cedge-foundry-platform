import pg from "pg";
import type {
  DataConnectionStreamAlertEventRecord,
  DataConnectionStreamAlertNotificationRecord,
  DataConnectionStreamAlertRecord,
  DataConnectionStreamAlertSubscriptionRecord,
  DataConnectionStreamArchiveManifestRecord,
  DataConnectionStreamDefinitionRecord,
  DataConnectionStreamPartitionCheckpointRecord,
  DataConnectionStreamRecord
} from "#shared/data-connection";
import type {
  DataConnectionStreamAlertFilters,
  DataConnectionStreamAlertNotificationUpsertOperation,
  DataConnectionStreamAlertSubscriptionUpsertOperation,
  DataConnectionStreamAlertUpsertOperation,
  DataConnectionStreamDefinitionUpsertOperation,
  DataConnectionStreamPersistence,
  DataConnectionStreamRecordPageOptions,
  DataConnectionStreamReplayPageOptions,
  DataConnectionStreamRecordsAppendOperation,
  DataConnectionStreamRecordsArchiveOperation
} from "../../platform_persistence_extensions.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { boundedLimit, iso } from "../platform_persistence_postgres_model.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";
import { compareDataConnectionSourceCheckpoints } from "../../../../data_connection/streaming/stream_checkpoint_order.js";

function definitionFromPayload(payload: unknown): DataConnectionStreamDefinitionRecord {
  return payload as DataConnectionStreamDefinitionRecord;
}

function recordFromRow(row: {
  payload: Record<string, unknown>;
  storage_tier: "hot" | "cold";
  archived_at: string | Date | null;
  archive_id: string | null;
  append_sequence?: string | number | bigint;
}): DataConnectionStreamRecord {
  const record: DataConnectionStreamRecord = {
    ...(row.payload as unknown as DataConnectionStreamRecord),
    storageTier: row.storage_tier
  };
  if (row.archived_at) record.archivedAt = iso(row.archived_at);
  else delete record.archivedAt;
  if (row.archive_id) record.archiveId = row.archive_id;
  else delete record.archiveId;
  if (row.append_sequence !== undefined) record.appendSequence = String(row.append_sequence);
  return record;
}

function archiveManifestFromPayload(payload: unknown): DataConnectionStreamArchiveManifestRecord {
  return payload as DataConnectionStreamArchiveManifestRecord;
}

function checkpointFromPayload(payload: unknown): DataConnectionStreamPartitionCheckpointRecord {
  return payload as DataConnectionStreamPartitionCheckpointRecord;
}

function appendStreamAlertFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionStreamAlertFilters,
  options: { includeStatus?: boolean; includeUser?: boolean; includeEnabled?: boolean } = {}
): void {
  for (const [column, value] of [
    ["project_id", filters.projectId],
    ["stream_id", filters.streamId],
    ["resource_id", filters.resourceId],
    ["source_id", filters.sourceId],
    ["sync_id", filters.syncId]
  ] as const) {
    if (value !== undefined) {
      params.push(value);
      where.push(`${column} = $${params.length}`);
    }
  }
  if (options.includeStatus && filters.status !== undefined) {
    params.push(filters.status);
    where.push(`status = $${params.length}`);
  }
  if (options.includeUser && filters.userId !== undefined) {
    params.push(filters.userId);
    where.push(`user_id = $${params.length}`);
  }
  if (options.includeEnabled && filters.enabled !== undefined) {
    params.push(filters.enabled);
    where.push(`enabled = $${params.length}`);
  }
}

export class PostgresDataConnectionStreamPersistence implements DataConnectionStreamPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async getDefinition(
    namespace: string,
    streamId: string,
    filters: Parameters<DataConnectionStreamPersistence["getDefinition"]>[2]
  ): Promise<DataConnectionStreamDefinitionRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const result = await queryPostgresTenant<{ payload: unknown }>(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_stream_definitions
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and project_id = $4
         and stream_id = $5
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, filters.projectId, streamId]
    );
    return result.rows[0] ? definitionFromPayload(result.rows[0].payload) : null;
  }

  async listDefinitions(
    namespace: string,
    filters: Parameters<DataConnectionStreamPersistence["listDefinitions"]>[1]
  ): Promise<DataConnectionStreamDefinitionRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      filters.projectId
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "project_id = $4"
    ];
    for (const [column, value] of [
      ["stream_id", filters.streamId],
      ["resource_id", filters.resourceId],
      ["source_id", filters.sourceId],
      ["sync_id", filters.syncId],
      ["status", filters.status]
    ] as const) {
      if (value !== undefined) {
        params.push(value);
        where.push(`${column} = $${params.length}`);
      }
    }
    params.push(boundedLimit(filters.limit ?? 500, 500, 50_001));
    const result = await queryPostgresTenant<{ payload: unknown }>(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_stream_definitions
       where ${where.join(" and ")}
       order by updated_at desc, stream_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => definitionFromPayload(row.payload));
  }

  async listRecordsPage(
    namespace: string,
    options: DataConnectionStreamRecordPageOptions & Parameters<DataConnectionStreamPersistence["listRecordsPage"]>[1]
  ): Promise<Awaited<ReturnType<DataConnectionStreamPersistence["listRecordsPage"]>>> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedLimit(options.limit ?? 100, 100, 1_000);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      options.projectId,
      options.streamId
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "project_id = $4",
      "stream_id = $5"
    ];
    if (options.partitionId !== undefined) {
      params.push(options.partitionId);
      where.push(`partition_id = $${params.length}`);
    }
    if (options.checkpointScope !== undefined) {
      params.push(options.checkpointScope.trim());
      where.push(`checkpoint_scope = $${params.length}`);
    }
    if (options.sourcePositions) {
      params.push(options.sourcePositions.kind, options.sourcePositions.checkpoints);
      where.push(`checkpoint_kind = $${params.length - 1}`, `source_checkpoint = any($${params.length}::text[])`);
    }
    if (options.storageTier !== undefined) {
      params.push(options.storageTier);
      where.push(`storage_tier = $${params.length}`);
    }
    if (options.receivedAtOrAfter !== undefined) {
      params.push(options.receivedAtOrAfter);
      where.push(`received_at >= $${params.length}::timestamptz`);
    }
    if (options.receivedAtBefore !== undefined) {
      params.push(options.receivedAtBefore);
      where.push(`received_at < $${params.length}::timestamptz`);
    }
    if (options.cursor) {
      params.push(options.cursor.receivedAt, options.cursor.recordId);
      where.push(`(received_at, record_id) < ($${params.length - 1}::timestamptz, $${params.length})`);
    }
    params.push(limit + 1);
    const result = await queryPostgresTenant<{
      payload: Record<string, unknown>;
      storage_tier: "hot" | "cold";
      archived_at: string | Date | null;
      archive_id: string | null;
      received_at: string | Date;
      record_id: string;
    }>(
      this.pool,
      tenant,
      `select payload, storage_tier, archived_at, archive_id, received_at, record_id, append_sequence
       from platform_data_connection_stream_records
       where ${where.join(" and ")}
       order by received_at desc, record_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const records = rows.map(recordFromRow);
    const tail = rows.at(-1);
    return {
      items: records,
      page: {
        limit,
        nextCursor: result.rows.length > limit && tail
          ? { receivedAt: iso(tail.received_at), recordId: tail.record_id }
          : null
      }
    };
  }

  async listReplayPage(
    namespace: string,
    options: DataConnectionStreamReplayPageOptions & Parameters<DataConnectionStreamPersistence["listReplayPage"]>[1]
  ): Promise<Awaited<ReturnType<DataConnectionStreamPersistence["listReplayPage"]>>> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedLimit(options.limit ?? 100, 100, 1_000);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      options.projectId,
      options.streamId
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "project_id = $4",
      "stream_id = $5"
    ];
    if (options.partitionId !== undefined) {
      params.push(options.partitionId);
      where.push(`partition_id = $${params.length}`);
    }
    if (options.checkpointScope !== undefined) {
      params.push(options.checkpointScope.trim());
      where.push(`checkpoint_scope = $${params.length}`);
    }
    if (options.storageTier !== undefined) {
      params.push(options.storageTier);
      where.push(`storage_tier = $${params.length}`);
    }
    if (options.receivedAtOrAfter !== undefined) {
      params.push(options.receivedAtOrAfter);
      where.push(`received_at >= $${params.length}::timestamptz`);
    }
    if (options.receivedAtBefore !== undefined) {
      params.push(options.receivedAtBefore);
      where.push(`received_at < $${params.length}::timestamptz`);
    }
    if (options.cursor) {
      if (!/^\d+$/u.test(options.cursor.appendSequence)) {
        throw new Error("stream replay cursor must be a non-negative decimal append sequence");
      }
      params.push(options.cursor.appendSequence);
      where.push(`append_sequence > $${params.length}::bigint`);
    }
    params.push(limit + 1);
    const result = await queryPostgresTenant<{
      payload: Record<string, unknown>;
      storage_tier: "hot" | "cold";
      archived_at: string | Date | null;
      archive_id: string | null;
      append_sequence: string;
    }>(
      this.pool,
      tenant,
      `select payload, storage_tier, archived_at, archive_id, append_sequence
       from platform_data_connection_stream_records
       where ${where.join(" and ")}
       order by append_sequence asc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const records = rows.map(recordFromRow);
    const tail = rows.at(-1);
    return {
      items: records,
      page: {
        limit,
        nextCursor: result.rows.length > limit && tail
          ? { appendSequence: String(tail.append_sequence) }
          : null
      }
    };
  }

  async getArchiveManifest(
    namespace: string,
    archiveId: string,
    filters: Parameters<DataConnectionStreamPersistence["getArchiveManifest"]>[2]
  ): Promise<DataConnectionStreamArchiveManifestRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const result = await queryPostgresTenant<{ payload: unknown }>(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_stream_archives
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and project_id = $4
         and stream_id = $5
         and archive_id = $6
       limit 1`,
      [
        tenant.organizationId,
        tenant.spaceId,
        namespace,
        filters.projectId,
        filters.streamId,
        archiveId
      ]
    );
    return result.rows[0] ? archiveManifestFromPayload(result.rows[0].payload) : null;
  }

  async listArchiveManifests(
    namespace: string,
    filters: Parameters<DataConnectionStreamPersistence["listArchiveManifests"]>[1]
  ): Promise<DataConnectionStreamArchiveManifestRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const result = await queryPostgresTenant<{ payload: unknown }>(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_stream_archives
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and project_id = $4
         and stream_id = $5
       order by last_received_at desc, archive_id desc`,
      [
        tenant.organizationId,
        tenant.spaceId,
        namespace,
        filters.projectId,
        filters.streamId
      ]
    );
    return result.rows.map((row) => archiveManifestFromPayload(row.payload));
  }

  async listCheckpoints(
    namespace: string,
    filters: Parameters<DataConnectionStreamPersistence["listCheckpoints"]>[1]
  ): Promise<DataConnectionStreamPartitionCheckpointRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      filters.projectId,
      filters.streamId
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "project_id = $4",
      "stream_id = $5"
    ];
    if (filters.partitionId !== undefined) {
      params.push(filters.partitionId);
      where.push(`partition_id = $${params.length}`);
    }
    if (filters.checkpointScope !== undefined) {
      params.push(filters.checkpointScope.trim());
      where.push(`checkpoint_scope = $${params.length}`);
    }
    if (filters.status !== undefined) {
      params.push(filters.status);
      where.push(`status = $${params.length}`);
    }
    const result = await queryPostgresTenant<{ payload: unknown }>(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_stream_checkpoints
       where ${where.join(" and ")}
       order by partition_id, checkpoint_scope`,
      params
    );
    return result.rows.map((row) => checkpointFromPayload(row.payload));
  }

  async listAlerts(
    namespace: string,
    filters: DataConnectionStreamAlertFilters
  ): Promise<DataConnectionStreamAlertRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendStreamAlertFilters(where, params, filters, { includeStatus: true });
    const result = await queryPostgresTenant<{ payload: unknown }>(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_stream_alerts
       where ${where.join(" and ")}
       order by changed_at desc, alert_id desc`,
      params
    );
    return result.rows.map((row) => row.payload as DataConnectionStreamAlertRecord);
  }

  async listAlertEvents(
    namespace: string,
    limit: number,
    filters: DataConnectionStreamAlertFilters
  ): Promise<DataConnectionStreamAlertEventRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendStreamAlertFilters(where, params, filters);
    params.push(boundedLimit(limit, 200, 500));
    const result = await queryPostgresTenant<{ payload: unknown }>(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_stream_alert_events
       where ${where.join(" and ")}
       order by event_timestamp desc, event_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as DataConnectionStreamAlertEventRecord);
  }

  async listAlertSubscriptions(
    namespace: string,
    filters: DataConnectionStreamAlertFilters
  ): Promise<DataConnectionStreamAlertSubscriptionRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendStreamAlertFilters(where, params, filters, {
      includeUser: true,
      includeEnabled: true
    });
    const result = await queryPostgresTenant<{ payload: unknown }>(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_stream_alert_subscriptions
       where ${where.join(" and ")}
       order by updated_at desc, subscription_id desc`,
      params
    );
    return result.rows.map((row) => row.payload as DataConnectionStreamAlertSubscriptionRecord);
  }

  async listAlertNotifications(
    namespace: string,
    limit: number,
    filters: DataConnectionStreamAlertFilters
  ): Promise<DataConnectionStreamAlertNotificationRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendStreamAlertFilters(where, params, filters, { includeUser: true });
    params.push(boundedLimit(limit, 200, 500));
    const result = await queryPostgresTenant<{ payload: unknown }>(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_stream_alert_notifications
       where ${where.join(" and ")}
       order by delivered_at desc, notification_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as DataConnectionStreamAlertNotificationRecord);
  }
}

export async function upsertPostgresDataConnectionStreamDefinition(
  client: pg.PoolClient,
  operation: DataConnectionStreamDefinitionUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const definition = operation.definition;
  if (
    !definition.streamId
    || !definition.projectId
    || !definition.resourceId
    || !definition.sourceId
    || !definition.syncId
    || (definition.sourceBinding.kind === "redis_stream"
      && (!definition.sourceBinding.streamKey || !definition.sourceBinding.consumerGroup))
    || (definition.sourceBinding.kind === "edge_gateway"
      && (!definition.sourceBinding.gatewayId || definition.sourceBinding.protocol !== "https_batch"))
    || (definition.sourceBinding.kind === "postgres_cdc"
      && (!definition.sourceBinding.slot || !definition.sourceBinding.schema || !definition.sourceBinding.table))
    || !definition.schemaDigest
    || definition.partitionCount < 1
    || ((definition.sourceBinding.kind === "redis_stream" || definition.sourceBinding.kind === "postgres_cdc")
      && definition.partitionCount !== 1)
    || definition.hotRetentionSeconds < 0
    || definition.schema.length === 0
    || new Set(definition.schema.map((field) => field.name)).size !== definition.schema.length
  ) {
    throw new Error("invalid stream definition");
  }
  const result = await client.query(
    `insert into platform_data_connection_stream_definitions
      (organization_id, space_id, namespace, stream_id, project_id, resource_id, source_id,
       sync_id, status, partition_count, compression, schema_digest, payload, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb,
             $14::timestamptz, $15::timestamptz)
     on conflict (organization_id, space_id, namespace, stream_id)
     do update set project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   source_id = excluded.source_id,
                   sync_id = excluded.sync_id,
                   status = excluded.status,
                   partition_count = excluded.partition_count,
                   compression = excluded.compression,
                   schema_digest = excluded.schema_digest,
                   payload = excluded.payload,
                   updated_at = excluded.updated_at
     where platform_data_connection_stream_definitions.project_id = excluded.project_id
       and platform_data_connection_stream_definitions.resource_id = excluded.resource_id
       and platform_data_connection_stream_definitions.source_id = excluded.source_id
       and platform_data_connection_stream_definitions.sync_id = excluded.sync_id
     returning stream_id`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      definition.streamId,
      definition.projectId,
      definition.resourceId,
      definition.sourceId,
      definition.syncId,
      definition.status,
      definition.partitionCount,
      definition.compression,
      definition.schemaDigest,
      serializedPostgresJsonbValue(definition, { valueLabel: "Data Connection stream definition" }).json,
      definition.createdAt,
      definition.updatedAt
    ]
  );
  if (result.rowCount !== 1) {
    throw new Error(`stream definition identity conflict: ${definition.streamId}`);
  }
}

export async function appendPostgresDataConnectionStreamRecords(
  client: pg.PoolClient,
  operation: DataConnectionStreamRecordsAppendOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  if (operation.records.length === 0) {
    throw new Error("stream append requires at least one record");
  }
  if (operation.records.length > 10_000) {
    throw new Error("stream append exceeds 10000 records");
  }
  const streamIds = new Set<string>();
  for (const record of operation.records) {
    streamIds.add(record.streamId);
    if (streamIds.size > 1) throw new Error("stream append must target exactly one stream");
  }
  for (const checkpoint of operation.checkpoints) {
    streamIds.add(checkpoint.streamId);
    if (streamIds.size > 1) throw new Error("stream append must target exactly one stream");
  }
  const streamId = operation.records[0]!.streamId;
  const definitionResult = await client.query<{
    project_id: string;
    resource_id: string;
    source_id: string;
    sync_id: string;
    status: string;
    partition_count: number;
    schema_digest: string;
    payload: unknown;
  }>(
    `select project_id, resource_id, source_id, sync_id, status, partition_count, schema_digest, payload
     from platform_data_connection_stream_definitions
     where organization_id = $1 and space_id = $2 and namespace = $3 and stream_id = $4
     for update`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, streamId]
  );
  const definition = definitionResult.rows[0];
  if (!definition) {
    throw new Error(`stream definition not found: ${streamId}`);
  }
  if (definition.status !== "running") {
    throw new Error(`stream is not running: ${streamId}`);
  }
  const persistedDefinition = definitionFromPayload(definition.payload);
  const expectedCheckpointKind = persistedDefinition.sourceBinding.kind === "redis_stream"
    ? "redis_stream_id"
    : persistedDefinition.sourceBinding.kind === "edge_gateway"
      ? "edge_sequence"
      : "postgres_lsn";

  type AppendScopeState = {
    partitionId: number;
    checkpointScope: string;
    checkpointKind: DataConnectionStreamRecord["checkpointKind"];
    firstCheckpoint: string;
    lastCheckpoint: string;
    previousEventId: string;
  };
  const scopeStates = new Map<string, AppendScopeState>();
  const seenSourcePositions = new Set<string>();
  for (const record of operation.records) {
    const checkpointScope = normalizedStoredCheckpointComponent(record.checkpointScope, "checkpointScope");
    const sourceEventId = normalizedStoredCheckpointComponent(record.sourceEventId, "sourceEventId");
    const sourceCheckpoint = record.sourceCheckpoint.trim();
    if (
      record.projectId !== definition.project_id
      || record.resourceId !== definition.resource_id
      || record.sourceId !== definition.source_id
      || record.syncId !== definition.sync_id
      || record.schemaDigest !== definition.schema_digest
      || record.partitionId < 0
      || record.partitionId >= definition.partition_count
      || record.storageTier !== "hot"
      || record.archivedAt !== undefined
      || !sourceCheckpoint
      || record.checkpointKind !== expectedCheckpointKind
    ) {
      throw new Error(`stream record violates definition contract: ${record.recordId}`);
    }
    compareDataConnectionSourceCheckpoints(record.checkpointKind, sourceCheckpoint, sourceCheckpoint);
    const scopeKey = streamCheckpointScopeKey(record.partitionId, checkpointScope);
    const sourcePositionKey = [scopeKey, record.checkpointKind, sourceCheckpoint, sourceEventId].join("\u0000");
    if (seenSourcePositions.has(sourcePositionKey)) {
      throw new Error(`stream append repeats source position: ${record.recordId}`);
    }
    seenSourcePositions.add(sourcePositionKey);
    const previous = scopeStates.get(scopeKey);
    if (!previous) {
      scopeStates.set(scopeKey, {
        partitionId: record.partitionId,
        checkpointScope,
        checkpointKind: record.checkpointKind,
        firstCheckpoint: sourceCheckpoint,
        lastCheckpoint: sourceCheckpoint,
        previousEventId: sourceEventId
      });
      continue;
    }
    if (previous.checkpointKind !== record.checkpointKind) {
      throw new Error(`stream checkpoint kind changes within scope ${checkpointScope || "<default>"}`);
    }
    const comparison = compareDataConnectionSourceCheckpoints(
      record.checkpointKind,
      previous.lastCheckpoint,
      sourceCheckpoint
    );
    if (comparison > 0) {
      throw new Error(`stream append checkpoint regresses within scope ${checkpointScope || "<default>"}`);
    }
    if (comparison === 0 && (!previous.previousEventId || !sourceEventId)) {
      throw new Error("multiple events at one source checkpoint require a stable sourceEventId for every event");
    }
    previous.lastCheckpoint = sourceCheckpoint;
    previous.previousEventId = sourceEventId;
  }

  const checkpointsByScope = new Map<string, DataConnectionStreamPartitionCheckpointRecord>();
  for (const checkpoint of operation.checkpoints) {
    const checkpointScope = normalizedStoredCheckpointComponent(checkpoint.checkpointScope, "checkpointScope");
    const scopeKey = streamCheckpointScopeKey(checkpoint.partitionId, checkpointScope);
    if (checkpointsByScope.has(scopeKey)) {
      throw new Error(`duplicate stream checkpoint scope: ${checkpoint.partitionId}/${checkpointScope}`);
    }
    checkpointsByScope.set(scopeKey, checkpoint);
    const state = scopeStates.get(scopeKey);
    if (
      checkpoint.projectId !== definition.project_id
      || checkpoint.resourceId !== definition.resource_id
      || checkpoint.sourceId !== definition.source_id
      || checkpoint.syncId !== definition.sync_id
      || checkpoint.partitionId < 0
      || checkpoint.partitionId >= definition.partition_count
      || !state
      || checkpoint.checkpointKind !== state.checkpointKind
      || checkpoint.sourceCheckpoint.trim() !== state.lastCheckpoint
    ) {
      throw new Error(`stream checkpoint violates append contract: ${checkpoint.partitionId}/${checkpointScope}`);
    }
  }
  if (
    checkpointsByScope.size !== scopeStates.size
    || [...scopeStates.keys()].some((scopeKey) => !checkpointsByScope.has(scopeKey))
  ) {
    throw new Error("stream append must commit one checkpoint for every written partition scope");
  }

  const affectedScopes = serializedPostgresJsonbValue(
    [...scopeStates.values()].map((state) => ({
      partition_id: state.partitionId,
      checkpoint_scope: state.checkpointScope
    })),
    { valueLabel: "Data Connection affected checkpoint scopes" }
  ).json;
  const currentResult = await client.query<{
    partition_id: number;
    checkpoint_scope: string;
    checkpoint_kind: DataConnectionStreamRecord["checkpointKind"];
    source_checkpoint: string;
  }>(
    `select checkpoint.partition_id, checkpoint.checkpoint_scope,
            checkpoint.checkpoint_kind, checkpoint.source_checkpoint
     from platform_data_connection_stream_checkpoints checkpoint
     join jsonb_to_recordset($5::jsonb) as affected(partition_id integer, checkpoint_scope text)
       on affected.partition_id = checkpoint.partition_id
      and affected.checkpoint_scope = checkpoint.checkpoint_scope
     where checkpoint.organization_id = $1
       and checkpoint.space_id = $2
       and checkpoint.namespace = $3
       and checkpoint.stream_id = $4
     for update`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, streamId, affectedScopes]
  );
  for (const current of currentResult.rows) {
    const state = scopeStates.get(streamCheckpointScopeKey(current.partition_id, current.checkpoint_scope));
    if (!state || state.checkpointKind !== current.checkpoint_kind) {
      throw new Error("stream checkpoint kind conflicts with persisted scope");
    }
    if (compareDataConnectionSourceCheckpoints(
      state.checkpointKind,
      current.source_checkpoint,
      state.firstCheckpoint
    ) > 0) {
      throw new Error(`stream append checkpoint regresses behind committed scope ${current.partition_id}/${current.checkpoint_scope}`);
    }
  }

  for (const batch of serializedPostgresJsonbBatches(operation.records, (record, index) => ({
    append_order: index,
    record_id: record.recordId,
    stream_id: record.streamId,
    project_id: record.projectId,
    resource_id: record.resourceId,
    source_id: record.sourceId,
    sync_id: record.syncId,
    partition_id: record.partitionId,
    checkpoint_kind: record.checkpointKind,
    checkpoint_scope: normalizedStoredCheckpointComponent(record.checkpointScope, "checkpointScope"),
    source_checkpoint: record.sourceCheckpoint.trim(),
    source_event_id: normalizedStoredCheckpointComponent(record.sourceEventId, "sourceEventId"),
    schema_digest: record.schemaDigest,
    record_payload: record,
    received_at: record.receivedAt
  }), { rowLabel: (row) => row.record_id })) {
    const inserted = await client.query<{ written_count: number }>(
      `with incoming as (
         select rows.*
         from jsonb_to_recordset($4::jsonb) as rows(
           append_order integer, record_id text, stream_id text, project_id text, resource_id text, source_id text,
           sync_id text, partition_id integer, checkpoint_kind text, checkpoint_scope text,
           source_checkpoint text, source_event_id text, schema_digest text, record_payload jsonb,
           received_at text
         )
       ), written as (
         insert into platform_data_connection_stream_records
           (organization_id, space_id, namespace, record_id, stream_id, project_id, resource_id,
            source_id, sync_id, partition_id, checkpoint_kind, checkpoint_scope, source_checkpoint,
            source_event_id, schema_digest, storage_tier, payload, received_at, archived_at)
         select $1, $2, $3, record_id, stream_id, project_id, resource_id, source_id, sync_id,
                partition_id, checkpoint_kind, checkpoint_scope, source_checkpoint, source_event_id,
                schema_digest, 'hot', record_payload, received_at::timestamptz, null
         from incoming
         order by append_order
         on conflict (organization_id, space_id, namespace, record_id)
         do update set payload = platform_data_connection_stream_records.payload
         where platform_data_connection_stream_records.stream_id = excluded.stream_id
           and platform_data_connection_stream_records.partition_id = excluded.partition_id
           and platform_data_connection_stream_records.checkpoint_kind = excluded.checkpoint_kind
           and platform_data_connection_stream_records.checkpoint_scope = excluded.checkpoint_scope
           and platform_data_connection_stream_records.source_checkpoint = excluded.source_checkpoint
           and platform_data_connection_stream_records.source_event_id = excluded.source_event_id
           and platform_data_connection_stream_records.schema_digest = excluded.schema_digest
           and platform_data_connection_stream_records.payload = excluded.payload
         returning record_id
       )
       select count(*)::integer as written_count from written`,
      [tenant.organizationId, tenant.spaceId, operation.namespace, batch.json]
    );
    if (inserted.rows[0]?.written_count !== batch.rowCount) {
      throw new Error("stream record idempotency conflict in bounded append batch");
    }
  }

  for (const batch of serializedPostgresJsonbBatches(operation.checkpoints, (checkpoint) => ({
    stream_id: checkpoint.streamId,
    project_id: checkpoint.projectId,
    resource_id: checkpoint.resourceId,
    source_id: checkpoint.sourceId,
    sync_id: checkpoint.syncId,
    partition_id: checkpoint.partitionId,
    checkpoint_kind: checkpoint.checkpointKind,
    checkpoint_scope: normalizedStoredCheckpointComponent(checkpoint.checkpointScope, "checkpointScope"),
    source_checkpoint: checkpoint.sourceCheckpoint.trim(),
    status: checkpoint.status,
    lease_owner: checkpoint.leaseOwner ?? null,
    lease_expires_at: checkpoint.leaseExpiresAt ?? null,
    consecutive_failures: checkpoint.consecutiveFailures,
    last_error: checkpoint.lastError ?? null,
    checkpoint_payload: checkpoint,
    updated_at: checkpoint.updatedAt
  }))) {
    const upserted = await client.query<{ written_count: number }>(
      `with incoming as (
         select * from jsonb_to_recordset($4::jsonb) as rows(
           stream_id text, project_id text, resource_id text, source_id text, sync_id text,
           partition_id integer, checkpoint_kind text, checkpoint_scope text,
           source_checkpoint text, status text, lease_owner text, lease_expires_at text,
           consecutive_failures integer, last_error text, checkpoint_payload jsonb, updated_at text
         )
       ), written as (
         insert into platform_data_connection_stream_checkpoints
           (organization_id, space_id, namespace, stream_id, project_id, resource_id, source_id,
            sync_id, partition_id, checkpoint_scope, checkpoint_kind, source_checkpoint, status,
            lease_owner, lease_expires_at, consecutive_failures, last_error, payload, updated_at)
         select $1, $2, $3, stream_id, project_id, resource_id, source_id, sync_id, partition_id,
                checkpoint_scope, checkpoint_kind, source_checkpoint, status, lease_owner,
                lease_expires_at::timestamptz, consecutive_failures, last_error, checkpoint_payload,
                updated_at::timestamptz
         from incoming
         on conflict (organization_id, space_id, namespace, stream_id, partition_id, checkpoint_scope)
         do update set checkpoint_kind = excluded.checkpoint_kind,
                       source_checkpoint = excluded.source_checkpoint,
                       status = excluded.status,
                       lease_owner = excluded.lease_owner,
                       lease_expires_at = excluded.lease_expires_at,
                       consecutive_failures = excluded.consecutive_failures,
                       last_error = excluded.last_error,
                       payload = excluded.payload,
                       updated_at = excluded.updated_at
         where platform_data_connection_stream_checkpoints.checkpoint_kind = excluded.checkpoint_kind
         returning partition_id
       )
       select count(*)::integer as written_count from written`,
      [tenant.organizationId, tenant.spaceId, operation.namespace, batch.json]
    );
    if (upserted.rows[0]?.written_count !== batch.rowCount) {
      throw new Error("stream checkpoint conflict in bounded append batch");
    }
  }
}

function normalizedStoredCheckpointComponent(value: string | undefined, field: string): string {
  const normalized = value?.trim() ?? "";
  if (normalized.length > 512) throw new Error(`${field} exceeds 512 characters`);
  if (normalized.includes("\u0000")) throw new Error(`${field} contains an invalid null character`);
  return normalized;
}

function streamCheckpointScopeKey(partitionId: number, checkpointScope: string): string {
  return `${partitionId}\u0000${checkpointScope}`;
}

export async function archivePostgresDataConnectionStreamRecords(
  client: pg.PoolClient,
  operation: DataConnectionStreamRecordsArchiveOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  if (operation.recordIds.length === 0) return;
  const uniqueRecordIds = [...new Set(operation.recordIds)];
  const manifest = operation.manifest;
  if (
    manifest.projectId !== operation.projectId
    || manifest.streamId !== operation.streamId
    || manifest.recordCount !== uniqueRecordIds.length
  ) {
    throw new Error("stream archive manifest identity or record count mismatch");
  }
  const manifestResult = await client.query(
    `insert into platform_data_connection_stream_archives
      (organization_id, space_id, namespace, archive_id, stream_id, project_id, resource_id,
       source_id, sync_id, blob_ref, blob_backend, archive_format, sha256, size_bytes,
       record_count, first_received_at, last_received_at, payload, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
             $15, $16::timestamptz, $17::timestamptz, $18::jsonb, $19::timestamptz)
     on conflict (organization_id, space_id, namespace, archive_id) do nothing
     returning archive_id`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      manifest.archiveId,
      manifest.streamId,
      manifest.projectId,
      manifest.resourceId,
      manifest.sourceId,
      manifest.syncId,
      manifest.blobRef,
      manifest.blobBackend,
      manifest.format,
      manifest.sha256,
      manifest.sizeBytes,
      manifest.recordCount,
      manifest.firstReceivedAt,
      manifest.lastReceivedAt,
      serializedPostgresJsonbValue(manifest, { valueLabel: "Data Connection stream archive manifest" }).json,
      manifest.createdAt
    ]
  );
  if (manifestResult.rowCount !== 1) {
    throw new Error("stream archive manifest identity already exists");
  }
  const result = await client.query(
    `update platform_data_connection_stream_records
     set storage_tier = 'cold',
         archived_at = $7::timestamptz,
         archive_id = $8,
         payload = jsonb_set(
           jsonb_set(
             jsonb_set(
               jsonb_set(payload, '{storageTier}', '"cold"'::jsonb, true),
               '{archivedAt}',
               to_jsonb($7::text),
               true
             ),
             '{archiveId}',
             to_jsonb($8::text),
             true
           ),
           '{payload}',
           '{}'::jsonb,
           true
         )
     where organization_id = $1
       and space_id = $2
       and namespace = $3
       and project_id = $4
       and stream_id = $5
       and record_id = any($6::text[])
       and storage_tier = 'hot'`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      operation.projectId,
      operation.streamId,
      uniqueRecordIds,
      operation.archivedAt,
      manifest.archiveId
    ]
  );
  if (result.rowCount !== uniqueRecordIds.length) {
    throw new Error("stream archive target mismatch or record already archived");
  }
}

export async function upsertPostgresDataConnectionStreamAlert(
  client: pg.PoolClient,
  operation: DataConnectionStreamAlertUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const alert = operation.alert;
  const alertResult = await client.query(
    `insert into platform_data_connection_stream_alerts
      (organization_id, space_id, namespace, alert_id, project_id, stream_id, resource_id,
       source_id, sync_id, status, severity, payload, opened_at, changed_at, resolved_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb,
             $13::timestamptz, $14::timestamptz, $15::timestamptz)
     on conflict (organization_id, space_id, namespace, alert_id)
     do update set project_id = excluded.project_id,
                   stream_id = excluded.stream_id,
                   resource_id = excluded.resource_id,
                   source_id = excluded.source_id,
                   sync_id = excluded.sync_id,
                   status = excluded.status,
                   severity = excluded.severity,
                   payload = excluded.payload,
                   opened_at = excluded.opened_at,
                   changed_at = excluded.changed_at,
                   resolved_at = excluded.resolved_at
     where platform_data_connection_stream_alerts.project_id = excluded.project_id
       and platform_data_connection_stream_alerts.stream_id = excluded.stream_id
       and platform_data_connection_stream_alerts.resource_id = excluded.resource_id
       and platform_data_connection_stream_alerts.source_id = excluded.source_id
       and platform_data_connection_stream_alerts.sync_id = excluded.sync_id
     returning alert_id`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      alert.alertId,
      alert.projectId,
      alert.streamId,
      alert.resourceId,
      alert.sourceId,
      alert.syncId,
      alert.status,
      alert.severity,
      serializedPostgresJsonbValue(alert, { valueLabel: "Data Connection stream alert" }).json,
      alert.openedAt,
      alert.changedAt,
      alert.resolvedAt ?? null
    ]
  );
  if (alertResult.rowCount !== 1) {
    throw new Error(`Stream alert identity conflict: ${alert.alertId}`);
  }
  if (!operation.event) return;
  const event = operation.event;
  const eventResult = await client.query(
    `insert into platform_data_connection_stream_alert_events
      (organization_id, space_id, namespace, event_id, alert_id, project_id, stream_id,
       resource_id, source_id, sync_id, action, severity, payload, event_timestamp)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb,
             $14::timestamptz)
     on conflict (organization_id, space_id, namespace, event_id)
     do update set payload = excluded.payload
     where platform_data_connection_stream_alert_events.alert_id = excluded.alert_id
       and platform_data_connection_stream_alert_events.project_id = excluded.project_id
       and platform_data_connection_stream_alert_events.stream_id = excluded.stream_id
       and platform_data_connection_stream_alert_events.resource_id = excluded.resource_id
       and platform_data_connection_stream_alert_events.source_id = excluded.source_id
       and platform_data_connection_stream_alert_events.sync_id = excluded.sync_id
       and platform_data_connection_stream_alert_events.action = excluded.action
       and platform_data_connection_stream_alert_events.severity = excluded.severity
     returning event_id`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      event.eventId,
      event.alertId,
      event.projectId,
      event.streamId,
      event.resourceId,
      event.sourceId,
      event.syncId,
      event.action,
      event.severity,
      serializedPostgresJsonbValue(event, { valueLabel: "Data Connection stream alert event" }).json,
      event.timestamp
    ]
  );
  if (eventResult.rowCount !== 1) {
    throw new Error(`Stream alert event identity conflict: ${event.eventId}`);
  }
}

export async function upsertPostgresDataConnectionStreamAlertSubscription(
  client: pg.PoolClient,
  operation: DataConnectionStreamAlertSubscriptionUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const subscription = operation.subscription;
  const result = await client.query(
    `insert into platform_data_connection_stream_alert_subscriptions
      (organization_id, space_id, namespace, subscription_id, project_id, stream_id,
       resource_id, source_id, sync_id, user_id, enabled, minimum_severity, payload,
       created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb,
             $14::timestamptz, $15::timestamptz)
     on conflict (organization_id, space_id, namespace, subscription_id)
     do update set project_id = excluded.project_id,
                   stream_id = excluded.stream_id,
                   resource_id = excluded.resource_id,
                   source_id = excluded.source_id,
                   sync_id = excluded.sync_id,
                   user_id = excluded.user_id,
                   enabled = excluded.enabled,
                   minimum_severity = excluded.minimum_severity,
                   payload = excluded.payload,
                   updated_at = excluded.updated_at
     where platform_data_connection_stream_alert_subscriptions.project_id = excluded.project_id
       and platform_data_connection_stream_alert_subscriptions.stream_id = excluded.stream_id
       and platform_data_connection_stream_alert_subscriptions.resource_id = excluded.resource_id
       and platform_data_connection_stream_alert_subscriptions.source_id = excluded.source_id
       and platform_data_connection_stream_alert_subscriptions.sync_id = excluded.sync_id
       and platform_data_connection_stream_alert_subscriptions.user_id = excluded.user_id
     returning subscription_id`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      subscription.subscriptionId,
      subscription.projectId,
      subscription.streamId,
      subscription.resourceId,
      subscription.sourceId,
      subscription.syncId,
      subscription.userId,
      subscription.enabled,
      subscription.minimumSeverity,
      serializedPostgresJsonbValue(subscription, { valueLabel: "Data Connection stream subscription" }).json,
      subscription.createdAt,
      subscription.updatedAt
    ]
  );
  if (result.rowCount !== 1) {
    throw new Error(`Stream alert subscription identity conflict: ${subscription.subscriptionId}`);
  }
}

export async function upsertPostgresDataConnectionStreamAlertNotification(
  client: pg.PoolClient,
  operation: DataConnectionStreamAlertNotificationUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const notification = operation.notification;
  const result = await client.query(
    `insert into platform_data_connection_stream_alert_notifications
      (organization_id, space_id, namespace, notification_id, subscription_id, alert_id,
       event_id, project_id, stream_id, resource_id, source_id, sync_id, user_id,
       severity, action, payload, delivered_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
             $16::jsonb, $17::timestamptz)
     on conflict (organization_id, space_id, namespace, notification_id)
     do update set payload = excluded.payload
     where platform_data_connection_stream_alert_notifications.subscription_id = excluded.subscription_id
       and platform_data_connection_stream_alert_notifications.alert_id = excluded.alert_id
       and platform_data_connection_stream_alert_notifications.event_id = excluded.event_id
       and platform_data_connection_stream_alert_notifications.project_id = excluded.project_id
       and platform_data_connection_stream_alert_notifications.stream_id = excluded.stream_id
       and platform_data_connection_stream_alert_notifications.resource_id = excluded.resource_id
       and platform_data_connection_stream_alert_notifications.source_id = excluded.source_id
       and platform_data_connection_stream_alert_notifications.sync_id = excluded.sync_id
       and platform_data_connection_stream_alert_notifications.user_id = excluded.user_id
       and platform_data_connection_stream_alert_notifications.action = excluded.action
     returning notification_id`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      notification.notificationId,
      notification.subscriptionId,
      notification.alertId,
      notification.eventId,
      notification.projectId,
      notification.streamId,
      notification.resourceId,
      notification.sourceId,
      notification.syncId,
      notification.userId,
      notification.severity,
      notification.action,
      serializedPostgresJsonbValue(notification, { valueLabel: "Data Connection stream notification" }).json,
      notification.deliveredAt
    ]
  );
  if (result.rowCount !== 1) {
    throw new Error(`Stream alert notification identity conflict: ${notification.notificationId}`);
  }
}
