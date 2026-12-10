import { randomUUID } from "node:crypto";
import { basename } from "node:path";
import {
  CODE_REPOSITORY_RESOURCE_TYPE,
  platformDatasetKernelWriteProjectionFromCodeRepositories
} from "#shared";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelProjectionPublishReceipt,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type {
  CodeBranch,
  CodeBranchCheckoutRequest,
  CodeBranchComparison,
  CodeBranchCreateRequest,
  CodeBranchDeleteRequest,
  CodeBranchDeleteResult,
  CodeBranchMergeResult,
  CodeChangeSummary,
  CodeCommit,
  CodeCommitRequest,
  CodeDiff,
  CodeDirectoryRenameRequest,
  CodeDirectoryDeleteRequest,
  CodeDirectoryMutationResult,
  CodeFile,
  CodeFileDeleteRequest,
  CodeFileDeleteResult,
  CodeFileDiscardRequest,
  CodeFileDiscardResult,
  CodeFileRenameRequest,
  CodeFileRenameResult,
  CodeFileSaveRequest,
  CodeFileSaveResult,
  CodeFileSearchResult,
  CodeProjectContext,
  CodeRepository,
  CodeRepositorySettings,
  CodeRepositoryCreateRequest,
  CodeRepositoryCreateResult,
  CodeRepositoryDeleteRequest,
  CodeRepositoryDeleteResult,
  CodeRepositoryTemplate,
  CodeRepositoryUpdateRequest,
  CodeRepositoryUpdateResult,
  CodeTreeItem,
  CodeTag,
  CodeTagCreateRequest,
  CodeTagDeleteRequest,
  CodeWorkspace
} from "../core/domain.js";
import { CodeServiceError, requireCodeActor } from "../core/domain.js";
import type {
  AuthorizedCodeRepositoryCreateRequest,
  AuthorizedCodeBranchMergeRequest,
  AuthorizedCodeRepositoryDeleteRequest,
  AuthorizedCodeRepositoryUpdateRequest,
  CodeCommittedBranchSnapshot,
  RepositoryProvider
} from "../repositories/repository_provider.js";
import {
  codeCommittedSnapshot,
  compareCommittedCodeBranchFiles,
  loadCommittedCodeBranchSnapshot,
  renderCodeBranchDiff
} from "./postgres_code_branch_snapshot.js";
import {planCodeRepositoryResourceProjection, type CodeProjectResourceSyncResult} from "./postgres_code_resource_projection.js";
import { currentCodeBranch, runWithCodeBranch } from "../repositories/code_branch_context.js";
import {
  findCodeRepositoryTemplate,
  listCodeRepositoryTemplates,
  toCodeRepositoryTemplate
} from "../repositories/repository_templates.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { commitPlatformDatasetKernelProjectionWriteBatch } from "../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import type { PlatformDatasetKernelProjectionPublishResult } from "../../core/persistence/platform_dataset_kernel_projection_writer.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { projectAccessIsElevated } from "../../platform/projects/access/platform_project_access_elevation.js";
import { platformTenantScope, type PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformCodeFileListOptions,
  PostgresCodeBranchRecord,
  PostgresCodeFileMetadata,
  PostgresCodeFileRecord
} from "../repositories/code_persistence.js";
import {
  assertBranchName,
  assertIdentifier,
  assertTagName,
  assertTextFilePath,
  DEFAULT_REPO_ID,
  languageForPath,
  MAX_TEXT_FILE_BYTES,
  normalizeRepoPath,
  nowIso,
  slugifyIdentifier
} from "./postgres_code_model.js";
import {
  defaultRepositorySettings,
  isStableSemanticVersion,
  normalizedRepositorySettings,
  resolveCodeRepositoryFallbackBranches
} from "./postgres_code_repository_settings.js";
import { compareCodeWorkingTree } from "./postgres_code_working_tree.js";
import { planCodeDirectoryMutation } from "./postgres_code_directory.js";
import {codeRepositoryRevision, rememberCodeRepositoryRevision} from "./code_repository_revision.js";
import {captureNativeCodeCommit,captureNativeWorkingCode,validateNativeCodeCapture,requireNativeCodeCommit,type NativeCodeSourceCapture,type PreparedCodeCommit} from "./code_commit_preparation.js";
import type {CodeBuildSourceSnapshot} from "../core/foundry_code.js";
import {isDeepStrictEqual} from "node:util";
import {createPlatformPersistenceCommitGuard} from "../../core/persistence/platform_execution_batch_commit.js";

export { resolveCodeRepositoryFallbackBranches } from "./postgres_code_repository_settings.js";

const CODE_AREA = "code";
const CODE_RESOURCE_TYPE = CODE_REPOSITORY_RESOURCE_TYPE;
const CODE_TREE_FILE_METADATA_LIMIT = 2000;
const CODE_REPOSITORY_EXPORT_FILE_LIMIT = 5000;
const CODE_REPOSITORY_LIST_PAGE_SIZE = 500;
export const POSTGRES_CODE_BRANCH_COMMIT_READ_CONCURRENCY = 8;

function workspaceBranchName(repo: CodeRepository): string {
  return currentCodeBranch() ?? repo.settings?.defaultBranch ?? repo.branch;
}

function nextIsoAfter(...timestamps: Array<string | undefined>): string {
  const latestTimestamp = timestamps.reduce((latest, timestamp) => {
    const value = timestamp ? Date.parse(timestamp) : Number.NaN;
    return Number.isFinite(value) ? Math.max(latest, value) : latest;
  }, 0);
  return new Date(Math.max(Date.now(), latestTimestamp + 1)).toISOString();
}

export class PostgresCodeRepositoryProvider implements RepositoryProvider {
  readonly kind = "postgres" as const;
  private readonly namespace: string;

  constructor(
    private readonly appRoot: string,
    private readonly storage: PlatformStorageOptions,
    private readonly persistence: PlatformPersistenceService,
    private readonly projects?: PlatformProjectService,
    tenantScope: PlatformTenantScope = {}
  ) {
    void this.appRoot;
    this.namespace = persistenceNamespace(storage.namespace);
    this.tenant = platformTenantScope(tenantScope);
  }

  private readonly tenant: ReturnType<typeof platformTenantScope>;

  private persistenceStore() {
    if (!this.persistence.code) {
      throw new CodeServiceError("PostgreSQL dedicated Code persistence is required", { status: 500 });
    }
    return this.persistence.code;
  }

  private withFileMutationLock<T>(repoId: string, task: () => Promise<T>): Promise<T> {
    const key = JSON.stringify(["code-working-tree", this.namespace, this.tenant.organizationId, this.tenant.spaceId, repoId]);
    if (!this.persistence.withAdvisoryLock) throw new CodeServiceError("repository mutation locking is unavailable", { status: 503 });
    return this.persistence.withAdvisoryLock(key, task);
  }

  async getWorkspace(): Promise<CodeWorkspace> {
    await this.ensureDefaultRepository();
    return {
      ok: true,
      kind: "code_workspace",
      generatedAt: nowIso(),
      root: `postgres://${this.namespace}/${CODE_AREA}`,
      defaultRepoId: DEFAULT_REPO_ID,
      provider: this.kind,
      capabilities: [
        "postgres-backed repositories",
        "persistent file tree",
        "project-scoped repository metadata",
        "build/check integration surface"
      ],
      nextActions: [
        "Attach runner workers to persisted repository content.",
        "Add branch snapshots when real branch isolation is required.",
        "Promote code content records into project resource file exports."
      ]
    };
  }

  listRepositoryTemplates(): Promise<CodeRepositoryTemplate[]> {
    return Promise.resolve(listCodeRepositoryTemplates());
  }

  async createRepository(request: AuthorizedCodeRepositoryCreateRequest): Promise<CodeRepositoryCreateResult> {
    const actor = requireCodeActor(request.actor, "code repository creation");
    const template = findCodeRepositoryTemplate(request.templateId, request.kind);
    if (!template) throw new CodeServiceError("repository template not found", { status: 404 });
    const name = (request.name || template.defaultName).trim();
    if (!name) throw new CodeServiceError("repository name is required", { status: 400 });
    const repoId = request.repoId?.trim()
      ? slugifyIdentifier(request.repoId, "repository")
      : await this.nextAvailableRepoId(`${template.kind}-${name}`);
    assertIdentifier(repoId, "repo id");
    if (await this.readRepositoryRecord(repoId)) {
      throw new CodeServiceError("repository already exists", { status: 409 });
    }

    const createdAt = nowIso();
    const repo: CodeRepository = {
      repoId,
      name,
      description: template.description,
      branch: "master",
      root: this.repositoryRoot(repoId),
      managed: true,
      provider: this.kind,
      kind: template.kind,
      templateId: template.templateId,
      entrypoint: template.entrypoint,
      status: "active",
      settings: defaultRepositorySettings("master"),
      languages: template.languages,
      updatedAt: createdAt,
      capabilities: [
        "postgres-backed repository",
        "persistent file tree",
        "file read/write",
        "synthetic branch metadata",
        ...template.capabilities
      ],
      tags: template.tags,
      projectContext: request.projectContext
    };
    const projectBinding = request.projectBinding ?? (
      request.projectContext?.projectId && request.resourceId
        ? { projectId: request.projectContext.projectId, resourceId: request.resourceId, resourceType: CODE_RESOURCE_TYPE }
        : undefined
    );
    const boundRepo = projectBinding ? {
      ...repo,
      projectId: projectBinding.projectId,
      resourceId: projectBinding.resourceId,
      resourceType: projectBinding.resourceType,
      projectBinding
    } : repo;

    const projectResourceSync = await this.syncProjectResource(boundRepo, actor, request.projectAccess);
    const synced = projectResourceSync.repo;
    const fileRecords = template.files({ repoId, repoName: name, projectContext: request.projectContext })
      .map((file): PostgresCodeFileRecord => this.buildFileRecord(repoId, file.path, file.content, createdAt, actor));
    const initialCommit = this.syntheticCommit("Initial repository scaffold", actor, createdAt);
    const initialSnapshotRepoId = `${repoId}::commit::${initialCommit.hash}`;
    const persistedInitialCommit: CodeCommit = { ...initialCommit, snapshotRepoId: initialSnapshotRepoId };
    const writeProjection = await this.codeRepositoryWriteProjection({
      operation: "append",
      transactionId: `code-repository:create:${repoId}:${createdAt}`,
      repositories: [synced],
      generatedAt: createdAt,
      actor
    });
    const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(this.persistence, [
      ...projectResourceSync.operations,
      this.repositoryUpsert(synced, createdAt, createdAt, null),
      this.branchUpsert({ repoId, name: "master", createdAt, createdBy: actor, storageRepoId: repoId }),
      ...fileRecords.map((file) => this.fileUpsert(file, createdAt, createdAt)),
      ...fileRecords.map((file) => this.fileUpsert({ ...file, repoId: initialSnapshotRepoId }, createdAt, createdAt)),
      {
        kind: "code.commit.upsert",
        namespace: this.namespace,
        repoId,
        commit: persistedInitialCommit,
        ...this.tenant
      },
      this.event("code.repo.created", repoId, {
        repoId,
        templateId: template.templateId,
        kind: template.kind,
        actor
      })
    ], writeProjection, {
      namespace: this.namespace,
      ...this.tenant,
      actor,
      createdAt
    });
    const confirmedProjection = this.confirmedCodeRepositoryProjectionPublish(projectionLedger);
    return {
      ok: true,
      repo: synced,
      template: toCodeRepositoryTemplate(template),
      createdAt,
      entrypoint: template.entrypoint,
      writeProjection,
      publishReceipt: confirmedProjection.publishReceipt,
      activeView: confirmedProjection.activeView
    };
  }

