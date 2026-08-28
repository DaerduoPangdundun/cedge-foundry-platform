import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

export type PlatformResourceScope = "platform" | "project";
export type PlatformResourceLifecycle = "mutable" | "versioned" | "append_only";
export type PlatformResourceStatus = "active" | "draft" | "archived" | "deleted";
export type PlatformResourceChangeKind = "created" | "updated" | "archived" | "restored";

export interface PlatformResourceKindDefinition extends PlatformTenantScope {
  namespace: string;
  kindId: string;
  displayName: string;
  description?: string;
  scope: PlatformResourceScope;
  lifecycle: PlatformResourceLifecycle;
  currentSchemaVersion: number;
  jsonSchema?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  updatedAt?: string;
}

export interface PlatformResourceRecord<T = unknown> extends PlatformTenantScope {
  namespace: string;
  resourceId: string;
  kindId: string;
  projectId?: string;
  name: string;
  status: PlatformResourceStatus;
  schemaVersion: number;
  revision: number;
  body: T;
  metadata: Record<string, unknown>;
  createdAt: string;
  createdBy?: string;
  updatedAt: string;
  updatedBy?: string;
  archivedAt?: string;
}

export interface PlatformResourceUpsert<T = unknown> extends PlatformTenantScope {
  namespace: string;
  resourceId: string;
  kindId: string;
  projectId?: string;
  name: string;
  status?: PlatformResourceStatus;
  schemaVersion: number;
  body: T;
  metadata?: Record<string, unknown>;
  changedAt: string;
  changedBy?: string;
  changeKind?: PlatformResourceChangeKind;
}

export interface PlatformResourceCursor {
  updatedAt: string;
  resourceId: string;
}

export interface PlatformResourceListOptions extends PlatformTenantScope {
  namespace: string;
  kindId?: string;
  projectId?: string;
  status?: PlatformResourceStatus;
  bodyContains?: Record<string, unknown>;
  limit?: number;
  cursor?: PlatformResourceCursor;
}

export interface PlatformResourcePage<T = unknown> {
  resources: PlatformResourceRecord<T>[];
  nextCursor?: PlatformResourceCursor;
}

export interface PlatformResourceVersionRecord<T = unknown> extends PlatformTenantScope {
  namespace: string;
  resourceId: string;
  revision: number;
  kindId: string;
  projectId?: string;
  name: string;
  status: PlatformResourceStatus;
  schemaVersion: number;
  body: T;
  metadata: Record<string, unknown>;
  changeKind: PlatformResourceChangeKind;
  changedAt: string;
  changedBy?: string;
}

export interface PlatformResourceVersionCursor {
  revision: number;
}

export interface PlatformResourceVersionListOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: PlatformResourceVersionCursor;
}

export interface PlatformResourceVersionPage<T = unknown> {
  versions: PlatformResourceVersionRecord<T>[];
  nextCursor?: PlatformResourceVersionCursor;
}

export type PlatformResourceRelationDirection = "outgoing" | "incoming";

export interface PlatformResourceRelationUpsert extends PlatformTenantScope {
  namespace: string;
  relationId: string;
  relationKind: string;
  sourceResourceId: string;
  targetResourceId: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
  createdBy?: string;
}

export interface PlatformResourceRelationRecord extends PlatformTenantScope {
  namespace: string;
  relationId: string;
  relationKind: string;
  sourceResourceId: string;
  targetResourceId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  createdBy?: string;
}

export interface PlatformResourceRelationCursor {
  relationKind: string;
  otherResourceId: string;
}

export interface PlatformResourceRelationListOptions extends PlatformTenantScope {
  namespace: string;
  resourceId: string;
  direction: PlatformResourceRelationDirection;
  relationKind?: string;
  limit?: number;
  cursor?: PlatformResourceRelationCursor;
}

export interface PlatformResourceRelationPage {
  relations: PlatformResourceRelationRecord[];
  nextCursor?: PlatformResourceRelationCursor;
}

