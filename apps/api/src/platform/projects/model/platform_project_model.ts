import { randomUUID } from "node:crypto";
import { normalizeProjectResourceReadAccess } from "../resources/platform_project_resource_read_access.js";
import { RUNTIME_NOTEPAD_RESOURCE_TYPE } from "#shared/projects";
import { normalizeCadProjectUnitPolicyUpdate } from "#shared/projects";
import { parseNotepadDocumentContentEnvelope } from "#shared/notepad";
import {
  VERTEX_GRAPH_RESOURCE_TYPE,
  parseVertexGraphDocumentEnvelope
} from "#shared/vertex";
import {
  platformDatasetKernelMetadataFromProjectResourceFileBranch,
  platformDatasetKernelReadModelFromProjectResourceFileBranches,
  platformDatasetKernelReadModelFromProjectResourceFileTransactions,
  platformDatasetKernelReadModelFromProjectResourceFiles,
  platformDatasetKernelReadModelFromTransactionProjectionPlan,
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelProjectResourceFileStorageMetadata as projectResourceFileStorageMetadata,
  platformDatasetKernelProjectResourceFileWithActiveView,
  platformDatasetKernelSchemaGovernanceFromProjectResourceFiles,
  platformDatasetKernelTransactionProjectionPlan,
  platformDatasetKernelTransactionFromProjectResourceFileCompaction,
  platformDatasetKernelTransactionFromProjectResourceFile,
  type PlatformDatasetKernelActiveView,
  type PlatformDatasetKernelProjectionPublishReceipt,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type {
  PlatformProjectCreateRequest,
  PlatformProjectListResponse,
  PlatformProjectMemberListResponse,
  PlatformProjectMemberRecord,
  PlatformProjectMemberUpdateRequest,
  PlatformProjectOntologyCapability,
  PlatformProjectOntologyResourceAccessPolicy,
  PlatformProjectOntologyResourceCapability,
  PlatformProjectOntologyResourceKind,
  PlatformProjectRecord,
  PlatformProjectResourceAction,
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceFileCompactionResponse,
  PlatformProjectResourceFileBranchListResponse,
  PlatformProjectResourceFileBranchRecord,
  PlatformProjectResourceFileBranchResponse,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceFileResponse,
  PlatformProjectResourceFileStorageKernelMetadata,
  PlatformProjectResourceFileTransactionRecord,
  PlatformProjectResourceFileTransactionResponse,
  PlatformProjectResourceFileWriteResponse,
  PlatformProjectResourceKind,
  PlatformProjectResourceListResponse,
  PlatformProjectResourcePlacement,
  PlatformProjectResourceRecord,
  PlatformProjectResourceReference,
  PlatformProjectResourceResponse,
  PlatformProjectResourceStatus,
  PlatformProjectResourceTypeDescriptor,
  PlatformProjectResourceTypeListResponse,
  PlatformProjectResourceUpdateRequest,
  PlatformProjectResponse,
  PlatformProjectUpdateRequest,
  PlatformProjectRole,
  PlatformProjectStatus
} from "../platform_project_contract.js";
import {
  PLATFORM_PROJECT_ONTOLOGY_CAPABILITIES,
  PLATFORM_PROJECT_ONTOLOGY_RESOURCE_CAPABILITIES,
  PLATFORM_PROJECT_ONTOLOGY_RESOURCE_KINDS
} from "#shared/projects";
import { pageEnvelope } from "#shared";
import {
  normalizeProjectResourceFileNames,
  normalizeUploadedProjectResourceFiles,
  projectResourceFileMetadata
} from "../files/platform_project_resource_file_model.js";
import type { PlatformProjectResourceFileBlob } from "../files/platform_project_resource_file_persistence.js";
import { PlatformProjectError } from "./platform_project_errors.js";

const SAFE_ID_RE = /^[a-zA-Z0-9_.:-]+$/;
const RESOURCE_KINDS: PlatformProjectResourceKind[] = ["folder", "file", "repository", "workspace", "link"];
const MUTABLE_RESOURCE_STATUSES: PlatformProjectResourceStatus[] = ["draft", "active", "archived"];
const PROJECT_STATUSES: PlatformProjectStatus[] = ["active", "archived"];
const PROJECT_MEMBER_ROLES: PlatformProjectRole[] = ["owner", "member", "viewer"];
const PROJECT_ROLE_RANK: Record<PlatformProjectRole, number> = {
  viewer: 1,
  member: 2,
  owner: 3
};
export const PROJECT_ONTOLOGY_RESOURCE_ACCESS_MAX_POLICIES = 10_000;
export const PROJECT_ONTOLOGY_RESOURCE_ACCESS_MAX_GRANTS = 250;
const PROJECT_ONTOLOGY_RESOURCE_ACCESS_ID_MAX_LENGTH = 512;

export interface ProjectAccessPrincipal {
  actor?: string;
  groups?: string[];
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function nextProjectUpdateTimestamp(previous: string, candidate = nowIso()): string {
  const previousMs = Date.parse(previous);
  const candidateMs = Date.parse(candidate);
  if (!Number.isFinite(previousMs) || !Number.isFinite(candidateMs) || candidateMs > previousMs) return candidate;
  return new Date(previousMs + 1).toISOString();
}

export function assertSafeId(value: string, message: string): void {
  if (!value || !SAFE_ID_RE.test(value)) {
    throw new PlatformProjectError(message, 400);
  }
}

export function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function slugValue(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "item";
}

export function boundedLimit(value: unknown, fallback = 100): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Math.max(1, Math.min(Number.isFinite(parsed) ? Math.floor(parsed) : fallback, 500));
}

export function normalizeStatus(value: unknown): PlatformProjectStatus | undefined {
  return PROJECT_STATUSES.includes(value as PlatformProjectStatus) ? value as PlatformProjectStatus : undefined;
}

export function normalizeProjectRole(value: unknown): PlatformProjectRole | undefined {
  return PROJECT_MEMBER_ROLES.includes(value as PlatformProjectRole) ? value as PlatformProjectRole : undefined;
}

export function normalizeResourceStatus(value: unknown): PlatformProjectResourceStatus | undefined {
  return MUTABLE_RESOURCE_STATUSES.includes(value as PlatformProjectResourceStatus) ? value as PlatformProjectResourceStatus : undefined;
}

export function normalizeResourceKind(value: unknown): PlatformProjectResourceKind {
  return RESOURCE_KINDS.includes(value as PlatformProjectResourceKind) ? value as PlatformProjectResourceKind : "file";
}

export function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean)));
}

