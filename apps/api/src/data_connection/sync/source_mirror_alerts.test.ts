import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionSourceMirrorAlertEventRecord,
  DataConnectionSourceMirrorAlertNotificationRecord,
  DataConnectionSourceMirrorAlertRecord,
  DataConnectionSourceMirrorAlertSubscriptionRecord,
  DataConnectionSourceMirrorHealthResponse
} from "#shared/data-connection";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { DataConnectionAuditPersistence } from "../storage/data_connection_audit_persistence.js";
import type { DataConnectionSourceMirrorStore } from "../storage/source_mirror_store.js";
import {
  listDataConnectionSourceMirrorAlerts,
  reconcileDataConnectionSourceMirrorAlert,
  reconcileDataConnectionSourceMirrorAlertSubscriptions,
  upsertDataConnectionSourceMirrorAlertSubscription
} from "./source_mirror_alerts.js";

describe("Data Connection source mirror health alerts", () => {
  it("opens, updates, resolves, and delivers durable inbox notifications without duplicate transitions", async () => {
    const fixture = alertPersistenceFixture();
    const health = mutableHealth("attention", ["stale_mirrors"]);
    const store = healthStore(health);
    const scope = sourceScope();

    const subscription = await upsertDataConnectionSourceMirrorAlertSubscription(
      fixture.persistence,
      {},
      {
        sourceId: scope.sourceId,
        enabled: true,
        minimumSeverity: "attention",
        notifyOn: ["opened", "resolved"]
      },
      scope,
      "user-one",
      new Date("2026-07-28T04:00:00.000Z")
    );
    assert.equal(subscription.userId, "user-one");
    assert.equal(fixture.subscriptions.length, 1);
    await upsertDataConnectionSourceMirrorAlertSubscription(
      fixture.persistence,
      {},
      {
        sourceId: scope.sourceId,
        enabled: true,
        minimumSeverity: "critical",
        notifyOn: ["opened", "resolved"]
      },
      scope,
      "critical-user",
      new Date("2026-07-28T04:00:00.000Z")
    );

    const opened = await reconcileDataConnectionSourceMirrorAlert(
      store,
      fixture.persistence,
      {},
      scope,
      new Date("2026-07-28T04:01:00.000Z")
    );
    assert.equal(opened.event?.action, "opened");
    assert.equal(opened.alert?.severity, "attention");
    assert.equal(opened.notifications.length, 1);
    assert.equal(opened.notifications[0]?.userId, "user-one");
    assert.equal(opened.notifications[0]?.channel, "foundry_inbox");

    const unchanged = await reconcileDataConnectionSourceMirrorAlert(
      store,
      fixture.persistence,
      {},
      scope,
      new Date("2026-07-28T04:02:00.000Z")
    );
    assert.equal(unchanged.event, undefined);
    assert.equal(unchanged.notifications.length, 0);
    assert.equal(fixture.events.length, 1);

    health.current = healthResponse("critical", ["checkpoint_circuit_open"]);
    const escalated = await reconcileDataConnectionSourceMirrorAlert(
      store,
      fixture.persistence,
      {},
      scope,
      new Date("2026-07-28T04:03:00.000Z")
    );
    assert.equal(escalated.event?.action, "updated");
    assert.equal(escalated.alert?.severity, "critical");
    assert.equal(escalated.notifications.length, 1);
    assert.equal(escalated.notifications[0]?.action, "opened");
    assert.equal(escalated.notifications[0]?.userId, "critical-user");

    health.current = healthResponse("attention", ["stale_mirrors"]);
    const downgraded = await reconcileDataConnectionSourceMirrorAlert(
      store,
      fixture.persistence,
      {},
      scope,
      new Date("2026-07-28T04:03:30.000Z")
    );
    assert.equal(downgraded.event?.action, "updated");
    assert.equal(downgraded.notifications.length, 1);
    assert.equal(downgraded.notifications[0]?.action, "resolved");
    assert.equal(downgraded.notifications[0]?.userId, "critical-user");

    health.current = healthResponse("healthy", ["all_mirrors_current"]);
    const resolved = await reconcileDataConnectionSourceMirrorAlert(
      store,
      fixture.persistence,
      {},
      scope,
      new Date("2026-07-28T04:04:00.000Z")
    );
    assert.equal(resolved.event?.action, "resolved");
    assert.equal(resolved.alert?.status, "resolved");
    assert.equal(resolved.alert?.resolvedAt, "2026-07-28T04:04:00.000Z");
    assert.equal(resolved.notifications.length, 1);
    assert.equal(resolved.notifications[0]?.userId, "user-one");
    assert.equal(fixture.notifications.length, 4);
  });

  it("scopes subscriptions and inbox notifications to the authenticated user", async () => {
    const fixture = alertPersistenceFixture();
    const health = mutableHealth("critical", ["failed_mirrors"]);
    const store = healthStore(health);
    const scope = sourceScope();
    for (const userId of ["user-one", "user-two"]) {
      await upsertDataConnectionSourceMirrorAlertSubscription(
        fixture.persistence,
        {},
        { sourceId: scope.sourceId, enabled: true },
        scope,
        userId
      );
    }
    await reconcileDataConnectionSourceMirrorAlert(store, fixture.persistence, {}, scope);

    const response = await listDataConnectionSourceMirrorAlerts(
      store,
      fixture.persistence,
      {},
      scope,
      "user-one"
    );
    assert.deepEqual(response.subscriptions.map((record) => record.userId), ["user-one"]);
    assert.deepEqual(response.notifications.map((record) => record.userId), ["user-one"]);
    assert.equal(response.alerts.length, 1);
    assert.equal(response.events.length, 1);
  });

  it("computes source health without confusing the source resource with mirror resources", async () => {
    const fixture = alertPersistenceFixture();
    const health = mutableHealth("attention", ["stale_mirrors"]);
    const observedHealthFilters: Array<Record<string, unknown>> = [];
    const store = {
      health: async (filters: unknown) => {
        observedHealthFilters.push(filters as Record<string, unknown>);
        return health.current;
      }
    } as DataConnectionSourceMirrorStore;
    const scope = sourceScope();
    await upsertDataConnectionSourceMirrorAlertSubscription(
      fixture.persistence,
      {},
      { sourceId: scope.sourceId, enabled: true },
      scope,
      "user-one"
    );

    const reconciled = await reconcileDataConnectionSourceMirrorAlert(
      store,
      fixture.persistence,
      {},
      scope
    );
    const listed = await listDataConnectionSourceMirrorAlerts(
      store,
      fixture.persistence,
      {},
      scope,
      "user-one"
    );

    assert.equal(reconciled.alert?.resourceId, scope.resourceId);
    assert.equal(listed.alerts[0]?.resourceId, scope.resourceId);
    assert.equal(listed.health.status, "attention");
    assert.deepEqual(observedHealthFilters, [
      {
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        projectId: scope.projectId,
        sourceId: scope.sourceId
      },
      {
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        projectId: scope.projectId,
        sourceId: scope.sourceId
      }
    ]);
  });

  it("delivers the current active alert when a subscription becomes eligible", async () => {
    const fixture = alertPersistenceFixture();
    const scope = sourceScope();
    const store = healthStore(mutableHealth("attention", ["stale_mirrors"]));
    await reconcileDataConnectionSourceMirrorAlert(
      store,
      fixture.persistence,
      {},
      scope,
      new Date("2026-07-28T04:00:00.000Z")
    );
    assert.equal(fixture.notifications.length, 0);

    await upsertDataConnectionSourceMirrorAlertSubscription(
      fixture.persistence,
      {},
      {
        sourceId: scope.sourceId,
        enabled: true,
        minimumSeverity: "attention",
        notifyOn: ["opened", "resolved"]
      },
      scope,
      "user-one",
      new Date("2026-07-28T04:01:00.000Z")
    );

    assert.equal(fixture.notifications.length, 1);
    assert.equal(fixture.notifications[0]?.userId, "user-one");
    assert.equal(fixture.notifications[0]?.action, "opened");
    assert.equal(fixture.notifications[0]?.deliveredAt, "2026-07-28T04:01:00.000Z");
  });

  it("periodically reconciles each subscribed source once and skips disabled subscriptions", async () => {
    const fixture = alertPersistenceFixture();
    const scope = sourceScope();
    for (const [userId, enabled] of [["user-one", true], ["user-two", true], ["user-disabled", false]] as const) {
      await upsertDataConnectionSourceMirrorAlertSubscription(
        fixture.persistence,
        {},
        { sourceId: scope.sourceId, enabled },
        scope,
        userId
      );
    }
    const sweep = await reconcileDataConnectionSourceMirrorAlertSubscriptions(
      healthStore(mutableHealth("attention", ["stale_mirrors"])),
      fixture.persistence,
      {},
      {
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        projectId: scope.projectId
      },
      new Date("2026-07-28T04:10:00.000Z")
    );

    assert.deepEqual(sweep, {
      generatedAt: "2026-07-28T04:10:00.000Z",
      checkedSources: 1,
      transitionedAlerts: 1,
      deliveredNotifications: 2
    });
    assert.deepEqual(
      fixture.notifications.map((notification) => notification.userId).sort(),
      ["user-one", "user-two"]
    );
  });

  it("fails closed for mismatched source identity or missing durable persistence", async () => {
    const fixture = alertPersistenceFixture();
    await assert.rejects(
      upsertDataConnectionSourceMirrorAlertSubscription(
        fixture.persistence,
        {},
        { sourceId: "source-other", enabled: true },
        sourceScope(),
        "user-one"
      ),
      /sourceId does not match/
    );
    await assert.rejects(
      reconcileDataConnectionSourceMirrorAlert(
        healthStore(mutableHealth("critical", ["failed_mirrors"])),
        undefined,
        {},
        sourceScope()
      ),
      /persistence is not attached/
    );
  });
});

