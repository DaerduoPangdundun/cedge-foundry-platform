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
  CodeRepository,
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
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";

export interface CodeRepositoryProjectAuthorization {
  /** Server-verified project access. HTTP request bodies must never populate this field. */
  projectAccess?: PlatformProjectAccessOptions;
}

export type AuthorizedCodeRepositoryCreateRequest = CodeRepositoryCreateRequest & CodeRepositoryProjectAuthorization;
export type AuthorizedCodeRepositoryUpdateRequest = CodeRepositoryUpdateRequest & CodeRepositoryProjectAuthorization;
export type AuthorizedCodeRepositoryDeleteRequest = CodeRepositoryDeleteRequest & CodeRepositoryProjectAuthorization;

export interface RepositoryProvider {
  readonly kind: "postgres";

  getWorkspace(): Promise<CodeWorkspace>;
  listRepositoryTemplates(): Promise<CodeRepositoryTemplate[]>;
  createRepository(request: AuthorizedCodeRepositoryCreateRequest): Promise<CodeRepositoryCreateResult>;
  updateRepository(repoId: string, request: AuthorizedCodeRepositoryUpdateRequest): Promise<CodeRepositoryUpdateResult>;
  deleteRepository(repoId: string, request?: AuthorizedCodeRepositoryDeleteRequest): Promise<CodeRepositoryDeleteResult>;
  listRepositories(projectContext?: CodeProjectContext, options?: { includeArchived?: boolean }): Promise<CodeRepository[]>;
  getRepository(repoId: string, projectContext?: CodeProjectContext): Promise<CodeRepository>;
  getTree(repoId: string, path?: string, recursive?: boolean): Promise<{ repoId: string; path: string; root: CodeTreeItem }>;
  readFile(repoId: string, path: string): Promise<CodeFile>;
  saveFile(repoId: string, request: CodeFileSaveRequest): Promise<CodeFileSaveResult>;
  discardFile(repoId: string, request: CodeFileDiscardRequest): Promise<CodeFileDiscardResult>;
  renameFile(repoId: string, request: CodeFileRenameRequest): Promise<CodeFileRenameResult>;
  deleteFile(repoId: string, request: CodeFileDeleteRequest): Promise<CodeFileDeleteResult>;
  searchFiles(repoId: string, query: string, limit?: number): Promise<CodeFileSearchResult>;
  listBranches(repoId: string, projectContext?: CodeProjectContext): Promise<CodeBranch[]>;
  createBranch(repoId: string, request: CodeBranchCreateRequest): Promise<{ ok: true; branch: CodeBranch; branches: CodeBranch[] }>;
  deleteBranch(repoId: string, request: CodeBranchDeleteRequest): Promise<CodeBranchDeleteResult>;
  checkoutBranch(repoId: string, request: CodeBranchCheckoutRequest): Promise<{ ok: true; branch: CodeBranch; branches: CodeBranch[] }>;
  compareBranches(repoId: string, base: string, head: string): Promise<CodeBranchComparison>;
  mergeBranch(repoId: string, request: CodeBranchMergeRequest): Promise<CodeBranchMergeResult>;
  listTags(repoId: string): Promise<CodeTag[]>;
  createTag(repoId: string, request: CodeTagCreateRequest): Promise<{ ok: true; repoId: string; tag: CodeTag; tags: CodeTag[] }>;
  deleteTag(repoId: string, request: CodeTagDeleteRequest): Promise<{ ok: true; repoId: string; tag: string; tags: CodeTag[] }>;
  getChanges(repoId: string, projectContext?: CodeProjectContext): Promise<CodeChangeSummary>;
  getDiff(repoId: string, path?: string): Promise<CodeDiff>;
  listCommits(repoId: string, limit?: number): Promise<CodeCommit[]>;
  createCommit(repoId: string, request: CodeCommitRequest): Promise<{ ok: true; commit: CodeCommit; changes: CodeChangeSummary }>;
}
