export type PlatformSubscriptionPlanId = "starter" | "team" | "enterprise";
export type PlatformSubscriptionInterval = "month" | "year" | "contract";
export type PlatformSubscriptionStatus =
  | "none"
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "contact_required";
export type PlatformSubscriptionActivationStatus = Exclude<PlatformSubscriptionStatus, "none">;
export type PlatformSubscriptionCheckoutStatus =
  | "ready"
  | "provider_not_configured"
  | "contact_required";
export type PlatformSubscriptionProvider = "manual" | "stripe" | "unconfigured";

export interface PlatformSubscriptionPrice {
  currency: "USD";
  amountCents?: number;
  interval: PlatformSubscriptionInterval;
  display: string;
}

export interface PlatformSubscriptionEntitlements {
  storageGb?: number;
  aiTokensMonthly?: number;
  embeddingAndMultimodal: boolean;
  teamWorkspace: boolean;
  ontologyAndContour: boolean;
  aipLogicAndAgentStudio: boolean;
  auditExport: boolean;
  privateDeployment: boolean;
  sso: boolean;
  scim: boolean;
  support: "community" | "business" | "sla";
}

export interface PlatformSubscriptionPlan {
  planId: PlatformSubscriptionPlanId;
  name: string;
  audience: string;
  description: string;
  price: PlatformSubscriptionPrice;
  entitlements: PlatformSubscriptionEntitlements;
  features: string[];
  unavailableFeatures: string[];
  checkoutEnabled: boolean;
}

export interface PlatformSubscriptionBillingProviderReadiness {
  provider: PlatformSubscriptionProvider;
  checkoutConfigured: boolean;
  publishableKeyConfigured: boolean;
  webhookConfigured: boolean;
  notes: string[];
}

export interface PlatformSubscriptionPlanListResponse {
  ok: true;
  kind: "platform_subscription_plans";
  generatedAt: string;
  plans: PlatformSubscriptionPlan[];
  billing: PlatformSubscriptionBillingProviderReadiness;
}

export interface PlatformCurrentSubscription {
  userId: string;
  status: PlatformSubscriptionStatus;
  planId?: PlatformSubscriptionPlanId;
  source: "none" | "checkout_provider" | "manual_override";
  currentPeriodEnd?: string;
  entitlements: PlatformSubscriptionEntitlements;
}

export interface PlatformCurrentSubscriptionResponse {
  ok: true;
  kind: "platform_current_subscription";
  generatedAt: string;
  subscription: PlatformCurrentSubscription;
  billing: PlatformSubscriptionBillingProviderReadiness;
}

export interface PlatformSubscriptionCheckoutRequest {
  planId: PlatformSubscriptionPlanId;
  interval?: PlatformSubscriptionInterval;
  idempotencyKey?: string;
  successUrl?: string;
  cancelUrl?: string;
}

export interface PlatformSubscriptionCheckoutIntentResponse {
  ok: true;
  kind: "platform_subscription_checkout_intent";
  generatedAt: string;
  status: PlatformSubscriptionCheckoutStatus;
  provider: PlatformSubscriptionProvider;
  planId: PlatformSubscriptionPlanId;
  referenceId: string;
  checkoutUrl?: string;
  nextAction: string;
  entitlements: PlatformSubscriptionEntitlements;
}

export interface PlatformSubscriptionManualActivationRequest {
  userId: string;
  planId: PlatformSubscriptionPlanId;
  status?: PlatformSubscriptionActivationStatus;
  currentPeriodEnd?: string;
  entitlements?: Partial<PlatformSubscriptionEntitlements>;
  checkoutReferenceId?: string;
}

export interface PlatformSubscriptionManualActivationResponse {
  ok: true;
  kind: "platform_subscription_manual_activation";
  generatedAt: string;
  subscription: PlatformCurrentSubscription;
}

export interface PlatformSubscriptionWebhookResponse {
  ok: true;
  kind: "platform_subscription_webhook";
  generatedAt: string;
  provider: PlatformSubscriptionProvider;
  eventId?: string;
  eventType?: string;
  processed: boolean;
  subscription?: PlatformCurrentSubscription;
}