export function normalizeMetadata(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function normalizeResourceMetadata(
  resourceType: string,
  value: unknown
): Record<string, unknown> | undefined {
  const metadata = normalizeMetadata(value);
  if (resourceType === VERTEX_GRAPH_RESOURCE_TYPE) {
    if (!metadata) {
      throw new PlatformProjectError("runtime-vertex-graph metadata.content is required", 400);
    }
    const content = parseVertexGraphDocumentEnvelope(metadata.content);
    if (!content) {
      throw new PlatformProjectError("runtime-vertex-graph metadata.content must use the current Vertex graph contract", 400);
    }
    return { ...metadata, content };
  }
  if (resourceType !== RUNTIME_NOTEPAD_RESOURCE_TYPE) return metadata;
  if (!metadata) {
    throw new PlatformProjectError("runtime-notepad metadata.content is required", 400);
  }
  if ("body" in metadata || "markdown" in metadata) {
    throw new PlatformProjectError("runtime-notepad legacy metadata fields are not supported", 400);
  }
  const content = parseNotepadDocumentContentEnvelope(metadata.content);
  if (!content) {
    throw new PlatformProjectError("runtime-notepad metadata.content must use the current Notepad document contract", 400);
  }
  return { ...metadata, content };
}

export function normalizeProjectMembers(value: unknown, owner: string, at: string): PlatformProjectMemberRecord[] {
  const members = new Map<string, PlatformProjectMemberRecord>();
  members.set(owner, {
    principalId: owner,
    role: "owner",
    addedAt: at,
    addedBy: owner
  });
  if (!Array.isArray(value)) return Array.from(members.values());
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const candidate = item as Record<string, unknown>;
    const principalId = textValue(candidate.principalId);
    if (!principalId) continue;
    const role = normalizeProjectRole(candidate.role) ?? "viewer";
    members.set(principalId, {
      principalId,
      ...(textValue(candidate.displayName) ? { displayName: textValue(candidate.displayName) } : {}),
      role,
      ...(normalizeProjectOntologyCapabilities(candidate.capabilities).length
        ? { capabilities: normalizeProjectOntologyCapabilities(candidate.capabilities) }
        : {}),
      addedAt: textValue(candidate.addedAt) ?? at,
      addedBy: textValue(candidate.addedBy) ?? owner
    });
  }
  members.set(owner, {
    ...(members.get(owner) ?? {
      principalId: owner,
      addedAt: at,
      addedBy: owner
    }),
    role: "owner"
  });
  return Array.from(members.values());
}

export function normalizeProjectOntologyCapabilities(value: unknown): PlatformProjectOntologyCapability[] {
  if (!Array.isArray(value)) return [];
  const allowed = new Set<string>(PLATFORM_PROJECT_ONTOLOGY_CAPABILITIES);
  return Array.from(new Set(value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim().toLowerCase())
    .filter((item): item is PlatformProjectOntologyCapability => allowed.has(item))));
}

export function normalizeProjectOntologyResourceAccess(
  value: unknown
): PlatformProjectOntologyResourceAccessPolicy[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new PlatformProjectError("ontology resource access policies must be an array", 400);
  if (value.length > PROJECT_ONTOLOGY_RESOURCE_ACCESS_MAX_POLICIES) {
    throw new PlatformProjectError("ontology resource access policy limit exceeded", 400);
  }
  const policies = new Map<string, PlatformProjectOntologyResourceAccessPolicy>();
  const allowedKinds = new Set<string>(PLATFORM_PROJECT_ONTOLOGY_RESOURCE_KINDS);
  const allowedCapabilities = new Set<string>(PLATFORM_PROJECT_ONTOLOGY_RESOURCE_CAPABILITIES);
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new PlatformProjectError("ontology resource access policy is invalid", 400);
    }
    const candidate = item as Record<string, unknown>;
    const resourceKind = textValue(candidate.resourceKind)?.toLowerCase();
    const resourceId = textValue(candidate.resourceId);
    const inheritance = textValue(candidate.inheritance)?.toLowerCase();
    if (!resourceKind || !allowedKinds.has(resourceKind) || !resourceId
      || resourceId.length > PROJECT_ONTOLOGY_RESOURCE_ACCESS_ID_MAX_LENGTH || !SAFE_ID_RE.test(resourceId)) {
      throw new PlatformProjectError("ontology resource access target is invalid", 400);
    }
    if (inheritance !== "project" && inheritance !== "restricted") {
      throw new PlatformProjectError("ontology resource access inheritance is invalid", 400);
    }
    if (!Array.isArray(candidate.grants)) {
      throw new PlatformProjectError("ontology resource access grants must be an array", 400);
    }
    if (candidate.grants.length > PROJECT_ONTOLOGY_RESOURCE_ACCESS_MAX_GRANTS) {
      throw new PlatformProjectError("ontology resource access grant limit exceeded", 400);
    }
    const grants = new Map<string, { principalId: string; capabilities: PlatformProjectOntologyResourceCapability[] }>();
    for (const grantValue of candidate.grants) {
      if (!grantValue || typeof grantValue !== "object" || Array.isArray(grantValue)) {
        throw new PlatformProjectError("ontology resource access grant is invalid", 400);
      }
      const grant = grantValue as Record<string, unknown>;
      const principalId = textValue(grant.principalId);
      if (!principalId || principalId.length > PROJECT_ONTOLOGY_RESOURCE_ACCESS_ID_MAX_LENGTH
        || /[\r\n]/.test(principalId) || !Array.isArray(grant.capabilities)) {
        throw new PlatformProjectError("ontology resource access principal is invalid", 400);
      }
      const capabilities = Array.from(new Set(grant.capabilities
        .filter((capability): capability is string => typeof capability === "string")
        .map((capability) => capability.trim().toLowerCase())
        .filter((capability): capability is PlatformProjectOntologyResourceCapability => allowedCapabilities.has(capability))));
      if (capabilities.some((capability) => capability !== "view") && !capabilities.includes("view")) {
        capabilities.unshift("view");
      }
      if (!capabilities.length) continue;
      grants.set(principalId.toLowerCase(), { principalId, capabilities });
    }
    policies.set(`${resourceKind}\u0000${resourceId.toLowerCase()}`, {
      resourceKind: resourceKind as PlatformProjectOntologyResourceKind,
      resourceId,
      inheritance,
      grants: inheritance === "restricted" ? Array.from(grants.values()) : []
    });
  }
  return Array.from(policies.values());
}