  async updateRepository(repoId: string, request: AuthorizedCodeRepositoryUpdateRequest): Promise<CodeRepositoryUpdateResult> {
    const actor = requireCodeActor(request.actor, "code repository update");
    const repo = await this.getRepository(repoId, request.projectContext);
    const updatedAt = nowIso();
    const next: CodeRepository = {
      ...repo,
      updatedAt
    };
    const changed: string[] = [];
    if (request.name !== undefined) {
      const name = request.name.trim();
      if (!name) throw new CodeServiceError("repository name is required", { status: 400 });
      next.name = name;
      changed.push("name");
    }
    if (request.description !== undefined) {
      const description = request.description.trim();
      if (description) next.description = description;
      else delete next.description;
      changed.push("description");
    }
    if (request.archived !== undefined) {
      if (repoId === DEFAULT_REPO_ID) {
        throw new CodeServiceError("default repository cannot be archived", { status: 409 });
      }
      next.status = request.archived ? "archived" : "active";
      if (request.archived) next.archivedAt = repo.archivedAt ?? updatedAt;
      else delete next.archivedAt;
      changed.push("archived");
    }
    if (request.settings !== undefined) {
      const normalizedSettings = normalizedRepositorySettings(request.settings, repo.branch);
      if (normalizedSettings.restrictStableVersionTagsToProtectedBranches) {
        if (repo.kind !== "function") {
          throw new CodeServiceError(
            "stable version tag restrictions are only available for Functions repositories",
            { status: 400 }
          );
        }
        if (!normalizedSettings.protectedBranches.length) {
          throw new CodeServiceError(
            "stable version tag restrictions require at least one protected branch",
            { status: 400 }
          );
        }
      }
      const branchNames = new Set((await this.listBranches(repoId, request.projectContext)).map((branch) => branch.name));
      if (!branchNames.has(normalizedSettings.defaultBranch)) {
        throw new CodeServiceError(`default branch not found: ${normalizedSettings.defaultBranch}`, { status: 404 });
      }
      for (const protection of normalizedSettings.protectedBranches) {
        if (!branchNames.has(protection.branch)) {
          throw new CodeServiceError(`protected branch not found: ${protection.branch}`, { status: 404 });
        }
      }
      for (const fallbackRule of normalizedSettings.fallbackBranches ?? []) {
        if (!branchNames.has(fallbackRule.branch)) {
          throw new CodeServiceError(`fallback source branch not found: ${fallbackRule.branch}`, { status: 404 });
        }
        for (const fallbackBranch of fallbackRule.fallbackBranches) {
          if (!branchNames.has(fallbackBranch)) {
            throw new CodeServiceError(`fallback branch not found: ${fallbackBranch}`, { status: 404 });
          }
        }
      }
      next.settings = normalizedSettings;
      changed.push("settings");
    }
    if (request.projectContext) next.projectContext = request.projectContext;
    if (request.projectBinding) {
      next.projectId = request.projectBinding.projectId;
      next.resourceId = request.projectBinding.resourceId;
      next.resourceType = request.projectBinding.resourceType;
      next.projectBinding = request.projectBinding;
    } else if (request.resourceId && request.projectContext?.projectId) {
      next.projectId = request.projectContext.projectId;
      next.resourceId = request.resourceId;
      next.resourceType = CODE_RESOURCE_TYPE;
      next.projectBinding = {
        projectId: request.projectContext.projectId,
        resourceId: request.resourceId,
        resourceType: CODE_RESOURCE_TYPE
      };
    }
    const projectResourceSync = await this.syncProjectResource(next, actor, request.projectAccess);
    const synced = projectResourceSync.repo;
    const writeProjection = await this.codeRepositoryWriteProjection({
      operation: "update",
      transactionId: `code-repository:update:${repoId}:${updatedAt}`,
      repositories: [synced],
      generatedAt: updatedAt,
      actor
    });
    const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(this.persistence, [
      ...projectResourceSync.operations,
      this.repositoryUpsert(synced, repo.updatedAt, updatedAt, repo),
      this.event("code.repo.updated", repoId, { repoId, actor, changed })
    ], writeProjection, {
      namespace: this.namespace,
      ...this.tenant,
      actor,
      createdAt: updatedAt
    });
    const confirmedProjection = this.confirmedCodeRepositoryProjectionPublish(projectionLedger);
    return {
      ok: true,
      repo: synced,
      updatedAt,
      writeProjection,
      publishReceipt: confirmedProjection.publishReceipt,
      activeView: confirmedProjection.activeView
    };
  }

  async deleteRepository(repoId: string, request: AuthorizedCodeRepositoryDeleteRequest = {}): Promise<CodeRepositoryDeleteResult> {
    const actor = requireCodeActor(request.actor, "code repository deletion");
    if (repoId === DEFAULT_REPO_ID) {
      throw new CodeServiceError("default repository cannot be deleted", { status: 409 });
    }
    const repo = await this.getRepository(repoId, request.projectContext);
    const deletedAt = nowIso();
    const projectResourceSync = await this.syncProjectResource(
      { ...repo, status: "archived", archivedAt: deletedAt, updatedAt: deletedAt },
      actor,
      request.projectAccess
    );
    const archivedRepo = projectResourceSync.repo;
    const writeProjection = await this.codeRepositoryWriteProjection({
      operation: "delete",
      transactionId: `code-repository:delete:${repoId}:${deletedAt}`,
      repositories: [archivedRepo],
      generatedAt: deletedAt,
      actor
    });
    const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(this.persistence, [
      ...projectResourceSync.operations,
      this.repositoryUpsert(archivedRepo, repo.updatedAt, deletedAt, repo),
      this.event("code.repo.deleted", repoId, { repoId, name: repo.name, actor })
    ], writeProjection, {
      namespace: this.namespace,
      ...this.tenant,
      actor,
      createdAt: deletedAt
    });
    const confirmedProjection = this.confirmedCodeRepositoryProjectionPublish(projectionLedger);
    return {
      ok: true,
      repoId,
      repo: archivedRepo,
      deletedAt,
      writeProjection,
      publishReceipt: confirmedProjection.publishReceipt,
      activeView: confirmedProjection.activeView
    };
  }

  async listRepositories(projectContext?: CodeProjectContext, options: { includeArchived?: boolean } = {}): Promise<CodeRepository[]> {
    await this.ensureDefaultRepository();
    const records = await this.listAllRepositoryRecords({
      ...(projectContext?.projectId ? { projectId: projectContext.projectId } : {}),
      includeArchived: options.includeArchived
    });
    return records
      .map((record) => this.normalizeRepository(record))
      .filter((repo) => options.includeArchived || repo.status !== "archived")
      .filter((repo) => this.matchesProjectContext(repo, projectContext))
      .sort((left, right) => left.name.localeCompare(right.name));
  }

  async getRepository(repoId: string, projectContext?: CodeProjectContext): Promise<CodeRepository> {
    await this.ensureDefaultRepository();
    const record = await this.readRepositoryRecord(repoId);
    if (!record || !this.matchesProjectContext(record, projectContext)) {
      throw new CodeServiceError("code repository not found", { status: 404 });
    }
    return this.normalizeRepository(record);
  }

  async getTree(repoId: string, path = "", recursive = true): Promise<{ repoId: string; path: string; root: CodeTreeItem }> {
    const repo = await this.getRepository(repoId);
    const storageRepoId = await this.currentBranchStorageRepoId(repo);
    const relativePath = normalizeRepoPath(path);
    const targetFile = relativePath ? await this.readActiveFile(storageRepoId, relativePath) : null;
    if (targetFile) {
      return { repoId, path: relativePath, root: this.fileTreeItem(targetFile) };
    }
    const metadataPage = await this.listActiveFileMetadata(storageRepoId, relativePath ? `${relativePath}/` : "", CODE_TREE_FILE_METADATA_LIMIT + 1);
    const truncated = metadataPage.length > CODE_TREE_FILE_METADATA_LIMIT;
    const files = truncated ? metadataPage.slice(0, CODE_TREE_FILE_METADATA_LIMIT) : metadataPage;
    const hasDirectory = !relativePath || files.some((file) => file.path.startsWith(`${relativePath}/`));
    if (!hasDirectory) {
      throw new CodeServiceError("repository path not found", { status: 404 });
    }
    return {
      repoId,
      path: relativePath,
      root: this.directoryTreeItem(files, relativePath, relativePath ? basename(relativePath) : repoId, recursive ? 8 : 0, truncated)
    };
  }

  async readFile(repoId: string, path: string): Promise<CodeFile> {
    const repo = await this.getRepository(repoId);
    const storageRepoId = await this.currentBranchStorageRepoId(repo);
    const relativePath = normalizeRepoPath(path);
    if (!relativePath) throw new CodeServiceError("file path is required", { status: 400 });
    assertTextFilePath(relativePath);
    const file = await this.readActiveFile(storageRepoId, relativePath);
    if (!file) throw new CodeServiceError("file does not exist", { status: 404 });
    return this.publicFile(file, repoId);
  }

  async listFiles(repoId: string): Promise<CodeFile[]> {
    const candidates = await this.listFileMetadata(repoId, {
      includeDeleted: false,
      limit: CODE_REPOSITORY_EXPORT_FILE_LIMIT + 1
    });
    if (candidates.length > CODE_REPOSITORY_EXPORT_FILE_LIMIT) {
      throw new CodeServiceError(
        `repository export exceeds ${CODE_REPOSITORY_EXPORT_FILE_LIMIT} files`,
        { status: 413 }
      );
    }
    return mapWithConcurrency(candidates, 16, (file) => this.readFile(repoId, file.path));
  }

