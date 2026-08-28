import type {
  PlatformCurrentSubscription,
  PlatformSubscriptionCheckoutIntentResponse,
  PlatformSubscriptionCheckoutRequest,
  PlatformSubscriptionEntitlements,
  PlatformSubscriptionStatus
} from "#shared";

export interface PersistedSubscriptionRecord {
  version: 1;
  userId: string;
  status: PlatformSubscriptionStatus;
  planId?: PlatformCurrentSubscription["planId"];
  source: PlatformCurrentSubscription["source"];
  currentPeriodEnd?: string;
  entitlements: PlatformSubscriptionEntitlements;
  checkoutReferenceId?: string;
  providerEventCreatedAt?: string;
  providerEventId?: string;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface PersistedCheckoutIntentRecord {
  version: 1;
  referenceId: string;
  userId: string;
  planId: PlatformSubscriptionCheckoutIntentResponse["planId"];
  status: PlatformSubscriptionCheckoutIntentResponse["status"];
  provider: PlatformSubscriptionCheckoutIntentResponse["provider"];
  checkoutUrl?: string;
  nextAction: string;
  entitlements: PlatformSubscriptionEntitlements;
  request: PlatformSubscriptionCheckoutRequest;
  providerSessionId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformSubscriptionPersistence {
  getSubscription(namespace: string, userId: string): Promise<PersistedSubscriptionRecord | null>;
  upsertSubscription(namespace: string, record: PersistedSubscriptionRecord): Promise<void>;
  upsertProviderSubscriptionIfNewer?(
    namespace: string,
    record: PersistedSubscriptionRecord
  ): Promise<boolean>;
  upsertCheckoutIntent(namespace: string, record: PersistedCheckoutIntentRecord): Promise<void>;
}
