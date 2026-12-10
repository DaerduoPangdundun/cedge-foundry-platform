import { randomUUID } from "node:crypto";
import type {
  CodeBranchMergeResult,
  CodeBranchComparison,
  CodeBuildCreateRequest,
  CodeBuildResponse,
  CodeFile,
  CodeProposalCommentRequest,
  CodeProposalCreateRequest,
  CodeProposalMergeRequest,
  CodeProposalMergeResponse,
  CodeProposalResponse,
  CodeProposalReviewRequest,
  CodeRequiredReviewer,
  CodeRepositorySettings
} from "#shared/code";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { LogicRegistryResponse } from "#shared/logic";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {createPlatformPersistenceCommitGuard} from "../../core/persistence/platform_execution_batch_commit.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  checkStatus,
  CODE_AREA,
  CODE_BUILD_RECORD_TYPE,
  CODE_PROPOSAL_RECORD_TYPE,
  codePersistenceNamespace,
  FoundryCodeError,
  nowIso,
  unique,
  type FoundryCodeBuildRecord,
  type FoundryCodeChangeFile,
  type FoundryCodeChangeSummary,
  type FoundryCodeCheck,
  type FoundryCodeDiagnostic,
  type FoundryCodeLineage,
  type FoundryCodeProjectContext,
  type FoundryCodeProposalRecord,
} from "./foundry_code_model.js";
import {
  type FoundryCodeAnalysis,
  analyzeFoundryCodeFiles,
  createFoundryCodeLineage
} from "./foundry_code_analysis.js";
import {
  getFoundryCodeRepo,
  getFoundryCodeTree,
  getFoundryCodeWorkspace,
  listFoundryCodeAnalysisFiles,
  listFoundryCodeBuildFiles,
  listFoundryCodeBranches,
  listFoundryCodeFiles,
  listFoundryCodeFileMetadata,
  listFoundryCodeRepos,
  readFoundryCodeFile,
  saveFoundryCodeFile
} from "../repositories/foundry_code_repositories.js";
import { publishCodeBuildArtifact } from "../build/code_build_artifact.js";
import { codeBuildSourceFiles } from "../build/code_source_digest.js";
import { runCodeBuildTests } from "../runtime/code_build_test_runner.js";
import type { CodeBuildTestSelection } from "../runtime/code_build_test_runner.js";
import {
  listBuildsFromPersistence,
  readBuildFromPersistence,
  requireCodePersistence
} from "../repositories/foundry_code_storage.js";
import { currentCodeBranch } from "../repositories/code_branch_context.js";

export { FoundryCodeError } from "./foundry_code_model.js";
export {
  getFoundryCodeRepo,
  getFoundryCodeTree,
  getFoundryCodeWorkspace,
  listFoundryCodeBranches,
  listFoundryCodeFiles,
  listFoundryCodeRepos,
  readFoundryCodeFile,
  saveFoundryCodeFile
} from "../repositories/foundry_code_repositories.js";
export type {
  FoundryCodeBranch,
  FoundryCodeBuildMetadata,
  FoundryCodeBuildRecord,
  FoundryCodeBuildStatus,
  FoundryCodeChangeFile,
  FoundryCodeChangeSummary,
  FoundryCodeCheck,
  FoundryCodeCheckStatus,
  FoundryCodeDiagnostic,
  FoundryCodeDiagnosticSeverity,
  FoundryCodeFile,
  FoundryCodeLineage,
  FoundryCodeLineageEdge,
  FoundryCodeLineageNode,
  FoundryCodeNodeKind,
  FoundryCodePreview,
  FoundryCodeProjectContext,
  FoundryCodeProposalRecord,
  FoundryCodeRepo,
  FoundryCodeTransform,
  FoundryCodeTreeItem
} from "./foundry_code_model.js";