function sourceScope() {
  return {
    organizationId: "org-one",
    spaceId: "space-one",
    projectId: "project-one",
    resourceId: "source-resource-one",
    resourceType: "data-connection-source",
    sourceId: "source-one"
  };
}

function mutableHealth(
  status: DataConnectionSourceMirrorHealthResponse["health"]["status"],
  reasons: string[]
) {
  return { current: healthResponse(status, reasons) };
}

function healthStore(
  health: { current: DataConnectionSourceMirrorHealthResponse }
): DataConnectionSourceMirrorStore {
  return {
    health: async () => health.current
  } as DataConnectionSourceMirrorStore;
}

function healthResponse(
  status: DataConnectionSourceMirrorHealthResponse["health"]["status"],
  reasons: string[]
): DataConnectionSourceMirrorHealthResponse {
  return {
    ok: true,
    kind: "data_connection_source_mirror_health",
    generatedAt: "2026-07-28T04:00:00.000Z",
    health: { status, staleAfterSeconds: 3600, reasons },
    summary: {
      totalMirrors: 1,
      healthyMirrors: status === "healthy" ? 1 : 0,
      runningMirrors: 0,
      laggingMirrors: 0,
      failedMirrors: status === "critical" ? 1 : 0,
      pausedMirrors: 0,
      staleMirrors: status === "attention" ? 1 : 0,
      checkpoints: {
        total: 1,
        ready: 1,
        running: 0,
        replayRequired: 0,
        blocked: 0,
        paused: 0,
        due: 0,
        retryDue: 0,
        retryWaiting: 0,
        circuitOpen: 0,
        activeLeases: 0,
        expiredLeases: 0,
        maxConsecutiveFailures: 0
      },
      schemaReviews: { pending: 0, changed: 0 }
    }
  };
}

