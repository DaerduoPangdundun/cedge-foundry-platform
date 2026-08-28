import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  PlatformCurrentSubscription,
  PlatformSubscriptionCheckoutIntentResponse,
  PlatformSubscriptionCheckoutRequest,
  PlatformSubscriptionManualActivationRequest,
  PlatformSubscriptionManualActivationResponse,
  PlatformSubscriptionPlanListResponse,
  PlatformSubscriptionStatus,
  PlatformSubscriptionWebhookResponse
} from "#shared";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformAuthUser } from "../identity/platform_auth.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import {
  FREE_ENTITLEMENTS,
  createPlatformSubscriptionCheckoutIntent,
  platformCurrentSubscriptionForUser,
  platformSubscriptionPlan,
  platformSubscriptionPlansResponse
} from "./platform_subscription_catalog.js";
import type {
  PersistedSubscriptionRecord,
  PlatformSubscriptionPersistence
} from "./platform_subscription_persistence.js";

export interface PlatformSubscriptionService {
  plans(now?: Date): PlatformSubscriptionPlanListResponse;
  current(user: PlatformAuthUser, now?: Date): Promise<PlatformCurrentSubscription>;
  createCheckoutIntent(
    user: PlatformAuthUser,
    request: PlatformSubscriptionCheckoutRequest,
    now?: Date
  ): Promise<PlatformSubscriptionCheckoutIntentResponse>;
  activateManualSubscription(
    actor: PlatformAuthUser,
    request: PlatformSubscriptionManualActivationRequest,
    now?: Date
  ): Promise<PlatformSubscriptionManualActivationResponse>;
  handleStripeWebhook(
    rawBody: string,
    stripeSignature: string | undefined,
    now?: Date
  ): Promise<PlatformSubscriptionWebhookResponse>;
}

export interface PlatformSubscriptionServiceOptions {
  persistence?: PlatformPersistenceService;
  namespace?: string;
  stripeCheckoutClient?: PlatformStripeCheckoutClient;
}

export interface PlatformStripeCheckoutClient {
  createSession(request: PlatformStripeCheckoutSessionRequest): Promise<PlatformStripeCheckoutSession>;
}

export interface PlatformStripeCheckoutSessionRequest {
  secretKey: string;
  priceId: string;
  referenceId: string;
  user: PlatformAuthUser;
  request: PlatformSubscriptionCheckoutRequest;
}

export interface PlatformStripeCheckoutSession {
  id: string;
  url: string;
}

interface StripeWebhookEvent {
  id?: string;
  created?: number;
  type?: string;
  data?: {
    object?: StripeCheckoutSessionObject | StripeSubscriptionObject;
  };
}

interface StripeCheckoutSessionObject {
  id?: string;
  client_reference_id?: string | null;
  metadata?: Record<string, string | undefined> | null;
  subscription?: string | null;
  payment_status?: string | null;
  status?: string | null;
}

interface StripeSubscriptionObject {
  id?: string;
  metadata?: Record<string, string | undefined> | null;
  status?: string | null;
  current_period_end?: number | null;
}

export function createPlatformSubscriptionService(
  options: PlatformSubscriptionServiceOptions = {}
): PlatformSubscriptionService {
  const namespace = subscriptionNamespace(options.namespace);
  const persistence = options.persistence?.subscriptions;
  const stripeCheckoutClient = options.stripeCheckoutClient ?? defaultStripeCheckoutClient;
  return {
    plans: (now = new Date()) => platformSubscriptionPlansResponse(now),
    current: (user, now = new Date()) => currentSubscription(user, persistence, namespace, now),
    createCheckoutIntent: (user, request, now = new Date()) =>
      createCheckoutIntent(user, request, persistence, namespace, stripeCheckoutClient, now),
    activateManualSubscription: (actor, request, now = new Date()) =>
      activateManualSubscription(actor, request, persistence, namespace, now),
    handleStripeWebhook: (rawBody, stripeSignature, now = new Date()) =>
      handleStripeWebhook(rawBody, stripeSignature, persistence, namespace, now)
  };
}

async function currentSubscription(
  user: PlatformAuthUser,
  persistence: PlatformSubscriptionPersistence | undefined,
  namespace: string,
  now: Date
): Promise<PlatformCurrentSubscription> {
  if (!persistence) {
    return platformCurrentSubscriptionForUser(user, now);
  }
  const record = await persistence.getSubscription(namespace, user.userId);
  return record ? subscriptionFromRecord(record) : platformCurrentSubscriptionForUser(user, now);
}