export interface PlatformResourceKernelPersistence {
  registerKind(definition: PlatformResourceKindDefinition): Promise<void>;
  getKind(
    namespace: string,
    kindId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformResourceKindDefinition | null>;
  upsertResource<T>(resource: PlatformResourceUpsert<T>): Promise<PlatformResourceRecord<T>>;
  upsertResources<T>(resources: PlatformResourceUpsert<T>[]): Promise<void>;
  getResource<T>(
    namespace: string,
    resourceId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformResourceRecord<T> | null>;
  listResources<T>(options: PlatformResourceListOptions): Promise<PlatformResourcePage<T>>;
  getResourceVersion<T>(
    namespace: string,
    resourceId: string,
    revision: number,
    tenant?: PlatformTenantScope
  ): Promise<PlatformResourceVersionRecord<T> | null>;
  listResourceVersions<T>(
    namespace: string,
    resourceId: string,
    options?: PlatformResourceVersionListOptions
  ): Promise<PlatformResourceVersionPage<T>>;
  upsertRelation(relation: PlatformResourceRelationUpsert): Promise<PlatformResourceRelationRecord>;
  deleteRelation(
    namespace: string,
    relationId: string,
    tenant?: PlatformTenantScope
  ): Promise<boolean>;
  listRelations(options: PlatformResourceRelationListOptions): Promise<PlatformResourceRelationPage>;
}

const RESOURCE_KIND_ID_PATTERN = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/;

export function assertPlatformResourceKindDefinition(
  definition: PlatformResourceKindDefinition
): PlatformResourceKindDefinition {
  if (!RESOURCE_KIND_ID_PATTERN.test(definition.kindId)) {
    throw new Error(`invalid platform resource kind id: ${definition.kindId}`);
  }
  if (!definition.namespace.trim()) throw new Error("platform resource kind namespace is required");
  if (!definition.displayName.trim()) throw new Error("platform resource kind display name is required");
  if (!Number.isInteger(definition.currentSchemaVersion) || definition.currentSchemaVersion < 1) {
    throw new Error("platform resource kind schema version must be a positive integer");
  }
  return definition;
}

export function assertPlatformResourceUpsert<T>(resource: PlatformResourceUpsert<T>): PlatformResourceUpsert<T> {
  if (!resource.namespace.trim()) throw new Error("platform resource namespace is required");
  if (!resource.resourceId.trim()) throw new Error("platform resource id is required");
  if (!RESOURCE_KIND_ID_PATTERN.test(resource.kindId)) {
    throw new Error(`invalid platform resource kind id: ${resource.kindId}`);
  }
  if (!resource.name.trim()) throw new Error("platform resource name is required");
  if (!Number.isInteger(resource.schemaVersion) || resource.schemaVersion < 1) {
    throw new Error("platform resource schema version must be a positive integer");
  }
  if (resource.body === undefined) throw new Error("platform resource body is required");
  return resource;
}

export function assertPlatformResourceRelationUpsert(
  relation: PlatformResourceRelationUpsert
): PlatformResourceRelationUpsert {
  if (!relation.namespace.trim()) throw new Error("platform resource relation namespace is required");
  if (!relation.relationId.trim()) throw new Error("platform resource relation id is required");
  if (!RESOURCE_KIND_ID_PATTERN.test(relation.relationKind)) {
    throw new Error(`invalid platform resource relation kind: ${relation.relationKind}`);
  }
  if (!relation.sourceResourceId.trim()) throw new Error("platform resource relation source id is required");
  if (!relation.targetResourceId.trim()) throw new Error("platform resource relation target id is required");
  if (relation.sourceResourceId === relation.targetResourceId) {
    throw new Error("platform resource relation cannot point to itself");
  }
  if (!Number.isFinite(Date.parse(relation.createdAt))) {
    throw new Error("platform resource relation createdAt must be an ISO timestamp");
  }
  return relation;
}
