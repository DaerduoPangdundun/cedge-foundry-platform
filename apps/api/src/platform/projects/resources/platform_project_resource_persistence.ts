import type {ProjectReadConnectionPersistencePort} from "../access/platform_project_read_connection.js";
import type {ProjectAuthorityMetadataPersistencePort} from "../access/platform_project_authority_metadata_snapshot.js";
import type {
  PlatformProjectOntologyResourceAccessPolicy,
  PlatformProjectOntologyResourceKind,
  PlatformProjectRecord,
  PlatformProjectResourceRecord
} from "../platform_project_contract.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export interface PlatformProjectUpsertOperation extends PlatformTenantScope {
  kind: "project.upsert";
  namespace: string;
  project: PlatformProjectRecord;
  expectedUpdatedAt?: string | null;
  /** Exact canonical head for native commands; derived role/access are not storage. */
  expectedProject?: PlatformProjectRecord;
}

export interface PlatformProjectResourceUpsertOperation extends PlatformTenantScope {
  kind: "project-resource.upsert";
  namespace: string;
  resource: PlatformProjectResourceRecord;
  expectedUpdatedAt?: string | null;
}

export interface PlatformProjectResourceDeleteOperation extends PlatformTenantScope {
  kind: "project-resource.delete";
  namespace: string;
  projectId: string;
  resourceId: string;
}

export interface PlatformProjectOntologyResourceAccessStoredPolicy {
  policy: PlatformProjectOntologyResourceAccessPolicy;
  revision: number;
  updatedAt: string;
  updatedBy: string;
}

export interface PlatformProjectOntologyResourceAccessReplaceOperation extends PlatformTenantScope {
  kind: "project-ontology-resource-access.replace";
  namespace: string;
  projectId: string;
  policy: PlatformProjectOntologyResourceAccessPolicy;
  updatedAt: string;
  updatedBy: string;
  /** Null creates the first normalized row; a number updates exactly that revision. */
  expectedRevision: number | null;
}

export interface PlatformProjectOntologyResourceAccessTarget {
  resourceKind: PlatformProjectOntologyResourceKind;
  resourceId: string;
}

export interface PlatformProjectResourceListFilters {
  /** Server-resolved project policies, applied before cursors and limits. */
  excludedResources?: Readonly<Record<string, readonly string[]>>;
  status?: string | null;
  resourceType?: string | null;
  placement?: string | null;
  referenceKind?: string | null;
  limit?: number;
  cursor?: string | null;
  /** Read from the bounded payload-free project directory projection. */
  readShape?: "directory";
  metadataKeys?: readonly string[];
  /**
   * Payload fields that are not needed by a lightweight directory/listing
   * projection. Keeping this explicit lets persistence avoid materializing
   * large embedded manifests before the route strips them from the response.
   */
  omitPayloadKeys?: readonly string[];
}

export interface PlatformProjectListFilters {
  status?: string | null;
  limit?: number;
  cursor?: string | null;
}

export interface PlatformProjectCursor {
  updatedAt: string;
  projectId: string;
}

export interface PlatformProjectResourceCursor {
  updatedAt: string;
  resourceId: string;
}

export interface PlatformProjectResourceSearchFilters extends PlatformProjectResourceListFilters {
  limitPerProject?: number;
  projectId?: string | null;
  projectIds?: readonly string[];
  query?: string | null;
}