function normalizeFileCount(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : undefined;
}

function normalizeWebLinkUrl(value: unknown): string {
  const raw = textValue(value);
  if (!raw) throw new PlatformProjectError("web link URL is required", 400);
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("unsupported protocol");
    }
    return url.href;
  } catch {
    throw new PlatformProjectError("web link URL must be a valid http(s) URL", 400);
  }
}

function isWebLinkResource(resourceType: string, kind: PlatformProjectResourceKind): boolean {
  return resourceType === "web-link" || kind === "link";
}

function normalizeResourcePlacement(value: unknown): PlatformProjectResourcePlacement {
  if (value === undefined || value === null || value === "") return "files";
  if (value === "files" || value === "autosaved" || value === "reference") return value;
  throw new PlatformProjectError("invalid project resource placement", 400);
}

function normalizeResourceReference(value: unknown): PlatformProjectResourceReference {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new PlatformProjectError("project resource reference is required", 400);
  }
  const record = value as Record<string, unknown>;
  if (record.kind === "file") {
    const projectId = textValue(record.projectId);
    const resourceId = textValue(record.resourceId);
    if (!projectId || !resourceId) {
      throw new PlatformProjectError("file reference projectId and resourceId are required", 400);
    }
    assertSafeId(projectId, "invalid referenced project id");
    assertSafeId(resourceId, "invalid referenced resource id");
    return { kind: "file", projectId, resourceId };
  }
  if (record.kind === "external") {
    return { kind: "external", url: normalizeWebLinkUrl(record.url) };
  }
  throw new PlatformProjectError("invalid project resource reference kind", 400);
}

export function assertResourceFilesAvailable(resource: PlatformProjectResourceRecord): void {
  if (resource.status === "archived") {
    throw new PlatformProjectError("resource archived", 410);
  }
  if (resource.status === "deleted") {
    throw new PlatformProjectError("resource not found", 404);
  }
}

export function withoutResourceFileReferences(resource: PlatformProjectResourceRecord): PlatformProjectResourceRecord {
  const next = { ...resource };
  delete next.fileCount;
  delete next.fileNames;
  delete next.files;
  return next;
}

export function withoutInlineResourceFiles(resource: PlatformProjectResourceRecord): PlatformProjectResourceRecord {
  if (!resource.files?.length) return resource;
  const next = { ...resource };
  delete next.files;
  return next;
}

export function projectActor(requestActor: unknown): string {
  const actor = textValue(requestActor);
  if (!actor) throw new PlatformProjectError("project mutation verified actor is required", 401);
  return actor;
}

function sameProjectPrincipal(left: string | undefined, right: string | undefined): boolean {
  return Boolean(left && right && left.toLowerCase() === right.toLowerCase());
}

export function projectPrincipalRole(
  project: PlatformProjectRecord,
  principal: string | ProjectAccessPrincipal
): PlatformProjectRole | null {
  const principalIds = projectAccessPrincipalIds(principal);
  let matchedRole: PlatformProjectRole | null = null;
  for (const member of project.members) {
    const memberId = member.principalId.toLowerCase();
    if (!principalIds.has(member.principalId) && !principalIds.has(memberId)) continue;
    if (!matchedRole || PROJECT_ROLE_RANK[member.role] > PROJECT_ROLE_RANK[matchedRole]) {
      matchedRole = member.role;
    }
  }
  return matchedRole;
}

export function projectPrincipalOntologyCapabilities(
  project: PlatformProjectRecord,
  principal: string | ProjectAccessPrincipal
): Set<PlatformProjectOntologyCapability> {
  const principalIds = projectAccessPrincipalIds(principal);
  const capabilities = new Set<PlatformProjectOntologyCapability>();
  let owner = false;
  for (const member of project.members) {
    const memberId = member.principalId.toLowerCase();
    if (!principalIds.has(member.principalId) && !principalIds.has(memberId)) continue;
    if (member.role === "owner") owner = true;
    for (const capability of member.capabilities ?? []) capabilities.add(capability);
  }
  if (owner) {
    for (const capability of PLATFORM_PROJECT_ONTOLOGY_CAPABILITIES) capabilities.add(capability);
  }
  return capabilities;
}

export function projectPrincipalOntologyResourceCapabilities(
  project: PlatformProjectRecord,
  principal: string | ProjectAccessPrincipal,
  resource: { resourceKind: PlatformProjectOntologyResourceKind; resourceId: string }
): Set<PlatformProjectOntologyResourceCapability> {
  const policy = project.ontologyResourceAccess?.find((candidate) =>
    candidate.resourceKind === resource.resourceKind
    && candidate.resourceId.toLowerCase() === resource.resourceId.trim().toLowerCase()
  );
  if (!policy || policy.inheritance === "project") {
    return new Set<PlatformProjectOntologyResourceCapability>([
      "view",
      ...projectPrincipalOntologyCapabilities(project, principal)
    ]);
  }
  const principalIds = projectAccessPrincipalIds(principal);
  const capabilities = new Set<PlatformProjectOntologyResourceCapability>();
  for (const grant of policy.grants) {
    if (!principalIds.has(grant.principalId) && !principalIds.has(grant.principalId.toLowerCase())) continue;
    for (const capability of grant.capabilities) capabilities.add(capability);
  }
  return capabilities;
}

export function projectAccessPrincipalIds(principal: string | ProjectAccessPrincipal): Set<string> {
  const values = typeof principal === "string"
    ? [principal]
    : [principal.actor, ...(principal.groups ?? [])];
  const ids = new Set<string>();
  for (const value of values) {
    const text = textValue(value);
    if (!text) continue;
    ids.add(text);
    ids.add(text.toLowerCase());
  }
  return ids;
}

export function projectHasMemberPrincipal(
  project: PlatformProjectRecord,
  principal: string | ProjectAccessPrincipal
): boolean {
  return projectPrincipalRole(project, principal) !== null;
}

