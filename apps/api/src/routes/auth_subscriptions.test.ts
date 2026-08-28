import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  PlatformAuthService,
  PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import {
  PLATFORM_PERMISSION_BILLING_MANAGE
} from "../platform/identity/platform_auth.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import type {
  PlatformPersistenceRecord,
  PlatformPersistenceRecordKey,
  PlatformPersistenceRecordQuery
} from "../core/persistence/platform_persistence_primitives.js";
import type {
  PersistedCheckoutIntentRecord,
  PersistedSubscriptionRecord
} from "../platform/subscriptions/platform_subscription_persistence.js";
import {
  createPlatformSubscriptionService,
  shouldApplyProviderSubscription,
  type PlatformSubscriptionService
} from "../platform/subscriptions/platform_subscription_service.js";
import { handleAuthRoutes } from "./auth.js";

type JsonObject = Record<string, unknown>;

describe("auth subscription routes", () => {
  it("exposes the public subscription plan catalog", async () => {
    await withAuthApi(authService(null), async ({ request }) => {
      const response = await request("/api/auth/subscription-plans");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "platform_subscription_plans");
      const plans = response.body.plans as JsonObject[];
      assert.deepEqual(plans.map((plan) => plan.planId), ["starter", "team", "enterprise"]);
      assert.equal((plans[0]?.entitlements as JsonObject).storageGb, 10);
      assert.equal((plans[1]?.entitlements as JsonObject).aiTokensMonthly, 500_000_000);
      assert.equal((plans[2]?.entitlements as JsonObject).sso, true);
    });
  });

  it("requires a verified session before returning current subscription state", async () => {
    await withAuthApi(authService(null), async ({ request }) => {
      const response = await request("/api/auth/subscription");
      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
    });

    await withAuthApi(authService(authUser("member")), async ({ request }) => {
      const response = await request("/api/auth/subscription");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "platform_current_subscription");
      const subscription = response.body.subscription as JsonObject;
      assert.equal(subscription.userId, "member");
      assert.equal(subscription.status, "none");
      assert.equal((subscription.entitlements as JsonObject).teamWorkspace, false);
    });
  });

  it("returns stable checkout intent contracts before a payment provider is configured", async () => {
    await withAuthApi(authService(authUser("member")), async ({ request }) => {
      const starter = await request("/api/auth/subscription/checkout", {
        method: "POST",
        body: JSON.stringify({ planId: "starter" })
      });
      assert.equal(starter.status, 200);
      assert.equal(starter.body.kind, "platform_subscription_checkout_intent");
      assert.equal(starter.body.status, "provider_not_configured");
      assert.equal(starter.body.provider, "unconfigured");
      assert.match(String(starter.body.referenceId), /^sub_member_starter_/);
      assert.equal((starter.body.entitlements as JsonObject).aiTokensMonthly, 100_000_000);

      const enterprise = await request("/api/auth/subscription/checkout", {
        method: "POST",
        body: JSON.stringify({ planId: "enterprise" })
      });
      assert.equal(enterprise.status, 200);
      assert.equal(enterprise.body.status, "contact_required");
      assert.equal((enterprise.body.entitlements as JsonObject).privateDeployment, true);
    });
  });

  it("creates a Stripe checkout session when Stripe billing is configured", async () => {
    const previous = {
      provider: process.env.PLATFORM_BILLING_PROVIDER,
      secret: process.env.STRIPE_SECRET_KEY,
      starter: process.env.STRIPE_PRICE_STARTER,
      team: process.env.STRIPE_PRICE_TEAM
    };
    process.env.PLATFORM_BILLING_PROVIDER = "stripe";
    process.env.STRIPE_SECRET_KEY = "sk_test_demo";
    process.env.STRIPE_PRICE_STARTER = "price_starter";
    process.env.STRIPE_PRICE_TEAM = "price_team";
    try {
      const persistence = persistenceStub();
      const subscriptions = createPlatformSubscriptionService({
        persistence,
        stripeCheckoutClient: {
          createSession: async (checkout) => {
            assert.equal(checkout.secretKey, "sk_test_demo");
            assert.equal(checkout.priceId, "price_starter");
            assert.equal(checkout.user.userId, "member");
            assert.equal(checkout.request.planId, "starter");
            assert.match(checkout.referenceId, /^sub_member_starter_/);
            return {
              id: "cs_test_member_starter",
              url: "https://checkout.stripe.test/session"
            };
          }
        }
      });
      await withAuthApi(authService(authUser("member")), async ({ request }) => {
        const response = await request("/api/auth/subscription/checkout", {
          method: "POST",
          body: JSON.stringify({ planId: "starter", idempotencyKey: "checkout-member-starter-0001" })
        });
        assert.equal(response.status, 200);
        assert.equal(response.body.provider, "stripe");
        assert.equal(response.body.status, "ready");
        assert.equal(response.body.checkoutUrl, "https://checkout.stripe.test/session");
        const records = [...persistence.checkoutIntentRecords.values()];
        assert.equal(records[0]?.providerSessionId, "cs_test_member_starter");
      }, { persistence, subscriptions });
    } finally {
      restoreEnv("PLATFORM_BILLING_PROVIDER", previous.provider);
      restoreEnv("STRIPE_SECRET_KEY", previous.secret);
      restoreEnv("STRIPE_PRICE_STARTER", previous.starter);
      restoreEnv("STRIPE_PRICE_TEAM", previous.team);
    }
  });

  it("requires an idempotency key before creating a Stripe checkout session", async () => {
    const previous = {
      provider: process.env.PLATFORM_BILLING_PROVIDER,
      secret: process.env.STRIPE_SECRET_KEY,
      starter: process.env.STRIPE_PRICE_STARTER,
      team: process.env.STRIPE_PRICE_TEAM
    };
    process.env.PLATFORM_BILLING_PROVIDER = "stripe";
    process.env.STRIPE_SECRET_KEY = "sk_test_demo";
    process.env.STRIPE_PRICE_STARTER = "price_starter";
    process.env.STRIPE_PRICE_TEAM = "price_team";
    let providerCalls = 0;
    try {
      const subscriptions = createPlatformSubscriptionService({
        persistence: persistenceStub(),
        stripeCheckoutClient: {
          createSession: async () => {
            providerCalls += 1;
            return { id: "unexpected", url: "https://checkout.stripe.test/unexpected" };
          }
        }
      });
      await withAuthApi(authService(authUser("member")), async ({ request }) => {
        const response = await request("/api/auth/subscription/checkout", {
          method: "POST",
          body: JSON.stringify({ planId: "starter" })
        });
        assert.equal(response.status, 400);
        assert.match(String(response.body.error), /idempotencyKey is required/);
        assert.equal(providerCalls, 0);
      }, { subscriptions });
    } finally {
      restoreEnv("PLATFORM_BILLING_PROVIDER", previous.provider);
      restoreEnv("STRIPE_SECRET_KEY", previous.secret);
      restoreEnv("STRIPE_PRICE_STARTER", previous.starter);
      restoreEnv("STRIPE_PRICE_TEAM", previous.team);
    }
  });

  it("reuses the provider session after local checkout intent persistence loses acknowledgement", async () => {
    const previous = {
      provider: process.env.PLATFORM_BILLING_PROVIDER,
      secret: process.env.STRIPE_SECRET_KEY,
      starter: process.env.STRIPE_PRICE_STARTER,
      team: process.env.STRIPE_PRICE_TEAM
    };
    process.env.PLATFORM_BILLING_PROVIDER = "stripe";
    process.env.STRIPE_SECRET_KEY = "sk_test_demo";
    process.env.STRIPE_PRICE_STARTER = "price_starter";
    process.env.STRIPE_PRICE_TEAM = "price_team";
    try {
      const persistence = persistenceStub();
      const originalUpsert = persistence.subscriptions!.upsertCheckoutIntent.bind(persistence.subscriptions);
      let failFirstPersistence = true;
      persistence.subscriptions!.upsertCheckoutIntent = async (namespace, record) => {
        if (failFirstPersistence) {
          failFirstPersistence = false;
          throw new Error("checkout intent persistence unavailable");
        }
        await originalUpsert(namespace, record);
      };
      const sessionsByKey = new Map<string, { id: string; url: string }>();
      let providerCalls = 0;
      const subscriptions = createPlatformSubscriptionService({
        persistence,
        stripeCheckoutClient: {
          createSession: async ({ request }) => {
            providerCalls += 1;
            const key = request.idempotencyKey!;
            const session = sessionsByKey.get(key) ?? {
              id: "cs_recovered_member_starter",
              url: "https://checkout.stripe.test/recovered"
            };
            sessionsByKey.set(key, session);
            return session;
          }
        }
      });
      const checkoutRequest = {
        planId: "starter" as const,
        idempotencyKey: "checkout-lost-acknowledgement-0001"
      };

      await assert.rejects(
        subscriptions.createCheckoutIntent(authUser("member"), checkoutRequest),
        /checkout intent persistence unavailable/
      );
      const recovered = await subscriptions.createCheckoutIntent(authUser("member"), checkoutRequest);

      assert.equal(providerCalls, 2);
      assert.equal(sessionsByKey.size, 1);
      assert.equal(recovered.checkoutUrl, "https://checkout.stripe.test/recovered");
      assert.equal([...persistence.checkoutIntentRecords.values()][0]?.providerSessionId, "cs_recovered_member_starter");
    } finally {
      restoreEnv("PLATFORM_BILLING_PROVIDER", previous.provider);
      restoreEnv("STRIPE_SECRET_KEY", previous.secret);
      restoreEnv("STRIPE_PRICE_STARTER", previous.starter);
      restoreEnv("STRIPE_PRICE_TEAM", previous.team);
    }
  });

  it("validates Stripe checkout return URL origins before creating a session", async () => {
    const previous = {
      provider: process.env.PLATFORM_BILLING_PROVIDER,
      secret: process.env.STRIPE_SECRET_KEY,
      starter: process.env.STRIPE_PRICE_STARTER,
      team: process.env.STRIPE_PRICE_TEAM,
      publicBaseUrl: process.env.PLATFORM_PUBLIC_BASE_URL,
      returnOrigins: process.env.PLATFORM_BILLING_RETURN_ORIGINS,
      fetch: globalThis.fetch
    };
    process.env.PLATFORM_BILLING_PROVIDER = "stripe";
    process.env.STRIPE_SECRET_KEY = "sk_test_demo";
    process.env.STRIPE_PRICE_STARTER = "price_starter";
    process.env.STRIPE_PRICE_TEAM = "price_team";
    process.env.PLATFORM_PUBLIC_BASE_URL = "http://127.0.0.1:5174";
    process.env.PLATFORM_BILLING_RETURN_ORIGINS = "http://127.0.0.1:5174";
    let fetchCalled = false;
    globalThis.fetch = async (input, init) => {
      if (String(input) !== "https://api.stripe.com/v1/checkout/sessions") {
        return previous.fetch(input, init);
      }
      fetchCalled = true;
      return new Response(JSON.stringify({
        id: "cs_test_member_starter",
        url: "https://checkout.stripe.test/session"
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    };
    try {
      await withAuthApi(authService(authUser("member")), async ({ request }) => {
        const allowed = await request("/api/auth/subscription/checkout", {
          method: "POST",
          body: JSON.stringify({
            planId: "starter",
            idempotencyKey: "checkout-return-url-allowed-0001",
            successUrl: "http://127.0.0.1:5174/pricing?checkout=success",
            cancelUrl: "/pricing?checkout=cancel"
          })
        });
        assert.equal(allowed.status, 200);
        assert.equal(allowed.body.status, "ready");
        assert.equal(fetchCalled, true);

        fetchCalled = false;
        const rejected = await request("/api/auth/subscription/checkout", {
          method: "POST",
          body: JSON.stringify({
            planId: "starter",
            idempotencyKey: "checkout-return-url-rejected-0001",
            successUrl: "https://evil.example/after-checkout",
            cancelUrl: "http://127.0.0.1:5174/pricing?checkout=cancel"
          })
        });
        assert.equal(rejected.status, 400);
        assert.match(String(rejected.body.error), /origin is not allowed/);
        assert.equal(fetchCalled, false);
      });
    } finally {
      restoreEnv("PLATFORM_BILLING_PROVIDER", previous.provider);
      restoreEnv("STRIPE_SECRET_KEY", previous.secret);
      restoreEnv("STRIPE_PRICE_STARTER", previous.starter);
      restoreEnv("STRIPE_PRICE_TEAM", previous.team);
      restoreEnv("PLATFORM_PUBLIC_BASE_URL", previous.publicBaseUrl);
      restoreEnv("PLATFORM_BILLING_RETURN_ORIGINS", previous.returnOrigins);
      globalThis.fetch = previous.fetch;
    }
  });

  it("blocks Stripe checkout when the public return origin is not configured", async () => {
    const previous = {
      provider: process.env.PLATFORM_BILLING_PROVIDER,
      secret: process.env.STRIPE_SECRET_KEY,
      starter: process.env.STRIPE_PRICE_STARTER,
      team: process.env.STRIPE_PRICE_TEAM,
      publicBaseUrl: process.env.PLATFORM_PUBLIC_BASE_URL,
      returnOrigins: process.env.PLATFORM_BILLING_RETURN_ORIGINS,
      fetch: globalThis.fetch
    };
    process.env.PLATFORM_BILLING_PROVIDER = "stripe";
    process.env.STRIPE_SECRET_KEY = "sk_test_demo";
    process.env.STRIPE_PRICE_STARTER = "price_starter";
    process.env.STRIPE_PRICE_TEAM = "price_team";
    delete process.env.PLATFORM_PUBLIC_BASE_URL;
    delete process.env.PLATFORM_BILLING_RETURN_ORIGINS;
    let fetchCalled = false;
    globalThis.fetch = async (input, init) => {
      if (String(input) !== "https://api.stripe.com/v1/checkout/sessions") {
        return previous.fetch(input, init);
      }
      fetchCalled = true;
      return new Response();
    };
    try {
      await withAuthApi(authService(authUser("member")), async ({ request }) => {
        const response = await request("/api/auth/subscription/checkout", {
          method: "POST",
          body: JSON.stringify({
            planId: "starter",
            idempotencyKey: "checkout-missing-public-origin-0001"
          })
        });

        assert.equal(response.status, 503);
        assert.match(String(response.body.error), /PLATFORM_PUBLIC_BASE_URL is required/);
        assert.equal(fetchCalled, false);
      });
    } finally {
      restoreEnv("PLATFORM_BILLING_PROVIDER", previous.provider);
      restoreEnv("STRIPE_SECRET_KEY", previous.secret);
      restoreEnv("STRIPE_PRICE_STARTER", previous.starter);
      restoreEnv("STRIPE_PRICE_TEAM", previous.team);
      restoreEnv("PLATFORM_PUBLIC_BASE_URL", previous.publicBaseUrl);
      restoreEnv("PLATFORM_BILLING_RETURN_ORIGINS", previous.returnOrigins);
      globalThis.fetch = previous.fetch;
    }
  });

  it("returns a checkout URL for the manual billing provider", async () => {
    const previous = {
      provider: process.env.PLATFORM_BILLING_PROVIDER,
      url: process.env.PLATFORM_BILLING_MANUAL_CHECKOUT_URL
    };
    process.env.PLATFORM_BILLING_PROVIDER = "manual";
    process.env.PLATFORM_BILLING_MANUAL_CHECKOUT_URL = "/billing/manual";
    try {
      await withAuthApi(authService(authUser("member")), async ({ request }) => {
        const response = await request("/api/auth/subscription/checkout", {
          method: "POST",
          body: JSON.stringify({ planId: "starter" })
        });
        assert.equal(response.status, 200);
        assert.equal(response.body.provider, "manual");
        assert.equal(response.body.status, "ready");
        assert.match(String(response.body.checkoutUrl), /^\/billing\/manual\?referenceId=sub_member_starter_/);
      });
    } finally {
      restoreEnv("PLATFORM_BILLING_PROVIDER", previous.provider);
      restoreEnv("PLATFORM_BILLING_MANUAL_CHECKOUT_URL", previous.url);
    }
  });

  it("persists checkout intents and reads activated subscriptions from persistence", async () => {
    const persistence = persistenceStub();
    await withAuthApi(authService(authUser("member")), async ({ request }) => {
      const checkout = await request("/api/auth/subscription/checkout", {
        method: "POST",
        body: JSON.stringify({ planId: "team" })
      });
      assert.equal(checkout.status, 200);
      assert.equal(checkout.body.status, "provider_not_configured");

      const records = [...persistence.checkoutIntentRecords.values()];
      assert.equal(records.length, 1);
      assert.equal(records[0]?.userId, "member");
      assert.equal(records[0]?.planId, "team");
    }, { persistence });

    await withAuthApi(
      authService(authUser("admin", [PLATFORM_PERMISSION_BILLING_MANAGE])),
      async ({ request }) => {
        const activation = await request("/api/auth/subscription/manual-activation", {
          method: "POST",
          body: JSON.stringify({ userId: "member", planId: "team" })
        });
        assert.equal(activation.status, 200);
        assert.equal(activation.body.kind, "platform_subscription_manual_activation");
        const subscription = activation.body.subscription as JsonObject;
        assert.equal(subscription.status, "active");
        assert.equal(subscription.planId, "team");
        assert.equal((subscription.entitlements as JsonObject).aiTokensMonthly, 500_000_000);
      },
      { persistence }
    );

    await withAuthApi(authService(authUser("member")), async ({ request }) => {
      const response = await request("/api/auth/subscription");
      assert.equal(response.status, 200);
      const subscription = response.body.subscription as JsonObject;
      assert.equal(subscription.status, "active");
      assert.equal(subscription.planId, "team");
      assert.equal(subscription.source, "manual_override");
      assert.equal((subscription.entitlements as JsonObject).teamWorkspace, true);
    }, { persistence });
  });

  it("derives a stable checkout reference from a caller idempotency key", async () => {
    const previous = process.env.PLATFORM_BILLING_PROVIDER;
    process.env.PLATFORM_BILLING_PROVIDER = "manual";
    try {
      const persistence = persistenceStub();
      await withAuthApi(authService(authUser("member")), async ({ request }) => {
        const body = JSON.stringify({ planId: "team", idempotencyKey: "checkout-attempt-stable-0001" });
        const first = await request("/api/auth/subscription/checkout", { method: "POST", body });
        const second = await request("/api/auth/subscription/checkout", { method: "POST", body });
        assert.equal(first.status, 200);
        assert.equal(second.status, 200);
        assert.equal(first.body.referenceId, second.body.referenceId);
        assert.equal(persistence.checkoutIntentRecords.size, 1);
      }, { persistence });
    } finally {
      restoreEnv("PLATFORM_BILLING_PROVIDER", previous);
    }
  });

  it("activates a subscription from a verified Stripe checkout webhook", async () => {
    const previous = {
      secret: process.env.STRIPE_WEBHOOK_SECRET
    };
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    const persistence = persistenceStub();
    const payload = JSON.stringify({
      id: "evt_checkout_completed",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_member_team",
          client_reference_id: "sub_member_team_123",
          metadata: {
            referenceId: "sub_member_team_123",
            userId: "member",
            planId: "team"
          }
        }
      }
    });
    try {
      await withAuthApi(authService(null), async ({ request }) => {
        const response = await request("/api/auth/subscription/stripe-webhook", {
          method: "POST",
          headers: {
            "Stripe-Signature": stripeSignature(payload, "whsec_test")
          },
          body: payload
        });
        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "platform_subscription_webhook");
        assert.equal(response.body.provider, "stripe");
        assert.equal(response.body.processed, true);
        const subscription = response.body.subscription as JsonObject;
        assert.equal(subscription.status, "active");
        assert.equal(subscription.planId, "team");
        assert.equal(subscription.source, "checkout_provider");
      }, { persistence });

      await withAuthApi(authService(authUser("member")), async ({ request }) => {
        const response = await request("/api/auth/subscription");
        assert.equal(response.status, 200);
        const subscription = response.body.subscription as JsonObject;
        assert.equal(subscription.status, "active");
        assert.equal(subscription.planId, "team");
        assert.equal((subscription.entitlements as JsonObject).aiTokensMonthly, 500_000_000);
      }, { persistence });
    } finally {
      restoreEnv("STRIPE_WEBHOOK_SECRET", previous.secret);
    }
  });

  it("rejects Stripe webhooks with an invalid signature", async () => {
    const previous = process.env.STRIPE_WEBHOOK_SECRET;
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    try {
      await withAuthApi(authService(null), async ({ request }) => {
        const response = await request("/api/auth/subscription/stripe-webhook", {
          method: "POST",
          headers: {
            "Stripe-Signature": "t=123,v1=bad"
          },
          body: JSON.stringify({ id: "evt_bad", type: "checkout.session.completed" })
        });
        assert.equal(response.status, 400);
        assert.match(String(response.body.error), /Stripe-Signature/);
      }, { persistence: persistenceStub() });
    } finally {
      restoreEnv("STRIPE_WEBHOOK_SECRET", previous);
    }
  });

  it("updates subscription state from Stripe subscription lifecycle webhooks", async () => {
    const previous = process.env.STRIPE_WEBHOOK_SECRET;
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    const persistence = persistenceStub();
    const deletedPayload = JSON.stringify({
      id: "evt_subscription_deleted",
      type: "customer.subscription.deleted",
      data: {
        object: {
          id: "sub_test_member_team",
          status: "canceled",
          current_period_end: 1781568000,
          metadata: {
            referenceId: "sub_member_team_123",
            userId: "member",
            planId: "team"
          }
        }
      }
    });
    try {
      await withAuthApi(authService(null), async ({ request }) => {
        const response = await request("/api/auth/subscription/stripe-webhook", {
          method: "POST",
          headers: {
            "Stripe-Signature": stripeSignature(deletedPayload, "whsec_test")
          },
          body: deletedPayload
        });
        assert.equal(response.status, 200);
        assert.equal(response.body.processed, true);
        const subscription = response.body.subscription as JsonObject;
        assert.equal(subscription.status, "canceled");
        assert.equal(subscription.planId, "team");
      }, { persistence });

      await withAuthApi(authService(authUser("member")), async ({ request }) => {
        const response = await request("/api/auth/subscription");
        assert.equal(response.status, 200);
        const subscription = response.body.subscription as JsonObject;
        assert.equal(subscription.status, "canceled");
        assert.equal((subscription.entitlements as JsonObject).teamWorkspace, false);
      }, { persistence });
    } finally {
      restoreEnv("STRIPE_WEBHOOK_SECRET", previous);
    }
  });

  it("does not reactivate a canceled subscription from an older Stripe event", async () => {
    const previous = process.env.STRIPE_WEBHOOK_SECRET;
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    const persistence = persistenceStub();
    const eventPayload = (id: string, type: string, created: number, status: string) => JSON.stringify({
      id,
      type,
      created,
      data: {
        object: {
          id: "sub_test_member_team",
          status,
          metadata: {
            referenceId: "sub_member_team_123",
            userId: "member",
            planId: "team"
          }
        }
      }
    });
    const canceled = eventPayload("evt_newer_deleted", "customer.subscription.deleted", 1_800_000_100, "canceled");
    const staleUpdate = eventPayload("evt_older_updated", "customer.subscription.updated", 1_800_000_000, "active");
    try {
      await withAuthApi(authService(null), async ({ request }) => {
        for (const payload of [canceled, staleUpdate]) {
          const response = await request("/api/auth/subscription/stripe-webhook", {
            method: "POST",
            headers: { "Stripe-Signature": stripeSignature(payload, "whsec_test") },
            body: payload
          });
          assert.equal(response.status, 200);
        }
      }, { persistence });

      const persisted = persistence.subscriptionRecords.get("foundry-platform:member");
      assert.equal(persisted?.status, "canceled");
      assert.equal(persisted?.providerEventId, "evt_newer_deleted");
    } finally {
      restoreEnv("STRIPE_WEBHOOK_SECRET", previous);
    }
  });

  it("requires billing.manage before manual subscription activation", async () => {
    await withAuthApi(
      authService(authUser("member")),
      async ({ request }) => {
        const response = await request("/api/auth/subscription/manual-activation", {
          method: "POST",
          body: JSON.stringify({ userId: "member", planId: "starter" })
        });
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "billing.manage permission is required");
      },
      { persistence: persistenceStub() }
    );
  });
});