function alertPersistenceFixture() {
  const alerts: DataConnectionSourceMirrorAlertRecord[] = [];
  const events: DataConnectionSourceMirrorAlertEventRecord[] = [];
  const subscriptions: DataConnectionSourceMirrorAlertSubscriptionRecord[] = [];
  const notifications: DataConnectionSourceMirrorAlertNotificationRecord[] = [];
  const audit: DataConnectionAuditPersistence = {
    listSourceMirrorAlerts: async (_namespace, filters = {}) =>
      alerts.filter((record) => matches(record, filters)),
    listSourceMirrorAlertEvents: async (_namespace, _limit, filters = {}) =>
      events.filter((record) => matches(record, filters)),
    listSourceMirrorAlertSubscriptions: async (_namespace, filters = {}) =>
      subscriptions.filter((record) => matches(record, filters)),
    listSourceMirrorAlertNotifications: async (_namespace, _limit, filters = {}) =>
      notifications.filter((record) => matches(record, filters))
  } as DataConnectionAuditPersistence;
  const persistence = {
    dataConnectionAudit: audit,
    writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
      for (const operation of operations) {
        if (operation.kind === "data-connection.source-mirror-alert.upsert") {
          replace(alerts, operation.alert, (record) => record.alertId);
          if (operation.event) replace(events, operation.event, (record) => record.eventId);
        } else if (operation.kind === "data-connection.source-mirror-alert-subscription.upsert") {
          replace(subscriptions, operation.subscription, (record) => record.subscriptionId);
        } else if (operation.kind === "data-connection.source-mirror-alert-notification.upsert") {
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
    sourceId: string;
    resourceId?: string;
    resourceType?: string;
    userId?: string;
  },
  filters: {
    projectId?: string;
    sourceId?: string;
    resourceId?: string;
    resourceType?: string;
    userId?: string;
  }
): boolean {
  return (!filters.projectId || record.projectId === filters.projectId)
    && (!filters.sourceId || record.sourceId === filters.sourceId)
    && (!filters.resourceId || record.resourceId === filters.resourceId)
    && (!filters.resourceType || record.resourceType === filters.resourceType)
    && (!filters.userId || record.userId === filters.userId);
}

function replace<T>(records: T[], record: T, id: (record: T) => string): void {
  const index = records.findIndex((candidate) => id(candidate) === id(record));
  if (index >= 0) records[index] = record;
  else records.push(record);
}
