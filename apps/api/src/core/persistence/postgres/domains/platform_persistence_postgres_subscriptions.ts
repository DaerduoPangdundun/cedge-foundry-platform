import pg from "pg";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import type {
  PersistedCheckoutIntentRecord,
  PersistedSubscriptionRecord,
  PlatformSubscriptionPersistence
} from "../../../../platform/subscriptions/platform_subscription_persistence.js";
import {
  platformSystemTenantScope
} from "../../../../platform/tenancy/platform_tenant_scope.js";
import {
  queryPostgresTenant,
  withPostgresTenantClient
} from "../platform_persistence_postgres_tenant.js";

export class PostgresPlatformSubscriptionPersistence implements PlatformSubscriptionPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async getSubscription(namespace: string, userId: string): Promise<PersistedSubscriptionRecord | null> {
    await this.ready();
    const tenant = platformSystemTenantScope();
    const result = await queryPostgresTenant<{ payload: PersistedSubscriptionRecord }>(
      this.pool,
      tenant,
      `select payload
       from platform_subscriptions
       where organization_id = $1 and space_id = $2 and namespace = $3 and user_id = $4
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, userId]
    );
    return result.rows[0]?.payload ?? null;
  }

  async upsertSubscription(namespace: string, record: PersistedSubscriptionRecord): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, platformSystemTenantScope(), async (client, tenant) => {
      await client.query(
        `insert into platform_subscriptions
          (organization_id, space_id, namespace, user_id, status, plan_id, source, current_period_end,
           checkout_reference_id, created_at, updated_at, updated_by, payload)
         values ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9, $10::timestamptz,
                 $11::timestamptz, $12, $13::jsonb)
         on conflict (organization_id, space_id, namespace, user_id)
         do update set status = excluded.status,
                       plan_id = excluded.plan_id,
                       source = excluded.source,
                       current_period_end = excluded.current_period_end,
                       checkout_reference_id = excluded.checkout_reference_id,
                       updated_at = excluded.updated_at,
                       updated_by = excluded.updated_by,
                       payload = excluded.payload`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          record.userId,
          record.status,
          record.planId ?? null,
          record.source,
          record.currentPeriodEnd ?? null,
          record.checkoutReferenceId ?? null,
          record.createdAt,
          record.updatedAt,
          record.updatedBy ?? null,
          serializedPostgresJsonbValue(record, { valueLabel: "subscription definition" }).json
        ]
      );
    });
  }

  async upsertProviderSubscriptionIfNewer(namespace: string, record: PersistedSubscriptionRecord): Promise<boolean> {
    await this.ready();
    return await withPostgresTenantClient(this.pool, platformSystemTenantScope(), async (client, tenant) => {
      const result = await client.query(
        `insert into platform_subscriptions
          (organization_id, space_id, namespace, user_id, status, plan_id, source, current_period_end,
           checkout_reference_id, created_at, updated_at, updated_by, payload)
         values ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9, $10::timestamptz,
                 $11::timestamptz, $12, $13::jsonb)
         on conflict (organization_id, space_id, namespace, user_id)
         do update set status = excluded.status,
                       plan_id = excluded.plan_id,
                       source = excluded.source,
                       current_period_end = excluded.current_period_end,
                       checkout_reference_id = excluded.checkout_reference_id,
                       updated_at = excluded.updated_at,
                       updated_by = excluded.updated_by,
                       payload = excluded.payload
         where platform_subscriptions.source <> 'manual_override'
           and (
             nullif(platform_subscriptions.payload ->> 'providerEventCreatedAt', '') is null
             or (platform_subscriptions.payload ->> 'providerEventCreatedAt')::timestamptz
                < (excluded.payload ->> 'providerEventCreatedAt')::timestamptz
             or (
               (platform_subscriptions.payload ->> 'providerEventCreatedAt')::timestamptz
                 = (excluded.payload ->> 'providerEventCreatedAt')::timestamptz
               and platform_subscriptions.status <> 'canceled'
               and excluded.status = 'canceled'
             )
           )
         returning user_id`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          record.userId,
          record.status,
          record.planId ?? null,
          record.source,
          record.currentPeriodEnd ?? null,
          record.checkoutReferenceId ?? null,
          record.createdAt,
          record.updatedAt,
          record.updatedBy ?? null,
          serializedPostgresJsonbValue(record, { valueLabel: "subscription delivery" }).json
        ]
      );
      return (result.rowCount ?? 0) > 0;
    });
  }

  async upsertCheckoutIntent(namespace: string, record: PersistedCheckoutIntentRecord): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, platformSystemTenantScope(), async (client, tenant) => {
      await client.query(
        `insert into platform_subscription_checkout_intents
          (organization_id, space_id, namespace, reference_id, user_id, plan_id, status, provider,
           provider_session_id, created_at, updated_at, payload)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11::timestamptz, $12::jsonb)
         on conflict (organization_id, space_id, namespace, reference_id)
         do update set user_id = excluded.user_id,
                       plan_id = excluded.plan_id,
                       status = excluded.status,
                       provider = excluded.provider,
                       provider_session_id = excluded.provider_session_id,
                       updated_at = excluded.updated_at,
                       payload = excluded.payload`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          record.referenceId,
          record.userId,
          record.planId,
          record.status,
          record.provider,
          record.providerSessionId ?? null,
          record.createdAt,
          record.updatedAt,
          serializedPostgresJsonbValue(record, { valueLabel: "subscription event" }).json
        ]
      );
    });
  }
}
