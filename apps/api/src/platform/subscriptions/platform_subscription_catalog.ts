import type {
  PlatformCurrentSubscription,
  PlatformSubscriptionBillingProviderReadiness,
  PlatformSubscriptionCheckoutIntentResponse,
  PlatformSubscriptionCheckoutRequest,
  PlatformSubscriptionEntitlements,
  PlatformSubscriptionPlan,
  PlatformSubscriptionPlanId,
  PlatformSubscriptionPlanListResponse,
  PlatformSubscriptionProvider
} from "#shared";
import type { PlatformAuthUser } from "../identity/platform_auth.js";
import { HttpRouteError } from "../../http/route_helpers.js";

export const FREE_ENTITLEMENTS: PlatformSubscriptionEntitlements = {
  embeddingAndMultimodal: false,
  teamWorkspace: false,
  ontologyAndContour: false,
  aipLogicAndAgentStudio: false,
  auditExport: false,
  privateDeployment: false,
  sso: false,
  scim: false,
  support: "community"
};

const SUBSCRIPTION_PLANS: PlatformSubscriptionPlan[] = [
  {
    planId: "starter",
    name: "Starter",
    audience: "Individual users",
    description: "Personal workspace with AI runs, embedding, multimodal models, and light storage.",
    price: {
      currency: "USD",
      amountCents: 1500,
      interval: "month",
      display: "$15 / month"
    },
    entitlements: {
      storageGb: 10,
      aiTokensMonthly: 100_000_000,
      embeddingAndMultimodal: true,
      teamWorkspace: false,
      ontologyAndContour: false,
      aipLogicAndAgentStudio: false,
      auditExport: false,
      privateDeployment: false,
      sso: false,
      scim: false,
      support: "community"
    },
    features: [
      "Unified account login",
      "Personal workspace",
      "10 GB storage",
      "100M AI tokens per month",
      "Embedding and multimodal models"
    ],
    unavailableFeatures: [
      "Team members and shared projects",
      "Ontology and Contour",
      "AIP Logic and Agent Studio",
      "Audit export",
      "Private deployment"
    ],
    checkoutEnabled: true
  },
  {
    planId: "team",
    name: "Team",
    audience: "Department teams",
    description: "Shared team workspace with governed modules, standard connectors, quota, and audit controls.",
    price: {
      currency: "USD",
      amountCents: 4000,
      interval: "month",
      display: "$40 / month"
    },
    entitlements: {
      storageGb: 25,
      aiTokensMonthly: 500_000_000,
      embeddingAndMultimodal: true,
      teamWorkspace: true,
      ontologyAndContour: true,
      aipLogicAndAgentStudio: true,
      auditExport: false,
      privateDeployment: false,
      sso: false,
      scim: false,
      support: "business"
    },
    features: [
      "Team members and shared projects",
      "25 GB shared storage",
      "500M AI tokens per month",
      "Ontology and Contour",
      "AIP Logic and Agent Studio",
      "Session and activity audit"
    ],
    unavailableFeatures: [
      "SAML/OIDC SSO",
      "SCIM provisioning",
      "Audit export and SIEM handoff",
      "Private deployment"
    ],
    checkoutEnabled: true
  },
  {
    planId: "enterprise",
    name: "Enterprise",
    audience: "Governed enterprise deployment",
    description: "Enterprise identity, deployment, governance, commercial usage evidence, and SLA support.",
    price: {
      currency: "USD",
      interval: "contract",
      display: "Annual contract"
    },
    entitlements: {
      embeddingAndMultimodal: true,
      teamWorkspace: true,
      ontologyAndContour: true,
      aipLogicAndAgentStudio: true,
      auditExport: true,
      privateDeployment: true,
      sso: true,
      scim: true,
      support: "sla"
    },
    features: [
      "SAML/OIDC SSO and SCIM",
      "Private or dedicated deployment",
      "Contracted storage and token pools",
      "Advanced private connectors",
      "Audit export, SIEM handoff, and usage evidence",
      "SLA and dedicated support"
    ],
    unavailableFeatures: [],
    checkoutEnabled: false
  }
];

export function platformSubscriptionPlansResponse(now = new Date()): PlatformSubscriptionPlanListResponse {
  return {
    ok: true,
    kind: "platform_subscription_plans",
    generatedAt: now.toISOString(),
    plans: SUBSCRIPTION_PLANS,
    billing: billingProviderReadiness()
  };
}

