import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionStreamAlertEventRecord,
  DataConnectionStreamAlertNotificationRecord,
  DataConnectionStreamAlertRecord,
  DataConnectionStreamAlertSubscriptionRecord,
  DataConnectionStreamHealthResponse
} from "#shared/data-connection";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type {
  DataConnectionStreamAlertFilters,
  DataConnectionStreamPersistence
} from "../storage/data_connection_stream_persistence.js";
import {
  listDataConnectionStreamAlerts,
  reconcileDataConnectionStreamAlert,
  reconcileDataConnectionStreamAlertSubscriptions,
  upsertDataConnectionStreamAlertSubscription,
  type DataConnectionStreamHealthProvider
} from "./stream_alerts.js";

describe("Data Connection Stream health alerts", () => {
  it("persists transitions and threshold-aware Foundry Inbox notifications without duplicates", async () => {
    const fixture = alertPersistenceFixture();
    const health = mutableHealth("attention", ["stream_recovery_required"]);
    const provider = healthProvider(health);
    const scope = streamScope();

    await upsertDataConnectionStreamAlertSubscription(
      provider,
      fixture.persistence,
      "runtime",
      {
        enabled: true,
        minimumSeverity: "attention",
        notifyOn: ["opened", "resolved"]
      },
      scope,
      "user-one",
      new Date("2026-07-28T04:00:00.000Z")
    );
    await upsertDataConnectionStreamAlertSubscription(
      provider,
      fixture.persistence,
      "runtime",
      {
        enabled: true,
        minimumSeverity: "critical",
        notifyOn: ["opened", "resolved"]
      },
      scope,
      "critical-user",
      new Date("2026-07-28T04:00:00.000Z")
    );

    const opened = await reconcileDataConnectionStreamAlert(
      provider,
      fixture.persistence,
      "runtime",
      scope,
      new Date("2026-07-28T04:01:00.000Z")
    );
    assert.equal(opened.event?.action, "opened");
    assert.equal(opened.alert?.severity, "attention");
    assert.deepEqual(opened.notifications.map((item) => item.userId), ["user-one"]);

    const unchanged = await reconcileDataConnectionStreamAlert(
      provider,
      fixture.persistence,
      "runtime",
      scope,
      new Date("2026-07-28T04:02:00.000Z")
    );
    assert.equal(unchanged.event, undefined);
    assert.equal(fixture.events.length, 1);

    health.current = healthResponse("critical", ["stream_checkpoint_blocked"]);
    const escalated = await reconcileDataConnectionStreamAlert(
      provider,
      fixture.persistence,
      "runtime",
      scope,
      new Date("2026-07-28T04:03:00.000Z")
    );
    assert.equal(escalated.event?.action, "updated");
    assert.deepEqual(escalated.notifications.map((item) => item.userId), ["critical-user"]);
    assert.equal(escalated.notifications[0]?.action, "opened");

    health.current = healthResponse("attention", ["stream_recovery_required"]);
    const downgraded = await reconcileDataConnectionStreamAlert(
      provider,
      fixture.persistence,
      "runtime",
      scope,
      new Date("2026-07-28T04:03:30.000Z")
    );
    assert.equal(downgraded.event?.action, "updated");
    assert.equal(downgraded.notifications[0]?.action, "resolved");
    assert.equal(downgraded.notifications[0]?.userId, "critical-user");

    health.current = healthResponse("healthy", []);
    const resolved = await reconcileDataConnectionStreamAlert(
      provider,
      fixture.persistence,
      "runtime",
      scope,
      new Date("2026-07-28T04:04:00.000Z")
    );
    assert.equal(resolved.event?.action, "resolved");
    assert.equal(resolved.alert?.status, "resolved");
    assert.deepEqual(resolved.notifications.map((item) => item.userId), ["user-one"]);
  });

  it("backfills an active alert for a newly eligible subscriber and filters user inbox reads", async () => {
    const fixture = alertPersistenceFixture();
    const health = mutableHealth("critical", ["stream_worker_blocked"]);
    const provider = healthProvider(health);
    const scope = streamScope();
    await reconcileDataConnectionStreamAlert(
      provider,
      fixture.persistence,
      "runtime",
      scope,
      new Date("2026-07-28T05:00:00.000Z")
    );

    await upsertDataConnectionStreamAlertSubscription(
      provider,
      fixture.persistence,
      "runtime",
      { enabled: true, minimumSeverity: "critical", notifyOn: ["opened"] },
      scope,
      "late-user",
      new Date("2026-07-28T05:01:00.000Z")
    );
    assert.equal(fixture.notifications.length, 1);
    assert.equal(fixture.notifications[0]?.userId, "late-user");

    const response = await listDataConnectionStreamAlerts(
      provider,
      fixture.persistence,
      "runtime",
      scope,
      "late-user",
      new Date("2026-07-28T05:02:00.000Z")
    );
    assert.equal(response.alerts.length, 1);
    assert.equal(response.subscriptions.length, 1);
    assert.equal(response.notifications.length, 1);
  });

  it("sweeps enabled subscriptions within an explicit tenant and fails closed without tenant scope", async () => {
    const fixture = alertPersistenceFixture();
    const health = mutableHealth("attention", ["stream_retrying"]);
    const provider = healthProvider(health);
    const scope = streamScope();
    await upsertDataConnectionStreamAlertSubscription(
      provider,
      fixture.persistence,
      "runtime",
      { enabled: true },
      scope,
      "user-one"
    );
    const sweep = await reconcileDataConnectionStreamAlertSubscriptions(
      provider,
      fixture.persistence,
      "runtime",
      {
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        projectId: scope.projectId
      },
      new Date("2026-07-28T06:00:00.000Z")
    );
    assert.equal(sweep.checkedStreams, 1);
    assert.equal(sweep.transitionedAlerts, 1);
    assert.equal(sweep.deliveredNotifications, 1);

    await assert.rejects(
      reconcileDataConnectionStreamAlertSubscriptions(
        provider,
        fixture.persistence,
        "runtime",
        { projectId: scope.projectId }
      ),
      /explicit organizationId and spaceId/
    );
  });
});

