import type {
  CodeFileSaveRequest,
  CodeFileSaveResult
} from "#shared/code";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformCodeFileListOptions,
  PostgresCodeFileMetadata
} from "./code_persistence.js";
import {
  FoundryCodeError,
  nowIso,
  type FoundryCodeBranch,
  type FoundryCodeFile,
  type FoundryCodeProjectContext,
  type FoundryCodeRepo,
  type FoundryCodeTreeItem
} from "../core/foundry_code_model.js";
import { PostgresCodeRepositoryProvider } from "../providers/postgres_code.js";
import { CODE_BUILD_SOURCE_EXTENSIONS } from "../build/code_source_digest.js";

const FOUNDRY_CODE_ANALYSIS_FILE_LIMIT = 2000;
const FOUNDRY_CODE_METADATA_LIMIT = 5000;
const FOUNDRY_CODE_ANALYSIS_EXTENSIONS = [".py", ".json"] as const;
const FOUNDRY_CODE_FILE_READ_CONCURRENCY = 16;

function provider(
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): PostgresCodeRepositoryProvider {
  return new PostgresCodeRepositoryProvider(appRoot, storage, persistence, undefined, tenant);
}

export async function ensureFoundryCodeRepoRoot(
  appRoot: string,
  repoId: string,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<string> {
  return (await getFoundryCodeRepo(appRoot, repoId, undefined, storage, persistence, tenant)).root;
}

export async function foundryCodeRepoFromRoot(
  root: string,
  repoId: string,
  projectContext?: FoundryCodeProjectContext
): Promise<FoundryCodeRepo> {
  return {
    repoId,
    name: repoId,
    branch: "master",
    root,
    managed: true,
    provider: "postgres",
    status: "active",
    languages: ["python", "json", "markdown"],
    updatedAt: nowIso(),
    capabilities: [
      "postgres-backed repository",
      "persistent file tree",
      "file read/write",
      "compiled immutable build artifacts",
      "governed lockfile NPM dependency bundles",
      "isolated artifact execution",
      "transform lineage extraction",
      "immutable Function build execution preview"
    ],
    projectContext
  };
}

export async function getFoundryCodeWorkspace(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<{
  ok: true;
  kind: "foundry_code_workspace";
  generatedAt: string;
  root: string;
  defaultRepoId: string;
  provider: "postgres";
  capabilities: string[];
  nextActions: string[];
}> {
  const workspace = await provider(appRoot, storage, persistence, tenant).getWorkspace();
  return {
    ...workspace,
    kind: "foundry_code_workspace",
    root: `postgres://${persistenceNamespace(storage.namespace)}/code`,
    provider: "postgres",
    capabilities: [
      "postgres-backed managed code repositories",
      "safe path-scoped file editing",
      "TypeScript, JavaScript, JSON, and Python build validation",
      "content-addressed immutable build artifacts",
      "governed lockfile NPM dependency bundles",
      "bounded child-process artifact execution",
      "Input/Output lineage parsing",
      "preview data scaffolding"
    ],
    nextActions: [
      "Add private-registry credentials, native package builds, and a remote worker fleet.",
      "Attach governed dataset sampling for transform repositories.",
      "Add proposal and review flow on top of saved file changes."
    ]
  };
}

export async function listFoundryCodeRepos(
  appRoot: string,
  projectContext: FoundryCodeProjectContext | undefined,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryCodeRepo[]> {
  return provider(appRoot, storage, persistence, tenant).listRepositories(projectContext);
}

export async function getFoundryCodeRepo(
  appRoot: string,
  repoId: string,
  projectContext: FoundryCodeProjectContext | undefined,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryCodeRepo> {
  return provider(appRoot, storage, persistence, tenant).getRepository(repoId, projectContext);
}

export async function listFoundryCodeBranches(
  appRoot: string,
  repoId: string,
  projectContext: FoundryCodeProjectContext | undefined,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryCodeBranch[]> {
  return provider(appRoot, storage, persistence, tenant).listBranches(repoId, projectContext);
}

export async function getFoundryCodeTree(
  appRoot: string,
  repoId: string,
  path = "",
  recursive = true,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<{
  repoId: string;
  path: string;
  root: FoundryCodeTreeItem;
}> {
  return provider(appRoot, storage, persistence, tenant).getTree(repoId, path, recursive);
}

export async function readFoundryCodeFile(
  appRoot: string,
  repoId: string,
  path: string,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryCodeFile> {
  return provider(appRoot, storage, persistence, tenant).readFile(repoId, path);
}

export async function saveFoundryCodeFile(
  appRoot: string,
  repoId: string,
  request: CodeFileSaveRequest,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<CodeFileSaveResult> {
  if (typeof request.actor !== "string" || !request.actor.trim()) {
    throw new FoundryCodeError("verified actor is required for file save", 401);
  }
  return provider(appRoot, storage, persistence, tenant).saveFile(repoId, request);
}

export async function listFoundryCodeFiles(
  appRoot: string,
  repoId: string,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryCodeFile[]> {
  const service = provider(appRoot, storage, persistence, tenant);
  const candidates = await service.listFileMetadata(repoId, {
    includeDeleted: false,
    limit: FOUNDRY_CODE_METADATA_LIMIT + 1
  });
  if (candidates.length > FOUNDRY_CODE_METADATA_LIMIT) {
    throw new FoundryCodeError(`repository export exceeds ${FOUNDRY_CODE_METADATA_LIMIT} files`, 413);
  }
  return mapWithConcurrency(candidates, FOUNDRY_CODE_FILE_READ_CONCURRENCY, (file) => service.readFile(repoId, file.path));
}

export async function listFoundryCodeFileMetadata(
  appRoot: string,
  repoId: string,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  options: PlatformCodeFileListOptions = {},
  tenant: PlatformTenantScope = {}
): Promise<PostgresCodeFileMetadata[]> {
  return provider(appRoot, storage, persistence, tenant).listFileMetadata(repoId, {
    ...options,
    limit: options.limit ?? FOUNDRY_CODE_METADATA_LIMIT,
    includeDeleted: false
  });
}

export async function listFoundryCodeAnalysisFiles(
  appRoot: string,
  repoId: string,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<{
  files: FoundryCodeFile[];
  candidateCount: number;
  truncated: boolean;
}> {
  const service = provider(appRoot, storage, persistence, tenant);
  const candidates = await service.listFileMetadata(repoId, {
    extensions: FOUNDRY_CODE_ANALYSIS_EXTENSIONS,
    includeDeleted: false,
    limit: FOUNDRY_CODE_ANALYSIS_FILE_LIMIT + 1
  });
  const truncated = candidates.length > FOUNDRY_CODE_ANALYSIS_FILE_LIMIT;
  const page = truncated ? candidates.slice(0, FOUNDRY_CODE_ANALYSIS_FILE_LIMIT) : candidates;
  return {
    files: await mapWithConcurrency(page, FOUNDRY_CODE_FILE_READ_CONCURRENCY, (file) => service.readFile(repoId, file.path)),
    candidateCount: page.length,
    truncated
  };
}

export async function listFoundryCodeBuildFiles(
  appRoot: string,
  repoId: string,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<{ files: FoundryCodeFile[]; truncated: boolean }> {
  const service = provider(appRoot, storage, persistence, tenant);
  const candidates = await service.listFileMetadata(repoId, {
    extensions: CODE_BUILD_SOURCE_EXTENSIONS,
    includeDeleted: false,
    limit: FOUNDRY_CODE_ANALYSIS_FILE_LIMIT + 1
  });
  const truncated = candidates.length > FOUNDRY_CODE_ANALYSIS_FILE_LIMIT;
  const page = candidates.slice(0, FOUNDRY_CODE_ANALYSIS_FILE_LIMIT);
  return {
    files: await mapWithConcurrency(page, FOUNDRY_CODE_FILE_READ_CONCURRENCY, (file) => service.readFile(repoId, file.path)),
    truncated
  };
}
