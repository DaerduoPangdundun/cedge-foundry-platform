import assert from "node:assert/strict";
import test from "node:test";
import type {
  PersistedCheckoutIntentRecord,
  PersistedSubscriptionRecord
} from "../../../../platform/subscriptions/platform_subscription_persistence.js";
import { PostgresPlatformSubscriptionPersistence } from "../domains/platform_persistence_postgres_subscriptions.js";

test("PostgresPlatformSubscriptionPersistence stores subscriptions in dedicated tables", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const subscription = subscriptionRecord();
  const checkoutIntent = checkoutIntentRecord();
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("from platform_subscriptions")) {
        return { rows: [{ payload: subscription }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformSubscriptionPersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  const loaded = await persistence.getSubscription("foundry-platform", "user-one");
  await persistence.upsertSubscription("foundry-platform", subscription);
  const providerApplied = await persistence.upsertProviderSubscriptionIfNewer("foundry-platform", {
    ...subscription,
    source: "checkout_provider",
    providerEventCreatedAt: "2026-06-20T02:00:00.000Z",
    providerEventId: "evt-one"
  });
  await persistence.upsertCheckoutIntent("foundry-platform", checkoutIntent);

  const read = queries.find((query) => query.sql.includes("from platform_subscriptions"));
  const subscriptionUpserts = queries.filter((query) => query.sql.includes("insert into platform_subscriptions"));
  const subscriptionUpsert = subscriptionUpserts[0];
  const providerUpsert = subscriptionUpserts[1];
  const checkoutUpsert = queries.find((query) => query.sql.includes("insert into platform_subscription_checkout_intents"));
  assert.deepEqual(loaded, subscription);
  assert.ok(read);
  assert.deepEqual(read.params, ["platform", "platform-default", "foundry-platform", "user-one"]);
  assert.ok(subscriptionUpsert);
  assert.match(subscriptionUpsert.sql, /on conflict \(organization_id, space_id, namespace, user_id\)/);
  assert.deepEqual(subscriptionUpsert.params, [
    "platform",
    "platform-default",
    "foundry-platform",
    "user-one",
    "active",
    "team",
    "manual_override",
    "2026-07-20T00:00:00.000Z",
    "checkout-one",
    "2026-06-20T00:00:00.000Z",
    "2026-06-20T01:00:00.000Z",
    "admin",
    JSON.stringify(subscription)
  ]);
  assert.equal(providerApplied, false);
  assert.ok(providerUpsert);
  assert.match(providerUpsert.sql, /platform_subscriptions\.source <> 'manual_override'/);
  assert.match(providerUpsert.sql, /providerEventCreatedAt/);
  assert.ok(checkoutUpsert);
  assert.match(checkoutUpsert.sql, /on conflict \(organization_id, space_id, namespace, reference_id\)/);
  assert.deepEqual(checkoutUpsert.params, [
    "platform",
    "platform-default",
    "foundry-platform",
    "checkout-one",
    "user-one",
    "team",
    "ready",
    "stripe",
    "cs_test_one",
    "2026-06-20T00:05:00.000Z",
    "2026-06-20T00:06:00.000Z",
    JSON.stringify(checkoutIntent)
  ]);
  assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
});

function subscriptionRecord(): PersistedSubscriptionRecord {
  return {
    version: 1,
    userId: "user-one",
    status: "active",
    planId: "team",
    source: "manual_override",
    currentPeriodEnd: "2026-07-20T00:00:00.000Z",
    entitlements: {
      storageGb: 100,
      aiTokensMonthly: 500_000_000,
      embeddingAndMultimodal: true,
      teamWorkspace: true,
      ontologyAndContour: true,
      aipLogicAndAgentStudio: true,
      auditExport: true,
      privateDeployment: false,
      sso: false,
      scim: false,
      support: "business"
    },
    checkoutReferenceId: "checkout-one",
    createdAt: "2026-06-20T00:00:00.000Z",
    updatedAt: "2026-06-20T01:00:00.000Z",
    updatedBy: "admin"
  };
}

function checkoutIntentRecord(): PersistedCheckoutIntentRecord {
  return {
    version: 1,
    referenceId: "checkout-one",
    userId: "user-one",
    planId: "team",
    status: "ready",
    provider: "stripe",
    checkoutUrl: "https://checkout.stripe.test/session",
    nextAction: "Redirect the user to checkoutUrl.",
    entitlements: subscriptionRecord().entitlements,
    request: {
      planId: "team",
      interval: "month"
    },
    providerSessionId: "cs_test_one",
    createdAt: "2026-06-20T00:05:00.000Z",
    updatedAt: "2026-06-20T00:06:00.000Z"
  };
}
