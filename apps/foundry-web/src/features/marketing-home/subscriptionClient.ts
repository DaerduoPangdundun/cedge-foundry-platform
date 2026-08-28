import type {
  PlatformCurrentSubscription,
  PlatformCurrentSubscriptionResponse,
  PlatformSubscriptionCheckoutIntentResponse,
  PlatformSubscriptionCheckoutRequest,
  PlatformSubscriptionPlan,
  PlatformSubscriptionPlanId,
  PlatformSubscriptionPlanListResponse
} from "#shared";
import { apiGet, apiPost } from "../../shared/api";

export type MarketingSubscriptionCatalog = {
  plans: PlatformSubscriptionPlan[];
  generatedAt: string;
};

export async function loadMarketingSubscriptionCatalog(): Promise<MarketingSubscriptionCatalog> {
  const response = await apiGet<PlatformSubscriptionPlanListResponse>("/api/auth/subscription-plans");
  return {
    plans: response.plans,
    generatedAt: response.generatedAt
  };
}

export async function loadMarketingCurrentSubscription(): Promise<PlatformCurrentSubscription> {
  const response = await apiGet<PlatformCurrentSubscriptionResponse>("/api/auth/subscription");
  return response.subscription;
}

export async function createMarketingCheckoutIntent(
  planId: PlatformSubscriptionPlanId
): Promise<PlatformSubscriptionCheckoutIntentResponse> {
  const request: PlatformSubscriptionCheckoutRequest = {
    planId,
    idempotencyKey: globalThis.crypto?.randomUUID?.() ?? `checkout-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    successUrl: marketingReturnUrl("success"),
    cancelUrl: marketingReturnUrl("cancel")
  };
  return apiPost<PlatformSubscriptionCheckoutIntentResponse>("/api/auth/subscription/checkout", request);
}

function marketingReturnUrl(result: "success" | "cancel"): string {
  if (typeof window === "undefined") return `/pricing?checkout=${result}`;
  const url = new URL("/pricing", window.location.origin);
  url.searchParams.set("checkout", result);
  return url.toString();
}
