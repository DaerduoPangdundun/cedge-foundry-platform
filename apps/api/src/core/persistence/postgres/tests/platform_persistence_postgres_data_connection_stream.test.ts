import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionStreamAlertNotificationRecord,
  DataConnectionStreamAlertRecord,
  DataConnectionStreamAlertSubscriptionRecord,
  DataConnectionStreamDefinitionRecord,
  DataConnectionStreamPartitionCheckpointRecord,
  DataConnectionStreamRecord
} from "#shared/data-connection";
import {
  appendPostgresDataConnectionStreamRecords,
  archivePostgresDataConnectionStreamRecords,
  PostgresDataConnectionStreamPersistence,
  upsertPostgresDataConnectionStreamAlert,
  upsertPostgresDataConnectionStreamAlertNotification,
  upsertPostgresDataConnectionStreamAlertSubscription,
  upsertPostgresDataConnectionStreamDefinition
} from "../domains/platform_persistence_postgres_data_connection.js";

describe("Postgres Data Connection Stream Kernel persistence", () => {
  it("upserts a project-scoped stream definition without allowing identity replacement", async () => {
    const queries: Query[] = [];
    await upsertPostgresDataConnectionStreamDefinition(client((sql, params) => {
      queries.push({ sql, params });
      return { rows: [{ stream_id: "stream-one" }], rowCount: 1 };
    }) as never, {
      kind: "data-connection.stream-definition.upsert",
      namespace: "runtime-one",
      organizationId: "org-one",
      spaceId: "space-one",
      definition: streamDefinition()
    });

    const write = queries.find((query) => query.sql.includes("platform_data_connection_stream_definitions"));
    assert.ok(write);
    assert.match(write.sql, /where platform_data_connection_stream_definitions\.project_id = excluded\.project_id/);
    assert.equal(write.params?.[0], "org-one");
    assert.equal(write.params?.[1], "space-one");
    assert.equal(write.params?.[4], "project-one");
    assert.equal(write.params?.[5], "stream-resource-one");
  });

  it("atomically appends hot records and advances the matching partition checkpoint", async () => {
    const queries: Query[] = [];
    await appendPostgresDataConnectionStreamRecords(client((sql, params) => {
      queries.push({ sql, params });
      if (sql.includes("from platform_data_connection_stream_definitions")) {
        return {
          rows: [{
            project_id: "project-one",
            resource_id: "stream-resource-one",
            source_id: "kafka-source-one",
            sync_id: "streaming-sync-one",
            status: "running",
            partition_count: 1,
            schema_digest: "schema-one",
            payload: streamDefinition()
          }],
          rowCount: 1
        };
      }
      if (sql.includes("from platform_data_connection_stream_checkpoints checkpoint")) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [{ written_count: 1 }], rowCount: 1 };
    }) as never, {
      kind: "data-connection.stream-records.append",
      namespace: "runtime-one",
      organizationId: "org-one",
      spaceId: "space-one",
      records: [streamRecord()],
      checkpoints: [streamCheckpoint()]
    });

    const recordWrite = queries.find((query) => query.sql.includes("insert into platform_data_connection_stream_records"));
    const checkpointWrite = queries.find((query) => query.sql.includes("insert into platform_data_connection_stream_checkpoints"));
    assert.ok(recordWrite);
    assert.ok(checkpointWrite);
    assert.ok(queries.indexOf(recordWrite) < queries.indexOf(checkpointWrite));
    const recordBatch = JSON.parse(String(recordWrite.params?.[3])) as Array<Record<string, unknown>>;
    const checkpointBatch = JSON.parse(String(checkpointWrite.params?.[3])) as Array<Record<string, unknown>>;
    assert.equal(recordBatch[0]?.source_checkpoint, "42-0");
    assert.equal(recordBatch[0]?.checkpoint_scope, "");
    assert.equal(checkpointBatch[0]?.source_checkpoint, "42-0");
    assert.equal(checkpointBatch[0]?.checkpoint_scope, "");
    assert.equal(queries.filter((query) => query.sql.includes("insert into platform_data_connection_stream_records")).length, 1);
    assert.match(recordWrite.sql, /idempotency|on conflict/i);
    assert.match(recordWrite.sql, /set payload = platform_data_connection_stream_records\.payload/);
    assert.match(recordWrite.sql, /platform_data_connection_stream_records\.payload = excluded\.payload/);
  });

  it("fails closed when a record schema does not match the active stream definition", async () => {
    const writes: string[] = [];
    await assert.rejects(
      appendPostgresDataConnectionStreamRecords(client((sql) => {
        if (sql.includes("from platform_data_connection_stream_definitions")) {
          return {
            rows: [{
              project_id: "project-one",
              resource_id: "stream-resource-one",
              source_id: "kafka-source-one",
              sync_id: "streaming-sync-one",
              status: "running",
              partition_count: 1,
              schema_digest: "schema-one",
              payload: streamDefinition()
            }],
            rowCount: 1
          };
        }
        writes.push(sql);
        return { rows: [], rowCount: 1 };
      }) as never, {
        kind: "data-connection.stream-records.append",
        namespace: "runtime-one",
        organizationId: "org-one",
        spaceId: "space-one",
        records: [streamRecord({ schemaDigest: "incompatible-schema" })],
        checkpoints: [streamCheckpoint()]
      }),
      /violates definition contract/
    );
    assert.equal(writes.some((sql) => sql.includes("stream_records")), false);
  });

  it("requires a committed checkpoint for every partition written", async () => {
    await assert.rejects(
      appendPostgresDataConnectionStreamRecords(client((sql) => {
        if (sql.includes("from platform_data_connection_stream_definitions")) {
          return {
            rows: [{
              project_id: "project-one",
              resource_id: "stream-resource-one",
              source_id: "kafka-source-one",
              sync_id: "streaming-sync-one",
              status: "running",
              partition_count: 1,
              schema_digest: "schema-one",
              payload: streamDefinition()
            }],
            rowCount: 1
          };
        }
        return { rows: [{ record_id: "record-one" }], rowCount: 1 };
      }) as never, {
        kind: "data-connection.stream-records.append",
        namespace: "runtime-one",
        organizationId: "org-one",
        spaceId: "space-one",
        records: [streamRecord()],
        checkpoints: []
      }),
      /one checkpoint for every written partition/
    );
  });

  it("rejects a checkpoint regression at the PostgreSQL boundary before record writes", async () => {
    const queries: Query[] = [];
    await assert.rejects(
      appendPostgresDataConnectionStreamRecords(client((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_stream_definitions")) {
          return {
            rows: [{
              project_id: "project-one",
              resource_id: "stream-resource-one",
              source_id: "kafka-source-one",
              sync_id: "streaming-sync-one",
              status: "running",
              partition_count: 1,
              schema_digest: "schema-one",
              payload: streamDefinition()
            }],
            rowCount: 1
          };
        }
        if (sql.includes("from platform_data_connection_stream_checkpoints checkpoint")) {
          return {
            rows: [{
              partition_id: 0,
              checkpoint_scope: "",
              checkpoint_kind: "redis_stream_id",
              source_checkpoint: "100-0"
            }],
            rowCount: 1
          };
        }
        return { rows: [{ written_count: 1 }], rowCount: 1 };
      }) as never, {
        kind: "data-connection.stream-records.append",
        namespace: "runtime-one",
        organizationId: "org-one",
        spaceId: "space-one",
        records: [streamRecord({ sourceCheckpoint: "99-0" })],
        checkpoints: [streamCheckpoint({ sourceCheckpoint: "99-0" })]
      }),
      /regresses behind committed scope/
    );
    assert.equal(
      queries.some((query) => query.sql.includes("insert into platform_data_connection_stream_records")),
      false
    );
  });

  it("moves only exact tenant/project/stream records to the cold tier", async () => {
    const queries: Query[] = [];
    await archivePostgresDataConnectionStreamRecords(client((sql, params) => {
      queries.push({ sql, params });
      return sql.includes("insert into platform_data_connection_stream_archives")
        ? { rows: [{ archive_id: "archive-one" }], rowCount: 1 }
        : { rows: [], rowCount: 2 };
    }) as never, {
      kind: "data-connection.stream-records.archive",
      namespace: "runtime-one",
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      streamId: "stream-one",
      recordIds: ["record-one", "record-two"],
      archivedAt: "2026-07-28T05:30:00.000Z",
      manifest: {
        archiveId: "archive-one",
        streamId: "stream-one",
        projectId: "project-one",
        resourceId: "resource-one",
        sourceId: "redis-source-one",
        syncId: "sync-one",
        blobRef: "s3://platform-blobs/runtime/streams/digest",
        blobBackend: "s3",
        format: "jsonl_v1",
        sha256: "a".repeat(64),
        sizeBytes: 128,
        recordCount: 2,
        firstReceivedAt: "2026-07-28T05:00:00.000Z",
        lastReceivedAt: "2026-07-28T05:10:00.000Z",
        createdAt: "2026-07-28T05:30:00.000Z"
      }
    });

    const update = queries.find((query) => query.sql.includes("storage_tier = 'cold'"));
    assert.ok(update);
    assert.match(update.sql, /organization_id = \$1/);
    assert.match(update.sql, /project_id = \$4/);
    assert.match(update.sql, /stream_id = \$5/);
    assert.deepEqual(update.params?.[5], ["record-one", "record-two"]);
  });

  it("reads records across hot and cold tiers with a stable cursor", async () => {
    const record = streamRecord();
    const pool = {
      connect: async () => client((sql) => {
        if (sql.includes("from platform_data_connection_stream_records")) {
          return {
            rows: [{
              payload: record,
              storage_tier: "hot",
              archived_at: null,
              archive_id: null,
              received_at: new Date(record.receivedAt),
              record_id: record.recordId
            }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const persistence = new PostgresDataConnectionStreamPersistence(pool as never, async () => undefined);

    const page = await persistence.listRecordsPage("runtime-one", {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      streamId: "stream-one",
      limit: 10
    });

    assert.deepEqual(page.items, [record]);
    assert.equal(page.page.nextCursor, null);
  });

  it("replays records forward by database append sequence with a bounded cursor", async () => {
    const queries: Query[] = [];
    const records = ["11", "12", "13"].map((appendSequence, index) => ({
      payload: streamRecord({ recordId: `record-${appendSequence}`, sourceCheckpoint: `${index + 11}-0` }),
      storage_tier: "hot" as const,
      archived_at: null,
      archive_id: null,
      append_sequence: appendSequence
    }));
    const pool = {
      connect: async () => client((sql, params) => {
        queries.push({ sql, params });
        return sql.includes("from platform_data_connection_stream_records")
          ? { rows: records, rowCount: records.length }
          : { rows: [], rowCount: 0 };
      })
    };
    const persistence = new PostgresDataConnectionStreamPersistence(pool as never, async () => undefined);
    const page = await persistence.listReplayPage("runtime-one", {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      streamId: "stream-one",
      checkpointScope: "device-a/boot-1",
      cursor: { appendSequence: "10" },
      limit: 2
    });
    assert.deepEqual(page.items.map((record) => record.appendSequence), ["11", "12"]);
    assert.deepEqual(page.page.nextCursor, { appendSequence: "12" });
    const read = queries.find((query) => query.sql.includes("from platform_data_connection_stream_records"));
    assert.ok(read);
    assert.match(read.sql, /checkpoint_scope = \$6/);
    assert.match(read.sql, /append_sequence > \$7::bigint/);
    assert.match(read.sql, /order by append_sequence asc/);
  });

  it("bounds Stream definition control-plane reads in SQL", async () => {
    const queries: Query[] = [];
    const pool = {
      connect: async () => client((sql, params) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      })
    };
    const persistence = new PostgresDataConnectionStreamPersistence(pool as never, async () => undefined);

    await persistence.listDefinitions("runtime-one", {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      limit: 321
    });

    const read = queries.find((query) => query.sql.includes("from platform_data_connection_stream_definitions"));
    assert.ok(read);
    assert.match(read.sql, /order by updated_at desc, stream_id desc\s+limit \$5/);
    assert.equal(read.params?.[4], 321);
  });

  it("writes Stream alerts, events, subscriptions, and Inbox notifications with exact tenant identity", async () => {
    const queries: Query[] = [];
    const dbClient = client((sql, params) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    });
    const alert = streamAlert();
    await upsertPostgresDataConnectionStreamAlert(dbClient as never, {
      kind: "data-connection.stream-alert.upsert",
      namespace: "runtime-one",
      organizationId: "org-one",
      spaceId: "space-one",
      alert,
      event: {
        eventId: "event-one",
        alertId: alert.alertId,
        projectId: alert.projectId,
        streamId: alert.streamId,
        resourceId: alert.resourceId,
        sourceId: alert.sourceId,
        syncId: alert.syncId,
        action: "opened",
        severity: alert.severity,
        reasons: alert.reasons,
        timestamp: alert.changedAt
      }
    });
    const subscription = streamSubscription();
    await upsertPostgresDataConnectionStreamAlertSubscription(dbClient as never, {
      kind: "data-connection.stream-alert-subscription.upsert",
      namespace: "runtime-one",
      organizationId: "org-one",
      spaceId: "space-one",
      subscription
    });
    await upsertPostgresDataConnectionStreamAlertNotification(dbClient as never, {
      kind: "data-connection.stream-alert-notification.upsert",
      namespace: "runtime-one",
      organizationId: "org-one",
      spaceId: "space-one",
      notification: streamNotification()
    });

    const alertWrite = queries.find((query) =>
      query.sql.includes("insert into platform_data_connection_stream_alerts")
    );
    const eventWrite = queries.find((query) =>
      query.sql.includes("insert into platform_data_connection_stream_alert_events")
    );
    const subscriptionWrite = queries.find((query) =>
      query.sql.includes("insert into platform_data_connection_stream_alert_subscriptions")
    );
    const notificationWrite = queries.find((query) =>
      query.sql.includes("insert into platform_data_connection_stream_alert_notifications")
    );
    assert.ok(alertWrite);
    assert.ok(eventWrite);
    assert.ok(subscriptionWrite);
    assert.ok(notificationWrite);
    assert.deepEqual(alertWrite.params?.slice(0, 9), [
      "org-one",
      "space-one",
      "runtime-one",
      "alert-one",
      "project-one",
      "stream-one",
      "stream-resource-one",
      "kafka-source-one",
      "streaming-sync-one"
    ]);
    assert.equal(subscriptionWrite.params?.[9], "user-one");
    assert.equal(notificationWrite.params?.[12], "user-one");
  });

  it("reads Stream alert facts through tenant, project, stream, and user filters", async () => {
    const queries: Query[] = [];
    const alert = streamAlert();
    const subscription = streamSubscription();
    const pool = {
      connect: async () => client((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("platform_data_connection_stream_alerts")) {
          return { rows: [{ payload: alert }], rowCount: 1 };
        }
        if (sql.includes("platform_data_connection_stream_alert_subscriptions")) {
          return { rows: [{ payload: subscription }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const persistence = new PostgresDataConnectionStreamPersistence(
      pool as never,
      async () => undefined
    );
    const filters = {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      streamId: "stream-one",
      userId: "user-one"
    };
    assert.deepEqual(await persistence.listAlerts("runtime-one", filters), [alert]);
    assert.deepEqual(
      await persistence.listAlertSubscriptions("runtime-one", filters),
      [subscription]
    );
    const alertRead = queries.find((query) =>
      query.sql.includes("from platform_data_connection_stream_alerts")
    );
    const subscriptionRead = queries.find((query) =>
      query.sql.includes("from platform_data_connection_stream_alert_subscriptions")
    );
    assert.ok(alertRead);
    assert.ok(subscriptionRead);
    assert.match(alertRead.sql, /organization_id = \$1/);
    assert.match(alertRead.sql, /project_id = \$4/);
    assert.match(alertRead.sql, /stream_id = \$5/);
    assert.match(subscriptionRead.sql, /user_id = \$6/);
  });
});

interface Query {
  sql: string;
  params?: unknown[];
}

function client(
  query: (sql: string, params?: unknown[]) => { rows: unknown[]; rowCount: number }
) {
  return {
    query: async (sql: string, params?: unknown[]) => query(sql, params),
    release: () => undefined
  };
}

function streamDefinition(
  overrides: Partial<DataConnectionStreamDefinitionRecord> = {}
): DataConnectionStreamDefinitionRecord {
  return {
    streamId: "stream-one",
    projectId: "project-one",
    resourceId: "stream-resource-one",
    sourceId: "kafka-source-one",
    syncId: "streaming-sync-one",
    sourceBinding: { kind: "redis_stream", streamKey: "orders", consumerGroup: "foundry-orders" },
    name: "Orders stream",
    status: "running",
    partitionCount: 1,
    compression: "snappy",
    schemaMode: "explicit",
    schemaDigest: "schema-one",
    schema: [
      { name: "orderId", type: "string", nullable: false },
      { name: "amount", type: "double", nullable: false }
    ],
    hotRetentionSeconds: 86_400,
    createdAt: "2026-07-28T05:00:00.000Z",
    updatedAt: "2026-07-28T05:00:00.000Z",
    ...overrides
  };
}

function streamRecord(
  overrides: Partial<DataConnectionStreamRecord> = {}
): DataConnectionStreamRecord {
  return {
    recordId: "record-one",
    streamId: "stream-one",
    projectId: "project-one",
    resourceId: "stream-resource-one",
    sourceId: "kafka-source-one",
    syncId: "streaming-sync-one",
    partitionId: 0,
    checkpointKind: "redis_stream_id",
    sourceCheckpoint: "42-0",
    schemaDigest: "schema-one",
    payload: { orderId: "order-42", amount: 25.5 },
    storageTier: "hot",
    receivedAt: "2026-07-28T05:10:00.000Z",
    ...overrides
  };
}

function streamCheckpoint(
  overrides: Partial<DataConnectionStreamPartitionCheckpointRecord> = {}
): DataConnectionStreamPartitionCheckpointRecord {
  return {
    streamId: "stream-one",
    projectId: "project-one",
    resourceId: "stream-resource-one",
    sourceId: "kafka-source-one",
    syncId: "streaming-sync-one",
    partitionId: 0,
    checkpointKind: "redis_stream_id",
    sourceCheckpoint: "42-0",
    status: "ready",
    consecutiveFailures: 0,
    updatedAt: "2026-07-28T05:10:00.000Z",
    ...overrides
  };
}

function streamAlert(): DataConnectionStreamAlertRecord {
  return {
    alertId: "alert-one",
    projectId: "project-one",
    streamId: "stream-one",
    resourceId: "stream-resource-one",
    sourceId: "kafka-source-one",
    syncId: "streaming-sync-one",
    status: "active",
    severity: "critical",
    reasons: ["stream_checkpoint_blocked"],
    openedAt: "2026-07-28T06:00:00.000Z",
    changedAt: "2026-07-28T06:00:00.000Z"
  };
}

function streamSubscription(): DataConnectionStreamAlertSubscriptionRecord {
  return {
    subscriptionId: "subscription-one",
    projectId: "project-one",
    streamId: "stream-one",
    resourceId: "stream-resource-one",
    sourceId: "kafka-source-one",
    syncId: "streaming-sync-one",
    userId: "user-one",
    enabled: true,
    minimumSeverity: "attention",
    notifyOn: ["opened", "resolved"],
    createdAt: "2026-07-28T06:00:00.000Z",
    updatedAt: "2026-07-28T06:00:00.000Z"
  };
}

function streamNotification(): DataConnectionStreamAlertNotificationRecord {
  return {
    notificationId: "notification-one",
    subscriptionId: "subscription-one",
    alertId: "alert-one",
    eventId: "event-one",
    projectId: "project-one",
    streamId: "stream-one",
    resourceId: "stream-resource-one",
    sourceId: "kafka-source-one",
    syncId: "streaming-sync-one",
    userId: "user-one",
    channel: "foundry_inbox",
    subject: "Critical Data Connection Stream health opened",
    body: "Stream stream-one: stream_checkpoint_blocked.",
    severity: "critical",
    action: "opened",
    deliveredAt: "2026-07-28T06:00:00.000Z"
  };
}
