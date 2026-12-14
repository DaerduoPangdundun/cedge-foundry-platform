import type pg from "pg";
import {
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  iso,
  type PlatformAuthStoredSession
} from "../model/platform_auth_model.js";
import type { PlatformAuthRepository } from "./platform_auth_repository.js";
import {
  objectRecord,
  sessionTenantScope
} from "./platform_auth_postgres_repository_helpers.js";
import { withPostgresTenantClient } from "../../../core/persistence/postgres/platform_persistence_postgres_tenant.js";

export const platformAuthUsageLedgerStartSql =
  "jsonb_build_object('usageLedgerSinceMs', floor(extract(epoch from clock_timestamp()) * 1000))";

export function platformAuthSessionMetadata(session: PlatformAuthStoredSession): Record<string, unknown> {
  return {
    ...(session.refreshTokenHash ? { nativeRefreshTokenHash: session.refreshTokenHash } : {}),
    ...(session.refreshExpiresAt ? { nativeRefreshExpiresAt: session.refreshExpiresAt } : {}),
    ...(session.refreshGeneration ? { nativeRefreshGeneration: session.refreshGeneration } : {}),
    ...(session.nativeActivitySinceMs === undefined ? {} : { nativeActivitySinceMs: session.nativeActivitySinceMs }),
    ...(session.usageLedgerSinceMs === undefined ? {} : { usageLedgerSinceMs: session.usageLedgerSinceMs }),
    ...(session.nativeDevice ? { nativeDevice: session.nativeDevice } : {})
  };
}

export function mapPostgresPlatformAuthSession(row: Record<string, unknown>): PlatformAuthStoredSession {
  const metadata = objectRecord(row.metadata);
  const nativeDevice = objectRecord(metadata.nativeDevice);
  const platform = ["android", "ios", "windows", "macos", "linux", "unknown"].includes(String(nativeDevice.platform))
    ? String(nativeDevice.platform) as "android" | "ios" | "windows" | "macos" | "linux" | "unknown"
    : "unknown";
  return {
    sessionId: String(row.session_id),
    userId: String(row.user_id),
    organizationId: typeof row.organization_id === "string" && row.organization_id ? String(row.organization_id) : DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: typeof row.space_id === "string" && row.space_id ? String(row.space_id) : DEFAULT_PLATFORM_SPACE_ID,
    tokenHash: String(row.token_hash),
    issuedAt: iso(row.issued_at as Date | string),
    expiresAt: iso(row.expires_at as Date | string),
    lastSeenAt: iso(row.last_seen_at as Date | string),
    ...(row.revoked_at ? { revokedAt: iso(row.revoked_at as Date | string) } : {}),
    ...(row.revoked_reason ? { revokedReason: String(row.revoked_reason) } : {}),
    credentialSource: row.credential_source === "bearer" ? "bearer" : "cookie",
    ...(row.user_agent ? { userAgent: String(row.user_agent) } : {}),
    ...(row.ip_address ? { ipAddress: String(row.ip_address) } : {}),
    ...(typeof metadata.nativeRefreshTokenHash === "string" ? { refreshTokenHash: metadata.nativeRefreshTokenHash } : {}),
    ...(typeof metadata.nativeRefreshExpiresAt === "string" ? { refreshExpiresAt: iso(metadata.nativeRefreshExpiresAt) } : {}),
    ...(Number.isSafeInteger(metadata.nativeRefreshGeneration) ? { refreshGeneration: Number(metadata.nativeRefreshGeneration) } : {}),
    ...(Number.isSafeInteger(metadata.nativeActivitySinceMs) ? { nativeActivitySinceMs: Number(metadata.nativeActivitySinceMs) } : {}),
    ...(Number.isSafeInteger(metadata.usageLedgerSinceMs) ? { usageLedgerSinceMs: Number(metadata.usageLedgerSinceMs) } : {}),
    ...(typeof nativeDevice.deviceId === "string" && nativeDevice.deviceId ? {
      nativeDevice: {
        deviceId: nativeDevice.deviceId,
        platform,
        ...(typeof nativeDevice.deviceName === "string" ? { deviceName: nativeDevice.deviceName } : {}),
        ...(typeof nativeDevice.appId === "string" ? { appId: nativeDevice.appId } : {}),
        ...(typeof nativeDevice.appVersion === "string" ? { appVersion: nativeDevice.appVersion } : {})
      }
    } : {})
  };
}

export async function rotatePostgresNativeSession(
  pool: pg.Pool,
  current: PlatformAuthStoredSession,
  next: PlatformAuthStoredSession,
  expectedRefreshTokenHash: string,
  event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "sessionId" | "organizationId" | "spaceId">
): Promise<boolean> {
  const tenant = sessionTenantScope(current);
  return withPostgresTenantClient(pool, tenant, async (client) => {
    await client.query("begin");
    try {
      const locked = await client.query(
        `select 1 from platform_auth_sessions
         where session_id = $1 and organization_id = $2 and space_id = $3
           and revoked_at is null and metadata->>'nativeRefreshTokenHash' = $4
         for update`,
        [current.sessionId, tenant.organizationId, tenant.spaceId, expectedRefreshTokenHash]
      );
      if (!locked.rowCount) {
        await client.query("rollback");
        return false;
      }
      const checkedAt = new Date(Date.now()).toISOString();
      const previousApiStart = current.nativeActivitySinceMs ?? Date.parse(current.issuedAt);
      const apiReset = next.nativeActivitySinceMs !== undefined && next.nativeActivitySinceMs !== previousApiStart;
      // Compare expiry after obtaining the row lock. A refresh may have waited past the old credential's expiry.
      const result = await client.query(
        `update platform_auth_sessions
         set token_hash = $2,
             issued_at = $3,
             expires_at = $4,
             last_seen_at = $5,
             credential_source = $6,
             user_agent = $7,
             ip_address = $8,
             metadata = ($9::jsonb - 'usageLedgerSinceMs') || case
               when $13::boolean or expires_at <= greatest(clock_timestamp(), $12::timestamptz)
                 then ${platformAuthUsageLedgerStartSql}
               else jsonb_strip_nulls(jsonb_build_object('usageLedgerSinceMs', metadata->'usageLedgerSinceMs'))
             end
         where session_id = $1 and organization_id = $10 and space_id = $11`,
        [
          current.sessionId,
          next.tokenHash,
          next.issuedAt,
          next.expiresAt,
          next.lastSeenAt,
          next.credentialSource,
          next.userAgent ?? null,
          next.ipAddress ?? null,
          JSON.stringify(platformAuthSessionMetadata(next)),
          tenant.organizationId,
          tenant.spaceId,
          checkedAt,
          apiReset
        ]
      );
      if (!result.rowCount) {
        await client.query("rollback");
        return false;
      }
      await client.query(
        `insert into platform_auth_events
          (event_type, user_id, actor_user_id, session_id, organization_id, space_id, ip_address, user_agent, payload)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          event.eventType,
          current.userId,
          event.actorUserId ?? null,
          current.sessionId,
          current.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
          current.spaceId || DEFAULT_PLATFORM_SPACE_ID,
          event.ipAddress ?? null,
          event.userAgent ?? null,
          event.payload ?? {}
        ]
      );
      await client.query("commit");
      return true;
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  });
}
