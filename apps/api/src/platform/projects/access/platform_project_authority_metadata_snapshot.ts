import {AsyncLocalStorage} from "node:async_hooks";
import type {PlatformTenantScope} from "../../tenancy/platform_tenant_scope.js";
import {platformTenantScope} from "../../tenancy/platform_tenant_scope.js";

/** Internal callback scope, never an HTTP option or an authorization grant. */
export type ProjectAuthorityMetadataRequest = Readonly<{
  actor: string; organizationId: string; spaceId: string; projectId: string;
  appResourceId: string; agentResourceId: string;
}>;
export type ProjectAuthorityMetadataPersistenceRequest = ProjectAuthorityMetadataRequest & Readonly<{namespace: string}>;
export interface ProjectAuthorityMetadataPersistencePort {
  withFreshAuthorityMetadata?<T>(request: ProjectAuthorityMetadataPersistenceRequest, read: () => Promise<T>): Promise<T>;
}
type Runner = <T>(request: ProjectAuthorityMetadataRequest, read: () => Promise<T>) => Promise<T>;
const services = new WeakMap<object, Runner>();
const validId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 200 && value.trim() === value;
function capture(request: ProjectAuthorityMetadataPersistenceRequest): ProjectAuthorityMetadataPersistenceRequest {
  const value = {actor: request.actor, organizationId: request.organizationId, spaceId: request.spaceId, projectId: request.projectId,
    appResourceId: request.appResourceId, agentResourceId: request.agentResourceId, namespace: request.namespace};
  if (![value.actor, value.organizationId, value.spaceId, value.projectId, value.appResourceId, value.agentResourceId].every(validId)
    || typeof value.namespace !== "string" || value.namespace.length === 0 || value.namespace.trim() !== value.namespace
    || value.appResourceId === value.agentResourceId)
    throw new Error("The fresh authority metadata scope is invalid.");
  return Object.freeze(value);
}

/** Only the actual Project factory installs this adapter. The persistence
 * receiver and namespace are captured once, not supplied by an App request. */
export function registerProjectAuthorityMetadataService(service: object,
  persistence: ProjectAuthorityMetadataPersistencePort | undefined, namespace: string): void {
  const port = persistence?.withFreshAuthorityMetadata;
  if (port === undefined) return;
  if (typeof port !== "function") throw new Error("The fresh authority metadata service is unavailable.");
  const bound = port.bind(persistence) as NonNullable<ProjectAuthorityMetadataPersistencePort["withFreshAuthorityMetadata"]>;
  services.set(service, (request, read) => bound(capture({...request, namespace}), read));
}

/** Absent support keeps the complete legacy metadata path. This function does
 * not replace or issue principal, ACL, lifecycle or publication authorization. */
export function withProjectAuthorityMetadata<T>(service: object, request: ProjectAuthorityMetadataRequest, read: () => Promise<T>): Promise<T> {
  const runner = services.get(service);
  return runner ? runner(request, read) : read();
}

type Snapshot = {
  owner: object; request: ProjectAuthorityMetadataPersistenceRequest; phase: "open" | "closing" | "closed";
  reads: Map<string, Promise<unknown>>;
};
const snapshots = new AsyncLocalStorage<Snapshot>();

/** A metadata snapshot is not permission to act as a different principal. The
 * actual service still executes its original ACL/lifecycle checks, and checks
 * these captured scalar identities both before and after its awaited reads. */
export function assertProjectAuthorityMetadataAccess(projectId: string,
  access: PlatformTenantScope & {actor?: string}, resourceId?: string): void {
  const snapshot = snapshots.getStore();
  if (!snapshot) return;
  if (snapshot.phase !== "open") throw new Error("The fresh authority metadata scope is closed.");
  const expected = snapshot.request;
  if (projectId !== expected.projectId || access.actor !== expected.actor || access.organizationId !== expected.organizationId
    || access.spaceId !== expected.spaceId
    || resourceId !== undefined && resourceId !== expected.appResourceId && resourceId !== expected.agentResourceId)
    throw new Error("The service access is outside its fresh authority scope.");
}

/** One new snapshot per currentAuthority call. Only Project and the exact
 * App/Agent resource rows can be reused; source/file reads are outside this
 * callback. No state is retained once all metadata reads have settled. */
export async function runProjectAuthorityMetadata<T>(owner: object, request: ProjectAuthorityMetadataPersistenceRequest,
  read: () => Promise<T>): Promise<T> {
  if (snapshots.getStore()) throw new Error("Fresh authority metadata scopes cannot nest.");
  const snapshot: Snapshot = {owner, request: capture(request), phase: "open", reads: new Map()};
  return snapshots.run(snapshot, async () => {
    try {return await read();}
    finally {
      snapshot.phase = "closing";
      await Promise.allSettled([...snapshot.reads.values()]);
      snapshot.reads.clear(); snapshot.phase = "closed";
    }
  });
}

/** The ordinary no-snapshot path passes undefined so its original tenant
 * parsing/timing remains unchanged. Every snapshot consumer receives its own
 * clone; rejected reads remain rejected and cannot become successful entries. */
export async function readProjectAuthorityMetadata<T>(owner: object, namespace: string, projectId: string,
  tenantScope: PlatformTenantScope, resourceId: string | undefined,
  read: (capturedTenant?: PlatformTenantScope) => Promise<T>): Promise<T> {
  const snapshot = snapshots.getStore();
  if (!snapshot) return read();
  if (snapshot.phase !== "open") throw new Error("The fresh authority metadata scope is closed.");
  const tenant = platformTenantScope(tenantScope), expected = snapshot.request;
  if (snapshot.owner !== owner || namespace !== expected.namespace || projectId !== expected.projectId
    || tenant.organizationId !== expected.organizationId || tenant.spaceId !== expected.spaceId
    || resourceId !== undefined && resourceId !== expected.appResourceId && resourceId !== expected.agentResourceId)
    throw new Error("The metadata read is outside its fresh authority scope.");
  const key = resourceId === undefined ? "project" : "resource:" + resourceId;
  let pending = snapshot.reads.get(key);
  if (!pending) {
    const capturedTenant = Object.freeze({organizationId: expected.organizationId, spaceId: expected.spaceId});
    pending = Promise.resolve().then(() => read(capturedTenant)).then(value => structuredClone(value));
    snapshot.reads.set(key, pending);
  }
  return structuredClone(await pending) as T;
}
