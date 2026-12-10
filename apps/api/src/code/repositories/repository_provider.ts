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

export type AuthorizedCodeBranchMergeRequest = CodeBranchMergeRequest & {
  /** Server-issued only after the proposal service validates the exact repository branches and approval policy. */
  proposalAuthorization?: {
    proposalId: string;
    source: string;
    target: string;
    sourceCommitHash: string;
    targetCommitHash: string;
  };
};

export interface CodeCommittedBranchSnapshot {
  repoId: string;
  branch: string;
  commitHash: string;
  sourceDigest: string;
  files: CodeFile[];
}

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
  listFiles(repoId: string): Promise<CodeFile[]>;
  saveFile(repoId: string, request: CodeFileSaveRequest): Promise<CodeFileSaveResult>;
  discardFile(repoId: string, request: CodeFileDiscardRequest): Promise<CodeFileDiscardResult>;
  renameFile(repoId: string, request: CodeFileRenameRequest): Promise<CodeFileRenameResult>;
  deleteFile(repoId: string, request: CodeFileDeleteRequest): Promise<CodeFileDeleteResult>;
  renameDirectory?(repoId: string, request: CodeDirectoryRenameRequest): Promise<CodeDirectoryMutationResult>;
  deleteDirectory?(repoId: string, request: CodeDirectoryDeleteRequest): Promise<CodeDirectoryMutationResult>;
  searchFiles(repoId: string, query: string, limit?: number): Promise<CodeFileSearchResult>;
  listBranches(repoId: string, projectContext?: CodeProjectContext): Promise<CodeBranch[]>;
  createBranch(repoId: string, request: CodeBranchCreateRequest): Promise<{ ok: true; branch: CodeBranch; branches: CodeBranch[] }>;
  deleteBranch(repoId: string, request: CodeBranchDeleteRequest): Promise<CodeBranchDeleteResult>;
  checkoutBranch(repoId: string, request: CodeBranchCheckoutRequest): Promise<{ ok: true; branch: CodeBranch; branches: CodeBranch[] }>;
  compareBranches(repoId: string, base: string, head: string): Promise<CodeBranchComparison>;
  getCommittedBranchSnapshot(repoId: string, branch: string, commitHash?: string): Promise<CodeCommittedBranchSnapshot>;
  readArchivedCommitSnapshot(repoId: string, branch: string, commitHash: string): Promise<CodeCommittedBranchSnapshot>;
  mergeBranch(repoId: string, request: AuthorizedCodeBranchMergeRequest): Promise<CodeBranchMergeResult>;
  listTags(repoId: string): Promise<CodeTag[]>;
  createTag(repoId: string, request: CodeTagCreateRequest): Promise<{ ok: true; repoId: string; tag: CodeTag; tags: CodeTag[] }>;
  deleteTag(repoId: string, request: CodeTagDeleteRequest): Promise<{ ok: true; repoId: string; tag: string; tags: CodeTag[] }>;
  getChanges(repoId: string, projectContext?: CodeProjectContext): Promise<CodeChangeSummary>;
  getDiff(repoId: string, path?: string): Promise<CodeDiff>;
  listCommits(repoId: string, limit?: number): Promise<CodeCommit[]>;
  prepareCommit?(repoId: string, request: CodeCommitRequest): Promise<import("../providers/code_commit_preparation.js").PreparedCodeCommit>;
  getWorkingBranchSnapshot?(repoId: string): Promise<import("../core/foundry_code.js").CodeBuildSourceSnapshot>;
  validateBuildSourceSnapshot?(repoId: string, snapshot: import("../core/foundry_code.js").CodeBuildSourceSnapshot): Promise<void>;
  createCommit(repoId: string, request: CodeCommitRequest, prepared?: import("../providers/code_commit_preparation.js").PreparedCodeCommit,
    authority?: {authorize(): Promise<void>; authorizeAfterCommit?(commit: CodeCommit): Promise<void>}): Promise<{ ok: true; commit: CodeCommit; changes: CodeChangeSummary }>;
}
