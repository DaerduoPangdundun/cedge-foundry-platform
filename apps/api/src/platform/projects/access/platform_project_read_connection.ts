import type {PlatformTenantScope} from '../../tenancy/platform_tenant_scope.js';
import {platformTenantScope} from '../../tenancy/platform_tenant_scope.js';

export interface ProjectReadConnectionPersistencePort {
  withReadConnection?<T>(scope: PlatformTenantScope, read: () => Promise<T>): Promise<T>;
}

type Runner = <T>(scope: PlatformTenantScope, read: () => Promise<T>) => Promise<T>;
const services = new WeakMap<object, Runner>();

/** The Project factory binds its actual persistence receiver. The callback
 * retains every current authorization and metadata read. */
export function registerProjectReadConnectionService(
  service: object, persistence: ProjectReadConnectionPersistencePort | undefined,
): void {
  const runner = persistence?.withReadConnection;
  if (runner) services.set(service, runner.bind(persistence));
}

/** Reuse one tenant-scoped connection for this metadata phase. No data or
 * authorization result is retained by this adapter. */
export function withProjectReadConnection<T>(
  service: object | undefined, scope: PlatformTenantScope, read: () => Promise<T>,
): Promise<T> {
  const runner = service && services.get(service);
  return runner ? runner(platformTenantScope(scope), read) : read();
}