export function assertProjectResourcePermission(
  project: PlatformProjectRecord,
  principal: string | ProjectAccessPrincipal,
  action: PlatformProjectResourceAction
): void {
  const role = projectPrincipalRole(project, principal);
  if (action === "read" && (role === "owner" || role === "member" || role === "viewer")) return;
  if (role === "owner" || role === "member") return;
  throw new PlatformProjectError(`project resource ${action} is forbidden`, 403);
}

export function assertProjectMemberManagementPermission(
  project: PlatformProjectRecord,
  principal: string | ProjectAccessPrincipal
): void {
  if (projectPrincipalRole(project, principal) === "owner") return;
  throw new PlatformProjectError("project member management is forbidden", 403);
}

function projectOwnerCount(members: PlatformProjectMemberRecord[]): number {
  return members.filter((member) => member.role === "owner").length;
}

function projectMemberByPrincipal(
  members: PlatformProjectMemberRecord[],
  principalId: string
): PlatformProjectMemberRecord | undefined {
  return members.find((member) => sameProjectPrincipal(member.principalId, principalId));
}

function normalizedProjectPrincipalId(value: unknown): string {
  const principalId = textValue(value);
  if (!principalId) throw new PlatformProjectError("project member principal is required", 400);
  if (/[\r\n]/.test(principalId)) throw new PlatformProjectError("invalid project member principal", 400);
  return principalId;
}

function hydrateProjectRecord(project: PlatformProjectRecord): PlatformProjectRecord {
  const createdBy = textValue(project.createdBy) ?? "platform-admin";
  const createdAt = textValue(project.createdAt) ?? nowIso();
  return {
    ...project,
    role: normalizeProjectRole(project.role) ?? "owner",
    members: normalizeProjectMembers(project.members, createdBy, createdAt),
    ...(normalizeProjectOntologyResourceAccess(project.ontologyResourceAccess).length
      ? { ontologyResourceAccess: normalizeProjectOntologyResourceAccess(project.ontologyResourceAccess) }
      : { ontologyResourceAccess: undefined })
  };
}

function projectIdFromName(name: string): string {
  return `project-${slugValue(name)}-${randomUUID().slice(0, 8)}`;
}

function resourceIdFromName(projectId: string, resourceType: string, name: string): string {
  return `${projectId}-${slugValue(resourceType || name)}-${randomUUID().slice(0, 8)}`;
}

export function projectListResponse(
  projects: PlatformProjectRecord[],
  options: { limit?: number; nextCursor?: string } = {}
): PlatformProjectListResponse {
  const hydratedProjects = projects.map((project) => hydrateProjectRecord(project));
  return {
    ok: true,
    kind: "platform_projects",
    generatedAt: nowIso(),
    total: hydratedProjects.length,
    ...pageEnvelope(hydratedProjects, options.limit ?? 100, options.nextCursor)
  };
}

export function projectResponse(project: PlatformProjectRecord | null): PlatformProjectResponse {
  return {
    ok: true,
    kind: "platform_project",
    generatedAt: nowIso(),
    project: project ? hydrateProjectRecord(project) : null
  };
}

export function projectMemberListResponse(members: PlatformProjectMemberRecord[]): PlatformProjectMemberListResponse {
  return {
    ok: true,
    kind: "platform_project_members",
    generatedAt: nowIso(),
    total: members.length,
    members
  };
}

export function resourceListResponse(
  resources: PlatformProjectResourceRecord[],
  options: { limit?: number; nextCursor?: string } = {}
): PlatformProjectResourceListResponse {
  return {
    ok: true,
    kind: "platform_project_resources",
    generatedAt: nowIso(),
    total: resources.length,
    ...pageEnvelope(resources, options.limit ?? 100, options.nextCursor)
  };
}

export function resourceTypeListResponse(resourceTypes: PlatformProjectResourceTypeDescriptor[]): PlatformProjectResourceTypeListResponse {
  return {
    ok: true,
    kind: "platform_project_resource_types",
    generatedAt: nowIso(),
    total: resourceTypes.length,
    resourceTypes: resourceTypes.map((resourceType) => ({
      ...resourceType,
      ...(resourceType.keywords ? { keywords: [...resourceType.keywords] } : {}),
      actions: { ...resourceType.actions }
    }))
  };
}

interface ResourceResponseOptions {
  writeProjection?: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt?: PlatformDatasetKernelProjectionPublishReceipt;
  activeView?: PlatformDatasetKernelActiveView;
}

type ResourceWriteResponseOptions =
  Omit<ResourceResponseOptions, "writeProjection"> & {
    writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  };

export function resourceResponse(
  resource: PlatformProjectResourceRecord,
  options: ResourceResponseOptions = {}
): PlatformProjectResourceResponse {
  return {
    ok: true,
    kind: "platform_project_resource",
    generatedAt: nowIso(),
    resource,
    ...(options.writeProjection ? { writeProjection: options.writeProjection } : {}),
    ...(options.publishReceipt ? { publishReceipt: options.publishReceipt } : {}),
    ...(options.activeView ? { activeView: options.activeView } : {})
  };
}

export function resourceWriteResponse(
  resource: PlatformProjectResourceRecord,
  options: ResourceWriteResponseOptions
): PlatformProjectResourceResponse {
  return resourceResponse(resource, options);
}

interface ResourceFileListPage {
  files: PlatformProjectResourceFileRecord[];
  total: number;
  totalMode?: "exact" | "lower_bound";
  limit: number;
  nextCursor?: string;
  branchName?: string;
  fallbackBranchNames?: string[];
  resolvedBranchName?: string;
}

interface ResourceFileListResponseOptions {
  kernelFiles?: PlatformProjectResourceFileRecord[];
  writeProjection?: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt?: PlatformDatasetKernelProjectionPublishReceipt;
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead?: PlatformProjectResourceFileStorageKernelMetadata["kernelRead"];
  transactionId?: string;
  transactionCommittedAt?: string;
}

type ResourceFileWriteResponseOptions =
  Omit<ResourceFileListResponseOptions, "writeProjection" | "publishReceipt" | "activeView"> & {
    writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
    publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
    activeView: PlatformDatasetKernelActiveView;
  };

interface ResourceFileTransactionListPage {
  transactions: PlatformProjectResourceFileTransactionRecord[];
  total: number;
  totalMode?: "exact" | "lower_bound";
  limit: number;
  nextCursor?: string;
}

