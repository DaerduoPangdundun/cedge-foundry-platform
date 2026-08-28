import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { HttpRouteError } from "../../http/route_helpers.js";
import {
  STRIPE_CHECKOUT_MAX_RESPONSE_BYTES,
  defaultStripeCheckoutClient
} from "./platform_subscription_service.js";

const REQUEST = {
  secretKey: "stripe-secret",
  priceId: "price-team",
  referenceId: "checkout-one",
  user: {
    userId: "user-one",
    username: "user-one",
    displayName: "User One",
    status: "active" as const,
    roles: [],
    groups: [],
    permissions: [],
    organizationId: "org-one",
    spaceId: "space-one",
    createdAt: "2026-07-22T00:00:00.000Z",
    updatedAt: "2026-07-22T00:00:00.000Z"
  },
  request: {
    planId: "team" as const,
    successUrl: "https://foundry.example.test/subscription/success",
    cancelUrl: "https://foundry.example.test/subscription/cancel"
  }
};

const originalPublicBaseUrl = process.env.PLATFORM_PUBLIC_BASE_URL;
const originalBillingReturnOrigins = process.env.PLATFORM_BILLING_RETURN_ORIGINS;

before(() => {
  process.env.PLATFORM_PUBLIC_BASE_URL = "https://foundry.example.test";
  process.env.PLATFORM_BILLING_RETURN_ORIGINS = "https://foundry.example.test";
});

after(() => {
  if (originalPublicBaseUrl === undefined) delete process.env.PLATFORM_PUBLIC_BASE_URL;
  else process.env.PLATFORM_PUBLIC_BASE_URL = originalPublicBaseUrl;
  if (originalBillingReturnOrigins === undefined) delete process.env.PLATFORM_BILLING_RETURN_ORIGINS;
  else process.env.PLATFORM_BILLING_RETURN_ORIGINS = originalBillingReturnOrigins;
});

describe("Stripe checkout transport", () => {
  it("sets a request deadline and accepts a bounded response", async () => {
    const originalFetch = globalThis.fetch;
    let observedSignal: AbortSignal | null | undefined;
    let observedIdempotencyKey: string | null = null;
    let observedRedirect: RequestRedirect | undefined;
    globalThis.fetch = async (_input, init) => {
      observedSignal = init?.signal;
      observedIdempotencyKey = new Headers(init?.headers).get("idempotency-key");
      observedRedirect = init?.redirect;
      return new Response(JSON.stringify({ id: "cs-one", url: "https://checkout.stripe.test/one" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };
    try {
      const session = await defaultStripeCheckoutClient.createSession(REQUEST);
      assert.equal(session.id, "cs-one");
      assert.equal(observedSignal instanceof AbortSignal, true);
      assert.equal(observedIdempotencyKey, null);
      assert.equal(observedRedirect, "error");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("forwards a stable checkout idempotency key to Stripe", async () => {
    const originalFetch = globalThis.fetch;
    let observedIdempotencyKey: string | null = null;
    globalThis.fetch = async (_input, init) => {
      observedIdempotencyKey = new Headers(init?.headers).get("idempotency-key");
      return Response.json({ id: "cs-idempotent", url: "https://checkout.stripe.test/idempotent" });
    };
    try {
      await defaultStripeCheckoutClient.createSession({
        ...REQUEST,
        request: { ...REQUEST.request, idempotencyKey: "checkout-attempt-0001" }
      });
      assert.equal(observedIdempotencyKey, "foundry-subscription:user-one:checkout-attempt-0001");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects oversized provider responses before buffering them", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response("{}", {
      status: 502,
      headers: { "content-length": String(STRIPE_CHECKOUT_MAX_RESPONSE_BYTES + 1) }
    });
    try {
      await assert.rejects(
        defaultStripeCheckoutClient.createSession(REQUEST),
        (error: unknown) => error instanceof HttpRouteError
          && error.status === 502
          && /exceeded the allowed size/.test(error.message)
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
