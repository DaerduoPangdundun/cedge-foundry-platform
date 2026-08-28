import { createHash } from "node:crypto";
import type {
  PlatformMobilePushRegistration,
  PlatformMobilePushRegistrationRequest,
  PlatformMobilePushRegistrationResponse,
  PlatformMobilePushRegistrationsResponse
} from "#shared";
import type { PlatformMobilePersistence } from "../../core/persistence/platform_mobile_persistence.js";
import type { PlatformSecretRef } from "#shared/aip-control";
import {
  withCompensatedPlatformSecretDelete,
  withCompensatedPlatformSecretPut,
  type PlatformSecretStore
} from "../secrets/platform_secret_store.js";
import type { ResolvedPlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import { HttpRouteError } from "../../http/route_helpers.js";

const MAX_REGISTRATIONS_PER_TENANT = 5_000;

interface StoredMobilePushRegistration extends PlatformMobilePushRegistration {
  tokenSecretRef: PlatformSecretRef;
}

export interface PlatformMobilePushActor {
  userId: string;
  username?: string;
  displayName?: string;
}

export interface PlatformMobilePushService {
  register(
    request: PlatformMobilePushRegistrationRequest,
    actor: PlatformMobilePushActor,
    tenant: ResolvedPlatformTenantScope
  ): Promise<PlatformMobilePushRegistrationResponse>;
  list(actor: PlatformMobilePushActor, tenant: ResolvedPlatformTenantScope): Promise<PlatformMobilePushRegistrationsResponse>;
  unregister(
    registrationId: string,
    expectedUpdatedAt: string,
    actor: PlatformMobilePushActor,
    tenant: ResolvedPlatformTenantScope
  ): Promise<PlatformMobilePushRegistrationResponse>;
}

export function createPlatformMobilePushService(
  persistence: PlatformMobilePersistence,
  secrets: PlatformSecretStore
): PlatformMobilePushService {
  return {
    register: async (request, actor, tenant) => {
      const registrationId = mobilePushRegistrationId(actor.userId, request);
      const existing = await persistence.getPushRegistration<StoredMobilePushRegistration>(registrationId, tenant);
      const now = nextVersionTimestamp(existing?.updatedAt);
      const secretRef = `mobile-push:${registrationId}`;
      const registration: StoredMobilePushRegistration = {
        registrationId,
        userId: actor.userId,
        deviceId: request.deviceId,
        appId: request.appId,
        provider: request.provider,
        environment: request.environment,
        status: "active",
        tokenFingerprint: tokenFingerprint(request.token),
        ...(request.appVersion ? { appVersion: request.appVersion } : {}),
        ...(request.locale ? { locale: request.locale } : {}),
        ...(request.timeZone ? { timeZone: request.timeZone } : {}),
        topics: normalizedTopics(request.topics),
        createdAt: existing?.payload.createdAt ?? now,
        updatedAt: now,
        tokenSecretRef: {
          kind: "platform_secret_ref",
          scope: "user",
          purpose: "mobile_push_token",
          ref: secretRef,
          ownerUserId: actor.userId
        }
      };
      await withCompensatedPlatformSecretPut(secrets, {
        ref: secretRef,
        scope: "user",
        purpose: "mobile_push_token",
        value: request.token,
        label: `${request.provider.toUpperCase()} ${request.appId}`,
        owner: actor,
        actor
      }, async (tokenSecretRef) => {
        registration.tokenSecretRef = tokenSecretRef;
        await persistence.commitPushRegistration(registrationId, {
          payload: registration,
          createdAt: registration.createdAt,
          updatedAt: registration.updatedAt
        }, {
          eventType: existing ? "mobile.push_registration_updated" : "mobile.push_registration_created",
          payload: {
            userId: actor.userId,
            deviceId: request.deviceId,
            appId: request.appId,
            provider: request.provider,
            environment: request.environment,
            tokenFingerprint: registration.tokenFingerprint
          }
        }, tenant, existing ? { updatedAt: existing.updatedAt } : undefined);
      }, { actor, tenant });
      return response(registration);
    },
    list: async (actor, tenant) => {
      const records = await persistence.listPushRegistrations<StoredMobilePushRegistration>(
        actor.userId, "active", tenant, MAX_REGISTRATIONS_PER_TENANT
      );
      return {
        ok: true,
        kind: "platform_mobile_push_registrations",
        registrations: records
          .map((item) => publicRegistration(item.payload))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      };
    },
    unregister: async (registrationId, expectedUpdatedAt, actor, tenant) => {
      const existing = await persistence.getPushRegistration<StoredMobilePushRegistration>(registrationId, tenant);
      if (!existing || existing.payload.userId !== actor.userId) {
        throw new HttpRouteError("mobile push registration not found", 404);
      }
      if (existing.updatedAt !== expectedUpdatedAt) {
        throw new HttpRouteError("mobile push registration changed before deletion", 409);
      }
      if (existing.payload.status === "revoked") return response(existing.payload);
      const now = nextVersionTimestamp(existing.updatedAt);
      const revoked: StoredMobilePushRegistration = {
        ...existing.payload,
        status: "revoked",
        revokedAt: now,
        updatedAt: now
      };
      await withCompensatedPlatformSecretDelete(secrets, existing.payload.tokenSecretRef, async () => {
        await persistence.commitPushRegistration(registrationId, {
          payload: revoked,
          createdAt: revoked.createdAt,
          updatedAt: revoked.updatedAt
        }, {
          eventType: "mobile.push_registration_revoked",
          payload: { userId: actor.userId, deviceId: revoked.deviceId, appId: revoked.appId }
        }, tenant, { updatedAt: existing.updatedAt });
      }, { actor, tenant });
      return response(revoked);
    }
  };
}

function mobilePushRegistrationId(userId: string, request: PlatformMobilePushRegistrationRequest): string {
  const digest = createHash("sha256")
    .update([userId, request.deviceId, request.appId, request.provider, request.environment].join("\0"), "utf8")
    .digest("hex");
  return `mpr_${digest.slice(0, 32)}`;
}

function tokenFingerprint(token: string): string {
  return `sha256:${createHash("sha256").update(token, "utf8").digest("hex").slice(0, 16)}`;
}

function nextVersionTimestamp(previous?: string): string {
  const previousMillis = previous ? Date.parse(previous) : Number.NaN;
  return new Date(Math.max(Date.now(), Number.isFinite(previousMillis) ? previousMillis + 1 : 0)).toISOString();
}

function normalizedTopics(topics: string[] | undefined): string[] {
  return [...new Set((topics ?? []).map((item) => item.trim()).filter(Boolean))].sort();
}

function response(registration: StoredMobilePushRegistration): PlatformMobilePushRegistrationResponse {
  return { ok: true, kind: "platform_mobile_push_registration", registration: publicRegistration(registration) };
}

function publicRegistration(registration: StoredMobilePushRegistration): PlatformMobilePushRegistration {
  const { tokenSecretRef: _tokenSecretRef, ...publicValue } = registration;
  return publicValue;
}
