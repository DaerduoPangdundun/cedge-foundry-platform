import type { PlatformProjectResourceFileMetadata } from "../platform_project_contract.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type {
  PlatformProjectResourceFileBranchRecord,
  PlatformProjectResourceFileTransactionRecord,
  PlatformProjectResourceFileTransactionStatus,
  PlatformProjectResourceFileTransactionType
} from "#shared/projects";

export type { PlatformProjectResourceFileMetadata } from "../platform_project_contract.js";

export type PlatformProjectResourceFileStorageKind = "postgres-bytea" | "blob-ref";
export type {
  PlatformProjectResourceFileBranchRecord,
  PlatformProjectResourceFileTransactionRecord,
  PlatformProjectResourceFileTransactionStatus,
  PlatformProjectResourceFileTransactionType
};

export interface PlatformProjectResourceFileStorageReference {
  kind: PlatformProjectResourceFileStorageKind;
  blobRef?: string;
  metadata?: Record<string, unknown>;
}

export interface PlatformProjectResourceFileBlob extends PlatformProjectResourceFileMetadata {
  content: Buffer;
  storage?: PlatformProjectResourceFileStorageReference;
}

export interface PlatformProjectResourceFileStorageManifest extends PlatformProjectResourceFileMetadata {
  storage: PlatformProjectResourceFileStorageReference;
}

export const MAX_PROJECT_RESOURCE_FILE_SHARED_CONTENT_BYTES = 2 * 1024 * 1024;

/** Internal byte read for the manifest selected at a committed transaction. */
export interface PlatformProjectResourceFileStorageRead {
  manifest: PlatformProjectResourceFileStorageManifest;
  sharedContent?: Buffer;
}

export interface PlatformProjectResourceBlobReferenceListOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: string;
}

export interface PlatformProjectResourceBlobReferenceListPage {
  blobRefs: string[];
  nextCursor?: string;
}

export interface PlatformProjectResourceFileCursor {
  createdAt: string;
  fileId: string;
}

export interface PlatformProjectResourceFileBranchCursor {
  branchName: string;
}

export interface PlatformProjectResourceFileListOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: string;
  endTransactionId?: string;
  branchName?: string;
  fallbackBranchNames?: string[];
}

export interface PlatformProjectResourceFileListPage {
  files: PlatformProjectResourceFileMetadata[];
  total: number;
  totalMode?: "exact" | "lower_bound";
  limit: number;
  nextCursor?: string;
  branchName?: string;
  fallbackBranchNames?: string[];
  resolvedBranchName?: string;
}

export interface PlatformProjectResourceFileTransactionCursor {
  committedAt: string;
  transactionId: string;
}

export interface PlatformProjectResourceFileTransactionListOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: string;
}

export interface PlatformProjectResourceFileTransactionListPage {
  transactions: PlatformProjectResourceFileTransactionRecord[];
  total: number;
  totalMode?: "exact" | "lower_bound";
  limit: number;
  nextCursor?: string;
}

export interface PlatformProjectResourceFileBranchListOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: string;
}

export interface PlatformProjectResourceFileBranchListPage {
  branches: PlatformProjectResourceFileBranchRecord[];
  total: number;
  totalMode?: "exact" | "lower_bound";
  limit: number;
  nextCursor?: string;
}

export interface PlatformProjectResourceFileBranchCreateOptions extends PlatformTenantScope {
  branchName: string;
  transactionId?: string;
  parentBranchName?: string;
  createdBy: string;
  createdAt?: string;
}

export interface PlatformProjectResourceFilesReplaceOperation {
  kind: "project-resource-files.replace";
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  resourceId: string;
  transactionId?: string;
  committedAt?: string;
  /** Optional paired maintenance guard, checked under the existing source lock. */
  expectedSourceTransactionId?: string;
  expectedSourceTransactionCommittedAt?: string;
  files: PlatformProjectResourceFileBlob[];
}

export interface PlatformProjectResourceFilesStageOperation {
  kind: "project-resource-files.stage";
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  resourceId: string;
  transactionId: string;
  committedAt: string;
  branchName: string;
  files: PlatformProjectResourceFileBlob[];
}