export async function getFoundryCodeLineage(
  appRoot: string,
  repoId: string,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryCodeLineage> {
  const analysis = await analyzeFoundryCodeRepository(appRoot, repoId, storage, persistence, tenant);
  return createFoundryCodeLineage(repoId, analysis.transforms, analysis.diagnostics);
}

export async function listFoundryCodeChecks(
  appRoot: string,
  repoId: string,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {},
  testSelection: CodeBuildTestSelection = {}
): Promise<FoundryCodeCheck[]> {
  const analysis = await analyzeFoundryCodeRepository(appRoot, repoId, storage, persistence, tenant);
  const updatedAt = nowIso();
  const transformDiagnostics = analysis.diagnostics.filter((diagnostic) =>
    diagnostic.path?.endsWith(".py") || diagnostic.path?.endsWith(".json")
  );
  const outputCount = unique(analysis.transforms.flatMap((transform) => transform.outputs)).length;
  const inputCount = unique(analysis.transforms.flatMap((transform) => transform.inputs)).length;
  const previewDiagnostics: FoundryCodeDiagnostic[] = outputCount
    ? []
    : [{ severity: "warning", message: "no output dataset is available for preview" }];

  const checks: FoundryCodeCheck[] = [
    {
      checkId: "repository-scan",
      name: "Repository scan",
      status: analysis.files.length ? "passing" : "warning",
      category: "repository",
      description: `Scanned ${analysis.files.length} repository files.`,
      target: repoId,
      updatedAt,
      diagnostics: analysis.files.length ? [] : [{ severity: "warning", message: "repository has no supported text files" }]
    },
    {
      checkId: "transform-contracts",
      name: "Transform contracts",
      status: checkStatus(transformDiagnostics),
      category: "transform",
      description: `Validated ${analysis.transforms.length} transforms, ${inputCount} inputs and ${outputCount} outputs.`,
      target: "transforms",
      updatedAt,
      diagnostics: transformDiagnostics
    },
    {
      checkId: "lineage-generation",
      name: "Lineage generation",
      status: analysis.transforms.length ? "passing" : "warning",
      category: "lineage",
      description: analysis.transforms.length
        ? "Input/Output declarations can be converted into a lineage graph."
        : "No transform declarations were discovered for lineage generation.",
      target: "lineage",
      updatedAt,
      diagnostics: analysis.transforms.length ? [] : [{ severity: "warning", message: "lineage graph is empty" }]
    },
    {
      checkId: "preview-contract",
      name: "Preview contract",
      status: previewDiagnostics.length ? "warning" : "passing",
      category: "preview",
      description: outputCount ? "Preview data can be resolved from transform outputs." : "Preview will use a generic workspace dataset.",
      target: "preview",
      updatedAt,
      diagnostics: previewDiagnostics
    }
  ];
  const latestBuild = (await listFoundryCodeBuilds(
    appRoot,
    { repoId, branch: currentCodeBranch(), limit: 1 },
    storage,
    persistence,
    tenant
  ))[0];
  const functionTests = latestBuild
    ? await runCodeBuildTests(appRoot, storage, latestBuild, testSelection)
    : undefined;
  if (functionTests) checks.push(functionTests);
  return checks;
}

export async function checksForValidationBuild(
  appRoot: string,
  storage: PlatformStorageOptions,
  build: FoundryCodeBuildRecord,
  selection: CodeBuildTestSelection = {}
): Promise<FoundryCodeCheck[]> {
  const updatedAt = build.completedAt;
  const transformDiagnostics = build.diagnostics.filter((diagnostic) =>
    diagnostic.path?.endsWith(".py") || diagnostic.path?.endsWith(".json")
  );
  const checks: FoundryCodeCheck[] = [
    {
      checkId: "repository-scan",
      name: "Repository scan",
      status: build.summary.filesChecked ? "passing" : "warning",
      category: "repository",
      description: `Scanned ${build.summary.filesChecked} files from commit ${build.sourceCommitHash?.slice(0, 12) ?? "snapshot"}.`,
      target: build.branch,
      updatedAt,
      diagnostics: build.summary.filesChecked ? [] : [{ severity: "warning", message: "repository has no supported text files" }]
    },
    {
      checkId: "transform-contracts",
      name: "Transform contracts",
      status: checkStatus(transformDiagnostics),
      category: "transform",
      description: `Validated ${build.summary.transforms} transforms, ${build.summary.inputs} inputs and ${build.summary.outputs} outputs.`,
      target: "transforms",
      updatedAt,
      diagnostics: transformDiagnostics
    },
    {
      checkId: "lineage-generation",
      name: "Lineage generation",
      status: build.summary.transforms ? "passing" : "warning",
      category: "lineage",
      description: build.summary.transforms
        ? "Input/Output declarations can be converted into a lineage graph."
        : "No transform declarations were discovered for lineage generation.",
      target: "lineage",
      updatedAt,
      diagnostics: build.summary.transforms ? [] : [{ severity: "warning", message: "lineage graph is empty" }]
    },
    {
      checkId: "preview-contract",
      name: "Preview contract",
      status: build.summary.outputs ? "passing" : "warning",
      category: "preview",
      description: build.summary.outputs ? "Preview data can be resolved from transform outputs." : "Preview will use a generic workspace dataset.",
      target: "preview",
      updatedAt,
      diagnostics: build.summary.outputs ? [] : [{ severity: "warning", message: "no output dataset is available for preview" }]
    }
  ];
  const functionTests = await runCodeBuildTests(appRoot, storage, build, selection);
  if (functionTests) checks.push(functionTests);
  return checks;
}

export interface CodeBuildSourceSnapshot {
  /** Trusted server admission only; repository file/HTTP payloads cannot set this. */
  admission?: {buildId: string; keyDigest: string; requestDigest: string};
  branch: string;
  commitHash?: string;
  sourceDigest: string;
  files: CodeFile[];
}

export async function createFoundryCodeBuild(
  appRoot: string,
  repoId: string,
  request: CodeBuildCreateRequest = {},
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {},
  ontology?: OntologyRegistryResponse,
  dataConnections?: DataConnectionRegistryResponse,
  logic?: LogicRegistryResponse,
  sourceSnapshot?: CodeBuildSourceSnapshot,
  authority?: {authorize(): Promise<void>}
): Promise<CodeBuildResponse> {
  const startedAt = Date.now();
  const actor = requiredCodeActor(request.actor, "code build");
  await authority?.authorize();
  const metadata = requireCodePersistence(persistence);
  const repo = await getFoundryCodeRepo(appRoot, repoId, undefined, storage, persistence, tenant);
  const snapshotBuildFiles = sourceSnapshot ? codeBuildSourceFiles(sourceSnapshot.files) : undefined;
  const buildFiles = snapshotBuildFiles
    ? { files: snapshotBuildFiles.slice(0, 2_000), truncated: snapshotBuildFiles.length > 2_000 }
    : await listFoundryCodeBuildFiles(appRoot, repoId, storage, persistence, tenant);
  const analysis = sourceSnapshot
    ? analyzeFoundryCodeFiles(sourceSnapshot.files)
    : await analyzeFoundryCodeRepository(appRoot, repoId, storage, persistence, tenant);
  const branch = sourceSnapshot?.branch ?? currentCodeBranch() ?? repo.settings?.defaultBranch ?? repo.branch;
  const artifactResult = buildFiles.truncated
    ? {
        diagnostics: [{ severity: "error" as const, message: "Build source exceeds the 2,000-file safety limit." }],
        logs: ["Artifact publication skipped because the repository file limit was exceeded."]
      }
    : await publishCodeBuildArtifact(
      appRoot,
      storage,
      repoId,
      branch,
      buildFiles.files,
      undefined,
      ontology,
      dataConnections,
      logic,
      authority?.authorize
    );
  const diagnostics = [...analysis.diagnostics, ...artifactResult.diagnostics];
  if (sourceSnapshot && artifactResult.artifact && artifactResult.artifact.sourceDigest !== sourceSnapshot.sourceDigest) {
    throw new FoundryCodeError("committed branch snapshot changed while validation build was created", 409);
  }
  const lineage = createFoundryCodeLineage(repoId, analysis.transforms, diagnostics);
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === "error").length;
  const warnings = diagnostics.filter((diagnostic) => diagnostic.severity === "warning").length;
  const allInputs = unique(analysis.transforms.flatMap((transform) => transform.inputs));
  const allOutputs = unique(analysis.transforms.flatMap((transform) => transform.outputs));
  const completedAt = nowIso();
  const build: FoundryCodeBuildRecord = {
    buildId: sourceSnapshot?.admission?.buildId ?? randomUUID(),
    ...(sourceSnapshot?.admission ? {operationAdmission: {keyDigest: sourceSnapshot.admission.keyDigest, requestDigest: sourceSnapshot.admission.requestDigest}} : {}),
    repoId,
    branch,
    ...(sourceSnapshot?.commitHash ? { sourceCommitHash: sourceSnapshot.commitHash } : {}),
    status: errors ? "failed" : "succeeded",
    requestedAt: new Date(startedAt).toISOString(),
    completedAt,
    requestedBy: actor,
    durationMs: Date.now() - startedAt,
    summary: {
      filesChecked: buildFiles.files.length,
      transforms: analysis.transforms.length,
      inputs: allInputs.length,
      outputs: allOutputs.length,
      diagnostics: diagnostics.length,
      errors,
      warnings
    },
    diagnostics,
    transforms: analysis.transforms,
    lineage,
    logs: [
      `Checked ${buildFiles.files.length} build files in ${repoId}.`,
      `Discovered ${analysis.transforms.length} transforms.`,
      ...artifactResult.logs,
      errors ? `Build failed with ${errors} errors and ${warnings} warnings.` : `Build succeeded with ${warnings} warnings.`
    ],
    ...(artifactResult.artifact ? { artifact: artifactResult.artifact } : {})
  };
  const namespace = codePersistenceNamespace(storage);
  await authority?.authorize();
  await metadata.writeBatch([
    {
      kind: "code.build.upsert",
      namespace,
      build,
      ...tenant
    },
    {
      kind: "event.append",
      event: {
        namespace,
        area: CODE_AREA,
        eventType: "code.build.created",
        recordId: build.buildId,
        payload: {
          at: nowIso(),
          event: "build.created",
          repoId,
          buildId: build.buildId,
          status: build.status,
          actor: build.requestedBy,
          artifactSha256: build.artifact?.sha256
        },
        ...tenant
      }
    }
  ], authority ? {guard: createPlatformPersistenceCommitGuard(authority.authorize)} : undefined);
  await authority?.authorize();
  return { build };
}

