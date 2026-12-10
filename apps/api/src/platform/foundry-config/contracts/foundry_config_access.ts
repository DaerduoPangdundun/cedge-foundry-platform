import { type PlatformProjectContextFilters } from "../../projects/access/project_context_filtering.js";
import type { PlatformProjectAccessOptions } from "../../projects/platform_project_contract.js";
import { type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export type FoundryConfigAccessFilters = PlatformProjectContextFilters &
  PlatformProjectAccessOptions &
  PlatformTenantScope;
