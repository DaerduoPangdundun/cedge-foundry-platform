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
  CodeBranchMergeRequest,
  CodeBranchMergeResult,
  CodeChangeSummary,
  CodeCommit,
  CodeCommitRequest,
  CodeDiff,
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
  CodeRequiredReviewer,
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
  AuthorizedCodeRepositoryDeleteRequest,
  AuthorizedCodeRepositoryUpdateRequest,
  RepositoryProvider
} from "../repositories/repository_provider.js";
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
import { projectAccessIsElevated } from "../../platform/projects/platform_project_access_elevation.js";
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

const CODE_AREA = "code";
const CODE_RESOURCE_TYPE = CODE_REPOSITORY_RESOURCE_TYPE;
const CODE_RESOURCE_SECTION = "code";
const CODE_RESOURCE_ICON = "code";
const CODE_TREE_FILE_METADATA_LIMIT = 2000;
const CODE_REPOSITORY_LIST_PAGE_SIZE = 500;
const CODE_BRANCH_DIFF_MAX_BYTES = 200_000;
export const POSTGRES_CODE_BRANCH_COMMIT_READ_CONCURRENCY = 8;

function defaultRepositorySettings(defaultBranch = "master"): CodeRepositorySettings {
  return {
    defaultBranch,
    mergeModes: ["squash", "merge", "fast-forward"],
    autoGenerateCommitMessages: true,
    protectedBranches: [{
      branch: defaultBranch,
      requireSuccessfulChecks: true,
      requireApproval: true,
      requireNoRejections: true
    }],
    fallbackBranches: []
  };
}

function normalizedRepositorySettings(
  settings: CodeRepositorySettings | undefined,
  fallbackBranch: string
): CodeRepositorySettings {
  if (!settings) return defaultRepositorySettings(fallbackBranch);
  const defaultBranch = settings.defaultBranch?.trim();
  if (!defaultBranch) throw new CodeServiceError("default branch is required", { status: 400 });
  assertBranchName(defaultBranch);
  const requestedMergeModes = [...new Set(settings.mergeModes ?? [])];
  if (
    !requestedMergeModes.length
    || requestedMergeModes.some((mode) => !["squash", "merge", "fast-forward"].includes(mode))
  ) {
    throw new CodeServiceError("at least one valid merge mode is required", { status: 400 });
  }
  const mergeModes = (["squash", "merge", "fast-forward"] as const)
    .filter((mode) => requestedMergeModes.includes(mode));
  const protectedBranches = (settings.protectedBranches ?? []).map((rule) => {
    const branch = rule.branch?.trim();
    if (!branch) throw new CodeServiceError("protected branch name is required", { status: 400 });
    assertBranchName(branch);
    const requiredReviewers = normalizeRequiredReviewers(rule.requiredReviewers ?? [], branch);
    const advancedApprovalPolicy = rule.advancedApprovalPolicy
      ? {
        operator: normalizeApprovalOperator(rule.advancedApprovalPolicy.operator, branch),
        rules: (() => {
          if (!rule.advancedApprovalPolicy.rules.length) {
            throw new CodeServiceError(`advanced approval policy requires at least one rule for ${branch}`, {
              status: 400
            });
          }
          return rule.advancedApprovalPolicy.rules.map((approvalRule, index) => {
          const ruleId = approvalRule.ruleId?.trim();
          const name = approvalRule.name?.trim();
          if (!ruleId || !name) {
            throw new CodeServiceError(`advanced approval rule ${index + 1} requires an id and name for ${branch}`, {
              status: 400
            });
          }
          const filePathRegexes = [...new Set(
            (approvalRule.filePathRegexes ?? []).map((pattern) => pattern.trim()).filter(Boolean)
          )];
          for (const pattern of filePathRegexes) {
            try {
              new RegExp(pattern);
            } catch {
              throw new CodeServiceError(`advanced approval rule has an invalid file regex: ${pattern}`, {
                status: 400
              });
            }
          }
          const advancedReviewers = normalizeRequiredReviewers(
            approvalRule.requiredReviewers ?? [],
            `${branch}/${name}`
          );
          if (!advancedReviewers.length) {
            throw new CodeServiceError(`advanced approval rule requires at least one reviewer: ${name}`, {
              status: 400
            });
          }
          return {
            ruleId,
            name,
            ...(approvalRule.description?.trim() ? { description: approvalRule.description.trim() } : {}),
            operator: normalizeApprovalOperator(approvalRule.operator, `${branch}/${name}`),
            requiredReviewers: advancedReviewers,
            ...(filePathRegexes.length ? { filePathRegexes } : {})
          };
          });
        })()
      }
      : undefined;
    return {
      branch,
      requireSuccessfulChecks: Boolean(rule.requireSuccessfulChecks),
      requireApproval: Boolean(rule.requireApproval),
      requireNoRejections: Boolean(rule.requireNoRejections),
      ...(requiredReviewers.length ? { requiredReviewers } : {}),
      ...(advancedApprovalPolicy ? { advancedApprovalPolicy } : {})
    };
  });
  const seenFallbackBranches = new Set<string>();
  const fallbackBranches = (settings.fallbackBranches ?? []).map((rule) => {
    const branch = rule.branch?.trim();
    if (!branch) throw new CodeServiceError("fallback branch source is required", { status: 400 });
    assertBranchName(branch);
    if (seenFallbackBranches.has(branch)) {
      throw new CodeServiceError(`fallback branches are configured more than once for ${branch}`, { status: 400 });
    }
    seenFallbackBranches.add(branch);
    const fallbacks = [...new Set((rule.fallbackBranches ?? []).map((candidate) => candidate.trim()))];
    for (const fallback of fallbacks) {
      assertBranchName(fallback);
      if (fallback === branch) {
        throw new CodeServiceError(`branch cannot use itself as a fallback: ${branch}`, { status: 400 });
      }
    }
    return { branch, fallbackBranches: fallbacks };
  });
  return {
    defaultBranch,
    mergeModes,
    autoGenerateCommitMessages: settings.autoGenerateCommitMessages !== false,
    protectedBranches,
    fallbackBranches,
    ...(settings.restrictStableVersionTagsToProtectedBranches
      ? { restrictStableVersionTagsToProtectedBranches: true }
      : {})
  };
}