interface AuthApiOptions {
  persistence?: PlatformPersistenceService;
  subscriptions?: PlatformSubscriptionService;
}

async function withAuthApi(
  auth: PlatformAuthService,
  run: (context: {
    request: (path: string, init?: RequestInit) => Promise<{ status: number; body: JsonObject }>;
  }) => Promise<void>,
  options: AuthApiOptions = {}
): Promise<void> {
  const server = createServer((request, response) => {
    void handleAuthRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"), {
      auth,
      persistence: options.persistence,
      subscriptions: options.subscriptions
    })
      .then((handled) => {
        if (handled) return;
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      })
      .catch((error: unknown) => {
        response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: error instanceof Error ? error.message : "unknown error" }));
      });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, init = {}) => {
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          headers: {
            "Content-Type": "application/json",
            "X-Requested-With": "XMLHttpRequest",
            ...(init.headers ?? {})
          },
          ...init
        });
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      }
    });
  } finally {
    await close(server);
  }
}

function authService(user: PlatformAuthUser | null): PlatformAuthService {
  return {
    currentSession: async () => user
      ? {
          ok: true,
          authenticated: true,
          user,
          session: {
            organizationId: "platform",
            spaceId: "platform-default",
            assurance: "multi_factor"
          },
          principal: {
            id: user.userId,
            displayName: user.displayName,
            roles: user.roles,
            groups: user.groups,
            permissions: user.permissions,
            source: "verified_session"
          },
          auth: { ok: true }
        }
      : {
          ok: true,
          authenticated: false,
          auth: { ok: true }
        }
  } as unknown as PlatformAuthService;
}