async function createCheckoutIntent(
  user: PlatformAuthUser,
  request: PlatformSubscriptionCheckoutRequest,
  persistence: PlatformSubscriptionPersistence | undefined,
  namespace: string,
  stripeCheckoutClient: PlatformStripeCheckoutClient,
  now: Date
): Promise<PlatformSubscriptionCheckoutIntentResponse> {
  let intent = createPlatformSubscriptionCheckoutIntent(user, request, now);
  let providerSessionId: string | undefined;
  if (intent.provider === "stripe" && intent.status === "ready") {
    if (!request.idempotencyKey?.trim()) {
      throw new HttpRouteError("Stripe checkout idempotencyKey is required", 400);
    }
    const secretKey = process.env.STRIPE_SECRET_KEY;
    const priceId = stripePriceId(intent.planId);
    if (!secretKey || !priceId) {
      intent = {
        ...intent,
        status: "provider_not_configured",
        checkoutUrl: undefined,
        nextAction: "Configure STRIPE_SECRET_KEY and a Stripe price id for this plan before redirecting to payment."
      };
    } else {
      const session = await stripeCheckoutClient.createSession({
        secretKey,
        priceId,
        referenceId: intent.referenceId,
        user,
        request
      });
      providerSessionId = session.id;
      intent = {
        ...intent,
        checkoutUrl: session.url,
        nextAction: "Redirect the user to checkoutUrl."
      };
    }
  }
  if (persistence) {
    await persistence.upsertCheckoutIntent(namespace, {
      version: 1,
      referenceId: intent.referenceId,
      userId: user.userId,
      planId: intent.planId,
      status: intent.status,
      provider: intent.provider,
      checkoutUrl: intent.checkoutUrl,
      nextAction: intent.nextAction,
      entitlements: intent.entitlements,
      request,
      providerSessionId,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString()
    });
  }
  return intent;
}

async function handleStripeWebhook(
  rawBody: string,
  stripeSignature: string | undefined,
  persistence: PlatformSubscriptionPersistence | undefined,
  namespace: string,
  now: Date
): Promise<PlatformSubscriptionWebhookResponse> {
  if (!persistence) {
    throw new HttpRouteError("subscription persistence is not configured", 503);
  }
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    throw new HttpRouteError("STRIPE_WEBHOOK_SECRET is not configured", 503);
  }
  verifyStripeWebhookSignature(rawBody, stripeSignature, webhookSecret, now);
  const event = JSON.parse(rawBody) as StripeWebhookEvent;
  if (event.type !== "checkout.session.completed") {
    if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
      const subscription = await upsertSubscriptionFromStripeSubscription(
        event.data?.object as StripeSubscriptionObject | undefined,
        event.type,
        event.id,
        stripeEventCreatedAt(event, now),
        persistence,
        namespace,
        now
      );
      return {
        ok: true,
        kind: "platform_subscription_webhook",
        generatedAt: now.toISOString(),
        provider: "stripe",
        eventId: event.id,
        eventType: event.type,
        processed: true,
        subscription
      };
    }
    return {
      ok: true,
      kind: "platform_subscription_webhook",
      generatedAt: now.toISOString(),
      provider: "stripe",
      eventId: event.id,
      eventType: event.type,
      processed: false
    };
  }
  const session = event.data?.object as StripeCheckoutSessionObject | undefined;
  const userId = session?.metadata?.userId?.trim();
  const planId = session?.metadata?.planId as PlatformSubscriptionCheckoutIntentResponse["planId"] | undefined;
  const referenceId = (session?.metadata?.referenceId ?? session?.client_reference_id ?? undefined)?.trim();
  if (!userId || !planId || !referenceId) {
    throw new HttpRouteError("Stripe checkout session is missing subscription metadata", 400);
  }
  const plan = platformSubscriptionPlan(planId);
  if (!plan) {
    throw new HttpRouteError("subscription plan not found", 404);
  }
  const existing = await persistence.getSubscription(namespace, userId);
  const providerEventCreatedAt = stripeEventCreatedAt(event, now);
  const record: PersistedSubscriptionRecord = {
    version: 1,
    userId,
    status: "active",
    planId: plan.planId,
    source: "checkout_provider",
    entitlements: {
      ...FREE_ENTITLEMENTS,
      ...plan.entitlements
    },
    checkoutReferenceId: referenceId,
    providerEventCreatedAt,
    ...(event.id ? { providerEventId: event.id } : {}),
    createdAt: existing?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
    updatedBy: "stripe-webhook"
  };
  const persisted = await persistProviderSubscription(persistence, namespace, record, existing);
  return {
    ok: true,
    kind: "platform_subscription_webhook",
    generatedAt: now.toISOString(),
    provider: "stripe",
    eventId: event.id,
    eventType: event.type,
    processed: true,
    subscription: subscriptionFromRecord(persisted)
  };
}