interface ResourceFileBranchListPage {
  branches: PlatformProjectResourceFileBranchRecord[];
  total: number;
  totalMode?: "exact" | "lower_bound";
  limit: number;
  nextCursor?: string;
}

export function resourceFileListResponse(
  page: ResourceFileListPage | PlatformProjectResourceFileRecord[],
  options: ResourceFileListResponseOptions = {}
): PlatformProjectResourceFileResponse {
  const files = Array.isArray(page) ? page : page.files;
  const kernelFiles = options.kernelFiles ?? files;
  const generatedAt = nowIso();
  const kernel = platformDatasetKernelReadModelFromProjectResourceFiles(kernelFiles, {
    generatedAt,
    ...(!Array.isArray(page) && page.branchName ? { branchName: page.branchName } : {}),
    ...(!Array.isArray(page) && page.resolvedBranchName ? { resolvedBranchName: page.resolvedBranchName } : {}),
    ...(options.transactionId ? { transactionId: options.transactionId } : {}),
    ...(options.transactionCommittedAt ? { transactionCommittedAt: options.transactionCommittedAt } : {})
  });
  const activeView = options.activeView ?? kernel.activeView;
  return platformDatasetKernelProjectResourceFileWithActiveView({
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt,
    total: Array.isArray(page) ? files.length : page.total,
    ...(!Array.isArray(page) && page.totalMode ? { totalMode: page.totalMode } : {}),
    ...pageEnvelope(
      files,
      Array.isArray(page) ? files.length : page.limit,
      Array.isArray(page) ? null : page.nextCursor
    ),
    ...(!Array.isArray(page) && page.branchName ? { branchName: page.branchName } : {}),
    ...(!Array.isArray(page) && page.fallbackBranchNames?.length ? { fallbackBranchNames: page.fallbackBranchNames } : {}),
    ...(!Array.isArray(page) && page.resolvedBranchName ? { resolvedBranchName: page.resolvedBranchName } : {}),
    kernel,
    ...(options.writeProjection ? { writeProjection: options.writeProjection } : {}),
    ...(options.publishReceipt ? { publishReceipt: options.publishReceipt } : {}),
    storage: projectResourceFileStorageMetadata({
      source: "project_resource_file_active_view",
      generatedAt,
      ...(options.kernelRead ? { kernelRead: options.kernelRead } : {})
    })
  }, activeView);
}

export function resourceFileWriteResponse(
  page: ResourceFileListPage | PlatformProjectResourceFileRecord[],
  options: ResourceFileWriteResponseOptions
): PlatformProjectResourceFileWriteResponse {
  const response = resourceFileListResponse(page, options);
  return {
    ...response,
    writeProjection: options.writeProjection,
    publishReceipt: options.publishReceipt,
    activeView: options.activeView
  };
}

export function resourceFileTransactionListResponse(
  page: ResourceFileTransactionListPage
): PlatformProjectResourceFileTransactionResponse {
  const generatedAt = nowIso();
  const transactions = page.transactions.map((transaction) => ({
    ...transaction,
    kernel: transaction.kernel ?? platformDatasetKernelTransactionFromProjectResourceFile(transaction)
  }));
  return {
    ok: true,
    kind: "platform_project_resource_file_transactions",
    generatedAt,
    total: page.total,
    ...(page.totalMode ? { totalMode: page.totalMode } : {}),
    ...pageEnvelope(transactions, page.limit, page.nextCursor),
    kernel: platformDatasetKernelReadModelFromProjectResourceFileTransactions({
      generatedAt,
      transactions: transactions.map((transaction) => transaction.kernel)
    }),
    storage: projectResourceFileStorageMetadata({
      source: "project_resource_file_transaction_log",
      generatedAt
    })
  };
}

export function resourceFileBranchListResponse(
  page: ResourceFileBranchListPage
): PlatformProjectResourceFileBranchListResponse {
  const generatedAt = nowIso();
  const branches = page.branches.map((branch) => ({
    ...branch,
    kernel: branch.kernel ?? platformDatasetKernelMetadataFromProjectResourceFileBranch(branch, { generatedAt })
  }));
  return {
    ok: true,
    kind: "platform_project_resource_file_branches",
    generatedAt,
    total: page.total,
    ...(page.totalMode ? { totalMode: page.totalMode } : {}),
    ...pageEnvelope(branches, page.limit, page.nextCursor),
    kernel: platformDatasetKernelReadModelFromProjectResourceFileBranches(branches, { generatedAt }),
    storage: projectResourceFileStorageMetadata({
      source: "project_resource_file_branch_lineage",
      generatedAt
    })
  };
}

export function resourceFileBranchResponse(
  branch: PlatformProjectResourceFileBranchRecord
): PlatformProjectResourceFileBranchResponse {
  const generatedAt = nowIso();
  const branchWithKernel = {
    ...branch,
    kernel: branch.kernel ?? platformDatasetKernelMetadataFromProjectResourceFileBranch(branch, { generatedAt })
  };
  return {
    ok: true,
    kind: "platform_project_resource_file_branch",
    generatedAt,
    branch: branchWithKernel,
    kernel: platformDatasetKernelReadModelFromProjectResourceFileBranches([branchWithKernel], { generatedAt }),
    storage: projectResourceFileStorageMetadata({
      source: "project_resource_file_branch_view",
      generatedAt
    })
  };
}

export function resourceFileCompactionResponse(input: {
  projectId: string;
  resourceId: string;
  transactionId: string;
  committedAt: string;
  createdBy?: string;
  fileCount: number;
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
}): PlatformProjectResourceFileCompactionResponse {
  const generatedAt = nowIso();
  return platformDatasetKernelProjectResourceFileWithActiveView({
    ok: true,
    kind: "platform_project_resource_file_compaction",
    generatedAt,
    projectId: input.projectId,
    resourceId: input.resourceId,
    transactionId: input.transactionId,
    fileCount: input.fileCount,
    kernel: platformDatasetKernelTransactionFromProjectResourceFileCompaction(input),
    writeProjection: input.writeProjection,
    publishReceipt: input.publishReceipt,
    activeView: input.activeView,
    storage: projectResourceFileStorageMetadata({
      source: "project_resource_file_compaction_transaction",
      generatedAt
    })
  }, input.activeView);
}