function authUser(userId: string, permissions: string[] = []): PlatformAuthUser {
  return {
    userId,
    username: userId,
    displayName: userId,
    organizationId: "platform",
    defaultSpaceId: "platform-default",
    status: "active",
    roles: [],
    groups: [],
    permissions,
    createdAt: "2026-06-17T00:00:00.000Z",
    updatedAt: "2026-06-17T00:00:00.000Z"
  };
}

type SubscriptionPersistenceStub = PlatformPersistenceService & {
  subscriptionRecords: Map<string, PersistedSubscriptionRecord>;
  checkoutIntentRecords: Map<string, PersistedCheckoutIntentRecord>;
};

function persistenceStub(): SubscriptionPersistenceStub {
  const records = new Map<string, PlatformPersistenceRecord<unknown>>();
  const subscriptionRecords = new Map<string, PersistedSubscriptionRecord>();
  const checkoutIntentRecords = new Map<string, PersistedCheckoutIntentRecord>();
  return {
    subscriptionRecords,
    checkoutIntentRecords,
    subscriptions: {
      getSubscription: async (namespace: string, userId: string) =>
        subscriptionRecords.get(`${namespace}:${userId}`) ?? null,
      upsertSubscription: async (namespace: string, record: PersistedSubscriptionRecord) => {
        subscriptionRecords.set(`${namespace}:${record.userId}`, record);
      },
      upsertProviderSubscriptionIfNewer: async (namespace: string, record: PersistedSubscriptionRecord) => {
        const key = `${namespace}:${record.userId}`;
        if (!shouldApplyProviderSubscription(subscriptionRecords.get(key) ?? null, record)) return false;
        subscriptionRecords.set(key, record);
        return true;
      },
      upsertCheckoutIntent: async (namespace: string, record: PersistedCheckoutIntentRecord) => {
        checkoutIntentRecords.set(`${namespace}:${record.referenceId}`, record);
      }
    },
    getRecord: async <T>(key: PlatformPersistenceRecordKey) =>
      (records.get(recordKey(key)) as PlatformPersistenceRecord<T> | undefined) ?? null,
    listRecords: async <T>(query: PlatformPersistenceRecordQuery) =>
      [...records.values()]
        .filter((record) =>
          record.namespace === query.namespace
          && record.area === query.area
          && record.recordType === query.recordType
        )
        .slice(query.offset ?? 0, (query.offset ?? 0) + (query.limit ?? records.size))
        .map((record) => record as PlatformPersistenceRecord<T>),
    upsertRecord: async <T>(record: PlatformPersistenceRecord<T>) => {
      records.set(recordKey(record), record as PlatformPersistenceRecord<unknown>);
    },
    status: () => ({ enabled: true, backend: "memory", state: "ready" }),
    ready: async () => undefined,
    ping: async () => ({ ok: true, kind: "platform_persistence_health", generatedAt: new Date().toISOString(), status: { enabled: true, backend: "memory", state: "ready" } } as never),
    summary: async () => ({ ok: true, kind: "platform_persistence_summary", generatedAt: new Date().toISOString(), areas: [] } as never),
    getValue: async () => null,
    setValue: async () => undefined,
    appendEvent: async () => undefined,
    writeBatch: async () => undefined
  } as unknown as SubscriptionPersistenceStub;
}

function recordKey(key: PlatformPersistenceRecordKey): string {
  return [
    key.namespace,
    key.area,
    key.organizationId ?? "",
    key.spaceId ?? "",
    key.recordType,
    key.recordId
  ].join("\u001f");
}

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
    return;
  }
  process.env[name] = value;
}

function stripeSignature(payload: string, secret: string, timestamp = Math.floor(Date.now() / 1000)): string {
  const signature = createHmac("sha256", secret).update(`${timestamp}.${payload}`, "utf8").digest("hex");
  return `t=${timestamp},v1=${signature}`;
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