async function upsertSubscriptionFromStripeSubscription(
  stripeSubscription: StripeSubscriptionObject | undefined,
  eventType: string,
  eventId: string | undefined,
  providerEventCreatedAt: string,
  persistence: PlatformSubscriptionPersistence,
  namespace: string,
  now: Date
): Promise<PlatformCurrentSubscription> {
  const userId = stripeSubscription?.metadata?.userId?.trim();
  const planId = stripeSubscription?.metadata?.planId as PlatformSubscriptionCheckoutIntentResponse["planId"] | undefined;
  const referenceId = stripeSubscription?.metadata?.referenceId?.trim();
  if (!userId || !planId || !referenceId) {
    throw new HttpRouteError("Stripe subscription is missing subscription metadata", 400);
  }
  const plan = platformSubscriptionPlan(planId);
  if (!plan) {
    throw new HttpRouteError("subscription plan not found", 404);
  }
  const existing = await persistence.getSubscription(namespace, userId);
  const status = eventType === "customer.subscription.deleted"
    ? "canceled"
    : stripeSubscriptionStatus(stripeSubscription?.status);
  const record: PersistedSubscriptionRecord = {
    version: 1,
    userId,
    status,
    planId: plan.planId,
    source: "checkout_provider",
    currentPeriodEnd: stripeSubscription?.current_period_end
      ? new Date(stripeSubscription.current_period_end * 1000).toISOString()
      : existing?.currentPeriodEnd,
    entitlements: {
      ...FREE_ENTITLEMENTS,
      ...plan.entitlements
    },
    checkoutReferenceId: referenceId,
    providerEventCreatedAt,
    ...(eventId ? { providerEventId: eventId } : {}),
    createdAt: existing?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
    updatedBy: "stripe-webhook"
  };
  return subscriptionFromRecord(await persistProviderSubscription(persistence, namespace, record, existing));
}

async function persistProviderSubscription(
  persistence: PlatformSubscriptionPersistence,
  namespace: string,
  record: PersistedSubscriptionRecord,
  existing: PersistedSubscriptionRecord | null
): Promise<PersistedSubscriptionRecord> {
  const applied = persistence.upsertProviderSubscriptionIfNewer
    ? await persistence.upsertProviderSubscriptionIfNewer(namespace, record)
    : shouldApplyProviderSubscription(existing, record)
      ? await persistence.upsertSubscription(namespace, record).then(() => true)
      : false;
  if (applied) return record;
  return await persistence.getSubscription(namespace, record.userId) ?? existing ?? record;
}

export function shouldApplyProviderSubscription(
  existing: PersistedSubscriptionRecord | null,
  incoming: PersistedSubscriptionRecord
): boolean {
  if (!existing) return true;
  if (existing.source === "manual_override") return false;
  const existingTime = Date.parse(existing.providerEventCreatedAt ?? "");
  const incomingTime = Date.parse(incoming.providerEventCreatedAt ?? "");
  if (!Number.isFinite(existingTime)) return true;
  if (!Number.isFinite(incomingTime)) return false;
  if (incomingTime > existingTime) return true;
  return incomingTime === existingTime && existing.status !== "canceled" && incoming.status === "canceled";
}

function stripeEventCreatedAt(event: StripeWebhookEvent, fallback: Date): string {
  return typeof event.created === "number" && Number.isFinite(event.created) && event.created > 0
    ? new Date(event.created * 1000).toISOString()
    : fallback.toISOString();
}

function stripeSubscriptionStatus(status: string | null | undefined): PlatformSubscriptionStatus {
  if (status === "trialing") return "trialing";
  if (status === "past_due" || status === "unpaid" || status === "incomplete_expired") return "past_due";
  if (status === "canceled") return "canceled";
  return "active";
}