export interface PlatformProjectResourceFilesAppendOperation {
  kind: "project-resource-files.append";
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  resourceId: string;
  transactionId?: string;
  committedAt?: string;
  expectedSourceTransactionId?: string;
  expectedSourceTransactionCommittedAt?: string;
  files: PlatformProjectResourceFileBlob[];
}

export interface PlatformProjectResourceFilesDeleteOperation {
  kind: "project-resource-files.delete";
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  resourceId: string;
  transactionId?: string;
  committedAt?: string;
  deletedBy?: string;
}

export interface PlatformProjectResourceFilesCompactOperation {
  kind: "project-resource-files.compact";
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  resourceId: string;
  expectedResourceUpdatedAt?: string;
  transactionId?: string;
  committedAt?: string;
  compactedBy?: string;
}

export interface PlatformProjectResourceFilePersistence {
  /** Includes current manifests and every retained transaction, including staged writes. */
  listRetainedBlobReferences?(
    namespace: string,
    projectId: string,
    resourceId: string,
    options?: PlatformProjectResourceBlobReferenceListOptions
  ): Promise<PlatformProjectResourceBlobReferenceListPage>;
  listFiles(
    namespace: string,
    projectId: string,
    resourceId: string,
    options?: PlatformProjectResourceFileListOptions
  ): Promise<PlatformProjectResourceFileListPage>;
  listTransactions?(
    namespace: string,
    projectId: string,
    resourceId: string,
    options?: PlatformProjectResourceFileTransactionListOptions
  ): Promise<PlatformProjectResourceFileTransactionListPage>;
  listBranches?(
    namespace: string,
    projectId: string,
    resourceId: string,
    options?: PlatformProjectResourceFileBranchListOptions
  ): Promise<PlatformProjectResourceFileBranchListPage>;
  createBranch?(
    namespace: string,
    projectId: string,
    resourceId: string,
    options: PlatformProjectResourceFileBranchCreateOptions
  ): Promise<PlatformProjectResourceFileBranchRecord | null>;
  getFileMetadata(
    namespace: string,
    projectId: string,
    resourceId: string,
    fileId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformProjectResourceFileMetadata | null>;
  findFilesBySha256(
    namespace: string,
    projectId: string,
    sha256: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformProjectResourceFileMetadata[]>;
  getFileStorageReference?(
    namespace: string,
    projectId: string,
    resourceId: string,
    fileId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformProjectResourceFileStorageManifest | null>;
  getFileStorageReferenceAtTransaction?(
    namespace: string,
    projectId: string,
    resourceId: string,
    transactionId: string,
    fileId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformProjectResourceFileStorageManifest | null>;
  readFileStorageAtTransaction?(
    namespace: string,
    projectId: string,
    resourceId: string,
    transactionId: string,
    fileId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformProjectResourceFileStorageRead | null>;
  readFile(
    namespace: string,
    projectId: string,
    resourceId: string,
    fileId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformProjectResourceFileBlob | null>;
  readFileAtTransaction?(
    namespace: string,
    projectId: string,
    resourceId: string,
    transactionId: string,
    fileId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformProjectResourceFileBlob | null>;
  streamFile?(
    namespace: string,
    projectId: string,
    resourceId: string,
    fileId: string,
    tenant?: PlatformTenantScope
  ): AsyncIterable<Buffer>;
}

const DEFAULT_PROJECT_RESOURCE_FILE_LIST_LIMIT = 100;
const MAX_PROJECT_RESOURCE_FILE_LIST_LIMIT = 500;
const CURSOR_RE = /^[A-Za-z0-9_-]+$/;
export const DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME = "master";
const PROJECT_RESOURCE_FILE_BRANCH_NAME_RE = /^[A-Za-z0-9._/-]+$/;
const MAX_PROJECT_RESOURCE_FILE_BRANCH_FALLBACKS = 10;

export function boundedProjectResourceFileListLimit(value: unknown, fallback = DEFAULT_PROJECT_RESOURCE_FILE_LIST_LIMIT): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Math.max(1, Math.min(Number.isFinite(parsed) ? Math.floor(parsed) : fallback, MAX_PROJECT_RESOURCE_FILE_LIST_LIMIT));
}

export function encodeProjectResourceFileCursor(file: Pick<PlatformProjectResourceFileMetadata, "createdAt" | "fileId">): string {
  return encodeBase64Url(JSON.stringify({ createdAt: file.createdAt, fileId: file.fileId }));
}

export function decodeProjectResourceFileCursor(cursor: string): PlatformProjectResourceFileCursor {
  try {
    if (!cursor || !CURSOR_RE.test(cursor)) throw new Error("invalid cursor encoding");
    const parsed = JSON.parse(decodeBase64Url(cursor)) as Partial<PlatformProjectResourceFileCursor>;
    if (
      typeof parsed.createdAt !== "string" ||
      Number.isNaN(Date.parse(parsed.createdAt)) ||
      typeof parsed.fileId !== "string" ||
      !parsed.fileId.trim()
    ) {
      throw new Error("invalid cursor payload");
    }
    return { createdAt: parsed.createdAt, fileId: parsed.fileId };
  } catch {
    throw new Error("invalid resource file cursor");
  }
}

export function normalizeProjectResourceFileBranchName(value: unknown): string {
  const branchName = typeof value === "string" ? value.trim() : "";
  if (
    !branchName ||
    branchName.length > 128 ||
    !PROJECT_RESOURCE_FILE_BRANCH_NAME_RE.test(branchName) ||
    branchName.includes("..") ||
    branchName.startsWith("/") ||
    branchName.endsWith("/") ||
    /^ri\./i.test(branchName) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(branchName)
  ) {
    throw new Error("invalid resource file branch name");
  }
  return branchName;
}

export function normalizeProjectResourceFileFallbackBranchNames(values: readonly unknown[] = []): string[] {
  const branches: string[] = [];
  for (const value of values) {
    const branch = normalizeProjectResourceFileBranchName(value);
    if (!branches.includes(branch)) branches.push(branch);
    if (branches.length > MAX_PROJECT_RESOURCE_FILE_BRANCH_FALLBACKS) {
      throw new Error("too many resource file fallback branches");
    }
  }
  return branches;
}

export function projectResourceFileBranchResolutionChain(branchName: string, fallbackBranchNames: readonly string[] = []): string[] {
  const primary = normalizeProjectResourceFileBranchName(branchName);
  const fallbacks = normalizeProjectResourceFileFallbackBranchNames(fallbackBranchNames);
  return [primary, ...fallbacks.filter((fallback) => fallback !== primary)];
}

export function encodeProjectResourceFileBranchCursor(
  branch: Pick<PlatformProjectResourceFileBranchRecord, "branchName">
): string {
  return encodeBase64Url(JSON.stringify({ branchName: branch.branchName }));
}

export function decodeProjectResourceFileBranchCursor(cursor: string): PlatformProjectResourceFileBranchCursor {
  try {
    if (!cursor || !CURSOR_RE.test(cursor)) throw new Error("invalid cursor encoding");
    const parsed = JSON.parse(decodeBase64Url(cursor)) as Partial<PlatformProjectResourceFileBranchCursor>;
    return { branchName: normalizeProjectResourceFileBranchName(parsed.branchName) };
  } catch {
    throw new Error("invalid resource file branch cursor");
  }
}

export function encodeProjectResourceFileTransactionCursor(
  transaction: Pick<PlatformProjectResourceFileTransactionRecord, "committedAt" | "transactionId">
): string {
  return encodeBase64Url(JSON.stringify({
    committedAt: transaction.committedAt,
    transactionId: transaction.transactionId
  }));
}

export function decodeProjectResourceFileTransactionCursor(cursor: string): PlatformProjectResourceFileTransactionCursor {
  try {
    if (!cursor || !CURSOR_RE.test(cursor)) throw new Error("invalid cursor encoding");
    const parsed = JSON.parse(decodeBase64Url(cursor)) as Partial<PlatformProjectResourceFileTransactionCursor>;
    if (
      typeof parsed.committedAt !== "string" ||
      Number.isNaN(Date.parse(parsed.committedAt)) ||
      typeof parsed.transactionId !== "string" ||
      !parsed.transactionId.trim()
    ) {
      throw new Error("invalid cursor payload");
    }
    return { committedAt: parsed.committedAt, transactionId: parsed.transactionId };
  } catch {
    throw new Error("invalid resource file transaction cursor");
  }
}

function encodeBase64Url(value: string): string {
  return Buffer.from(value, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function decodeBase64Url(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(normalized.length + (4 - normalized.length % 4) % 4, "=");
  return Buffer.from(padded, "base64").toString("utf8");
}