function streamScope() {
  return {
    organizationId: "org-one",
    spaceId: "space-one",
    projectId: "project-one",
    streamId: "stream-one"
  };
}

function mutableHealth(
  status: DataConnectionStreamHealthResponse["health"]["status"],
  reasons: string[]
) {
  return { current: healthResponse(status, reasons) };
}

function healthProvider(
  health: { current: DataConnectionStreamHealthResponse }
): DataConnectionStreamHealthProvider {
  return { health: async () => health.current };
}

function healthResponse(
  status: DataConnectionStreamHealthResponse["health"]["status"],
  reasons: string[]
): DataConnectionStreamHealthResponse {
  return {
    ok: true,
    kind: "data_connection_stream_health",
    generatedAt: "2026-07-28T04:00:00.000Z",
    projectId: "project-one",
    streamId: "stream-one",
    resourceId: "resource-one",
    sourceId: "source-one",
    syncId: "sync-one",
    localWorkerAttached: true,
    health: { status, reasons },
    summary: {
      definitionStatus: status === "critical" ? "blocked" : "running",
      totalPartitions: 1,
      ready: 0,
      running: 1,
      replayRequired: 0,
      paused: 0,
      stopped: 0,
      blocked: status === "critical" ? 1 : 0,
      activeLeases: 1,
      expiredLeases: 0,
      maxConsecutiveFailures: 0
    }
  };
}

function alertPersistenceFixture() {
  const alerts: DataConnectionStreamAlertRecord[] = [];
  const events: DataConnectionStreamAlertEventRecord[] = [];
  const subscriptions: DataConnectionStreamAlertSubscriptionRecord[] = [];
  const notifications: DataConnectionStreamAlertNotificationRecord[] = [];
  const stream = {
    listAlerts: async (_namespace: string, filters: DataConnectionStreamAlertFilters) =>
      alerts.filter((record) => matches(record, filters)),
    listAlertEvents: async (
      _namespace: string,
      _limit: number,
      filters: DataConnectionStreamAlertFilters
    ) => events.filter((record) => matches(record, filters)),
    listAlertSubscriptions: async (
      _namespace: string,
      filters: DataConnectionStreamAlertFilters
    ) => subscriptions.filter((record) => matches(record, filters)),
    listAlertNotifications: async (
      _namespace: string,
      _limit: number,
      filters: DataConnectionStreamAlertFilters
    ) => notifications.filter((record) => matches(record, filters))
  } as DataConnectionStreamPersistence;
  const persistence = {
    dataConnectionStream: stream,
    writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
      for (const operation of operations) {
        if (operation.kind === "data-connection.stream-alert.upsert") {
          replace(alerts, operation.alert, (record) => record.alertId);
          if (operation.event) replace(events, operation.event, (record) => record.eventId);
        } else if (operation.kind === "data-connection.stream-alert-subscription.upsert") {
          replace(subscriptions, operation.subscription, (record) => record.subscriptionId);
        } else if (operation.kind === "data-connection.stream-alert-notification.upsert") {
          replace(notifications, operation.notification, (record) => record.notificationId);
        }
      }
    }
  } as PlatformPersistenceService;
  return { alerts, events, subscriptions, notifications, persistence };
}

function matches(
  record: {
    projectId: string;
    streamId: string;
    resourceId: string;
    sourceId: string;
    syncId: string;
    userId?: string;
    status?: string;
    enabled?: boolean;
  },
  filters: DataConnectionStreamAlertFilters
): boolean {
  return (!filters.projectId || record.projectId === filters.projectId)
    && (!filters.streamId || record.streamId === filters.streamId)
    && (!filters.resourceId || record.resourceId === filters.resourceId)
    && (!filters.sourceId || record.sourceId === filters.sourceId)
    && (!filters.syncId || record.syncId === filters.syncId)
    && (!filters.userId || record.userId === filters.userId)
    && (!filters.status || record.status === filters.status)
    && (filters.enabled === undefined || record.enabled === filters.enabled);
}

function replace<T>(records: T[], record: T, id: (record: T) => string): void {
  const index = records.findIndex((candidate) => id(candidate) === id(record));
  if (index >= 0) records[index] = record;
  else records.push(record);
}