export function resourceFileAppendProjectionPlan(input: {
  projectId: string;
  resourceId: string;
  transactionId: string;
  committedAt: string;
  createdBy: string;
  appendedFiles: PlatformProjectResourceFileRecord[];
  activeViewFiles: PlatformProjectResourceFileRecord[];
}): PlatformDatasetKernelTransactionProjectionReadModel {
  return resourceFileWriteProjectionPlan({
    ...input,
    transactionType: "APPEND",
    changedFiles: input.appendedFiles
  });
}

export function resourceFileReplaceProjectionPlan(input: {
  projectId: string;
  resourceId: string;
  transactionId: string;
  committedAt: string;
  createdBy: string;
  files: PlatformProjectResourceFileRecord[];
}): PlatformDatasetKernelTransactionProjectionReadModel {
  return resourceFileWriteProjectionPlan({
    ...input,
    transactionType: "SNAPSHOT",
    changedFiles: input.files,
    activeViewFiles: input.files
  });
}

export function resourceFileDeleteProjectionPlan(input: {
  projectId: string;
  resourceId: string;
  transactionId: string;
  committedAt: string;
  deletedBy: string;
  deletedFiles: PlatformProjectResourceFileRecord[];
}): PlatformDatasetKernelTransactionProjectionReadModel {
  return resourceFileWriteProjectionPlan({
    projectId: input.projectId,
    resourceId: input.resourceId,
    transactionId: input.transactionId,
    transactionType: "DELETE",
    committedAt: input.committedAt,
    createdBy: input.deletedBy,
    changedFiles: input.deletedFiles,
    activeViewFiles: []
  });
}

export function resourceFileCompactionProjectionPlan(input: {
  projectId: string;
  resourceId: string;
  transactionId: string;
  committedAt: string;
  compactedBy: string;
  files: PlatformProjectResourceFileRecord[];
}): PlatformDatasetKernelTransactionProjectionReadModel {
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromProjectResourceFiles(input.files, {
    projectId: input.projectId,
    resourceId: input.resourceId
  });
  const transaction = platformDatasetKernelTransactionFromProjectResourceFileCompaction({
    projectId: input.projectId,
    resourceId: input.resourceId,
    transactionId: input.transactionId,
    committedAt: input.committedAt,
    createdBy: input.compactedBy,
    fileCount: input.files.length,
    schemaGovernance
  });
  const rowEvents = input.files.map((file) =>
    platformDatasetKernelRowEventFromProvider("project_resource_files", {
      eventId: `${input.transactionId}:${file.fileId}`,
      rowId: file.fileId,
      dataset: transaction.dataset,
      operation: "upsert",
      transactionId: input.transactionId,
      sourcePrimaryKey: file.fileId,
      contentDigest: file.sha256,
      payload: {
        fileId: file.fileId,
        fileName: file.fileName,
        sizeBytes: file.sizeBytes,
        mimeType: file.mimeType
      },
      searchText: file.fileName,
      committedAt: input.committedAt,
      diagnostics: ["project-resource-file-compaction"],
      source: {
        sourceId: file.fileId,
        sourceSystem: "project_resource_files",
        runId: input.transactionId
      },
      schemaGovernance
    })
  );
  const activeView = platformDatasetKernelReadModelFromProjectResourceFiles(input.files, {
    generatedAt: input.committedAt,
    projectId: input.projectId,
    resourceId: input.resourceId,
    transactionId: input.transactionId,
    transactionCommittedAt: input.committedAt
  }).activeView;

  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "project_resource_files",
    generatedAt: input.committedAt,
    transaction,
    rowEvents,
    activeView,
    schemaGovernance
  }));
}

function resourceFileWriteProjectionPlan(input: {
  projectId: string;
  resourceId: string;
  transactionId: string;
  transactionType: "APPEND" | "DELETE" | "SNAPSHOT";
  committedAt: string;
  createdBy: string;
  changedFiles: PlatformProjectResourceFileRecord[];
  activeViewFiles: PlatformProjectResourceFileRecord[];
}): PlatformDatasetKernelTransactionProjectionReadModel {
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromProjectResourceFiles(input.activeViewFiles, {
    projectId: input.projectId,
    resourceId: input.resourceId
  });
  const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
    projectId: input.projectId,
    resourceId: input.resourceId,
    transactionId: input.transactionId,
    transactionType: input.transactionType,
    status: "committed",
    committedAt: input.committedAt,
    createdAt: input.committedAt,
    createdBy: input.createdBy,
    fileCount: input.activeViewFiles.length
  }, { schemaGovernance });
  const rowEvents = input.activeViewFiles.map((file) =>
    platformDatasetKernelRowEventFromProvider("project_resource_files", {
      eventId: `${input.transactionId}:${file.fileId}`,
      rowId: file.fileId,
      dataset: transaction.dataset,
      operation: "upsert",
      transactionId: input.transactionId,
      sourcePrimaryKey: file.fileId,
      contentDigest: file.sha256,
      payload: {
        fileId: file.fileId,
        fileName: file.fileName,
        sizeBytes: file.sizeBytes,
        mimeType: file.mimeType
      },
      searchText: file.fileName,
      committedAt: input.committedAt,
      diagnostics: [],
      source: {
        sourceId: file.fileId,
        sourceSystem: "project_resource_files",
        runId: input.transactionId
      },
      schemaGovernance
    })
  );
  const activeView = platformDatasetKernelReadModelFromProjectResourceFiles(input.activeViewFiles, {
    generatedAt: input.committedAt,
    projectId: input.projectId,
    resourceId: input.resourceId,
    transactionId: input.transactionId,
    transactionCommittedAt: input.committedAt
  }).activeView;

  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "project_resource_files",
    generatedAt: input.committedAt,
    transaction,
    rowEvents,
    activeView,
    schemaGovernance
  }));
}

export function buildProjectRecord(request: PlatformProjectCreateRequest): PlatformProjectRecord {
  const name = textValue(request.name);
  if (!name) throw new PlatformProjectError("project name is required", 400);
  const at = nowIso();
  const actor = projectActor(request.actor);
  return {
    projectId: projectIdFromName(name),
    name,
    ...(textValue(request.description) ? { description: textValue(request.description) } : {}),
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: at,
    createdBy: actor,
    updatedAt: at,
    updatedBy: actor,
    tags: normalizeTags(request.tags),
    members: normalizeProjectMembers(request.members, actor, at),
    ...(request.resourceReadAccess !== undefined
      ? { resourceReadAccess: normalizeProjectResourceReadAccess(request.resourceReadAccess) } : {}),
    ...(normalizeProjectOntologyResourceAccess(request.ontologyResourceAccess).length
      ? { ontologyResourceAccess: normalizeProjectOntologyResourceAccess(request.ontologyResourceAccess) }
      : {}),
    ...(normalizeMetadata(request.metadata) ? { metadata: normalizeMetadata(request.metadata) } : {})
  };
}

