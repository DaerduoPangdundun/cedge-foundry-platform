import pg from "pg";
import { platformDatabaseUrl } from "../../core/persistence/postgres/platform_persistence_postgres.js";
import { attachPostgresPoolErrorBoundary } from "../../core/persistence/postgres/platform_postgres_pool_error_boundary.js";
import { queryPostgresTenant } from "../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import type { PlatformSupportAdminContactRecord, PlatformSupportRepository } from "./platform_support_service.js";

const { Pool } = pg;
let supportPool: pg.Pool | null = null;

export function createPostgresPlatformSupportRepository(): PlatformSupportRepository {
  return {
    insertAdminContactRequest: async (record) => {
      await queryPostgresTenant(adminContactPool(), record.tenant,
        `insert into platform_admin_contact_requests (
           organization_id, space_id, request_id, created_at, expires_at, status,
           source, reason, name, contact, subject, message,
           account_user_id, account_username, account_email,
           page_url, user_agent, ip_address, metadata
         ) values (
           $1, $2, $3, $4, $5, 'open', $6, $7, $8, $9, $10, $11,
           $12, $13, $14, $15, $16, $17, $18
         )`,
        adminContactParameters(record)
      );
    }
  };
}

function adminContactParameters(record: PlatformSupportAdminContactRecord): unknown[] {
  return [
    record.tenant.organizationId,
    record.tenant.spaceId,
    record.requestId,
    record.createdAt,
    record.expiresAt,
    record.source,
    record.reason,
    record.name ?? null,
    record.contact,
    record.subject ?? null,
    record.message,
    record.accountUserId ?? null,
    record.accountUsername ?? null,
    record.accountEmail ?? null,
    record.pageUrl ?? null,
    record.userAgent ?? null,
    record.ipAddress ?? null,
    record.metadata
  ];
}

function adminContactPool(): pg.Pool {
  if (supportPool) return supportPool;
  const connectionString = platformDatabaseUrl();
  if (!connectionString) {
    throw new PlatformSupportPersistenceError("PostgreSQL persistence is required for administrator contact requests", 503);
  }
  supportPool = new Pool({
    connectionString,
    max: 2,
    application_name: "foundry-api-support",
    statement_timeout: 10_000,
    lock_timeout: 5_000,
    idle_in_transaction_session_timeout: 15_000,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000
  });
  attachPostgresPoolErrorBoundary({
    pool: supportPool,
    label: "platform-support-postgres"
  });
  return supportPool;
}

class PlatformSupportPersistenceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}