export async function getFoundryCodeBuild(
  appRoot: string,
  buildId: string,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryCodeBuildRecord> {
  void appRoot;
  return readBuildFromPersistence(buildId, storage, persistence, tenant);
}

export async function listFoundryCodeBuilds(appRoot: string, options: {
  repoId?: string;
  branch?: string;
  limit?: number;
} = {}, storage: PlatformStorageOptions = {}, persistence: PlatformPersistenceService, tenant: PlatformTenantScope = {}): Promise<FoundryCodeBuildRecord[]> {
  void appRoot;
  return listBuildsFromPersistence(options, storage, persistence, tenant);
}

export async function getFoundryCodeChanges(
  appRoot: string,
  repoId: string,
  projectContext: FoundryCodeProjectContext | undefined,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryCodeChangeSummary> {
  const repo = await getFoundryCodeRepo(appRoot, repoId, projectContext, storage, persistence, tenant);
  const latestBuild = (await listFoundryCodeBuilds(
    appRoot,
    { repoId, branch: currentCodeBranch(), limit: 1 },
    storage,
    persistence,
    tenant
  ))[0];
  const baselineAt = latestBuild?.completedAt;
  const files: FoundryCodeChangeFile[] = (await listFoundryCodeFileMetadata(appRoot, repoId, storage, persistence, {}, tenant)).map((file) => ({
    path: file.path,
    status: "modified" as const,
    language: file.language,
    modifiedAt: file.modifiedAt
  }));
  const changedFiles = baselineAt
    ? files.filter((file) => file.modifiedAt && file.modifiedAt > baselineAt)
    : files.slice(0, 0);
  const checks = await listFoundryCodeChecks(appRoot, repoId, storage, persistence, tenant);
  return {
    repoId,
    branch: currentCodeBranch() ?? repo.settings?.defaultBranch ?? repo.branch,
    projectContext,
    dirty: changedFiles.length > 0,
    generatedAt: nowIso(),
    baselineBuildId: latestBuild?.buildId,
    baselineAt,
    files: changedFiles,
    summary: {
      changedFiles: changedFiles.length,
      checksPassing: checks.filter((check) => check.status === "passing").length,
      checksWarning: checks.filter((check) => check.status === "warning").length,
      checksFailed: checks.filter((check) => check.status === "failed").length
    }
  };
}

export async function createFoundryCodeProposal(
  appRoot: string,
  repoId: string,
  request: CodeProposalCreateRequest = {},
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {},
  branchComparison?: CodeBranchComparison,
  validationBuild?: FoundryCodeBuildRecord
): Promise<CodeProposalResponse> {
  const actor = requiredCodeActor(request.actor, "code proposal");
  const metadata = requireCodePersistence(persistence);
  const repo = await getFoundryCodeRepo(appRoot, repoId, request.projectContext, storage, persistence, tenant);
  const sourceBranch = request.sourceBranch?.trim() || currentCodeBranch() || repo.settings?.defaultBranch || repo.branch;
  const targetBranch = request.targetBranch?.trim() || repo.settings?.defaultBranch || "master";
  if (sourceBranch === targetBranch) {
    throw new FoundryCodeError("pull request source and target branches must be different", 400);
  }
  if (
    branchComparison
    && (
      branchComparison.repoId !== repoId
      || branchComparison.base !== targetBranch
      || branchComparison.head !== sourceBranch
    )
  ) {
    throw new FoundryCodeError("pull request branch comparison does not match its source and target", 409);
  }
  if (branchComparison && (!branchComparison.headCommitHash || !branchComparison.baseCommitHash)) {
    throw new FoundryCodeError("pull request requires immutable source and target commit snapshots", 409);
  }
  if (
    branchComparison
    && (
      !validationBuild
      || validationBuild.repoId !== repoId
      || validationBuild.branch !== sourceBranch
      || validationBuild.sourceCommitHash !== branchComparison.headCommitHash
      || !validationBuild.artifact
      || validationBuild.status !== "succeeded"
    )
  ) {
    throw new FoundryCodeError("pull request validation must come from a successful build of its exact source commit", 409);
  }
  const checks = validationBuild
    ? await checksForValidationBuild(appRoot, storage, validationBuild)
    : await listFoundryCodeChecks(appRoot, repoId, storage, persistence, tenant);
  const changeSummary = branchComparison ? {
    repoId,
    branch: sourceBranch,
    projectContext: request.projectContext,
    dirty: branchComparison.files.length > 0,
    generatedAt: branchComparison.generatedAt,
    files: branchComparison.files,
    summary: {
      changedFiles: branchComparison.files.length,
      checksPassing: checks.filter((check) => check.status === "passing").length,
      checksWarning: checks.filter((check) => check.status === "warning").length,
      checksFailed: checks.filter((check) => check.status === "failed").length
    }
  } satisfies FoundryCodeChangeSummary : await getFoundryCodeChanges(
    appRoot,
    repoId,
    request.projectContext,
    storage,
    persistence,
    tenant
  );
  const blocked = checks.some((check) => check.status === "failed");
  const namespace = codePersistenceNamespace(storage);
  const existingProposals = await metadata.code!.listProposals(namespace, 500, {
    ...tenant,
    repoIds: [repoId],
    statuses: ["open", "blocked"]
  });
  const duplicate = existingProposals.find((candidate) => (
    candidate.repoId === repoId
    && candidate.branch === sourceBranch
    && (candidate.targetBranch || repo.settings?.defaultBranch || "master") === targetBranch
    && (candidate.status === "open" || candidate.status === "blocked")
  ));
  if (duplicate) {
    throw new FoundryCodeError(
      `an active pull request already exists for ${sourceBranch} into ${targetBranch}: ${duplicate.proposalId}`,
      409
    );
  }
  const proposal: FoundryCodeProposalRecord = {
    proposalId: randomUUID(),
    repoId,
    branch: sourceBranch,
    targetBranch,
    projectContext: request.projectContext,
    title: request.title || `Propose changes for ${repo.name}`,
    description: request.description || "Local code workspace changes prepared for review.",
    status: blocked ? "blocked" : "open",
    createdAt: nowIso(),
    createdBy: actor,
    ...(branchComparison?.headCommitHash ? { sourceCommitHash: branchComparison.headCommitHash } : {}),
    ...(branchComparison?.baseCommitHash ? { targetCommitHash: branchComparison.baseCommitHash } : {}),
    ...(validationBuild?.artifact ? {
      validationBuildId: validationBuild.buildId,
      validationSourceDigest: validationBuild.artifact.sourceDigest
    } : {}),
    changeSummary,
    checks,
    comments: [],
    reviews: []
  };
  await metadata.writeBatch([
    {
      kind: "code.proposal.upsert",
      namespace,
      proposal,
      ...tenant
    },
    {
      kind: "event.append",
      event: {
        namespace,
        area: CODE_AREA,
        eventType: "code.proposal.created",
        recordId: proposal.proposalId,
        payload: {
          at: nowIso(),
          event: "proposal.created",
          repoId,
          proposalId: proposal.proposalId,
          status: proposal.status,
          actor: proposal.createdBy
        },
        ...tenant
      }
    }
  ]);
  return { proposal };
}

export async function listFoundryCodeProposals(
  appRoot: string,
  repoId: string,
  limit = 100,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryCodeProposalRecord[]> {
  return listFoundryCodeProposalsForRepositories(
    appRoot,
    [repoId],
    limit,
    storage,
    persistence,
    tenant
  );
}

export async function listFoundryCodeProposalsForRepositories(
  appRoot: string,
  repoIds: readonly string[],
  limit = 100,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryCodeProposalRecord[]> {
  void appRoot;
  const metadata = requireCodePersistence(persistence);
  if (!repoIds.length) return [];
  const proposals = await metadata.code!.listProposals(
    codePersistenceNamespace(storage),
    limit,
    { ...tenant, repoIds }
  );
  return proposals
    .map(normalizeFoundryCodeProposal);
}

function normalizeFoundryCodeProposal(proposal: FoundryCodeProposalRecord): FoundryCodeProposalRecord {
  return {
    ...proposal,
    targetBranch: proposal.targetBranch || "master",
    comments: proposal.comments ?? [],
    reviews: proposal.reviews ?? []
  };
}

export async function getFoundryCodeProposal(
  repoId: string,
  proposalId: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryCodeProposalRecord> {
  const metadata = requireCodePersistence(persistence);
  const proposal = await metadata.code!.getProposal(codePersistenceNamespace(storage), proposalId, tenant);
  if (!proposal || proposal.repoId !== repoId) throw new FoundryCodeError("code proposal not found", 404);
  return normalizeFoundryCodeProposal(proposal);
}

async function writeFoundryCodeProposal(
  proposal: FoundryCodeProposalRecord,
  event: string,
  actor: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope
): Promise<CodeProposalResponse> {
  const metadata = requireCodePersistence(persistence);
  const namespace = codePersistenceNamespace(storage);
  await metadata.writeBatch([
    { kind: "code.proposal.upsert", namespace, proposal, ...tenant },
    {
      kind: "event.append",
      event: {
        namespace,
        area: CODE_AREA,
        eventType: `code.proposal.${event}`,
        recordId: proposal.proposalId,
        payload: {
          at: nowIso(),
          event: `proposal.${event}`,
          repoId: proposal.repoId,
          proposalId: proposal.proposalId,
          actor
        },
        ...tenant
      }
    }
  ]);
  return { proposal };
}

function requireOpenProposal(proposal: FoundryCodeProposalRecord): void {
  if (proposal.status === "merged" || proposal.status === "closed") {
    throw new FoundryCodeError(`code proposal is already ${proposal.status}`, 409);
  }
}

export function validateFoundryCodeProposalCommentLocation(
  proposal: FoundryCodeProposalRecord,
  request: CodeProposalCommentRequest
): { path?: string; line?: number; side?: "old" | "new" } {
  const path = request.path?.trim() || undefined;
  if (path && !proposal.changeSummary.files.some((file) => file.path === path)) {
    throw new FoundryCodeError("proposal comment path is not part of the pull request", 400);
  }
  if (request.line !== undefined && (!Number.isInteger(request.line) || request.line < 1)) {
    throw new FoundryCodeError("proposal comment line must be a positive integer", 400);
  }
  if (request.line !== undefined && !path) {
    throw new FoundryCodeError("proposal comment line requires a changed file path", 400);
  }
  if (request.side !== undefined && request.side !== "old" && request.side !== "new") {
    throw new FoundryCodeError("proposal comment side must be old or new", 400);
  }
  if (request.side !== undefined && (!path || request.line === undefined)) {
    throw new FoundryCodeError("proposal comment side requires a file path and line", 400);
  }
  return {
    ...(path ? { path } : {}),
    ...(request.line ? { line: request.line } : {}),
    ...(request.side ? { side: request.side } : {})
  };
}

export async function commentOnFoundryCodeProposal(
  repoId: string,
  proposalId: string,
  request: CodeProposalCommentRequest,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<CodeProposalResponse> {
  const actor = requiredCodeActor(request.actor, "code proposal comment");
  const proposal = await getFoundryCodeProposal(repoId, proposalId, storage, persistence, tenant);
  requireOpenProposal(proposal);
  const body = request.body?.trim();
  if (!body) throw new FoundryCodeError("proposal comment body is required", 400);
  const location = validateFoundryCodeProposalCommentLocation(proposal, request);
  proposal.comments.push({
    commentId: randomUUID(),
    body,
    createdAt: nowIso(),
    createdBy: actor,
    ...location
  });
  return writeFoundryCodeProposal(proposal, "commented", actor, storage, persistence, tenant);
}

export async function reviewFoundryCodeProposal(
  repoId: string,
  proposalId: string,
  request: CodeProposalReviewRequest,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<CodeProposalResponse> {
  const actor = requiredCodeActor(request.actor, "code proposal review");
  const proposal = await getFoundryCodeProposal(repoId, proposalId, storage, persistence, tenant);
  requireOpenProposal(proposal);
  if (request.state !== "approved" && request.state !== "rejected") {
    throw new FoundryCodeError("proposal review state must be approved or rejected", 400);
  }
  proposal.reviews = proposal.reviews.filter((review) => review.createdBy !== actor);
  proposal.reviews.push({
    reviewId: randomUUID(),
    state: request.state,
    body: request.body?.trim() || undefined,
    createdAt: nowIso(),
    createdBy: actor,
    ...(request.actorGroups?.length
      ? { reviewerGroups: [...new Set(request.actorGroups.map((group) => group.trim()).filter(Boolean))] }
      : {})
  });
  return writeFoundryCodeProposal(proposal, "reviewed", actor, storage, persistence, tenant);
}

export function assertFoundryCodeProposalMergeAllowed(
  proposal: FoundryCodeProposalRecord,
  settings: CodeRepositorySettings,
  mode: CodeProposalMergeRequest["mode"]
): void {
  requireOpenProposal(proposal);
  if (!proposal.sourceCommitHash || !proposal.targetCommitHash) {
    throw new FoundryCodeError("pull request does not pin immutable source and target commits", 409);
  }
  if (!proposal.validationBuildId || !proposal.validationSourceDigest) {
    throw new FoundryCodeError("pull request does not contain commit-bound validation evidence", 409);
  }
  const mergeMode = mode ?? settings.mergeModes[0];
  if (!mergeMode || !settings.mergeModes.includes(mergeMode)) {
    throw new FoundryCodeError("requested merge mode is not enabled for this repository", 409);
  }
  const rule = settings.protectedBranches.find((candidate) => candidate.branch === proposal.targetBranch);
  if (!rule) return;
  if (
    rule.requireSuccessfulChecks
    && (proposal.checks.length === 0 || proposal.checks.some((check) => check.status !== "passing"))
  ) {
    throw new FoundryCodeError("protected branch requires successful checks", 409);
  }
  if (rule.requireApproval && !proposal.reviews.some((review) => review.state === "approved")) {
    throw new FoundryCodeError("protected branch requires an approval", 409);
  }
  if (rule.requireNoRejections && proposal.reviews.some((review) => review.state === "rejected")) {
    throw new FoundryCodeError("protected branch does not allow rejected reviews", 409);
  }
  for (const requirement of rule.requiredReviewers ?? []) {
    const approved = proposalHasRequiredReviewerApproval(proposal, requirement);
    if (!approved) {
      throw new FoundryCodeError(
        `protected branch requires approval from ${requirement.principalType} ${requirement.principalId}`,
        409
      );
    }
  }
  const policy = rule.advancedApprovalPolicy;
  if (policy) {
    const applicableRules = policy.rules.filter((approvalRule) => advancedApprovalRuleApplies(
      approvalRule.filePathRegexes,
      proposal.changeSummary.files.map((file) => file.path)
    ));
    const results = applicableRules.map((approvalRule) => ({
      name: approvalRule.name,
      passed: combineApprovalResults(
        approvalRule.operator,
        approvalRule.requiredReviewers.map((requirement) =>
          proposalHasRequiredReviewerApproval(proposal, requirement)
        )
      )
    }));
    if (results.length && !combineApprovalResults(policy.operator, results.map((result) => result.passed))) {
      const failedNames = results.filter((result) => !result.passed).map((result) => result.name);
      throw new FoundryCodeError(
        policy.operator === "ANY"
          ? "protected branch requires one matching advanced approval rule"
          : `protected branch requires advanced approval: ${failedNames.join(", ")}`,
        409
      );
    }
  }
}

function proposalHasRequiredReviewerApproval(
  proposal: FoundryCodeProposalRecord,
  requirement: CodeRequiredReviewer
): boolean {
  return proposal.reviews.some((review) => (
    review.state === "approved"
    && (
      (requirement.principalType === "user" && review.createdBy === requirement.principalId)
      || (
        requirement.principalType === "group"
        && review.reviewerGroups?.includes(requirement.principalId)
      )
    )
  ));
}

function advancedApprovalRuleApplies(patterns: string[] | undefined, paths: string[]): boolean {
  if (!patterns?.length) return true;
  try {
    return patterns.some((pattern) => {
      const matcher = new RegExp(pattern);
      return paths.some((path) => matcher.test(path));
    });
  } catch {
    throw new FoundryCodeError("advanced approval policy contains an invalid file regex", 409);
  }
}

function combineApprovalResults(operator: "ALL" | "ANY", results: boolean[]): boolean {
  if (!results.length) return true;
  return operator === "ALL" ? results.every(Boolean) : results.some(Boolean);
}

export async function completeFoundryCodeProposalMerge(
  repoId: string,
  proposalId: string,
  request: CodeProposalMergeRequest,
  merge: CodeBranchMergeResult,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<CodeProposalMergeResponse> {
  const actor = requiredCodeActor(request.actor, "code proposal merge");
  const proposal = await getFoundryCodeProposal(repoId, proposalId, storage, persistence, tenant);
  requireOpenProposal(proposal);
  if (!merge.merged) throw new FoundryCodeError("branch merge did not complete", 409);
  proposal.status = "merged";
  proposal.mergedAt = merge.generatedAt;
  proposal.mergedBy = actor;
  proposal.mergeMode = request.mode;
  proposal.mergeCommit = merge.commit;
  const result = await writeFoundryCodeProposal(proposal, "merged", actor, storage, persistence, tenant);
  return { ...result, merge };
}

async function analyzeFoundryCodeRepository(
  appRoot: string,
  repoId: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope
): Promise<FoundryCodeAnalysis> {
  const candidates = await listFoundryCodeAnalysisFiles(appRoot, repoId, storage, persistence, tenant);
  const analysis = analyzeFoundryCodeFiles(candidates.files);
  if (candidates.truncated) {
    analysis.diagnostics.push({
      severity: "warning",
      message: `analysis limited to first ${candidates.candidateCount} transform candidate files`
    });
  }
  return analysis;
}

function requiredCodeActor(actor: unknown, operation: string): string {
  if (typeof actor !== "string" || !actor.trim()) {
    throw new FoundryCodeError(`verified actor is required for ${operation}`, 401);
  }
  return actor.trim();
}