async function activateManualSubscription(
  actor: PlatformAuthUser,
  request: PlatformSubscriptionManualActivationRequest,
  persistence: PlatformSubscriptionPersistence | undefined,
  namespace: string,
  now: Date
): Promise<PlatformSubscriptionManualActivationResponse> {
  if (!persistence) {
    throw new HttpRouteError("subscription persistence is not configured", 503);
  }
  const userId = request.userId.trim();
  if (!userId) {
    throw new HttpRouteError("userId is required", 400);
  }
  const plan = platformSubscriptionPlan(request.planId);
  if (!plan) {
    throw new HttpRouteError("subscription plan not found", 404);
  }
  const status = request.status ?? "active";
  if (String(status) === "none") {
    throw new HttpRouteError("subscription activation status cannot be none", 400);
  }
  const existing = await persistence.getSubscription(namespace, userId);
  const record: PersistedSubscriptionRecord = {
    version: 1,
    userId,
    status,
    planId: plan.planId,
    source: "manual_override",
    currentPeriodEnd: request.currentPeriodEnd,
    entitlements: {
      ...FREE_ENTITLEMENTS,
      ...plan.entitlements,
      ...(request.entitlements ?? {})
    },
    checkoutReferenceId: request.checkoutReferenceId,
    createdAt: existing?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
    updatedBy: actor.userId
  };
  await persistence.upsertSubscription(namespace, record);
  return {
    ok: true,
    kind: "platform_subscription_manual_activation",
    generatedAt: now.toISOString(),
    subscription: subscriptionFromRecord(record)
  };
}

function subscriptionFromRecord(record: PersistedSubscriptionRecord): PlatformCurrentSubscription {
  return {
    userId: record.userId,
    status: record.status,
    planId: record.planId,
    source: record.source,
    currentPeriodEnd: record.currentPeriodEnd,
    entitlements: record.status === "canceled" ? FREE_ENTITLEMENTS : record.entitlements
  };
}

export const STRIPE_CHECKOUT_TIMEOUT_MS = 15_000;
export const STRIPE_CHECKOUT_MAX_RESPONSE_BYTES = 256 * 1024;

export const defaultStripeCheckoutClient: PlatformStripeCheckoutClient = {
  async createSession(request) {
    const body = new URLSearchParams();
    body.set("mode", "subscription");
    body.set("line_items[0][price]", request.priceId);
    body.set("line_items[0][quantity]", "1");
    body.set("success_url", stripeReturnUrl("success", request.request.successUrl));
    body.set("cancel_url", stripeReturnUrl("cancel", request.request.cancelUrl));
    body.set("client_reference_id", request.referenceId);
    body.set("metadata[referenceId]", request.referenceId);
    body.set("metadata[userId]", request.user.userId);
    body.set("metadata[planId]", request.request.planId);
    body.set("subscription_data[metadata][referenceId]", request.referenceId);
    body.set("subscription_data[metadata][userId]", request.user.userId);
    body.set("subscription_data[metadata][planId]", request.request.planId);
    if (request.user.email) {
      body.set("customer_email", request.user.email);
    }
    const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(STRIPE_CHECKOUT_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${request.secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        ...(request.request.idempotencyKey
          ? { "Idempotency-Key": `foundry-subscription:${request.user.userId}:${request.request.idempotencyKey.trim()}` }
          : {})
      },
      body
    });
    let payload: { id?: string; url?: string; error?: { message?: string } };
    try {
      payload = JSON.parse(await readStripeResponseText(response)) as typeof payload;
    } catch (error) {
      if (error instanceof HttpRouteError) throw error;
      throw new HttpRouteError("Stripe checkout session returned an invalid response", 502);
    }
    if (!response.ok || !payload.id || !payload.url) {
      throw new HttpRouteError(
        payload.error?.message ? `Stripe checkout session failed: ${payload.error.message}` : "Stripe checkout session failed",
        502
      );
    }
    return {
      id: payload.id,
      url: payload.url
    };
  }
};

