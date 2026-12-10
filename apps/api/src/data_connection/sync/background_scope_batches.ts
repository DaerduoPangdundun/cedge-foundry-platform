import type { DataConnectionProjectScope, DataConnectionTenantScope } from "../scope/project_scope.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type {
  DataConnectionAuditPersistence,
  DataConnectionBackgroundScopeReader,
  DataConnectionBackgroundWorkerKind
} from "../storage/data_connection_audit_persistence.js";

const MAX_BACKGROUND_SCOPES_PER_BATCH = 8;
export const DATA_CONNECTION_BACKGROUND_SCOPE_CONCURRENCY = 4;

export function dataConnectionBackgroundScopeReader(
  audit: DataConnectionAuditPersistence | undefined,
  namespace: string | undefined,
  kind: DataConnectionBackgroundWorkerKind
): DataConnectionBackgroundScopeReader | undefined {
  const read = audit?.listBackgroundScopesPage?.bind(audit);
  return read && ((options) => read(persistenceNamespace(namespace), kind, options));
}

export function createDataConnectionBackgroundScopeBatch<T extends DataConnectionProjectScope | undefined>(
  fallback: T,
  listScopes?: DataConnectionBackgroundScopeReader
): (budget: number) => Promise<Array<{ scope: T | DataConnectionTenantScope; limit: number }>> {
  let cursor: DataConnectionTenantScope | undefined;
  return async (budget) => {
    if (!listScopes) return [{ scope: fallback, limit: budget }];

    const limit = Math.min(budget, MAX_BACKGROUND_SCOPES_PER_BATCH);
    let page = await listScopes({ limit, ...(cursor ? { cursor } : {}) });
    if (!page.scopes.length && cursor) page = await listScopes({ limit });
    cursor = page.nextCursor;

    // Each visited scope gets capacity, even if another scope has a large backlog.
    const count = page.scopes.length;
    return page.scopes.map((scope, index) => ({
      scope,
      limit: Math.floor(budget / count) + Number(index < budget % count)
    }));
  };
}
