import type {FreeApplicationJob, FreeApplicationJobScope} from "../../platform/applications/jobs/free_application_job_contract.js";
import type {ResolvedPlatformTenantScope} from "../../platform/tenancy/platform_tenant_scope.js";

export type FreeApplicationAnalysisQueue = {scope:FreeApplicationJobScope;jobs:FreeApplicationJob[]};

/** Mutable, bounded task receipts. No tool payloads, CAD geometry or version snapshots belong here. */
export interface PlatformFreeApplicationAnalysisPersistence {
  readQueue(namespace:string,scope:FreeApplicationJobScope):Promise<FreeApplicationAnalysisQueue|null>;
  saveQueue(namespace:string,queue:FreeApplicationAnalysisQueue):Promise<void>;
  listTenantScopes(namespace:string):Promise<ResolvedPlatformTenantScope[]>;
  listPendingScopes(namespace:string,tenant:ResolvedPlatformTenantScope):Promise<FreeApplicationJobScope[]>;
}