async function readStripeResponseText(response: Response): Promise<string> {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > STRIPE_CHECKOUT_MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new HttpRouteError("Stripe checkout response exceeded the allowed size", 502);
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > STRIPE_CHECKOUT_MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new HttpRouteError("Stripe checkout response exceeded the allowed size", 502);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function stripePriceId(planId: PlatformSubscriptionCheckoutIntentResponse["planId"]): string | undefined {
  if (planId === "starter") return process.env.STRIPE_PRICE_STARTER;
  if (planId === "team") return process.env.STRIPE_PRICE_TEAM;
  return undefined;
}

function defaultStripeReturnUrl(kind: "success" | "cancel"): string {
  const base = process.env.PLATFORM_PUBLIC_BASE_URL?.trim();
  if (!base) {
    throw new HttpRouteError(
      "PLATFORM_PUBLIC_BASE_URL is required before Stripe checkout can be used",
      503
    );
  }
  let url: URL;
  try {
    url = new URL("/pricing", base);
  } catch {
    throw new HttpRouteError("PLATFORM_PUBLIC_BASE_URL is invalid", 503);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new HttpRouteError("PLATFORM_PUBLIC_BASE_URL must use http or https", 503);
  }
  url.searchParams.set("checkout", kind);
  return url.toString();
}

function stripeReturnUrl(kind: "success" | "cancel", requestedUrl: string | undefined): string {
  const fallback = defaultStripeReturnUrl(kind);
  const candidate = requestedUrl?.trim();
  if (!candidate) return fallback;
  let parsed: URL;
  try {
    parsed = candidate.startsWith("/")
      ? new URL(candidate, fallback)
      : new URL(candidate);
  } catch {
    throw new HttpRouteError(`Stripe ${kind} URL is invalid`, 400);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new HttpRouteError(`Stripe ${kind} URL must use http or https`, 400);
  }
  if (!billingReturnOriginAllowed(parsed.origin)) {
    throw new HttpRouteError(`Stripe ${kind} URL origin is not allowed`, 400);
  }
  return parsed.toString();
}

function billingReturnOriginAllowed(origin: string): boolean {
  return billingReturnOrigins().some((allowedOrigin) => originMatchesAllowed(origin, allowedOrigin));
}

function billingReturnOrigins(): string[] {
  const configured = process.env.PLATFORM_BILLING_RETURN_ORIGINS?.trim();
  const values = [
    ...(configured ? configured.split(",") : []),
    process.env.PLATFORM_PUBLIC_BASE_URL
  ];
  const origins: string[] = [];
  for (const value of values) {
    const trimmed = value?.trim();
    if (!trimmed) continue;
    try {
      origins.push(new URL(trimmed).origin);
    } catch {
      continue;
    }
  }
  return [...new Set(origins)];
}

function originMatchesAllowed(origin: string, allowedOrigin: string): boolean {
  return origin === allowedOrigin;
}

function verifyStripeWebhookSignature(
  rawBody: string,
  stripeSignature: string | undefined,
  webhookSecret: string,
  now: Date
): void {
  if (!stripeSignature) {
    throw new HttpRouteError("Stripe-Signature header is required", 400);
  }
  const parts = new Map<string, string[]>();
  for (const part of stripeSignature.split(",")) {
    const [key, value] = part.split("=", 2);
    if (!key || !value) continue;
    parts.set(key, [...(parts.get(key) ?? []), value]);
  }
  const timestamp = parts.get("t")?.[0];
  const signatures = parts.get("v1") ?? [];
  if (!timestamp || signatures.length === 0) {
    throw new HttpRouteError("Stripe-Signature header is malformed", 400);
  }
  const timestampSeconds = Number(timestamp);
  if (!Number.isFinite(timestampSeconds)) {
    throw new HttpRouteError("Stripe-Signature timestamp is invalid", 400);
  }
  const toleranceSeconds = 300;
  const ageSeconds = Math.abs(Math.floor(now.getTime() / 1000) - timestampSeconds);
  if (ageSeconds > toleranceSeconds) {
    throw new HttpRouteError("Stripe-Signature timestamp is outside tolerance", 400);
  }
  const signedPayload = `${timestamp}.${rawBody}`;
  const expected = createHmac("sha256", webhookSecret).update(signedPayload, "utf8").digest("hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  const verified = signatures.some((signature) => {
    const signatureBuffer = Buffer.from(signature, "hex");
    return signatureBuffer.length === expectedBuffer.length && timingSafeEqual(signatureBuffer, expectedBuffer);
  });
  if (!verified) {
    throw new HttpRouteError("Stripe webhook signature verification failed", 400);
  }
}

function subscriptionNamespace(namespace: string | undefined): string {
  return namespace?.trim() || process.env.PLATFORM_SUBSCRIPTION_NAMESPACE?.trim() || process.env.PLATFORM_PRESET_ID?.trim() || "foundry-platform";
}