export interface PlatformProjectResourcePersistence extends ProjectAuthorityMetadataPersistencePort, ProjectReadConnectionPersistencePort {
  supportsOntologyResourceAccessPolicies?(): Promise<boolean>;
  getOntologyResourceAccessPolicies?(
    namespace: string,
    projectId: string,
    targets: readonly PlatformProjectOntologyResourceAccessTarget[],
    tenant?: PlatformTenantScope
  ): Promise<PlatformProjectOntologyResourceAccessStoredPolicy[]>;
  getProject(
    namespace: string,
    projectId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformProjectRecord | null>;
  listProjects(
    namespace: string,
    filters?: PlatformProjectListFilters,
    tenant?: PlatformTenantScope
  ): Promise<PlatformProjectRecord[]>;
  getResource(
    namespace: string,
    projectId: string,
    resourceId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformProjectResourceRecord | null>;
  listResources(
    namespace: string,
    projectId: string,
    filters?: PlatformProjectResourceListFilters,
    tenant?: PlatformTenantScope
  ): Promise<PlatformProjectResourceRecord[]>;
  searchResources?(
    namespace: string,
    filters?: PlatformProjectResourceSearchFilters,
    tenant?: PlatformTenantScope
  ): Promise<PlatformProjectResourceRecord[]>;
}

const CURSOR_RE = /^[A-Za-z0-9_-]+$/;

export function encodeProjectCursor(project: Pick<PlatformProjectRecord, "updatedAt" | "projectId">): string {
  return encodeBase64Url(JSON.stringify({ updatedAt: project.updatedAt, projectId: project.projectId }));
}

export function decodeProjectCursor(cursor: string): PlatformProjectCursor {
  try {
    if (!cursor || !CURSOR_RE.test(cursor)) throw new Error("invalid cursor encoding");
    const parsed = JSON.parse(decodeBase64Url(cursor)) as Partial<PlatformProjectCursor>;
    if (
      typeof parsed.updatedAt !== "string" ||
      !parsed.updatedAt ||
      typeof parsed.projectId !== "string" ||
      !parsed.projectId
    ) {
      throw new Error("invalid cursor payload");
    }
    return { updatedAt: parsed.updatedAt, projectId: parsed.projectId };
  } catch {
    throw new Error("invalid project cursor");
  }
}

export function compareProjectCursor(
  project: Pick<PlatformProjectRecord, "updatedAt" | "projectId">,
  cursor: PlatformProjectCursor
): number {
  return cursor.updatedAt.localeCompare(project.updatedAt) || cursor.projectId.localeCompare(project.projectId);
}

export function projectIsAfterCursor(
  project: Pick<PlatformProjectRecord, "updatedAt" | "projectId">,
  cursor: PlatformProjectCursor
): boolean {
  return compareProjectCursor(project, cursor) > 0;
}

export function encodeProjectResourceCursor(resource: Pick<PlatformProjectResourceRecord, "updatedAt" | "resourceId">): string {
  return encodeBase64Url(JSON.stringify({ updatedAt: resource.updatedAt, resourceId: resource.resourceId }));
}

export function decodeProjectResourceCursor(cursor: string): PlatformProjectResourceCursor {
  try {
    if (!cursor || !CURSOR_RE.test(cursor)) throw new Error("invalid cursor encoding");
    const parsed = JSON.parse(decodeBase64Url(cursor)) as Partial<PlatformProjectResourceCursor>;
    if (
      typeof parsed.updatedAt !== "string" ||
      !parsed.updatedAt ||
      typeof parsed.resourceId !== "string" ||
      !parsed.resourceId
    ) {
      throw new Error("invalid cursor payload");
    }
    return { updatedAt: parsed.updatedAt, resourceId: parsed.resourceId };
  } catch {
    throw new Error("invalid project resource cursor");
  }
}

export function compareProjectResourceCursor(
  resource: Pick<PlatformProjectResourceRecord, "updatedAt" | "resourceId">,
  cursor: PlatformProjectResourceCursor
): number {
  return cursor.updatedAt.localeCompare(resource.updatedAt) || cursor.resourceId.localeCompare(resource.resourceId);
}

export function projectResourceIsAfterCursor(
  resource: Pick<PlatformProjectResourceRecord, "updatedAt" | "resourceId">,
  cursor: PlatformProjectResourceCursor
): boolean {
  return compareProjectResourceCursor(resource, cursor) > 0;
}

function encodeBase64Url(value: string): string {
  return Buffer.from(value, "utf8").toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function decodeBase64Url(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="), "base64").toString("utf8");
}