export function applyProjectUpdate(
  project: PlatformProjectRecord,
  request: PlatformProjectUpdateRequest
): PlatformProjectRecord {
  if (request.resourceReadAccess !== undefined && !request.expectedUpdatedAt) {
    throw new PlatformProjectError("resource read policy updates require expectedUpdatedAt", 400);
  }
  if (request.expectedUpdatedAt !== undefined && request.expectedUpdatedAt !== project.updatedAt) {
    throw new PlatformProjectError("project changed since it was loaded", 409);
  }
  const at = nextProjectUpdateTimestamp(project.updatedAt);
  const actor = projectActor(request.actor);
  const next: PlatformProjectRecord = {
    ...project,
    updatedAt: at,
    updatedBy: actor
  };
  if (request.cadUnitPolicy !== undefined) {
    if (!request.expectedUpdatedAt) throw new PlatformProjectError("CAD unit confirmation requires expectedUpdatedAt", 400);
    if (project.status === "archived") throw new PlatformProjectError("restore the project before confirming CAD units", 410);
    if (request.cadUnitPolicy === null) delete next.cadUnitPolicy;
    else {
      try {
        const policy = normalizeCadProjectUnitPolicyUpdate(request.cadUnitPolicy);
        next.cadUnitPolicy = {...policy,kind: "project-cad-unit-policy.v1",projectId: project.projectId,
          revision: at,confirmedAt: at,confirmedBy: actor};
      } catch (error) {
        throw new PlatformProjectError(error instanceof Error ? error.message : "invalid CAD unit policy", 400);
      }
    }
  }
  if (request.name !== undefined) {
    const name = textValue(request.name);
    if (!name) throw new PlatformProjectError("project name is required", 400);
    next.name = name;
  }
  if (request.description !== undefined) {
    const description = textValue(request.description);
    if (description) next.description = description;
    else delete next.description;
  }
  if (request.status !== undefined) {
    const status = normalizeStatus(request.status);
    if (!status) throw new PlatformProjectError("invalid project status", 400);
    next.status = status;
  }
  if (request.tags !== undefined) {
    next.tags = normalizeTags(request.tags);
  }
  if (request.ontologyResourceAccess !== undefined) {
    const policies = normalizeProjectOntologyResourceAccess(request.ontologyResourceAccess);
    if (policies.length) next.ontologyResourceAccess = policies;
    else delete next.ontologyResourceAccess;
  }
  if (request.resourceReadAccess !== undefined) {
    next.resourceReadAccess = normalizeProjectResourceReadAccess(request.resourceReadAccess);
  }
  if (request.metadata !== undefined) {
    const metadata = normalizeMetadata(request.metadata);
    if (metadata) next.metadata = metadata;
    else delete next.metadata;
  }
  return next;
}

export function buildResourceRecord(projectId: string, request: PlatformProjectResourceCreateRequest): {
  resource: PlatformProjectResourceRecord;
  uploadedFiles: PlatformProjectResourceFileBlob[];
} {
  assertSafeId(projectId, "invalid project id");
  const name = textValue(request.name);
  if (!name) throw new PlatformProjectError("resource name is required", 400);
  const at = nowIso();
  const actor = projectActor(request.actor);
  const resourceType = textValue(request.resourceType) ?? "file";
  const kind = normalizeResourceKind(request.kind);
  const resourceId = textValue(request.resourceId) ?? resourceIdFromName(projectId, resourceType, name);
  assertSafeId(resourceId, "invalid resource id");
  const uploadedFiles = normalizeUploadedProjectResourceFiles(request.files, projectId, resourceId, actor, at);
  const uploadedFileMetadata = uploadedFiles.map(projectResourceFileMetadata);
  const fileNames = uploadedFileMetadata.length
    ? uploadedFileMetadata.map((file) => file.fileName)
    : normalizeProjectResourceFileNames(request.fileNames);
  const fileCount = uploadedFileMetadata.length || fileNames?.length || normalizeFileCount(request.fileCount);
  const sourceUrl = isWebLinkResource(resourceType, kind)
    ? normalizeWebLinkUrl(request.sourceUrl)
    : textValue(request.sourceUrl);
  const metadata = normalizeResourceMetadata(resourceType, request.metadata);
  const placement = normalizeResourcePlacement(request.placement);
  const reference = placement === "reference"
    ? normalizeResourceReference(request.reference)
    : undefined;
  if (placement !== "reference" && request.reference !== undefined) {
    throw new PlatformProjectError("project resource reference requires reference placement", 400);
  }
  const resource: PlatformProjectResourceRecord = {
    resourceId,
    projectId,
    name,
    kind,
    resourceType,
    status: normalizeResourceStatus(request.status) ?? "draft",
    icon: textValue(request.icon) ?? "document",
    createdAt: at,
    createdBy: actor,
    updatedAt: at,
    updatedBy: actor,
    tags: normalizeTags(request.tags),
    placement,
    ...(reference ? { reference } : {}),
    ...(textValue(request.section) ? { section: textValue(request.section) } : {}),
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(fileCount ? { fileCount } : {}),
    ...(fileNames ? { fileNames } : {}),
    ...(uploadedFileMetadata.length ? { files: uploadedFileMetadata } : {}),
    ...(metadata ? { metadata } : {})
  };
  return { resource, uploadedFiles };
}

