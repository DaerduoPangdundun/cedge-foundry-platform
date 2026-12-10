import type pg from "pg";
import type { ResolvedPlatformTenantScope } from "../../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformProjectFileQuota } from "../platform_project_file_quota_observability.js";

/** Resolve limits inside the transaction that holds the account quota locks. */
export type PostgresProjectFileQuotaPolicy = (
  client: Pick<pg.PoolClient, "query">,
  tenant: ResolvedPlatformTenantScope,
  accountIds: readonly string[]
) => Promise<ReadonlyMap<string, PlatformProjectFileQuota>>;