function normalizeApprovalOperator(operator: unknown, scope: string): "ALL" | "ANY" {
  if (operator !== "ALL" && operator !== "ANY") {
    throw new CodeServiceError(`approval policy operator is invalid for ${scope}`, { status: 400 });
  }
  return operator;
}

function isStableSemanticVersion(value: string): boolean {
  return /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u.test(value);
}

function normalizeRequiredReviewers(
  reviewers: CodeRequiredReviewer[],
  scope: string
): CodeRequiredReviewer[] {
  const seenReviewers = new Set<string>();
  return reviewers.map((reviewer) => {
    const principalId = reviewer.principalId?.trim();
    if (!principalId) {
      throw new CodeServiceError(`required reviewer principal is missing for ${scope}`, { status: 400 });
    }
    if (reviewer.principalType !== "user" && reviewer.principalType !== "group") {
      throw new CodeServiceError(`required reviewer type is invalid for ${scope}`, { status: 400 });
    }
    const key = `${reviewer.principalType}:${principalId}`;
    if (seenReviewers.has(key)) {
      throw new CodeServiceError(`required reviewer is configured more than once for ${scope}: ${principalId}`, {
        status: 400
      });
    }
    seenReviewers.add(key);
    return { principalId, principalType: reviewer.principalType };
  });
}

export function resolveCodeRepositoryFallbackBranches(
  settings: CodeRepositorySettings,
  branch: string
): string[] {
  const explicit = settings.fallbackBranches?.find((rule) => rule.branch === branch);
  if (explicit) return [...explicit.fallbackBranches];
  return branch === settings.defaultBranch ? [] : [settings.defaultBranch];
}

