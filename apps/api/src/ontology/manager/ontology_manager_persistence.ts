import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export interface OntologyManagerStateKey extends PlatformTenantScope {
  namespace: string;
  recordType: string;
  recordId: string;
}

export interface OntologyManagerStateWrite<T> extends OntologyManagerStateKey {
  projectId: string;
  payload: T;
  updatedAt: string;
  updatedBy: string;
}

export interface PlatformOntologyManagerPersistence {
  getState<T>(key: OntologyManagerStateKey): Promise<T | null>;
  upsertState<T>(state: OntologyManagerStateWrite<T>): Promise<void>;
}
