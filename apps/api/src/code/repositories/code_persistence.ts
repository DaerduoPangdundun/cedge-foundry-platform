import type { CodeCommit, CodeProjectContext, CodeRepository } from "../core/domain.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { FoundryCodeBuildRecord, FoundryCodeProposalRecord } from "../core/foundry_code_model.js";

export interface PostgresCodeFileRecord {
  repoId: string;
  path: string;
  language: string;
  content: string;
  size: number;
  modifiedAt: string;
  deleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  updatedBy?: string;
}

export interface PostgresCodeFileMetadata {
  repoId: string;
  path: string;
  language: string;
  size: number;
  modifiedAt: string;
  deleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  updatedBy?: string;
}

export interface PlatformCodeFileListOptions extends PlatformTenantScope {
  extensions?: readonly string[];
  pathPrefix?: string;
  includeDeleted?: boolean;
  limit?: number;
}

export interface PostgresCodeBranchRecord {
  repoId: string;
  name: string;
  createdAt: string;
  createdBy: string;
  kind?: "branch" | "tag";
  tagName?: string;
  sourceBranch?: string;
  commitHash?: string;
  storageRepoId?: string;
  startPoint?: string;
  deletedAt?: string;
  deletedBy?: string;
}

export type PlatformCodePersistenceFilters = PlatformTenantScope & {
  projectId?: string;
  includeArchived?: boolean;
  cursor?: {
    name: string;
    repoId: string;
  };
};

export type PlatformCodeBuildListFilters = PlatformTenantScope & {
  repoId?: string;
  branch?: string;
};

export type PlatformCodeProposalListFilters = PlatformTenantScope & {
  repoIds?: readonly string[];
  statuses?: readonly FoundryCodeProposalRecord["status"][];
};

export interface CodeBuildUpsertOperation extends PlatformTenantScope {
  kind: "code.build.upsert";
  namespace: string;
  build: FoundryCodeBuildRecord;
}

export interface CodeProposalUpsertOperation extends PlatformTenantScope {
  kind: "code.proposal.upsert";
  namespace: string;
  proposal: FoundryCodeProposalRecord;
}

export interface CodeRepositoryUpsertOperation extends PlatformTenantScope {
  kind: "code.repository.upsert";
  namespace: string;
  repository: CodeRepository;
  createdAt: string;
  updatedAt: string;
  /** Native repository mutation precondition; never accepted from request JSON. */
  expected?: { absent: true } | { payload: CodeRepository };
}

export interface CodeBranchUpsertOperation extends PlatformTenantScope {
  kind: "code.branch.upsert";
  namespace: string;
  branch: PostgresCodeBranchRecord;
}

export interface CodeFileUpsertOperation extends PlatformTenantScope {
  kind: "code.file.upsert";
  namespace: string;
  file: PostgresCodeFileRecord;
  createdAt: string;
  updatedAt: string;
}

export interface CodeCommitUpsertOperation extends PlatformTenantScope {
  kind: "code.commit.upsert";
  namespace: string;
  repoId: string;
  commit: CodeCommit;
}

export interface PlatformCodePersistence {
  getBuild(namespace: string, buildId: string, tenant?: PlatformTenantScope): Promise<FoundryCodeBuildRecord | null>;
  listBuilds(namespace: string, limit?: number, filters?: PlatformCodeBuildListFilters): Promise<FoundryCodeBuildRecord[]>;
  getProposal(namespace: string, proposalId: string, tenant?: PlatformTenantScope): Promise<FoundryCodeProposalRecord | null>;
  listProposals(namespace: string, limit?: number, filters?: PlatformCodeProposalListFilters): Promise<FoundryCodeProposalRecord[]>;
  getRepository(namespace: string, repoId: string, tenant?: PlatformTenantScope): Promise<CodeRepository | null>;
  listRepositories(namespace: string, limit?: number, filters?: PlatformCodePersistenceFilters): Promise<CodeRepository[]>;
  getFile(namespace: string, repoId: string, path: string, tenant?: PlatformTenantScope): Promise<PostgresCodeFileRecord | null>;
  listFiles(namespace: string, repoId: string, tenant?: PlatformTenantScope): Promise<PostgresCodeFileRecord[]>;
  listFileMetadata(namespace: string, repoId: string, options?: PlatformCodeFileListOptions): Promise<PostgresCodeFileMetadata[]>;
  searchFileMetadata(namespace: string, repoId: string, query: string, limit?: number, tenant?: PlatformTenantScope): Promise<PostgresCodeFileMetadata[]>;
  listBranches(namespace: string, repoId: string, tenant?: PlatformTenantScope): Promise<PostgresCodeBranchRecord[]>;
  listCommits(namespace: string, repoId: string, limit?: number, tenant?: PlatformTenantScope): Promise<Array<CodeCommit & { repoId: string }>>;
  findArchivedCommit(namespace: string, repoId: string, branchStoragePrefix: string, commitHash: string, tenant?: PlatformTenantScope): Promise<CodeCommit | null>;
}

export function projectIdForCodeRepository(repo: CodeRepository): string | undefined {
  return repo.projectId ?? repo.projectBinding?.projectId ?? repo.projectContext?.projectId;
}

export function resourceIdForCodeRepository(repo: CodeRepository): string | undefined {
  return repo.resourceId ?? repo.projectBinding?.resourceId;
}

export function resourceTypeForCodeRepository(repo: CodeRepository): string | undefined {
  return repo.resourceType ?? repo.projectBinding?.resourceType;
}

export function projectIdForProposal(proposal: FoundryCodeProposalRecord): string | undefined {
  return proposal.projectContext?.projectId;
}

export function projectIdForBuild(build: FoundryCodeBuildRecord): string | undefined {
  void build;
  return undefined;
}

export function projectContextForCodeRepository(repo: CodeRepository): CodeProjectContext | undefined {
  return repo.projectContext ?? (projectIdForCodeRepository(repo)
    ? {
        projectId: projectIdForCodeRepository(repo)!,
        name: repo.name,
        location: "",
        pathSegments: []
      }
    : undefined);
}