  async listFileMetadata(
    repoId: string,
    options: PlatformCodeFileListOptions = {}
  ): Promise<PostgresCodeFileMetadata[]> {
    const repo = await this.getRepository(repoId);
    const storageRepoId = await this.currentBranchStorageRepoId(repo);
    const files = await this.persistenceStore().listFileMetadata(this.namespace, storageRepoId, {
      ...this.tenant,
      ...options,
      includeDeleted: options.includeDeleted ?? false
    });
    return files.map((file) => ({ ...file, repoId }));
  }

  async saveFile(repoId: string, request: CodeFileSaveRequest): Promise<CodeFileSaveResult> {
    return this.withFileMutationLock(repoId, () => this.saveFileUnlocked(repoId, request));
  }
  private async saveFileUnlocked(repoId: string, request: CodeFileSaveRequest): Promise<CodeFileSaveResult> {
    const actor = requireCodeActor(request.actor, "code file save");
    const repo = await this.getRepository(repoId);
    const storageRepoId = await this.currentBranchStorageRepoId(repo);
    const relativePath = normalizeRepoPath(request.path || "");
    if (!relativePath) throw new CodeServiceError("file path is required", { status: 400 });
    assertTextFilePath(relativePath);
    if (typeof request.content !== "string") throw new CodeServiceError("content must be a string", { status: 400 });
    if (Buffer.byteLength(request.content, "utf8") > MAX_TEXT_FILE_BYTES) {
      throw new CodeServiceError("content is too large for inline editing", { status: 413 });
    }
    const existing = await this.readActiveFile(storageRepoId, relativePath);
    if (
      request.expectedModifiedAt !== undefined
      && existing?.modifiedAt !== request.expectedModifiedAt
    ) {
      throw new CodeServiceError("file changed since it was loaded", { status: 409 });
    }
    if (request.createOnly && existing) {
      throw new CodeServiceError("file already exists", { status: 409 });
    }
    const savedAt = nextIsoAfter(repo.updatedAt);
    const file = this.buildFileRecord(storageRepoId, relativePath, request.content, savedAt, actor);
    await this.persistence.writeBatch([
      this.fileUpsert(file, savedAt, savedAt),
      this.repositoryUpsert(this.repoWithUpdatedLanguages(repo, file.language, savedAt), repo.updatedAt, savedAt, repo),
      this.event("code.file.saved", repoId, { repoId, path: relativePath, actor })
    ]);
    return { ok: true, file: this.publicFile(file, repoId), savedAt };
  }

  async discardFile(repoId: string, request: CodeFileDiscardRequest): Promise<CodeFileDiscardResult> {
    return this.withFileMutationLock(repoId, () => this.discardFileUnlocked(repoId, request));
  }
  private async discardFileUnlocked(repoId: string, request: CodeFileDiscardRequest): Promise<CodeFileDiscardResult> {
    const actor = requireCodeActor(request.actor, "code file discard");
    const repo = await this.getRepository(repoId);
    const storageRepoId = await this.currentBranchStorageRepoId(repo);
    const relativePath = normalizeRepoPath(request.path || "");
    if (!relativePath) throw new CodeServiceError("file path is required", { status: 400 });
    const changes = await this.getChanges(repoId);
    if (!changes.files.some((file) => file.path === relativePath)) {
      const existing = await this.readActiveFile(storageRepoId, relativePath);
      return {
        ok: true,
        repoId,
        path: relativePath,
        deleted: !existing,
        discardedAt: nowIso(),
        ...(existing ? { file: this.publicFile(existing, repoId) } : {}),
        changes: await this.getChanges(repoId)
      };
    }
    const latestCommit = (await this.persistenceStore().listCommits(
      this.namespace,
      storageRepoId,
      1,
      this.tenant
    )).sort((left, right) => right.committedAt.localeCompare(left.committedAt))[0];
    if (!latestCommit?.snapshotRepoId) {
      throw new CodeServiceError("cannot discard a changed file without a committed baseline", { status: 409 });
    }
    const baseline = await this.persistenceStore().getFile(
      this.namespace,
      latestCommit.snapshotRepoId,
      relativePath,
      this.tenant
    );
    const current = await this.persistenceStore().getFile(this.namespace, storageRepoId, relativePath, this.tenant);
    const discardedAt = nextIsoAfter(repo.updatedAt);
    const restored = baseline && !baseline.deleted
      ? { ...baseline, repoId: storageRepoId, modifiedAt: discardedAt, updatedBy: actor }
      : undefined;
    const operations: PlatformPersistenceWriteOperation[] = [];
    if (restored) {
      operations.push(this.fileUpsert(restored, current?.modifiedAt ?? discardedAt, discardedAt));
    } else if (current && !current.deleted) {
      operations.push(this.fileUpsert({
        ...current,
        deleted: true,
        deletedAt: discardedAt,
        deletedBy: actor,
        modifiedAt: discardedAt
      }, current.modifiedAt, discardedAt));
    }
    operations.push(
      this.repositoryUpsert({ ...repo, updatedAt: discardedAt }, repo.updatedAt, discardedAt, repo),
      this.event("code.file.discarded", repoId, { repoId, path: relativePath, actor, baselineCommit: latestCommit.hash })
    );
    await this.persistence.writeBatch(operations);
    return {
      ok: true,
      repoId,
      path: relativePath,
      deleted: !restored,
      discardedAt,
      ...(restored ? { file: this.publicFile(restored, repoId) } : {}),
      changes: await this.getChanges(repoId)
    };
  }

  async renameFile(repoId: string, request: CodeFileRenameRequest): Promise<CodeFileRenameResult> {
    return this.withFileMutationLock(repoId, () => this.renameFileUnlocked(repoId, request));
  }
  private async renameFileUnlocked(repoId: string, request: CodeFileRenameRequest): Promise<CodeFileRenameResult> {
    const actor = requireCodeActor(request.actor, "code file rename");
    const repo = await this.getRepository(repoId);
    const storageRepoId = await this.currentBranchStorageRepoId(repo);
    const relativePath = normalizeRepoPath(request.path || "");
    const nextPath = normalizeRepoPath(request.newPath || "");
    if (!relativePath) throw new CodeServiceError("file path is required", { status: 400 });
    if (!nextPath) throw new CodeServiceError("new file path is required", { status: 400 });
    if (relativePath === nextPath) throw new CodeServiceError("new file path must be different", { status: 400 });
    assertTextFilePath(nextPath);
    const existing = await this.readActiveFile(storageRepoId, relativePath);
    if (!existing) throw new CodeServiceError("file does not exist", { status: 404 });
    if (await this.readActiveFile(storageRepoId, nextPath)) throw new CodeServiceError("target file already exists", { status: 409 });
    const renamedAt = nextIsoAfter(repo.updatedAt);
    const nextFile = this.buildFileRecord(storageRepoId, nextPath, existing.content, renamedAt, actor);
    const tombstone: PostgresCodeFileRecord = { ...existing, deleted: true, deletedAt: renamedAt, deletedBy: actor, modifiedAt: renamedAt };
    await this.persistence.writeBatch([
      this.fileUpsert(tombstone, existing.modifiedAt, renamedAt),
      this.fileUpsert(nextFile, renamedAt, renamedAt),
      this.repositoryUpsert(this.repoWithUpdatedLanguages(repo, nextFile.language, renamedAt), repo.updatedAt, renamedAt, repo),
      this.event("code.file.renamed", repoId, { repoId, path: relativePath, newPath: nextPath, actor })
    ]);
    return {
      ok: true,
      repoId,
      path: relativePath,
      newPath: nextPath,
      renamedAt,
      file: this.publicFile(nextFile, repoId),
      changes: await this.getChanges(repoId)
    };
  }

  async deleteFile(repoId: string, request: CodeFileDeleteRequest): Promise<CodeFileDeleteResult> {
    return this.withFileMutationLock(repoId, () => this.deleteFileUnlocked(repoId, request));
  }
  private async deleteFileUnlocked(repoId: string, request: CodeFileDeleteRequest): Promise<CodeFileDeleteResult> {
    const actor = requireCodeActor(request.actor, "code file deletion");
    const repo = await this.getRepository(repoId);
    const storageRepoId = await this.currentBranchStorageRepoId(repo);
    const relativePath = normalizeRepoPath(request.path || "");
    if (!relativePath) throw new CodeServiceError("file path is required", { status: 400 });
    const existing = await this.readActiveFile(storageRepoId, relativePath);
    if (!existing) throw new CodeServiceError("file does not exist", { status: 404 });
    const deletedAt = nextIsoAfter(repo.updatedAt);
    await this.persistence.writeBatch([
      this.fileUpsert({ ...existing, deleted: true, deletedAt, deletedBy: actor, modifiedAt: deletedAt }, existing.modifiedAt, deletedAt),
      this.repositoryUpsert({ ...repo, updatedAt: deletedAt }, repo.updatedAt, deletedAt, repo),
      this.event("code.file.deleted", repoId, { repoId, path: relativePath, actor })
    ]);
    return { ok: true, repoId, path: relativePath, deletedAt, changes: await this.getChanges(repoId) };
  }

  renameDirectory(repoId: string, request: CodeDirectoryRenameRequest): Promise<CodeDirectoryMutationResult> {
    return this.withFileMutationLock(repoId, () => this.mutateDirectory(repoId, request));
  }
  deleteDirectory(repoId: string, request: CodeDirectoryDeleteRequest): Promise<CodeDirectoryMutationResult> {
    return this.withFileMutationLock(repoId, () => this.mutateDirectory(repoId, request));
  }
  private async mutateDirectory(repoId: string, request: CodeDirectoryRenameRequest | CodeDirectoryDeleteRequest): Promise<CodeDirectoryMutationResult> {
    const actor = requireCodeActor(request.actor, "code directory mutation");
    const repo = await this.getRepository(repoId);
    if (!request.expectedUpdatedAt || request.expectedUpdatedAt !== repo.updatedAt) throw new CodeServiceError("repository changed; reload before changing a directory", { status: 409 });
    const storageRepoId = await this.currentBranchStorageRepoId(repo);
    const metadata = await this.listFileMetadata(repoId, { includeDeleted: false, limit: CODE_REPOSITORY_EXPORT_FILE_LIMIT + 1 });
    if (metadata.length > CODE_REPOSITORY_EXPORT_FILE_LIMIT) throw new CodeServiceError("directory operation exceeds the repository file limit", { status: 413 });
    const plan = planCodeDirectoryMutation(metadata, request.path, "newPath" in request ? request.newPath : undefined);
    const changedAt = nextIsoAfter(repo.updatedAt);
    const operations: PlatformPersistenceWriteOperation[] = [];
    for (const item of plan.moving) {
      const file = await this.readActiveFile(storageRepoId, item.path);
      if (!file) throw new CodeServiceError("directory changed while loading", { status: 409 });
      operations.push(this.fileUpsert({ ...file, deleted: true, deletedAt: changedAt, deletedBy: actor, modifiedAt: changedAt }, file.modifiedAt, changedAt));
      if (plan.target !== undefined) operations.push(this.fileUpsert(this.buildFileRecord(storageRepoId, plan.destination(file.path), file.content, changedAt, actor), changedAt, changedAt));
    }
    operations.push(this.repositoryUpsert({ ...repo, updatedAt: changedAt }, repo.updatedAt, changedAt, repo),
      this.event(plan.target === undefined ? "code.directory.deleted" : "code.directory.renamed", repoId,
        { repoId, path: plan.source, ...(plan.target ? { newPath: plan.target } : {}), affectedFiles: plan.moving.length, actor }));
    await this.persistence.writeBatch(operations);
    return { ok: true, repoId, path: plan.source, ...(plan.target ? { newPath: plan.target } : {}), affectedFiles: plan.moving.length, changedAt, changes: await this.getChanges(repoId) };
  }