interface CodeProjectResourceSyncResult {
  repo: CodeRepository;
  operations: PlatformPersistenceWriteOperation[];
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
    const writeProjection = await this.codeRepositoryWriteProjection({
      operation: "append",
      transactionId: `code-repository:create:${repoId}:${createdAt}`,
      repositories: [synced],
      generatedAt: createdAt,
      actor
    });
    const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(this.persistence, [
      ...projectResourceSync.operations,
      this.repositoryUpsert(synced, createdAt, createdAt),
      this.branchUpsert({ repoId, name: "master", createdAt, createdBy: actor, storageRepoId: repoId }),
      ...fileRecords.map((file) => this.fileUpsert(file, createdAt, createdAt)),
      this.event("code.repo.created", repoId, {
        repoId,
        templateId: template.templateId,
        kind: template.kind,
        actor
      })
    ], writeProjection, {
      namespace: this.namespace,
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
      this.repositoryUpsert(synced, repo.updatedAt, updatedAt),
      this.event("code.repo.updated", repoId, { repoId, actor, changed })
    ], writeProjection, {
      namespace: this.namespace,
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
      this.repositoryUpsert(archivedRepo, repo.updatedAt, deletedAt),
      this.event("code.repo.deleted", repoId, { repoId, name: repo.name, actor })
    ], writeProjection, {
      namespace: this.namespace,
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
      this.repositoryUpsert(this.repoWithUpdatedLanguages(repo, file.language, savedAt), repo.updatedAt, savedAt),
      this.event("code.file.saved", repoId, { repoId, path: relativePath, actor })
    ]);
    return { ok: true, file: this.publicFile(file, repoId), savedAt };
  }

  async discardFile(repoId: string, request: CodeFileDiscardRequest): Promise<CodeFileDiscardResult> {
    const actor = requireCodeActor(request.actor, "code file discard");
    const repo = await this.getRepository(repoId);
    const storageRepoId = await this.currentBranchStorageRepoId(repo);
    const relativePath = normalizeRepoPath(request.path || "");
    if (!relativePath) throw new CodeServiceError("file path is required", { status: 400 });
    const existing = await this.readActiveFile(storageRepoId, relativePath);
    if (!existing) {
      return {
        ok: true,
        repoId,
        path: relativePath,
        deleted: true,
        discardedAt: nowIso(),
        changes: await this.getChanges(repoId)
      };
    }
    return {
      ok: true,
      repoId,
      path: relativePath,
      deleted: false,
      discardedAt: nowIso(),
      file: this.publicFile(existing, repoId),
      changes: await this.getChanges(repoId)
    };
  }

  async renameFile(repoId: string, request: CodeFileRenameRequest): Promise<CodeFileRenameResult> {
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
      this.repositoryUpsert(this.repoWithUpdatedLanguages(repo, nextFile.language, renamedAt), repo.updatedAt, renamedAt),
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
      this.repositoryUpsert({ ...repo, updatedAt: deletedAt }, repo.updatedAt, deletedAt),
      this.event("code.file.deleted", repoId, { repoId, path: relativePath, actor })
    ]);
    return { ok: true, repoId, path: relativePath, deletedAt, changes: await this.getChanges(repoId) };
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
        return {
          name: branch.name,
          current: branch.name === repo.branch,
          protected: settings.protectedBranches
            .some((rule) => rule.branch === branch.name),
          lastCommitAt: latestCommit?.committedAt ?? branch.createdAt,
          lastCommitBy: latestCommit?.authorName ?? branch.createdBy,
          ahead: branch.name === defaultBranchName
            ? 0
            : commits.filter((commit) => commit.committedAt > branch.createdAt).length,
          behind: branch.name === defaultBranchName
            ? 0
            : defaultCommits.filter((commit) => commit.committedAt > branch.createdAt).length,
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
    const startPoint = request.startPoint?.trim() || repo.branch;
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
    await this.persistence.writeBatch([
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
      ...(request.checkout
        ? [this.repositoryUpsert({ ...repo, branch: name, updatedAt: createdAt }, repo.updatedAt, createdAt)]
        : []),
      this.event("code.branch.created", repoId, {
        repoId,
        branch: name,
        startPoint,
        files: snapshotFiles.length,
        commits: sourceCommits.length,
        actor
      })
    ]);
    const branches = await this.listBranches(repoId);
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
    if (repo.branch === name) {
      throw new CodeServiceError("current branch cannot be deleted", { status: 409 });
    }
    if ((repo.settings?.defaultBranch || "master") === name) {
      throw new CodeServiceError("default branch cannot be deleted", { status: 409 });
    }
    if (repo.settings?.protectedBranches?.some((protection) => protection.branch === name)) {
      throw new CodeServiceError("protected branch cannot be deleted", { status: 409 });
    }
    const deletedAt = nowIso();
    await this.persistence.writeBatch([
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
    const sourceBranch = (request.sourceBranch || repo.branch).trim();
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
    await this.persistence.writeBatch([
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
    const name = (request.name || "").trim();
    assertTagName(name);
    const record = (await this.listTagRecords(repoId)).find((candidate) => candidate.tagName === name);
    if (!record) throw new CodeServiceError(`tag not found: ${name}`, { status: 404 });
    const deletedAt = nowIso();
    await this.persistence.writeBatch([
      this.branchUpsert({ ...record, deletedAt, deletedBy: actor }),
      this.event("code.tag.deleted", repoId, { repoId, tag: name, actor })
    ]);
    return { ok: true, repoId, tag: name, tags: await this.listTags(repoId) };
  }

  async checkoutBranch(repoId: string, request: CodeBranchCheckoutRequest): Promise<{ ok: true; branch: CodeBranch; branches: CodeBranch[] }> {
    const repo = await this.getRepository(repoId);
    const name = (request.name || "").trim();
    assertBranchName(name);
    if (!(await this.listBranchRecords(repoId)).some((branch) => branch.name === name)) {
      throw new CodeServiceError(`branch not found: ${name}`, { status: 404 });
    }
    const updatedAt = nowIso();
    await this.persistence.writeBatch([
      this.repositoryUpsert({ ...repo, branch: name, updatedAt }, repo.updatedAt, updatedAt),
      this.event("code.branch.checked_out", repoId, { repoId, branch: name })
    ]);
    const branches = await this.listBranches(repoId);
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
    const [baseFiles, headFiles, baseCommits, headCommits] = await Promise.all([
      this.activeBranchFiles(baseRecord),
      this.activeBranchFiles(headRecord),
      this.persistenceStore().listCommits(this.namespace, this.branchStorageRepoId(baseRecord), 100, this.tenant),
      this.persistenceStore().listCommits(this.namespace, this.branchStorageRepoId(headRecord), 100, this.tenant)
    ]);
    const baseByPath = new Map(baseFiles.map((file) => [file.path, file]));
    const headByPath = new Map(headFiles.map((file) => [file.path, file]));
    const paths = [...new Set([...baseByPath.keys(), ...headByPath.keys()])].sort();
    const files = paths.flatMap((path) => {
      const baseFile = baseByPath.get(path);
      const headFile = headByPath.get(path);
      if (baseFile?.content === headFile?.content) return [];
      return [{
        path,
        status: !baseFile ? "added" as const : !headFile ? "deleted" as const : "modified" as const,
        language: headFile?.language ?? baseFile?.language ?? "text",
        modifiedAt: headFile?.modifiedAt ?? baseFile?.modifiedAt
      }];
    });
    const diffResult = this.branchDiff(baseBranch, headBranch, files, baseByPath, headByPath);
    const commits = headCommits
      .filter((commit) => commit.committedAt > headRecord.createdAt)
      .sort((left, right) => right.committedAt.localeCompare(left.committedAt));
    return {
      repoId,
      base: baseBranch,
      head: headBranch,
      generatedAt: nowIso(),
      ahead: commits.length,
      behind: baseCommits.filter((commit) => commit.committedAt > headRecord.createdAt).length,
      files,
      commits,
      diff: diffResult.diff,
      diffTruncated: diffResult.truncated || undefined
    };
  }

  async mergeBranch(repoId: string, request: CodeBranchMergeRequest): Promise<CodeBranchMergeResult> {
    const actor = requireCodeActor(request.actor, "code branch merge");
    const repo = await this.getRepository(repoId);
    const source = (request.source || "").trim();
    const target = (request.target || repo.branch).trim();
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
    if (targetIsProtected && !request.proposalId) {
      throw new CodeServiceError("protected branch can only be changed through a pull request", { status: 409 });
    }
    const dryRun = Boolean(request.dryRun);
    const generatedAt = nextIsoAfter(repo.updatedAt);
    const commit = dryRun ? undefined : this.syntheticCommit(request.message || `Merge ${source} into ${target}`, actor, generatedAt);
    if (commit) {
      const [sourceFiles, targetFiles] = await Promise.all([
        this.activeBranchFiles(sourceBranch),
        this.activeBranchFiles(targetBranch)
      ]);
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
          modifiedAt: generatedAt,
          deleted: true,
          deletedAt: generatedAt,
          deletedBy: actor
        }));
      await this.persistence.writeBatch([
        ...mergedFiles.map((file) => this.fileUpsert(file, generatedAt, generatedAt)),
        ...removedFiles.map((file) => this.fileUpsert(file, file.modifiedAt, generatedAt)),
        {
          kind: "code.commit.upsert",
          namespace: this.namespace,
          repoId: targetStorageRepoId,
          commit,
          ...this.tenant
        },
        this.repositoryUpsert({ ...repo, updatedAt: generatedAt }, repo.updatedAt, generatedAt),
        this.event("code.branch.merged", repoId, {
          repoId,
          source,
          target,
          proposalId: request.proposalId,
          commit: commit.hash,
          files: mergedFiles.length,
          actor
        })
      ]);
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
    const branches = await this.listBranchRecords(repoId);
    const currentBranch = branches.find((branch) => branch.name === repo.branch);
    if (!currentBranch) throw new CodeServiceError(`current branch not found: ${repo.branch}`, { status: 409 });
    const storageRepoId = this.branchStorageRepoId(currentBranch);
    const [fileMetadata, commits] = await Promise.all([
      this.persistenceStore().listFileMetadata(this.namespace, storageRepoId, {
        ...this.tenant,
        includeDeleted: true,
        limit: CODE_TREE_FILE_METADATA_LIMIT + 1
      }),
      this.persistenceStore().listCommits(this.namespace, storageRepoId, 1, this.tenant)
    ]);
    const latestCommit = commits.sort((left, right) => right.committedAt.localeCompare(left.committedAt))[0];
    const baselineAt = latestCommit?.committedAt ?? currentBranch?.createdAt ?? repo.updatedAt;
    const files = fileMetadata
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
      branch: repo.branch,
      projectContext: repo.projectContext,
      dirty: files.length > 0,
      generatedAt: nowIso(),
      baselineAt,
      files,
      summary: {
        changedFiles: files.length,
        stagedFiles: 0,
        unstagedFiles: files.length,
        untrackedFiles: 0
      }
    };
  }

  async getDiff(repoId: string, path?: string): Promise<CodeDiff> {
    const repo = await this.getRepository(repoId);
    return {
      repoId,
      branch: repo.branch,
      path: path ? normalizeRepoPath(path) : undefined,
      generatedAt: nowIso(),
      diff: "",
      truncated: false
    };
  }

  async listCommits(repoId: string, limit = 20): Promise<CodeCommit[]> {
    const repo = await this.getRepository(repoId);
    const storageRepoId = await this.currentBranchStorageRepoId(repo);
    return (await this.persistenceStore().listCommits(this.namespace, storageRepoId, limit, this.tenant))
      .sort((left, right) => right.committedAt.localeCompare(left.committedAt))
      .slice(0, Math.max(1, Math.min(limit, 100)));
  }

  async createCommit(repoId: string, request: CodeCommitRequest): Promise<{ ok: true; commit: CodeCommit; changes: CodeChangeSummary }> {
    const actor = requireCodeActor(request.actor, "code commit");
    const repo = await this.getRepository(repoId);
    if (repo.settings?.protectedBranches?.some((protection) => protection.branch === repo.branch)) {
      throw new CodeServiceError(
        `protected branch ${repo.branch} can only be modified through a pull request`,
        { status: 409 }
      );
    }
    const storageRepoId = await this.currentBranchStorageRepoId(repo);
    const committedAt = nextIsoAfter(repo.updatedAt);
    const commit = await this.writeCommit(
      repo,
      this.syntheticCommit(request.message || `Runtime code checkpoint ${randomUUID().slice(0, 8)}`, actor, committedAt),
      storageRepoId
    );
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
      this.repositoryUpsert(repo, createdAt, createdAt),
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
    return {
      ...repo,
      root: repo.root || this.repositoryRoot(repo.repoId),
      managed: true,
      provider: this.kind,
      status: repo.status ?? "active",
      settings: normalizedRepositorySettings(repo.settings, repo.branch)
    };
  }

  private writeRepository(repo: CodeRepository, createdAt?: string) {
    return this.persistence.writeBatch([this.repositoryUpsert(repo, createdAt ?? repo.updatedAt, repo.updatedAt)]);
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
        portfolio: "Runtime Workspace",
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

  private repositoryUpsert(repo: CodeRepository, createdAt: string, updatedAt: string) {
    return {
      kind: "code.repository.upsert" as const,
      namespace: this.namespace,
      repository: repo,
      createdAt,
      updatedAt,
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
      await this.persistence.writeBatch(migrated.flatMap((branch) => {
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
      }));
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
    await this.persistence.writeBatch([this.branchUpsert(branch)]);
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
    return `${repoId}::branch::${Buffer.from(branchName, "utf8").toString("base64url")}::${Date.parse(createdAt).toString(36)}`;
  }

  private async currentBranchStorageRepoId(repo: CodeRepository): Promise<string> {
    const branch = (await this.listBranchRecords(repo.repoId))
      .find((candidate) => candidate.name === repo.branch);
    if (!branch) {
      throw new CodeServiceError(`current branch not found: ${repo.branch}`, { status: 409 });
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

  private branchDiff(
    base: string,
    head: string,
    files: CodeBranchComparison["files"],
    baseByPath: Map<string, PostgresCodeFileRecord>,
    headByPath: Map<string, PostgresCodeFileRecord>
  ): { diff: string; truncated: boolean } {
    const sections: string[] = [];
    let bytes = 0;
    let truncated = false;
    for (const file of files) {
      const baseContent = baseByPath.get(file.path)?.content ?? "";
      const headContent = headByPath.get(file.path)?.content ?? "";
      const section = [
        `diff --foundry a/${file.path} b/${file.path}`,
        `--- ${baseByPath.has(file.path) ? `${base}/${file.path}` : "/dev/null"}`,
        `+++ ${headByPath.has(file.path) ? `${head}/${file.path}` : "/dev/null"}`,
        ...baseContent.split("\n").map((line) => `-${line}`),
        ...headContent.split("\n").map((line) => `+${line}`)
      ].join("\n");
      const sectionBytes = Buffer.byteLength(section, "utf8");
      if (bytes + sectionBytes > CODE_BRANCH_DIFF_MAX_BYTES) {
        truncated = true;
        break;
      }
      sections.push(section);
      bytes += sectionBytes;
    }
    return { diff: sections.join("\n\n"), truncated };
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

  private async writeCommit(repo: CodeRepository, commit: CodeCommit, storageRepoId: string): Promise<CodeCommit> {
    const snapshotRepoId = `${storageRepoId}::commit::${commit.hash}`;
    const snapshotFiles = (await this.persistenceStore().listFiles(this.namespace, storageRepoId, this.tenant))
      .filter((file) => !file.deleted);
    const persistedCommit = { ...commit, snapshotRepoId };
    await this.persistence.writeBatch([
      ...snapshotFiles.map((file) => this.fileUpsert({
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
      this.repositoryUpsert({ ...repo, updatedAt: commit.committedAt }, repo.updatedAt, commit.committedAt),
      this.event("code.commit.created", repo.repoId, { repoId: repo.repoId, commit: commit.hash, message: commit.message })
    ]);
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
    const projectId = repo.projectId ?? repo.projectBinding?.projectId ?? repo.projectContext?.projectId;
    if (!this.projects || !projectId) return { repo, operations: [] };
    const access = this.authorizedProjectAccess(actor, projectAccess, projectId, repo.resourceId);
    const existing = await this.findRepositoryResource(projectId, repo.resourceId, repo.repoId, access);
    const request = {
      name: repo.name,
      kind: "repository" as const,
      resourceType: CODE_RESOURCE_TYPE,
      status: repo.status === "archived" ? "archived" as const : "draft" as const,
      icon: CODE_RESOURCE_ICON,
      section: CODE_RESOURCE_SECTION,
      ...access,
      tags: ["code", CODE_RESOURCE_TYPE, repo.kind ?? "repository", `project:${projectId}`, `repo:${repo.repoId}`],
      metadata: {
        ...(existing?.metadata ?? {}),
        artifactType: "code-repository",
        repoId: repo.repoId,
        provider: repo.provider,
        kind: repo.kind,
        templateId: repo.templateId,
        branch: repo.branch,
        resourceType: CODE_RESOURCE_TYPE,
        updatedAt: repo.updatedAt
      }
    };
    const planned = existing
      ? await this.requireProjectResourceUpdateOperations().call(this.projects, projectId, existing.resourceId, request)
      : await this.requireProjectResourceCreateOperations().call(this.projects, projectId, request);
    const resource = planned.resource;
    const projectBinding = {
      projectId,
      resourceId: resource.resourceId,
      resourceType: CODE_RESOURCE_TYPE
    };
    return {
      repo: {
        ...repo,
        projectId,
        resourceId: resource.resourceId,
        resourceType: CODE_RESOURCE_TYPE,
        projectBinding
      },
      operations: planned.operations
    };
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