export function applyResourceUpdate(
  resource: PlatformProjectResourceRecord,
  request: PlatformProjectResourceUpdateRequest
): PlatformProjectResourceRecord {
  if (request.metadata !== undefined && request.metadataPatch !== undefined) {
    throw new PlatformProjectError("resource metadata and metadataPatch cannot be updated together", 400);
  }
  const at = nextProjectUpdateTimestamp(resource.updatedAt);
  const actor = projectActor(request.actor);
  const next: PlatformProjectResourceRecord = {
    ...resource,
    updatedAt: at,
    updatedBy: actor
  };
  if (request.name !== undefined) {
    const name = textValue(request.name);
    if (!name) throw new PlatformProjectError("resource name is required", 400);
    next.name = name;
  }
  if (request.kind !== undefined) {
    next.kind = normalizeResourceKind(request.kind);
  }
  if (request.resourceType !== undefined) {
    next.resourceType = textValue(request.resourceType) ?? next.resourceType;
  }
  if (request.status !== undefined) {
    const status = normalizeResourceStatus(request.status);
    if (!status) throw new PlatformProjectError("invalid resource status", 400);
    next.status = status;
  }
  if (request.icon !== undefined) {
    next.icon = textValue(request.icon) ?? next.icon;
  }
  if (request.section !== undefined) {
    const section = textValue(request.section);
    if (section) next.section = section;
    else delete next.section;
  }
  if (request.sourceUrl !== undefined) {
    const sourceUrl = isWebLinkResource(next.resourceType, next.kind)
      ? normalizeWebLinkUrl(request.sourceUrl)
      : textValue(request.sourceUrl);
    if (sourceUrl) next.sourceUrl = sourceUrl;
    else delete next.sourceUrl;
  }
  if (request.fileNames !== undefined) {
    const fileNames = normalizeProjectResourceFileNames(request.fileNames);
    if (fileNames) {
      next.fileNames = fileNames;
      next.fileCount = fileNames.length;
    } else {
      delete next.fileNames;
      delete next.fileCount;
    }
  } else if (request.fileCount !== undefined) {
    const fileCount = normalizeFileCount(request.fileCount);
    if (fileCount) next.fileCount = fileCount;
    else delete next.fileCount;
  }
  if (request.tags !== undefined) {
    next.tags = normalizeTags(request.tags);
  }
  if (request.placement !== undefined || request.reference !== undefined) {
    const placement = request.placement === undefined
      ? normalizeResourcePlacement(next.placement)
      : normalizeResourcePlacement(request.placement);
    if (placement === "reference") {
      next.reference = request.reference === undefined
        ? normalizeResourceReference(next.reference)
        : normalizeResourceReference(request.reference);
    } else {
      if (request.reference !== undefined) {
        throw new PlatformProjectError("project resource reference requires reference placement", 400);
      }
      delete next.reference;
    }
    next.placement = placement;
  }
  if (request.metadata !== undefined) {
    const metadata = normalizeResourceMetadata(next.resourceType, request.metadata);
    if (metadata) next.metadata = metadata;
    else delete next.metadata;
  }
  if (request.metadataPatch !== undefined) {
    const patch = normalizeMetadata(request.metadataPatch);
    if (!patch) {
      throw new PlatformProjectError("resource metadataPatch must be an object", 400);
    }
    const metadata = { ...(next.metadata ?? {}) };
    Object.entries(patch).forEach(([key, value]) => {
      if (value === null) delete metadata[key];
      else metadata[key] = value;
    });
    const normalized = normalizeResourceMetadata(next.resourceType, metadata);
    if (normalized) next.metadata = normalized;
    else delete next.metadata;
  }
  if (next.resourceType === RUNTIME_NOTEPAD_RESOURCE_TYPE || next.resourceType === VERTEX_GRAPH_RESOURCE_TYPE) {
    next.metadata = normalizeResourceMetadata(next.resourceType, next.metadata);
  }
  return next;
}

export function applyProjectMemberUpdate(
  project: PlatformProjectRecord,
  principalIdValue: string,
  request: PlatformProjectMemberUpdateRequest
): PlatformProjectRecord {
  const principalId = normalizedProjectPrincipalId(principalIdValue);
  const role = normalizeProjectRole(request.role);
  if (!role) throw new PlatformProjectError("invalid project role", 400);
  const creator = textValue(project.createdBy) ?? "platform-admin";
  if (sameProjectPrincipal(principalId, creator) && role !== "owner") {
    throw new PlatformProjectError("cannot change the project creator owner", 409);
  }
  const at = nextProjectUpdateTimestamp(project.updatedAt);
  const actor = projectActor(request.actor);
  const existing = projectMemberByPrincipal(project.members, principalId);
  if (existing?.role === "owner" && role !== "owner" && projectOwnerCount(project.members) <= 1) {
    throw new PlatformProjectError("cannot remove the last project owner", 409);
  }
  const normalizedCapabilities = request.capabilities === undefined
    ? existing?.capabilities ?? []
    : normalizeProjectOntologyCapabilities(request.capabilities);
  const member: PlatformProjectMemberRecord = {
    principalId: existing?.principalId ?? principalId,
    role,
    ...(normalizedCapabilities.length ? { capabilities: normalizedCapabilities } : {}),
    addedAt: existing?.addedAt ?? at,
    addedBy: existing?.addedBy ?? actor
  };
  const displayName = request.displayName === undefined
    ? existing?.displayName
    : textValue(request.displayName);
  if (displayName) {
    member.displayName = displayName;
  }
  return {
    ...project,
    updatedAt: at,
    updatedBy: actor,
    members: normalizeProjectMembers([
      ...project.members.filter((item) => !sameProjectPrincipal(item.principalId, principalId)),
      member
    ], creator, project.createdAt)
  };
}

export function applyProjectMemberRemoval(
  project: PlatformProjectRecord,
  principalIdValue: string,
  actorValue?: unknown
): PlatformProjectRecord {
  const principalId = normalizedProjectPrincipalId(principalIdValue);
  const creator = textValue(project.createdBy) ?? "platform-admin";
  if (sameProjectPrincipal(principalId, creator)) {
    throw new PlatformProjectError("cannot remove the project creator owner", 409);
  }
  const existing = projectMemberByPrincipal(project.members, principalId);
  if (!existing) throw new PlatformProjectError("project member not found", 404);
  if (existing.role === "owner" && projectOwnerCount(project.members) <= 1) {
    throw new PlatformProjectError("cannot remove the last project owner", 409);
  }
  const at = nextProjectUpdateTimestamp(project.updatedAt);
  const actor = projectActor(actorValue);
  return {
    ...project,
    updatedAt: at,
    updatedBy: actor,
    members: normalizeProjectMembers(
      project.members.filter((item) => !sameProjectPrincipal(item.principalId, principalId)),
      creator,
      project.createdAt
    )
  };
}