  async searchFiles(repoId: string, query: string, limit = 50): Promise<CodeFileSearchResult> {
    const repo = await this.getRepository(repoId);
    const storageRepoId = await this.currentBranchStorageRepoId(repo);
    const maxResults = Math.max(1, Math.min(limit, 200));
    const matches = await this.persistenceStore().searchFileMetadata(this.namespace, storageRepoId, query, maxResults + 1, this.tenant);
    return {
      repoId,
      query,
      limit: maxResults,
      generatedAt: nowIso(),
      files: matches.slice(0, maxResults).map((file) => this.fileTreeItem(file)),
      truncated: matches.length > maxResults
    };
  }

  async listBranches(repoId: string, projectContext?: CodeProjectContext): Promise<CodeBranch[]> {
    const repo = await this.getRepository(repoId, projectContext);
    const branches = await this.listBranchRecords(repoId);
    const defaultBranchName = repo.settings?.defaultBranch || "master";
    const defaultBranch = branches.find((branch) => branch.name === defaultBranchName);
    const defaultCommits = defaultBranch
      ? await this.persistenceStore().listCommits(
        this.namespace,
        this.branchStorageRepoId(defaultBranch),
        100,
        this.tenant
      )
      : [];
    const settings = normalizedRepositorySettings(repo.settings, repo.branch);
    const defaultCommitHashes = new Set(defaultCommits.map((commit) => commit.hash));
    const rows = await mapWithConcurrency(
      branches,
      POSTGRES_CODE_BRANCH_COMMIT_READ_CONCURRENCY,
      async (branch): Promise<CodeBranch> => {
        const commits = branch.name === defaultBranchName
          ? defaultCommits
          : await this.persistenceStore().listCommits(
            this.namespace,
            this.branchStorageRepoId(branch),
            100,
            this.tenant
          );
        const latestCommit = commits.sort((left, right) => right.committedAt.localeCompare(left.committedAt))[0];
        const branchCommitHashes = new Set(commits.map((commit) => commit.hash));
        return {
          name: branch.name,
          current: branch.name === workspaceBranchName(repo),
          protected: settings.protectedBranches
            .some((rule) => rule.branch === branch.name),
          lastCommitAt: latestCommit?.committedAt ?? branch.createdAt,
          lastCommitBy: latestCommit?.authorName ?? branch.createdBy,
          ahead: branch.name === defaultBranchName
            ? 0
            : commits.filter((commit) => !defaultCommitHashes.has(commit.hash)).length,
          behind: branch.name === defaultBranchName
            ? 0
            : defaultCommits.filter((commit) => !branchCommitHashes.has(commit.hash)).length,
          description: projectContext ? `${projectContext.name} working branch` : "PostgreSQL-backed branch metadata"
        };
      }
    );
    return rows
      .sort((left, right) => {
        if (left.current !== right.current) return left.current ? -1 : 1;
        return left.name.localeCompare(right.name);
      });
  }

  async createBranch(repoId: string, request: CodeBranchCreateRequest): Promise<{ ok: true; branch: CodeBranch; branches: CodeBranch[] }> {
    const repo = await this.getRepository(repoId);
    const actor = requireCodeActor(request.actor, "code branch creation");
    const name = (request.name || "").trim();
    assertBranchName(name);
    const branchRecords = await this.listBranchRecords(repoId);
    if (branchRecords.some((branch) => branch.name === name)) {
      throw new CodeServiceError("branch already exists", { status: 409 });
    }
    const startPoint = request.startPoint?.trim() || workspaceBranchName(repo);
    assertBranchName(startPoint);
    const sourceBranch = branchRecords.find((branch) => branch.name === startPoint);
    if (!sourceBranch) {
      throw new CodeServiceError(`branch start point not found: ${startPoint}`, { status: 404 });
    }
    const createdAt = nowIso();
    const sourceStorageRepoId = this.branchStorageRepoId(sourceBranch);
    const storageRepoId = this.newBranchStorageRepoId(repoId, name, createdAt);
    const [sourceFileRecords, sourceCommits] = await Promise.all([
      this.persistenceStore().listFiles(this.namespace, sourceStorageRepoId, this.tenant),
      this.persistenceStore().listCommits(this.namespace, sourceStorageRepoId, 100, this.tenant)
    ]);
    const sourceFiles = sourceFileRecords.filter((file) => !file.deleted);
    const snapshotFiles = sourceFiles.map((file): PostgresCodeFileRecord => ({
      ...file,
      repoId: storageRepoId
    }));
    const changedAt = nextIsoAfter(repo.updatedAt, createdAt);
    await this.persistence.writeBatch([
      this.repositoryUpsert({...repo, updatedAt: changedAt}, repo.updatedAt, changedAt, repo),
      ...snapshotFiles.map((file) => this.fileUpsert(file, createdAt, createdAt)),
      ...sourceCommits.map((commit) => ({
        kind: "code.commit.upsert" as const,
        namespace: this.namespace,
        repoId: storageRepoId,
        commit,
        ...this.tenant
      })),
      this.branchUpsert({
        repoId,
        name,
        createdAt,
        createdBy: actor,
        storageRepoId,
        startPoint
      }),
      this.event("code.branch.created", repoId, {
        repoId,
        branch: name,
        startPoint,
        files: snapshotFiles.length,
        commits: sourceCommits.length,
        actor
      })
    ]);
    const branches = await runWithCodeBranch(request.checkout ? name : currentCodeBranch(), () => this.listBranches(repoId));
    const branch = branches.find((item) => item.name === name);
    if (!branch) throw new CodeServiceError("branch was not created", { status: 500 });
    return { ok: true, branch, branches };
  }

  async deleteBranch(repoId: string, request: CodeBranchDeleteRequest): Promise<CodeBranchDeleteResult> {
    const actor = requireCodeActor(request.actor, "code branch deletion");
    const repo = await this.getRepository(repoId);
    const name = (request.name || "").trim();
    assertBranchName(name);
    const branch = (await this.listBranchRecords(repoId)).find((candidate) => candidate.name === name);
    if (!branch) throw new CodeServiceError(`branch not found: ${name}`, { status: 404 });
    if (currentCodeBranch() === name) {
      throw new CodeServiceError("current branch cannot be deleted", { status: 409 });
    }
    if ((repo.settings?.defaultBranch || "master") === name) {
      throw new CodeServiceError("default branch cannot be deleted", { status: 409 });
    }
    if (repo.settings?.protectedBranches?.some((protection) => protection.branch === name)) {
      throw new CodeServiceError("protected branch cannot be deleted", { status: 409 });
    }
    const deletedAt = nowIso();
    const changedAt = nextIsoAfter(repo.updatedAt, deletedAt);
    await this.persistence.writeBatch([
      this.repositoryUpsert({...repo, updatedAt: changedAt}, repo.updatedAt, changedAt, repo),
      this.branchUpsert({ ...branch, deletedAt, deletedBy: actor }),
      this.event("code.branch.deleted", repoId, { repoId, branch: name, actor })
    ]);
    return {
      ok: true,
      repoId,
      branch: name,
      deletedAt,
      branches: await this.listBranches(repoId)
    };
  }