export function platformCurrentSubscriptionForUser(
  user: PlatformAuthUser,
  now = new Date()
): PlatformCurrentSubscription {
  return {
    userId: user.userId,
    status: "none",
    source: "none",
    entitlements: FREE_ENTITLEMENTS
  };
}

export function createPlatformSubscriptionCheckoutIntent(
  user: PlatformAuthUser,
  request: PlatformSubscriptionCheckoutRequest,
  now = new Date()
): PlatformSubscriptionCheckoutIntentResponse {
  const plan = platformSubscriptionPlan(request.planId);
  if (!plan) {
    throw new HttpRouteError("subscription plan not found", 404);
  }
  const idempotencyKey = checkoutIdempotencyKey(request.idempotencyKey);
  const referenceId = idempotencyKey
    ? `sub_${user.userId}_${plan.planId}_${createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 24)}`
    : `sub_${user.userId}_${plan.planId}_${now.getTime()}`;
  const billing = billingProviderReadiness();
  if (!plan.checkoutEnabled) {
    return {
      ok: true,
      kind: "platform_subscription_checkout_intent",
      generatedAt: now.toISOString(),
      status: "contact_required",
      provider: billing.provider,
      planId: plan.planId,
      referenceId,
      nextAction: "Contact sales to prepare an enterprise subscription agreement.",
      entitlements: plan.entitlements
    };
  }
  if (!billing.checkoutConfigured) {
    return {
      ok: true,
      kind: "platform_subscription_checkout_intent",
      generatedAt: now.toISOString(),
      status: "provider_not_configured",
      provider: billing.provider,
      planId: plan.planId,
      referenceId,
      nextAction: "Configure PLATFORM_BILLING_PROVIDER and provider checkout credentials before redirecting to payment.",
      entitlements: plan.entitlements
    };
  }
  return {
    ok: true,
    kind: "platform_subscription_checkout_intent",
    generatedAt: now.toISOString(),
    status: "ready",
    provider: billing.provider,
    planId: plan.planId,
    referenceId,
    checkoutUrl: configuredCheckoutUrl(referenceId, request),
    nextAction: "Redirect the user to checkoutUrl.",
    entitlements: plan.entitlements
  };
}

function checkoutIdempotencyKey(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const normalized = value.trim();
  if (!/^[A-Za-z0-9_.:-]{8,128}$/.test(normalized)) {
    throw new HttpRouteError("checkout idempotencyKey must be 8-128 safe characters", 400);
  }
  return normalized;
}

export function platformSubscriptionPlan(planId: PlatformSubscriptionPlanId): PlatformSubscriptionPlan | undefined {
  return SUBSCRIPTION_PLANS.find((plan) => plan.planId === planId);
}

export function billingProviderReadiness(): PlatformSubscriptionBillingProviderReadiness {
  const provider = billingProvider();
  const checkoutConfigured = provider === "manual"
    ? true
    : provider === "stripe"
      ? Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_STARTER && process.env.STRIPE_PRICE_TEAM)
      : false;
  const notes = checkoutConfigured
    ? []
    : provider === "stripe"
      ? ["Stripe checkout requires STRIPE_SECRET_KEY, STRIPE_PRICE_STARTER, and STRIPE_PRICE_TEAM. Configure STRIPE_WEBHOOK_SECRET before relying on automatic activation."]
      : ["Payment checkout provider is not fully configured. API contracts are available, but live checkout redirects are disabled."];
  return {
    provider,
    checkoutConfigured,
    publishableKeyConfigured: Boolean(process.env.STRIPE_PUBLISHABLE_KEY),
    webhookConfigured: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
    notes
  };
}

function billingProvider(): PlatformSubscriptionProvider {
  const value = (process.env.PLATFORM_BILLING_PROVIDER ?? "").trim().toLowerCase();
  if (value === "manual" || value === "stripe") return value;
  return "unconfigured";
}

function configuredCheckoutUrl(referenceId: string, request: PlatformSubscriptionCheckoutRequest): string | undefined {
  if ((process.env.PLATFORM_BILLING_PROVIDER ?? "").trim().toLowerCase() === "manual") {
    const base = process.env.PLATFORM_BILLING_MANUAL_CHECKOUT_URL ?? "/pricing";
    const url = new URL(base, "http://platform.local");
    url.searchParams.set("referenceId", referenceId);
    url.searchParams.set("planId", request.planId);
    return base.startsWith("http") ? url.toString() : `${url.pathname}${url.search}`;
  }
  return undefined;
}
import { createHash } from "node:crypto";
