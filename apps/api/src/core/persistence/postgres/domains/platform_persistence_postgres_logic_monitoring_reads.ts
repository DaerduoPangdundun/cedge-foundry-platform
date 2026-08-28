import pg from "pg";
import type {
  LogicFunctionMonitoringAlertEvent,
  LogicFunctionMonitoringSummary,
  LogicFunctionVersionRecord
} from "#shared/logic";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";

export function emptyFunctionFailureCategories(): NonNullable<LogicFunctionMonitoringSummary["failureCategories"]> {
  return {
    runtime_failure: 0,
    resource_limit_exceeded: 0,
    user_facing_error: 0,
    invalid_inputs_error: 0,
    invalid_output_error: 0,
    data_loading_not_allowed_error: 0,
    undeclared_object_types_edited_error: 0,
    structured_error: 0,
    deployment_error: 0,
    consistent_snapshot_error: 0
  };
}

export async function getPostgresLogicFunctionVersion(
  pool: pg.Pool,
  ready: () => Promise<void>,
  namespace: string,
  functionId: string,
  version: string,
  tenantScope: PlatformTenantScope = {}
): Promise<LogicFunctionVersionRecord | null> {
  await ready();
  const tenant = platformTenantScope(tenantScope);
  const result = await queryPostgresTenant(
    pool,
    tenant,
    `select payload
     from platform_logic_function_versions
     where organization_id = $1 and space_id = $2 and namespace = $3
       and function_id = $4 and version = $5`,
    [tenant.organizationId, tenant.spaceId, namespace, functionId, version]
  );
  return (result.rows[0]?.payload as LogicFunctionVersionRecord | undefined) ?? null;
}

export async function listPostgresLogicFunctionMonitoringAlertEvents(
  pool: pg.Pool,
  ready: () => Promise<void>,
  namespace: string,
  functionId: string,
  limit = 100,
  tenantScope: PlatformTenantScope = {}
): Promise<LogicFunctionMonitoringAlertEvent[]> {
  await ready();
  const tenant = platformTenantScope(tenantScope);
  const result = await queryPostgresTenant(
    pool,
    tenant,
    `select payload from platform_logic_function_monitoring_alert_events
     where organization_id = $1 and space_id = $2 and namespace = $3 and function_id = $4
     order by event_timestamp desc, event_id desc
     limit $5`,
    [tenant.organizationId, tenant.spaceId, namespace, functionId, Math.max(1, Math.min(Math.floor(limit), 500))]
  );
  return result.rows.map((row) => row.payload as LogicFunctionMonitoringAlertEvent);
}