  async listTags(repoId: string): Promise<CodeTag[]> {
    await this.getRepository(repoId);
    return (await this.listTagRecords(repoId)).map((record) => ({
      name: record.tagName ?? record.name.replace(/^refs\/tags\//, ""),
      sourceBranch: record.sourceBranch ?? "master",
      commitHash: record.commitHash,
      createdAt: record.createdAt,
      createdBy: record.createdBy
    }));
  }

  async createTag(
    repoId: string,
    request: CodeTagCreateRequest
  ): Promise<{ ok: true; repoId: string; tag: CodeTag; tags: CodeTag[] }> {
    const actor = requireCodeActor(request.actor, "code tag creation");
    const repo = await this.getRepository(repoId);
    const name = (request.name || "").trim();
    assertTagName(name);
    if ((await this.listTagRecords(repoId)).some((record) => record.tagName === name)) {
      throw new CodeServiceError(`tag already exists: ${name}`, { status: 409 });
    }
    const sourceBranch = (request.sourceBranch || workspaceBranchName(repo)).trim();
    assertBranchName(sourceBranch);
    const source = (await this.listBranchRecords(repoId)).find((branch) => branch.name === sourceBranch);
    if (!source) throw new CodeServiceError(`branch not found: ${sourceBranch}`, { status: 404 });
    const settings = normalizedRepositorySettings(repo.settings, repo.branch);
    if (
      settings.restrictStableVersionTagsToProtectedBranches
      && isStableSemanticVersion(name)
      && !settings.protectedBranches.some((protection) => protection.branch === sourceBranch)
    ) {
      throw new CodeServiceError(
        `stable version tags can only be created from a protected branch: ${sourceBranch}`,
        { status: 409 }
      );
    }
    let sourceStorageRepoId = this.branchStorageRepoId(source);
    let commitHash = request.commitHash?.trim() || undefined;
    if (commitHash) {
      const commit = (await this.persistenceStore().listCommits(
        this.namespace,
        sourceStorageRepoId,
        100,
        this.tenant
      )).find((candidate) => candidate.hash === commitHash || candidate.shortHash === commitHash);
      if (!commit) throw new CodeServiceError(`commit not found on ${sourceBranch}: ${commitHash}`, { status: 404 });
      if (!commit.snapshotRepoId) {
        throw new CodeServiceError("this legacy commit does not have an immutable snapshot", { status: 409 });
      }
      commitHash = commit.hash;
      sourceStorageRepoId = commit.snapshotRepoId;
    } else {
      commitHash = (await this.persistenceStore().listCommits(
        this.namespace,
        sourceStorageRepoId,
        1,
        this.tenant
      ))[0]?.hash;
    }
    await this.validateConfiguredTagName(sourceStorageRepoId, name);

    const createdAt = nowIso();
    const storageRepoId = `${repoId}::tag::${Buffer.from(name, "utf8").toString("base64url")}::${Date.parse(createdAt).toString(36)}`;
    const files = (await this.persistenceStore().listFiles(this.namespace, sourceStorageRepoId, this.tenant))
      .filter((file) => !file.deleted);
    const record: PostgresCodeBranchRecord = {
      repoId,
      name: `refs/tags/${name}`,
      kind: "tag",
      tagName: name,
      sourceBranch,
      commitHash,
      storageRepoId,
      createdAt,
      createdBy: actor
    };
    const changedAt = nextIsoAfter(repo.updatedAt, createdAt);
    await this.persistence.writeBatch([
      this.repositoryUpsert({...repo, updatedAt: changedAt}, repo.updatedAt, changedAt, repo),
      ...files.map((file) => this.fileUpsert({ ...file, repoId: storageRepoId }, createdAt, createdAt)),
      this.branchUpsert(record),
      this.event("code.tag.created", repoId, { repoId, tag: name, sourceBranch, commitHash, actor })
    ]);
    const tag = (await this.listTags(repoId)).find((candidate) => candidate.name === name);
    if (!tag) throw new CodeServiceError("tag was not created", { status: 500 });
    return { ok: true, repoId, tag, tags: await this.listTags(repoId) };
  }

  async deleteTag(
    repoId: string,
    request: CodeTagDeleteRequest
  ): Promise<{ ok: true; repoId: string; tag: string; tags: CodeTag[] }> {
    const actor = requireCodeActor(request.actor, "code tag deletion");
    const repo = await this.getRepository(repoId);
    const name = (request.name || "").trim();
    assertTagName(name);
    const record = (await this.listTagRecords(repoId)).find((candidate) => candidate.tagName === name);
    if (!record) throw new CodeServiceError(`tag not found: ${name}`, { status: 404 });
    const deletedAt = nowIso();
    const changedAt = nextIsoAfter(repo.updatedAt, deletedAt);
    await this.persistence.writeBatch([
      this.repositoryUpsert({...repo, updatedAt: changedAt}, repo.updatedAt, changedAt, repo),
      this.branchUpsert({ ...record, deletedAt, deletedBy: actor }),
      this.event("code.tag.deleted", repoId, { repoId, tag: name, actor })
    ]);
    return { ok: true, repoId, tag: name, tags: await this.listTags(repoId) };
  }

  async checkoutBranch(repoId: string, request: CodeBranchCheckoutRequest): Promise<{ ok: true; branch: CodeBranch; branches: CodeBranch[] }> {
    await this.getRepository(repoId);
    const name = (request.name || "").trim();
    assertBranchName(name);
    if (!(await this.listBranchRecords(repoId)).some((branch) => branch.name === name)) {
      throw new CodeServiceError(`branch not found: ${name}`, { status: 404 });
    }
    const branches = await runWithCodeBranch(name, () => this.listBranches(repoId));
    const branch = branches.find((item) => item.current);
    if (!branch) throw new CodeServiceError("branch checkout failed", { status: 500 });
    return { ok: true, branch, branches };
  }

  async compareBranches(repoId: string, base: string, head: string): Promise<CodeBranchComparison> {
    await this.getRepository(repoId);
    const baseBranch = (base || "").trim();
    const headBranch = (head || "").trim();
    assertBranchName(baseBranch);
    assertBranchName(headBranch);
    if (baseBranch === headBranch) {
      throw new CodeServiceError("branch comparison requires two different branches", { status: 400 });
    }
    const branches = await this.listBranchRecords(repoId);
    const baseRecord = branches.find((branch) => branch.name === baseBranch);
    const headRecord = branches.find((branch) => branch.name === headBranch);
    if (!baseRecord) throw new CodeServiceError(`branch not found: ${baseBranch}`, { status: 404 });
    if (!headRecord) throw new CodeServiceError(`branch not found: ${headBranch}`, { status: 404 });
    const [baseCommits, headCommits] = await Promise.all([
      this.persistenceStore().listCommits(this.namespace, this.branchStorageRepoId(baseRecord), 100, this.tenant),
      this.persistenceStore().listCommits(this.namespace, this.branchStorageRepoId(headRecord), 100, this.tenant)
    ]);
    const sortedBaseCommits = baseCommits.sort((left, right) => right.committedAt.localeCompare(left.committedAt));
    const sortedHeadCommits = headCommits.sort((left, right) => right.committedAt.localeCompare(left.committedAt));
    const baseCommit = sortedBaseCommits[0];
    const headCommit = sortedHeadCommits[0];
    const [baseFiles, headFiles] = await Promise.all([
      this.committedBranchFiles(baseRecord, baseCommit),
      this.committedBranchFiles(headRecord, headCommit)
    ]);
    const { files, diff, diffTruncated } = compareCommittedCodeBranchFiles(baseBranch, headBranch, baseFiles, headFiles);
    const baseCommitHashes = new Set(sortedBaseCommits.map((commit) => commit.hash));
    const headCommitHashes = new Set(sortedHeadCommits.map((commit) => commit.hash));
    const commits = sortedHeadCommits.filter((commit) => !baseCommitHashes.has(commit.hash));
    return {
      repoId,
      base: baseBranch,
      head: headBranch,
      generatedAt: nowIso(),
      baseCommitHash: baseCommit?.hash,
      headCommitHash: headCommit?.hash,
      ahead: commits.length,
      behind: sortedBaseCommits.filter((commit) => !headCommitHashes.has(commit.hash)).length,
      files,
      commits,
      diff,
      diffTruncated
    };
  }

  async getCommittedBranchSnapshot(
    repoId: string,
    branchName: string,
    expectedCommitHash?: string
  ): Promise<CodeCommittedBranchSnapshot> {
    await this.getRepository(repoId);
    return loadCommittedCodeBranchSnapshot({
      repoId, branchName, expectedCommitHash, branches: await this.listBranchRecords(repoId),
      listCommits: (branch) => this.persistenceStore().listCommits(
        this.namespace, this.branchStorageRepoId(branch), 100, this.tenant
      ),
      listFiles: (branch, commit) => this.committedBranchFiles(branch, commit)
    });
  }

  async readArchivedCommitSnapshot(repoId: string, branch: string, commitHash: string): Promise<CodeCommittedBranchSnapshot> {
    await this.getRepository(repoId);
    assertBranchName(branch);
    const store = this.persistenceStore();
    const commit = await store.findArchivedCommit(this.namespace, repoId, this.branchStorageRepoIdPrefix(repoId, branch), commitHash, this.tenant);
    if (!commit?.snapshotRepoId) throw new CodeServiceError("Committed source snapshot is unavailable", { status: 404 });
    const files = (await store.listFiles(this.namespace, commit.snapshotRepoId, this.tenant)).filter(file => !file.deleted);
    return codeCommittedSnapshot(repoId, branch, commit.hash, files);
  }

  async mergeBranch(repoId: string, request: AuthorizedCodeBranchMergeRequest): Promise<CodeBranchMergeResult> {
    const actor = requireCodeActor(request.actor, "code branch merge");
    const repo = await this.getRepository(repoId);
    const source = (request.source || "").trim();
    const target = (request.target || workspaceBranchName(repo)).trim();
    assertBranchName(source);
    assertBranchName(target);
    if (source === target) {
      throw new CodeServiceError("merge source and target branches must be different", { status: 400 });
    }
    const branches = await this.listBranchRecords(repoId);
    const sourceBranch = branches.find((branch) => branch.name === source);
    const targetBranch = branches.find((branch) => branch.name === target);
    if (!sourceBranch) throw new CodeServiceError(`branch not found: ${source}`, { status: 404 });
    if (!targetBranch) throw new CodeServiceError(`branch not found: ${target}`, { status: 404 });
    const targetIsProtected = normalizedRepositorySettings(repo.settings, repo.branch).protectedBranches
      .some((rule) => rule.branch === target);
    const proposalAuthorization = request.proposalAuthorization;
    if (
      proposalAuthorization
      && (
        proposalAuthorization.source !== source
        || proposalAuthorization.target !== target
        || !proposalAuthorization.proposalId.trim()
        || !proposalAuthorization.sourceCommitHash.trim()
        || !proposalAuthorization.targetCommitHash.trim()
      )
    ) {
      throw new CodeServiceError("pull request authorization does not match the merge branches", { status: 409 });
    }
    if (targetIsProtected && !proposalAuthorization) {
      throw new CodeServiceError("protected branch can only be changed through a pull request", { status: 409 });
    }
    const [sourceCommits, targetCommits] = await Promise.all([
      this.persistenceStore().listCommits(this.namespace, this.branchStorageRepoId(sourceBranch), 1, this.tenant),
      this.persistenceStore().listCommits(this.namespace, this.branchStorageRepoId(targetBranch), 1, this.tenant)
    ]);
    const sourceCommit = sourceCommits.sort((left, right) => right.committedAt.localeCompare(left.committedAt))[0];
    const targetCommit = targetCommits.sort((left, right) => right.committedAt.localeCompare(left.committedAt))[0];
    if (!sourceCommit?.snapshotRepoId || !targetCommit?.snapshotRepoId) {
      throw new CodeServiceError("branch merge requires immutable source and target commit snapshots", { status: 409 });
    }
    if (
      proposalAuthorization
      && (
        proposalAuthorization.sourceCommitHash !== sourceCommit.hash
        || proposalAuthorization.targetCommitHash !== targetCommit.hash
      )
    ) {
      throw new CodeServiceError("pull request authorization is stale for the current branch commits", { status: 409 });
    }
    const [sourceFiles, targetFiles, activeTargetFiles] = await Promise.all([
      this.committedBranchFiles(sourceBranch, sourceCommit),
      this.committedBranchFiles(targetBranch, targetCommit),
      this.activeBranchFiles(targetBranch)
    ]);
    if (compareCodeWorkingTree(activeTargetFiles, targetFiles).length) {
      throw new CodeServiceError(`target branch ${target} has uncommitted changes`, { status: 409 });
    }
    const dryRun = Boolean(request.dryRun);
    const generatedAt = nextIsoAfter(repo.updatedAt);
    let commit = dryRun ? undefined : this.syntheticCommit(request.message || `Merge ${source} into ${target}`, actor, generatedAt);
    if (commit) {
      const targetStorageRepoId = this.branchStorageRepoId(targetBranch);
      const sourcePaths = new Set(sourceFiles.map((file) => file.path));
      const mergedFiles = sourceFiles.map((file): PostgresCodeFileRecord => ({
        ...file,
        repoId: targetStorageRepoId,
        modifiedAt: generatedAt,
        updatedBy: actor,
        deleted: false,
        deletedAt: undefined,
        deletedBy: undefined
      }));
      const removedFiles = targetFiles
        .filter((file) => !sourcePaths.has(file.path))
        .map((file): PostgresCodeFileRecord => ({
          ...file,
          repoId: targetStorageRepoId,
          modifiedAt: generatedAt,
          deleted: true,
          deletedAt: generatedAt,
          deletedBy: actor
        }));
      const snapshotRepoId = `${targetStorageRepoId}::commit::${commit.hash}`;
      const persistedCommit: CodeCommit = { ...commit, snapshotRepoId };
      await this.persistence.writeBatch([
        ...mergedFiles.map((file) => this.fileUpsert(file, generatedAt, generatedAt)),
        ...removedFiles.map((file) => this.fileUpsert(file, file.modifiedAt, generatedAt)),
        ...mergedFiles.map((file) => this.fileUpsert({ ...file, repoId: snapshotRepoId }, generatedAt, generatedAt)),
        {
          kind: "code.commit.upsert",
          namespace: this.namespace,
          repoId: targetStorageRepoId,
          commit: persistedCommit,
          ...this.tenant
        },
        this.repositoryUpsert({ ...repo, updatedAt: generatedAt }, repo.updatedAt, generatedAt, repo),
        this.event("code.branch.merged", repoId, {
          repoId,
          source,
          target,
          proposalId: proposalAuthorization?.proposalId,
          commit: commit.hash,
          files: mergedFiles.length,
          actor
        })
      ]);
      commit = persistedCommit;
    }
    return {
      ok: true,
      repoId,
      source,
      target,
      dryRun,
      merged: !dryRun,
      fastForward: true,
      generatedAt,
      commit,
      branches: await this.listBranches(repoId),
      changes: await this.getChanges(repoId)
    };
  }

  async getChanges(repoId: string, projectContext?: CodeProjectContext): Promise<CodeChangeSummary> {
    const repo = await this.getRepository(repoId, projectContext);
    const branchName = workspaceBranchName(repo);
    const branches = await this.listBranchRecords(repoId);
    const currentBranch = branches.find((branch) => branch.name === branchName);
    if (!currentBranch) throw new CodeServiceError(`workspace branch not found: ${branchName}`, { status: 409 });
    const storageRepoId = this.branchStorageRepoId(currentBranch);
    const [workingFiles, commits] = await Promise.all([
      this.persistenceStore().listFiles(this.namespace, storageRepoId, this.tenant),
      this.persistenceStore().listCommits(this.namespace, storageRepoId, 1, this.tenant)
    ]);
    const latestCommit = commits.sort((left, right) => right.committedAt.localeCompare(left.committedAt))[0];
    const baselineAt = latestCommit?.committedAt ?? currentBranch?.createdAt ?? repo.updatedAt;
    const baselineFiles = latestCommit?.snapshotRepoId
      ? (await this.persistenceStore().listFiles(this.namespace, latestCommit.snapshotRepoId, this.tenant))
        .filter((file) => !file.deleted)
      : [];
    const files = latestCommit?.snapshotRepoId
      ? compareCodeWorkingTree(workingFiles, baselineFiles)
      : workingFiles
        .filter((file) => file.modifiedAt > baselineAt)
        .map((file) => ({
          path: file.path,
          status: file.deleted ? "deleted" as const : "modified" as const,
          language: file.language,
          modifiedAt: file.modifiedAt
        }))
        .sort((left, right) => left.path.localeCompare(right.path));
    return {
      repoId,
      branch: branchName,
      projectContext: repo.projectContext,
      dirty: files.length > 0,
      generatedAt: nowIso(),
      baselineAt,
      files,
      summary: {
        changedFiles: files.length,
        stagedFiles: 0,
        unstagedFiles: files.length,
        untrackedFiles: files.filter((file) => file.status === "added").length
      }
    };
  }

  async getDiff(repoId: string, path?: string): Promise<CodeDiff> {
    const repo = await this.getRepository(repoId);
    const branchName = workspaceBranchName(repo);
    const storageRepoId = await this.currentBranchStorageRepoId(repo);
    const [changes, workingFiles, commits] = await Promise.all([
      this.getChanges(repoId),
      this.persistenceStore().listFiles(this.namespace, storageRepoId, this.tenant),
      this.persistenceStore().listCommits(this.namespace, storageRepoId, 1, this.tenant)
    ]);
    const latestCommit = commits.sort((left, right) => right.committedAt.localeCompare(left.committedAt))[0];
    const baselineFiles = latestCommit?.snapshotRepoId
      ? (await this.persistenceStore().listFiles(this.namespace, latestCommit.snapshotRepoId, this.tenant))
        .filter((file) => !file.deleted)
      : [];
    const relativePath = path ? normalizeRepoPath(path) : undefined;
    const files = relativePath ? changes.files.filter((file) => file.path === relativePath) : changes.files;
    const baselineByPath = new Map(baselineFiles.map((file) => [file.path, file]));
    const workingByPath = new Map(workingFiles.filter((file) => !file.deleted).map((file) => [file.path, file]));
    const rendered = renderCodeBranchDiff(
      latestCommit?.shortHash ?? "baseline",
      branchName,
      files,
      baselineByPath,
      workingByPath
    );
    return {
      repoId,
      branch: branchName,
      path: relativePath,
      generatedAt: nowIso(),
      diff: rendered.diff,
      truncated: rendered.truncated
    };
  }

  async listCommits(repoId: string, limit = 20): Promise<CodeCommit[]> {
    const repo = await this.getRepository(repoId);
    const storageRepoId = await this.currentBranchStorageRepoId(repo);
    return (await this.persistenceStore().listCommits(this.namespace, storageRepoId, limit, this.tenant))
      .sort((left, right) => right.committedAt.localeCompare(left.committedAt))
      .slice(0, Math.max(1, Math.min(limit, 100)));
  }

  private sourceCapture(): NativeCodeSourceCapture {
    return {owner:this,repository:id=>this.getRepository(id),branch:workspaceBranchName,
      storage:repo=>this.currentBranchStorageRepoId(repo),files:id=>this.persistenceStore().listFiles(this.namespace,id,this.tenant),
      commits:(id,limit)=>this.persistenceStore().listCommits(this.namespace,id,limit,this.tenant),changes:id=>this.getChanges(id),
      assertRevision:repo=>this.assertRepositoryRevision(repo),committed:(id,branch,hash)=>this.getCommittedBranchSnapshot(id,branch,hash)};
  }
  async prepareCommit(repoId: string, request: CodeCommitRequest): Promise<PreparedCodeCommit> {
    return captureNativeCodeCommit(this.sourceCapture(),repoId,request);
  }
  async getWorkingBranchSnapshot(repoId: string) {
    return captureNativeWorkingCode(this.sourceCapture(),repoId);
  }

  private async assertRepositoryRevision(repo: CodeRepository): Promise<void> {
    if (!isDeepStrictEqual(await this.readRepositoryRecord(repo.repoId), codeRepositoryRevision(repo)))
      throw new CodeServiceError("Repository changed during native source capture", {status: 409});
  }

  async validateBuildSourceSnapshot(repoId: string, snapshot: CodeBuildSourceSnapshot): Promise<void> {
    return validateNativeCodeCapture(this.sourceCapture(),repoId,snapshot);
  }

  async createCommit(repoId: string, request: CodeCommitRequest, prepared?: PreparedCodeCommit,
    authority?: {authorize(): Promise<void>; authorizeAfterCommit?(commit: CodeCommit): Promise<void>}): Promise<{ ok: true; commit: CodeCommit; changes: CodeChangeSummary }> {
    const actor = requireCodeActor(request.actor, "code commit");
    const snapshot = prepared ?? await this.prepareCommit(repoId, request);
    const preparation = requireNativeCodeCommit(snapshot, this, request);
    const {repo, storageRepoId, records: snapshotFiles} = preparation;
    if (repo.repoId !== repoId || snapshot.branch !== workspaceBranchName(repo))
      throw new CodeServiceError("The checked native commit targets another repository or branch", {status: 409});
    await this.validateBuildSourceSnapshot(repoId, snapshot);
    await authority?.authorize();
    const committedAt = nextIsoAfter(repo.updatedAt);
    const commit = await this.writeCommit(
      repo,
      this.syntheticCommit(request.message || `Runtime code checkpoint ${randomUUID().slice(0, 8)}`, actor, committedAt),
      storageRepoId,
      snapshotFiles,
      authority?.authorize
    );
    await authority?.authorizeAfterCommit?.(commit);
    return { ok: true, commit, changes: await this.getChanges(repoId) };
  }

  private async ensureDefaultRepository(): Promise<void> {
    if (await this.readRepositoryRecord(DEFAULT_REPO_ID)) return;
    const createdAt = nowIso();
    const repo: CodeRepository = {
      repoId: DEFAULT_REPO_ID,
      name: "Runtime Config Repository",
      description: "Managed Foundry repository for runtime configuration code.",
      branch: "master",
      root: this.repositoryRoot(DEFAULT_REPO_ID),
      managed: true,
      provider: this.kind,
      kind: "general",
      templateId: "runtime-default",
      entrypoint: "transforms/runtime/source_record_profile.py",
      status: "active",
      settings: defaultRepositorySettings("master"),
      languages: ["python", "json", "markdown"],
      updatedAt: createdAt,
      capabilities: ["postgres-backed repository", "persistent file tree", "file read/write"],
      tags: ["runtime", "config"]
    };
    const files = [
      this.buildFileRecord(DEFAULT_REPO_ID, "README.md", [
        "# Runtime Config Repository",
        "",
        "This repository stores runtime transforms, ontology files, and platform configuration.",
        ""
      ].join("\n"), createdAt, "postgres-code-service"),
      this.buildFileRecord(DEFAULT_REPO_ID, "transforms/runtime/source_record_profile.py", [
        "from pyspark.sql import functions as F",
        "from transforms.api import transform_df, Input, Output",
        "",
        "",
        "@transform_df(",
        "    Output(\"runtime_source_profile\"),",
        "    records_df=Input(\"source_records\"),",
        "    relations_df=Input(\"source_relationships\"),",
        ")",
        "def compute(records_df, relations_df):",
        "    active_records = records_df.filter(F.col(\"status\") != \"archived\")",
        "    relation_counts = relations_df.groupBy(\"source_id\").count()",
        "    return active_records.join(",
        "        relation_counts,",
        "        active_records.record_id == relation_counts.source_id,",
        "        \"left\"",
        "    )",
        ""
      ].join("\n"), createdAt, "postgres-code-service"),
      this.buildFileRecord(DEFAULT_REPO_ID, "ontology/object-types/SourceRecord.json", `${JSON.stringify({
        id: "runtime.SourceRecord",
        name: "Source Record",
        primaryKey: "record_id",
        lifecycleStates: ["draft", "active", "archived"],
        dataSources: ["runtime_source_profile"]
      }, null, 2)}\n`, createdAt, "postgres-code-service")
    ];
    await this.persistence.writeBatch([
      this.repositoryUpsert(repo, createdAt, createdAt, null),
      this.branchUpsert({
        repoId: DEFAULT_REPO_ID,
        name: "master",
        createdAt,
        createdBy: "postgres-code-service",
        storageRepoId: DEFAULT_REPO_ID
      }),
      ...files.map((file) => this.fileUpsert(file, createdAt, createdAt)),
      this.event("code.repo.default_seeded", DEFAULT_REPO_ID, { repoId: DEFAULT_REPO_ID })
    ]);
  }

  private async nextAvailableRepoId(baseId: string): Promise<string> {
    const base = slugifyIdentifier(baseId);
    assertIdentifier(base, "repo id");
    let candidate = base;
    for (let index = 2; index < 1000; index += 1) {
      if (!(await this.readRepositoryRecord(candidate))) return candidate;
      candidate = `${base}-${index}`;
    }
    throw new CodeServiceError("could not allocate repository id", { status: 409 });
  }

  private repositoryRoot(repoId: string): string {
    return `postgres://${this.namespace}/${CODE_AREA}/repos/${repoId}`;
  }

  private readRepositoryRecord(repoId: string) {
    assertIdentifier(repoId, "repo id");
    return this.persistenceStore().getRepository(this.namespace, repoId, this.tenant);
  }

  private normalizeRepository(repo: CodeRepository): CodeRepository {
    const settings = normalizedRepositorySettings(repo.settings, repo.branch);
    return rememberCodeRepositoryRevision({
      ...repo,
      branch: settings.defaultBranch,
      root: repo.root || this.repositoryRoot(repo.repoId),
      managed: true,
      provider: this.kind,
      status: repo.status ?? "active",
      settings
    }, repo);
  }

  private async codeRepositoryWriteProjection(options: {
    operation: "append" | "update" | "delete";
    transactionId: string;
    repositories: CodeRepository[];
    generatedAt: string;
    actor: string;
  }): Promise<PlatformDatasetKernelTransactionProjectionReadModel> {
    const activeViewRepositories = await this.codeRepositoryActiveViewRepositories(options.repositories);
    return platformDatasetKernelWriteProjectionFromCodeRepositories({
      generatedAt: options.generatedAt,
      transactionId: options.transactionId,
      operation: options.operation,
      repositories: options.repositories,
      activeViewRepositories,
      actor: options.actor
    });
  }

  private async codeRepositoryActiveViewRepositories(nextRepositories: CodeRepository[]): Promise<CodeRepository[]> {
    const projectId = this.scopedProjectId(nextRepositories);
    const records = await this.listAllRepositoryRecords({
      ...(projectId ? { projectId } : {}),
      includeArchived: true
    });
    const repositories = new Map<string, CodeRepository>();
    for (const record of records.map((repo) => this.normalizeRepository(repo))) {
      if (projectId && !this.matchesProjectContext(record, {
        projectId,
        name: projectId,
        location: "",
        pathSegments: []
      })) continue;
      repositories.set(record.repoId, record);
    }
    for (const repository of nextRepositories) {
      repositories.set(repository.repoId, this.normalizeRepository(repository));
    }
    return Array.from(repositories.values()).sort((left, right) => left.name.localeCompare(right.name));
  }

  private async listAllRepositoryRecords(filters: {
    projectId?: string;
    includeArchived?: boolean;
  }): Promise<CodeRepository[]> {
    const records: CodeRepository[] = [];
    let cursor: { name: string; repoId: string } | undefined;
    for (;;) {
      const page = await this.persistenceStore().listRepositories(this.namespace, CODE_REPOSITORY_LIST_PAGE_SIZE, {
        ...this.tenant,
        ...filters,
        ...(cursor ? { cursor } : {})
      });
      records.push(...page);
      if (page.length < CODE_REPOSITORY_LIST_PAGE_SIZE) break;
      const last = page[page.length - 1];
      cursor = { name: last.name, repoId: last.repoId };
    }
    return records;
  }

  private scopedProjectId(repositories: CodeRepository[]): string | undefined {
    const projectIds = Array.from(new Set(repositories.map((repository) =>
      repository.projectId ?? repository.projectBinding?.projectId ?? repository.projectContext?.projectId
    ).filter((projectId): projectId is string => Boolean(projectId))));
    return projectIds.length === 1 ? projectIds[0] : undefined;
  }

  private confirmedCodeRepositoryProjectionPublish(
    projectionLedger: PlatformDatasetKernelProjectionPublishResult
  ): {
    publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
    activeView: PlatformDatasetKernelActiveView;
  } {
    if (!projectionLedger.receipt) {
      throw new CodeServiceError("code repository DatasetKernel projection publish receipt missing", { status: 500 });
    }
    if (!projectionLedger.activeView) {
      throw new CodeServiceError("code repository DatasetKernel active view confirmation missing", { status: 500 });
    }
    return {
      publishReceipt: projectionLedger.receipt,
      activeView: projectionLedger.activeView
    };
  }

  private repositoryUpsert(repo: CodeRepository, createdAt: string, updatedAt: string, expected: CodeRepository | null) {
    return {
      kind: "code.repository.upsert" as const,
      namespace: this.namespace,
      repository: repo,
      createdAt,
      updatedAt,
      expected: expected === null ? {absent: true as const} : {payload: codeRepositoryRevision(expected)},
      ...this.tenant
    };
  }

  private branchUpsert(branch: PostgresCodeBranchRecord) {
    return {
      kind: "code.branch.upsert" as const,
      namespace: this.namespace,
      branch,
      ...this.tenant
    };
  }

  private fileUpsert(file: PostgresCodeFileRecord, createdAt: string, updatedAt: string) {
    return {
      kind: "code.file.upsert" as const,
      namespace: this.namespace,
      file,
      createdAt,
      updatedAt,
      ...this.tenant
    };
  }

  private event(eventType: string, recordId: string, payload: Record<string, unknown>) {
    return {
      kind: "event.append" as const,
      event: {
        namespace: this.namespace,
        area: CODE_AREA,
        eventType,
        recordId,
        payload,
        ...this.tenant
      }
    };
  }

  private fileRecordId(repoId: string, path: string): string {
    return `${repoId}:${Buffer.from(path, "utf8").toString("base64url")}`;
  }

  private buildFileRecord(repoId: string, inputPath: string, content: string, modifiedAt: string, actor: string): PostgresCodeFileRecord {
    const path = normalizeRepoPath(inputPath);
    if (!path) throw new CodeServiceError("file path is required", { status: 400 });
    assertTextFilePath(path);
    if (Buffer.byteLength(content, "utf8") > MAX_TEXT_FILE_BYTES) {
      throw new CodeServiceError("content is too large for inline editing", { status: 413 });
    }
    return {
      repoId,
      path,
      language: languageForPath(path),
      content,
      size: Buffer.byteLength(content, "utf8"),
      modifiedAt,
      updatedBy: actor
    };
  }

  private async listActiveFileMetadata(
    storageRepoId: string,
    pathPrefix = "",
    limit = CODE_TREE_FILE_METADATA_LIMIT
  ): Promise<PostgresCodeFileMetadata[]> {
    return this.persistenceStore().listFileMetadata(this.namespace, storageRepoId, {
      ...this.tenant,
      pathPrefix,
      includeDeleted: false,
      limit
    });
  }

  private async readActiveFile(repoId: string, path: string): Promise<PostgresCodeFileRecord | null> {
    const record = await this.persistenceStore().getFile(this.namespace, repoId, path, this.tenant);
    return record && !record.deleted ? record : null;
  }

  private publicFile(file: PostgresCodeFileRecord, repoId = file.repoId): CodeFile {
    return {
      repoId,
      path: file.path,
      language: file.language,
      content: file.content,
      size: file.size,
      modifiedAt: file.modifiedAt
    };
  }

  private fileTreeItem(file: PostgresCodeFileMetadata): CodeTreeItem {
    return {
      name: basename(file.path),
      path: file.path,
      kind: "file",
      language: file.language,
      size: file.size,
      modifiedAt: file.modifiedAt
    };
  }

  private directoryTreeItem(
    files: PostgresCodeFileMetadata[],
    directoryPath: string,
    name: string,
    maxDepth: number,
    truncated = false
  ): CodeTreeItem {
    const children: CodeTreeItem[] = [];
    const prefix = directoryPath ? `${directoryPath}/` : "";
    const directNames = new Set<string>();
    for (const file of files) {
      if (!file.path.startsWith(prefix)) continue;
      const remainder = file.path.slice(prefix.length);
      if (!remainder) continue;
      directNames.add(remainder.split("/")[0] ?? remainder);
    }
    for (const childName of [...directNames].sort()) {
      const childPath = prefix ? `${prefix}${childName}` : childName;
      const childFile = files.find((file) => file.path === childPath);
      if (childFile) {
        children.push(this.fileTreeItem(childFile));
      } else {
        const nested = files.filter((file) => file.path.startsWith(`${childPath}/`));
        const latest = nested.map((file) => file.modifiedAt).sort().at(-1) ?? nowIso();
        children.push({
          name: childName,
          path: childPath,
          kind: "directory",
          modifiedAt: latest,
          children: maxDepth > 0 ? this.directoryTreeItem(files, childPath, childName, maxDepth - 1).children : []
        });
      }
    }
    return {
      name,
      path: directoryPath,
      kind: "directory",
      modifiedAt: children.map((child) => child.modifiedAt).sort().at(-1) ?? nowIso(),
      children,
      ...(truncated ? { truncated: true } : {})
    };
  }

  private async listBranchRecords(repoId: string): Promise<PostgresCodeBranchRecord[]> {
    const repository = await this.getRepository(repoId);
    const branches = (await this.persistenceStore().listBranches(this.namespace, repoId, this.tenant))
      .filter((branch) => branch.kind !== "tag" && !branch.deletedAt);
    if (branches.length) {
      const legacyBranches = branches.filter((branch) => !branch.storageRepoId);
      if (!legacyBranches.length) return branches;
      const [canonicalFileRecords, canonicalCommits] = await Promise.all([
        this.persistenceStore().listFiles(this.namespace, repoId, this.tenant),
        this.persistenceStore().listCommits(this.namespace, repoId, 100, this.tenant)
      ]);
      const canonicalFiles = canonicalFileRecords.filter((file) => !file.deleted);
      const migrated = branches.map((branch): PostgresCodeBranchRecord => ({
        ...branch,
        storageRepoId: branch.name === "master"
          ? repoId
          : this.newBranchStorageRepoId(repoId, branch.name, branch.createdAt)
      }));
      const changedAt = nextIsoAfter(repository.updatedAt);
      await this.persistence.writeBatch([
        this.repositoryUpsert({...repository, updatedAt: changedAt}, repository.updatedAt, changedAt, repository),
        ...migrated.flatMap((branch) => {
        const legacy = legacyBranches.some((candidate) => candidate.name === branch.name);
        if (!legacy) return [];
        const storageRepoId = this.branchStorageRepoId(branch);
        return [
          ...(storageRepoId === repoId ? [] : canonicalFiles.map((file) => this.fileUpsert({
            ...file,
            repoId: storageRepoId
          }, branch.createdAt, branch.createdAt))),
          ...(storageRepoId === repoId ? [] : canonicalCommits.map((commit) => ({
            kind: "code.commit.upsert" as const,
            namespace: this.namespace,
            repoId: storageRepoId,
            commit,
            ...this.tenant
          }))),
          this.branchUpsert(branch)
        ];
      })]);
      return migrated;
    }
    const createdAt = nowIso();
    const branch = {
      repoId,
      name: "master",
      createdAt,
      createdBy: "postgres-code-service",
      storageRepoId: repoId
    };
    const changedAt = nextIsoAfter(repository.updatedAt, createdAt);
    await this.persistence.writeBatch([
      this.repositoryUpsert({...repository, updatedAt: changedAt}, repository.updatedAt, changedAt, repository),
      this.branchUpsert(branch)
    ]);
    return [branch];
  }

  private async listTagRecords(repoId: string): Promise<PostgresCodeBranchRecord[]> {
    return (await this.persistenceStore().listBranches(this.namespace, repoId, this.tenant))
      .filter((record) => record.kind === "tag" && !record.deletedAt)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  private async validateConfiguredTagName(storageRepoId: string, name: string): Promise<void> {
    const settings = await this.persistenceStore().getFile(
      this.namespace,
      storageRepoId,
      "repoSettings.json",
      this.tenant
    );
    if (!settings || settings.deleted) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(settings.content);
    } catch {
      throw new CodeServiceError("repoSettings.json is not valid JSON", { status: 409 });
    }
    const validation = (parsed as { tagNameValidation?: { regex?: unknown; errorMessage?: unknown } }).tagNameValidation;
    if (!validation) return;
    if (typeof validation.regex !== "string" || !validation.regex) {
      throw new CodeServiceError("repoSettings.json tagNameValidation.regex must be a non-empty string", { status: 409 });
    }
    let pattern: RegExp;
    try {
      pattern = new RegExp(validation.regex);
    } catch {
      throw new CodeServiceError("repoSettings.json tagNameValidation.regex is invalid", { status: 409 });
    }
    if (!pattern.test(name)) {
      throw new CodeServiceError(
        typeof validation.errorMessage === "string" && validation.errorMessage.trim()
          ? validation.errorMessage.trim()
          : "tag name does not match repository naming requirements",
        { status: 400 }
      );
    }
  }

  private branchStorageRepoId(branch: PostgresCodeBranchRecord): string {
    return branch.storageRepoId || branch.repoId;
  }

  private newBranchStorageRepoId(repoId: string, branchName: string, createdAt: string): string {
    return `${this.branchStorageRepoIdPrefix(repoId, branchName)}${Date.parse(createdAt).toString(36)}`;
  }

  private branchStorageRepoIdPrefix(repoId: string, branchName: string): string {
    return `${repoId}::branch::${Buffer.from(branchName, "utf8").toString("base64url")}::`;
  }

  private async currentBranchStorageRepoId(repo: CodeRepository): Promise<string> {
    const branchName = workspaceBranchName(repo);
    const branch = (await this.listBranchRecords(repo.repoId))
      .find((candidate) => candidate.name === branchName);
    if (!branch) {
      throw new CodeServiceError(`workspace branch not found: ${branchName}`, { status: 409 });
    }
    return this.branchStorageRepoId(branch);
  }

  private async activeBranchFiles(branch: PostgresCodeBranchRecord): Promise<PostgresCodeFileRecord[]> {
    return (await this.persistenceStore().listFiles(
      this.namespace,
      this.branchStorageRepoId(branch),
      this.tenant
    )).filter((file) => !file.deleted);
  }

  private async committedBranchFiles(
    branch: PostgresCodeBranchRecord,
    commit: CodeCommit | undefined
  ): Promise<PostgresCodeFileRecord[]> {
    if (!commit?.snapshotRepoId) return this.activeBranchFiles(branch);
    return (await this.persistenceStore().listFiles(
      this.namespace,
      commit.snapshotRepoId,
      this.tenant
    )).filter((file) => !file.deleted);
  }

  private syntheticCommit(message: string, actor: string, committedAt: string): CodeCommit {
    const hash = randomUUID().replace(/-/g, "");
    return {
      hash,
      shortHash: hash.slice(0, 8),
      authorName: actor,
      authorEmail: `${actor}@local`,
      committedAt,
      message: message.trim() || `Runtime code checkpoint ${hash.slice(0, 8)}`
    };
  }

  private async writeCommit(
    repo: CodeRepository,
    commit: CodeCommit,
    storageRepoId: string,
    snapshotFiles?: PostgresCodeFileRecord[],
    authorize?: () => Promise<void>
  ): Promise<CodeCommit> {
    const snapshotRepoId = `${storageRepoId}::commit::${commit.hash}`;
    const files = snapshotFiles ?? (await this.persistenceStore().listFiles(this.namespace, storageRepoId, this.tenant))
      .filter((file) => !file.deleted);
    const persistedCommit = { ...commit, snapshotRepoId };
    await this.persistence.writeBatch([
      ...files.map((file) => this.fileUpsert({
        ...file,
        repoId: snapshotRepoId
      }, commit.committedAt, commit.committedAt)),
      {
        kind: "code.commit.upsert",
        namespace: this.namespace,
        repoId: storageRepoId,
        commit: persistedCommit,
        ...this.tenant
      },
      this.repositoryUpsert({ ...repo, updatedAt: commit.committedAt }, repo.updatedAt, commit.committedAt, repo),
      this.event("code.commit.created", repo.repoId, { repoId: repo.repoId, commit: commit.hash, message: commit.message })
    ], authorize ? {guard: createPlatformPersistenceCommitGuard(authorize)} : undefined);
    return persistedCommit;
  }

  private repoWithUpdatedLanguages(repo: CodeRepository, language: string, updatedAt: string): CodeRepository {
    return {
      ...repo,
      languages: Array.from(new Set([...repo.languages, language])),
      updatedAt
    };
  }

  private matchesProjectContext(repo: CodeRepository, projectContext?: CodeProjectContext): boolean {
    if (!projectContext?.projectId) return true;
    return repo.projectContext?.projectId === projectContext.projectId || repo.projectId === projectContext.projectId;
  }

  private async syncProjectResource(
    repo: CodeRepository,
    actor: string,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<CodeProjectResourceSyncResult> {
    return planCodeRepositoryResourceProjection(repo, actor, projectAccess, {
      enabled: Boolean(this.projects),
      authorizeAccess: (verifiedActor, access, projectId, resourceId) => this.authorizedProjectAccess(verifiedActor, access, projectId, resourceId),
      findResource: (projectId, resourceId, repoId, access) => this.findRepositoryResource(projectId, resourceId, repoId, access),
      createResource: (projectId, request) => this.requireProjectResourceCreateOperations().call(this.projects, projectId, request),
      updateResource: (projectId, resourceId, request) => this.requireProjectResourceUpdateOperations().call(this.projects, projectId, resourceId, request)
    });
  }

  private requireProjectResourceCreateOperations(): NonNullable<PlatformProjectService["getResourceCreateOperations"]> {
    const prepare = this.projects?.getResourceCreateOperations;
    if (!prepare) {
      throw new CodeServiceError("atomic project resource creation is unavailable", { status: 503 });
    }
    return prepare;
  }

  private requireProjectResourceUpdateOperations(): NonNullable<PlatformProjectService["getResourceUpdateOperations"]> {
    const prepare = this.projects?.getResourceUpdateOperations;
    if (!prepare) {
      throw new CodeServiceError("atomic project resource update is unavailable", { status: 503 });
    }
    return prepare;
  }

  private async findRepositoryResource(
    projectId: string,
    resourceId: string | undefined,
    repoId: string,
    access: PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceRecord | null> {
    if (!this.projects) return null;
    if (resourceId && this.projects.getResource) {
      try {
        return (await this.projects.getResource(projectId, resourceId, access)).resource;
      } catch (error) {
        if (!isProjectResourceNotFound(error)) throw error;
      }
    }
    if (!this.projects.searchResources) return null;
    const listed = await this.projects.searchResources({
      projectId,
      query: repoId,
      resourceType: CODE_RESOURCE_TYPE,
      status: null,
      limit: 10,
      ...access
    });
    return listed.items.find((resource) =>
      (resource.resourceType === CODE_RESOURCE_TYPE || resource.metadata?.artifactType === "code-repository") &&
      resource.metadata?.repoId === repoId
    ) ?? null;
  }

  private authorizedProjectAccess(
    actor: string,
    projectAccess: PlatformProjectAccessOptions | undefined,
    projectId: string,
    resourceId?: string
  ): PlatformProjectAccessOptions {
    if (!projectAccess) {
      throw new CodeServiceError("project-bound repository writes require verified project access", { status: 403 });
    }
    const elevated = projectAccessIsElevated(projectAccess, "resource.write", {
      projectId,
      ...(resourceId ? { resourceId } : {})
    });
    if (!elevated && projectAccess.actor !== actor) {
      throw new CodeServiceError("repository actor does not match verified project access", { status: 403 });
    }
    return { ...projectAccess, ...this.tenant, actor };
  }
}

function isProjectResourceNotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  return (error as { status?: unknown }).status === 404;
}
