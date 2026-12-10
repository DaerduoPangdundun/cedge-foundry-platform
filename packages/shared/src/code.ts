import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelProjectionPublishReceipt
} from "./platform_dataset_kernel.js";
import type {
  PlatformDatasetKernelTransactionProjectionReadModel
} from "./platform_dataset_kernel.js";

export type CodeNodeKind = "dataset" | "transform";
export type CodeBuildStatus = "queued" | "running" | "succeeded" | "failed";
export type CodeDiagnosticSeverity = "info" | "warning" | "error";
export type CodeCheckStatus = "passing" | "warning" | "failed";
export type CodeChangeStatus = "added" | "modified" | "deleted" | "renamed" | "untracked";
export type CodeRepositoryKind = "pipeline" | "function" | "analysis" | "model" | "application" | "general";
export type CodeRepositoryStatus = "active" | "archived";
export type CodeMergeMode = "squash" | "merge" | "fast-forward";
export type CodeProposalStatus = "open" | "blocked" | "closed" | "merged";
export type CodeProposalReviewState = "approved" | "rejected";
export type CodeProposalCommentSide = "old" | "new";
export type CodeRequiredReviewerPrincipalType = "user" | "group";

export interface CodeRequiredReviewer {
  principalId: string;
  principalType: CodeRequiredReviewerPrincipalType;
}

export type CodeApprovalPolicyOperator = "ALL" | "ANY";

export interface CodeAdvancedApprovalRule {
  ruleId: string;
  name: string;
  description?: string;
  operator: CodeApprovalPolicyOperator;
  requiredReviewers: CodeRequiredReviewer[];
  filePathRegexes?: string[];
}

export interface CodeAdvancedApprovalPolicy {
  operator: CodeApprovalPolicyOperator;
  rules: CodeAdvancedApprovalRule[];
}

export interface CodeProtectedBranchRule {
  branch: string;
  requireSuccessfulChecks: boolean;
  requireApproval: boolean;
  requireNoRejections: boolean;
  requiredReviewers?: CodeRequiredReviewer[];
  advancedApprovalPolicy?: CodeAdvancedApprovalPolicy;
}

export interface CodeBranchFallbackRule {
  branch: string;
  fallbackBranches: string[];
}

export interface CodeRepositorySettings {
  defaultBranch: string;
  mergeModes: CodeMergeMode[];
  protectedBranches: CodeProtectedBranchRule[];
  fallbackBranches?: CodeBranchFallbackRule[];
  autoGenerateCommitMessages?: boolean;
  restrictStableVersionTagsToProtectedBranches?: boolean;
}

export interface CodeProjectContext {
  projectId: string;
  name: string;
  location: string;
  pathSegments: string[];
}

export interface CodeProjectBinding {
  projectId: string;
  resourceId: string;
  resourceType: "code-repository" | string;
}

export interface CodeWorkspace {
  ok: true;
  kind: "code_workspace" | "foundry_code_workspace";
  generatedAt: string;
  root: string;
  defaultRepoId: string;
  provider?: "postgres";
  capabilities: string[];
  nextActions: string[];
}

export interface CodeRepository {
  repoId: string;
  name: string;
  description?: string;
  branch: string;
  root: string;
  managed: boolean;
  provider?: "postgres";
  kind?: CodeRepositoryKind;
  templateId?: string;
  entrypoint?: string;
  status?: CodeRepositoryStatus;
  archivedAt?: string;
  languages: string[];
  updatedAt: string;
  capabilities: string[];
  tags?: string[];
  projectContext?: CodeProjectContext;
  projectId?: string;
  resourceId?: string;
  resourceType?: "code-repository" | string;
  projectBinding?: CodeProjectBinding;
  settings?: CodeRepositorySettings;
}

export interface CodeRepositoryTemplate {
  templateId: string;
  kind: CodeRepositoryKind;
  name: string;
  description: string;
  defaultName: string;
  languages: string[];
  capabilities: string[];
  tags: string[];
  starterFiles?: string[];
  entrypoint?: string;
}

export interface CodeRepositoryCreateRequest {
  repoId?: string;
  name?: string;
  templateId?: string;
  kind?: CodeRepositoryKind;
  actor?: string;
  projectContext?: CodeProjectContext;
  resourceId?: string;
  projectBinding?: CodeProjectBinding;
}

export interface CodeRepositoryCreateResult {
  ok: true;
  repo: CodeRepository;
  template: CodeRepositoryTemplate;
  createdAt: string;
  entrypoint?: string;
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
}

export interface CodeRepositoryUpdateRequest {
  name?: string;
  description?: string;
  archived?: boolean;
  actor?: string;
  projectContext?: CodeProjectContext;
  resourceId?: string;
  projectBinding?: CodeProjectBinding;
  settings?: CodeRepositorySettings;
}

export interface CodeRepositoryUpdateResult {
  ok: true;
  repo: CodeRepository;
  updatedAt: string;
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
}

export interface CodeRepositoryDeleteRequest {
  actor?: string;
  projectContext?: CodeProjectContext;
}

export interface CodeRepositoryDeleteResult {
  ok: true;
  repoId: string;
  repo: CodeRepository;
  deletedAt: string;
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
}

export interface CodeBranch {
  name: string;
  current: boolean;
  protected: boolean;
  lastCommitAt?: string;
  lastCommitBy?: string;
  ahead: number;
  behind: number;
  description: string;
}

export interface CodeTreeItem {
  name: string;
  path: string;
  kind: "file" | "directory";
  language?: string;
  size?: number;
  modifiedAt: string;
  children?: CodeTreeItem[];
  truncated?: boolean;
}

export interface CodeFileSearchResult {
  repoId: string;
  query: string;
  limit: number;
  generatedAt: string;
  files: CodeTreeItem[];
  truncated: boolean;
}

export interface CodeFile {
  repoId: string;
  path: string;
  language: string;
  content: string;
  size: number;
  modifiedAt: string;
}

export interface CodeDiagnostic {
  severity: CodeDiagnosticSeverity;
  message: string;
  path?: string;
  line?: number;
}

export interface CodeChangeFile {
  path: string;
  status: CodeChangeStatus;
  language: string;
  modifiedAt?: string;
}

export interface CodeChangeSummary {
  repoId: string;
  branch: string;
  projectContext?: CodeProjectContext;
  dirty: boolean;
  generatedAt: string;
  baselineBuildId?: string;
  baselineAt?: string;
  files: CodeChangeFile[];
  summary: {
    changedFiles: number;
    stagedFiles?: number;
    unstagedFiles?: number;
    untrackedFiles?: number;
    checksPassing?: number;
    checksWarning?: number;
    checksFailed?: number;
  };
}

export interface CodeDiff {
  repoId: string;
  branch: string;
  path?: string;
  generatedAt: string;
  diff: string;
  truncated?: boolean;
}

export interface CodeCommit {
  hash: string;
  shortHash: string;
  authorName: string;
  authorEmail: string;
  committedAt: string;
  message: string;
  snapshotRepoId?: string;
}

export interface CodeTag {
  name: string;
  sourceBranch: string;
  commitHash?: string;
  createdAt: string;
  createdBy: string;
}

export interface CodeBranchComparison {
  repoId: string;
  base: string;
  head: string;
  mergeBase?: string;
  baseCommitHash?: string;
  headCommitHash?: string;
  generatedAt: string;
  ahead: number;
  behind: number;
  files: CodeChangeFile[];
  commits: CodeCommit[];
  diff: string;
  diffTruncated?: boolean;
}

export interface CodeCommitRequest {
  message?: string;
  actor?: string;
  files?: string[];
}

export interface CodeBuildCreateRequest {
  actor?: string;
}

export interface CodeBuildExecuteRequest {
  entrypoint?: string;
  functionName?: string;
  input?: unknown;
  arguments?: unknown[];
  timeoutMs?: number;
  streaming?: boolean;
}

export interface CodeChecksRunRequest {
  actor?: string;
  testPath?: string;
  testName?: string;
}

export interface CodeDebugBreakpoint {
  path: string;
  line: number;
}

export type CodeDebugStartRequest =
  | {
      mode?: "test";
      testPath: string;
      testName?: string;
      breakpoints: CodeDebugBreakpoint[];
    }
  | {
      mode: "function";
      entrypoint?: string;
      functionName?: string;
      input?: unknown;
      breakpoints: CodeDebugBreakpoint[];
    };

export type CodeDebugCommand =
  | "resume"
  | "stepOver"
  | "stepInto"
  | "stepOut"
  | "stop"
  | "removeBreakpoints";

export interface CodeDebugCommandRequest {
  command: CodeDebugCommand;
}

export interface CodeDebugEvaluateRequest {
  expression: string;
  frameId?: string;
}

export interface CodeDebugValue {
  name: string;
  type: string;
  value?: unknown;
  description?: string;
}

export interface CodeDebugFrame {
  frameId: string;
  functionName: string;
  path: string;
  line: number;
  column: number;
  variables: CodeDebugValue[];
}

export interface CodeDebugLog {
  level: "log" | "warn" | "error";
  message: string;
  timestamp: string;
}

export interface CodeDebugSession {
  sessionId: string;
  repoId: string;
  buildId: string;
  status: "starting" | "running" | "paused" | "completed" | "failed" | "stopped";
  mode: "test" | "function";
  testPath?: string;
  testName?: string;
  entrypoint?: string;
  functionName?: string;
  breakpoints: CodeDebugBreakpoint[];
  frames: CodeDebugFrame[];
  logs: CodeDebugLog[];
  activePath?: string;
  activeLine?: number;
  result?: {
    passed: number;
    failed: number;
    diagnostics: CodeDiagnostic[];
    output?: unknown;
  };
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CodeDebugEvaluateResponse {
  result: CodeDebugValue;
}

export interface CodeProposalCreateRequest {
  title?: string;
  description?: string;
  sourceBranch?: string;
  targetBranch?: string;
  actor?: string;
  projectContext?: CodeProjectContext;
}

export interface CodeProposalCommentRequest {
  body?: string;
  path?: string;
  line?: number;
  side?: CodeProposalCommentSide;
  actor?: string;
}

export interface CodeProposalReviewRequest {
  state?: CodeProposalReviewState;
  body?: string;
  actor?: string;
  actorGroups?: string[];
}

export interface CodeProposalMergeRequest {
  mode?: CodeMergeMode;
  message?: string;
  actor?: string;
}

export interface CodeFileSaveRequest {
  path?: string;
  content?: unknown;
  actor?: string;
  createOnly?: boolean;
  expectedModifiedAt?: string;
}

export interface CodeFileSaveResult {
  ok: true;
  file: CodeFile;
  savedAt: string;
}

export interface CodeFileDiscardRequest {
  path?: string;
  actor?: string;
}

export interface CodeFileDiscardResult {
  ok: true;
  repoId: string;
  path: string;
  deleted: boolean;
  discardedAt: string;
  file?: CodeFile;
  changes: CodeChangeSummary;
}

export interface CodeFileRenameRequest {
  path?: string;
  newPath?: string;
  actor?: string;
}

export interface CodeFileRenameResult {
  ok: true;
  repoId: string;
  path: string;
  newPath: string;
  renamedAt: string;
  file: CodeFile;
  changes: CodeChangeSummary;
}

export interface CodeFileDeleteRequest {
  path?: string;
  actor?: string;
}

export interface CodeFileDeleteResult {
  ok: true;
  repoId: string;
  path: string;
  deletedAt: string;
  changes: CodeChangeSummary;
}

export interface CodeDirectoryRenameRequest {
  path: string;
  newPath: string;
  expectedUpdatedAt: string;
  actor?: string;
}

export interface CodeDirectoryDeleteRequest {
  path: string;
  expectedUpdatedAt: string;
  actor?: string;
}

export interface CodeDirectoryMutationResult {
  ok: true;
  repoId: string;
  path: string;
  newPath?: string;
  changedAt: string;
  affectedFiles: number;
  changes: CodeChangeSummary;
}

export interface CodeBranchCreateRequest {
  name?: string;
  checkout?: boolean;
  startPoint?: string;
  actor?: string;
}

export interface CodeBranchCheckoutRequest {
  name?: string;
}

export interface CodeBranchDeleteRequest {
  name?: string;
  actor?: string;
}

export interface CodeBranchDeleteResult {
  ok: true;
  repoId: string;
  branch: string;
  deletedAt: string;
  branches: CodeBranch[];
}

export interface CodeTagCreateRequest {
  name?: string;
  sourceBranch?: string;
  commitHash?: string;
  actor?: string;
}

export interface CodeTagDeleteRequest {
  name?: string;
  actor?: string;
}

export interface CodeTagsResponse {
  repoId: string;
  tags: CodeTag[];
}

export interface CodeTagResponse extends CodeTagsResponse {
  ok: true;
  tag: CodeTag;
}

export interface CodeBranchMergeRequest {
  source?: string;
  target?: string;
  message?: string;
  actor?: string;
  dryRun?: boolean;
}

export interface CodeBranchMergeResult {
  ok: true;
  repoId: string;
  source: string;
  target: string;
  dryRun: boolean;
  merged: boolean;
  fastForward: boolean;
  generatedAt: string;
  commit?: CodeCommit;
  branches: CodeBranch[];
  changes: CodeChangeSummary;
}

export interface CodeCheck {
  checkId: string;
  name: string;
  status: CodeCheckStatus;
  category: "repository" | "transform" | "lineage" | "preview" | "test";
  description: string;
  target: string;
  updatedAt: string;
  diagnostics: CodeDiagnostic[];
}

export interface CodeTransform {
  transformId: string;
  name: string;
  path: string;
  language: string;
  functionName?: string;
  inputs: string[];
  outputs: string[];
  diagnostics: CodeDiagnostic[];
}

export interface CodeLineageNode {
  id: string;
  kind: CodeNodeKind;
  label: string;
  path?: string;
}

export interface CodeLineageEdge {
  id: string;
  from: string;
  to: string;
  label: string;
}

export interface CodeLineage {
  repoId: string;
  generatedAt: string;
  transforms: CodeTransform[];
  nodes: CodeLineageNode[];
  edges: CodeLineageEdge[];
  diagnostics: CodeDiagnostic[];
}

export interface CodeBuildRecord {
  /** Server-only idempotent admission witness; never accepted from public build JSON. */
  operationAdmission?: {keyDigest: string; requestDigest: string};
  buildId: string;
  repoId: string;
  branch: string;
  sourceCommitHash?: string;
  status: CodeBuildStatus;
  requestedAt: string;
  completedAt: string;
  requestedBy: string;
  durationMs: number;
  summary: {
    filesChecked: number;
    transforms: number;
    inputs: number;
    outputs: number;
    diagnostics: number;
    errors: number;
    warnings: number;
  };
  diagnostics: CodeDiagnostic[];
  transforms: CodeTransform[];
  lineage: CodeLineage;
  logs: string[];
  artifact?: CodeBuildArtifact;
}

export interface CodeBuildArtifact {
  formatVersion: 1;
  artifactRef: string;
  sha256: string;
  sourceDigest: string;
  sizeBytes: number;
  mediaType: "application/vnd.foundry.code-build.v1+json+gzip";
  files: number;
  compiledFiles: number;
  entrypoints: string[];
  languages: string[];
  queries?: CodeBuildQueryExport[];
  functions?: CodeBuildFunctionExport[];
  resourceImports?: CodeBuildResourceImports;
  ontologyImports?: CodeBuildOntologyImports;
  queryImports?: CodeBuildQueryImports;
  aliases?: CodeBuildAliases;
  sourceImports?: CodeBuildSourceImports;
  stagedWrites?: CodeBuildStagedWriteExport[];
  functionsConfiguration?: CodeBuildFunctionsConfiguration;
  npmDependencies?: {
    lockSha256: string;
    packageCount: number;
    files: number;
    bytes: number;
    registryOrigins: string[];
    installScripts: false;
  };
  publishedAt: string;
}

export interface CodeBuildQueryImportParameter {
  id: string;
  type: string;
  required: boolean;
  objectTypeId?: string;
  elementType?: string;
}

export interface CodeBuildQueryImport {
  rid: string;
  version: string;
  functionId: string;
  apiName: string;
  ontologySpaceId: string;
  inputs: CodeBuildQueryImportParameter[];
  outputs: CodeBuildQueryImportParameter[];
  returnsResult: boolean;
}

export interface CodeBuildQueryImports {
  formatVersion: 1;
  queries: CodeBuildQueryImport[];
}

export interface CodeBuildResourceImport {
  rid: string;
  version?: string;
}

export interface CodeBuildResourceImports {
  formatVersion: 1;
  objectTypes: CodeBuildResourceImport[];
  linkTypes: CodeBuildResourceImport[];
  sources: CodeBuildResourceImport[];
  functions: CodeBuildResourceImport[];
  valueTypes: CodeBuildResourceImport[];
  functionInterfaces: CodeBuildResourceImport[];
}

export type CodeResourceImportCollection =
  | "objectTypes"
  | "linkTypes"
  | "sources"
  | "functions"
  | "valueTypes"
  | "functionInterfaces";

export type CodeResourceImportKind =
  | "object_type"
  | "interface"
  | "link_type"
  | "source"
  | "function"
  | "value_type"
  | "function_interface"
  | "model"
  | "live_deployment";

export interface CodeResourceImportCatalogItem {
  kind: CodeResourceImportKind;
  collection?: CodeResourceImportCollection;
  rid: string;
  version?: string;
  apiName?: string;
  name: string;
  description?: string;
  ontologyId?: string;
  status: "ready" | "warning" | "blocked";
  importable: boolean;
  imported: boolean;
  dependencies: Array<{
    collection: CodeResourceImportCollection;
    rid: string;
    version?: string;
    name?: string;
  }>;
  warnings: string[];
  details?: Record<string, unknown>;
  modelImport?: {
    rid: string;
    apiName: string;
  };
}

export interface CodeResourceImportsResponse {
  ok: true;
  repoId: string;
  generatedAt: string;
  repositoryRuntime?: "typescript_v1" | "typescript_v2" | "python";
  availableOntologies?: Array<{
    id: string;
    name: string;
    version: string;
  }>;
  ontology?: {
    id: string;
    name: string;
    version: string;
  };
  selectedOntologyId?: string;
  file?: {
    path: "resources.json";
    modifiedAt: string;
  };
  modelImportsFile?: {
    path: "aliases.json";
    modifiedAt: string;
  };
  imports?: CodeBuildResourceImports;
  aliases?: CodeBuildAliases;
  configuration?: CodeBuildFunctionsConfiguration;
  diagnostics: CodeDiagnostic[];
  resources: CodeResourceImportCatalogItem[];
  codeAssist?: {
    revision: string;
    declarations: string;
  };
}

export interface CodeResourceImportsUpdateRequest {
  ontologyId?: string;
  changes?: Array<
    | {
        action: "add" | "remove";
        collection: CodeResourceImportCollection;
        rid: string;
        version?: string;
      }
    | {
        action: "add" | "remove";
        model: true;
        rid: string;
        apiName?: string;
      }
    | {
        action: "create" | "upsert" | "remove";
        customAlias: true;
        key: string;
        newKey?: string;
        value?: string;
        description?: string;
        presets?: string[];
      }
  >;
  expectedModifiedAt?: string;
  expectedModelImportsModifiedAt?: string;
  actor?: string;
}

export interface CodeBuildOntologyPropertyImport {
  id: string;
  apiName: string;
  type: string;
}

export interface CodeBuildOntologyObjectTypeImport {
  kind: "objectType";
  id: string;
  rid: string;
  apiName: string;
  primaryKey: string;
  properties: CodeBuildOntologyPropertyImport[];
  interfaceIds: string[];
}

export interface CodeBuildOntologyLinkTypeImport {
  kind: "linkType";
  id: string;
  rid: string;
  apiName: string;
  fromObjectTypeId: string;
  toObjectTypeId: string;
  cardinality: "one_to_one" | "one_to_many" | "many_to_one" | "many_to_many";
}

export interface CodeBuildOntologyInterfaceImport {
  kind: "interface";
  id: string;
  rid: string;
  apiName: string;
  propertyIds: string[];
  implementedBy: string[];
}

export interface CodeBuildOntologyImports {
  formatVersion: 1;
  objectTypes: CodeBuildOntologyObjectTypeImport[];
  linkTypes: CodeBuildOntologyLinkTypeImport[];
  interfaces: CodeBuildOntologyInterfaceImport[];
}

export interface CodeBuildCustomAlias {
  key: string;
  value: string;
  description?: string;
  presets?: string[];
}

export interface CodeBuildResourceAlias {
  key: string;
  rid: string;
  description?: string;
}

export interface CodeBuildAliases {
  formatVersion: 1;
  custom: CodeBuildCustomAlias[];
  models: CodeBuildResourceAlias[];
  sources: CodeBuildResourceAlias[];
}

export interface CodeBuildSourceImport {
  rid: string;
  sourceId: string;
  apiName: string;
  endpoint: string;
  authMode: string;
  secretNames: string[];
  webhooks: CodeBuildWebhookImport[];
}

export interface CodeBuildWebhookImport {
  id: string;
  apiName: string;
}

export interface CodeBuildSourceImports {
  formatVersion: 1;
  sources: CodeBuildSourceImport[];
}

export interface CodeBuildFunctionsConfiguration {
  useOntologyApiNames: boolean;
  enableModelFunctions: boolean;
  enableModelGraphFunctions: boolean;
  enableDiscoverImproperOntologyAccess: boolean;
  enableQueries: boolean;
  enableModelMetadata: boolean;
  useDeploymentApiNames: boolean;
  enableVectorProperties: boolean;
  enableTimeSeriesProperties: boolean;
  enableExternalSystems: boolean;
  enableMediaReferenceProperties: boolean;
}

export interface CodeBuildQueryExport {
  apiName: string;
  entrypoint: string;
  functionName: string;
  runtime: "typescript_v1" | "typescript_v2" | "python";
  streaming?: boolean;
  platformSdk?: boolean;
  returnsResult?: boolean;
  errorTypes?: CodeBuildFunctionErrorType[];
}

export interface CodeBuildFunctionErrorType {
  name: string;
  /**
   * Portable TypeScript representation of the error value. Build extraction
   * deliberately reduces repository-local or unsafe types to `unknown`.
   */
  valueType: string;
}

export interface CodeBuildStagedWriteExport {
  entrypoint: string;
  functionName: string;
  runtime: "typescript_v2";
  editedObjectTypes: string[];
}

export interface CodeBuildFunctionExport {
  kind: "function" | "ontology_edit" | "query";
  entrypoint: string;
  functionName: string;
  runtime: "typescript_v1";
  editedObjectTypes?: string[];
  functionInterface?: CodeBuildFunctionInterfaceImplementation;
}

export interface CodeBuildFunctionInterfaceImplementation {
  rid: string;
  version: string;
  decorator: string;
  inputs: string[];
  outputType: string;
}

export interface CodeTypescriptV2MigrationIssue {
  code: string;
  severity: "warning" | "error";
  message: string;
}

export interface CodeTypescriptV2MigrationCandidate {
  sourcePath: string;
  functionName: string;
  kind: CodeBuildFunctionExport["kind"];
  status: "generated" | "manual";
  outputPath: string;
  generatedSource?: string;
  issues: CodeTypescriptV2MigrationIssue[];
}

export interface CodeTypescriptV2MigrationPreview {
  repoId: string;
  sourceDigest: string;
  candidates: CodeTypescriptV2MigrationCandidate[];
  summary: {
    discovered: number;
    generated: number;
    manual: number;
  };
}

export interface CodeBuildExecutionResponse {
  ok: true;
  buildId: string;
  artifactSha256: string;
  entrypoint: string;
  functionName?: string;
  runtime: "node" | "python";
  status: "succeeded" | "failed";
  startedAt: string;
  completedAt: string;
  durationMs: number;
  output?: unknown;
  stagedEdits?: unknown[];
  binaryUploads?: CodeBuildBinaryUpload[];
  streamed?: boolean;
  streamChunkCount?: number;
  error?: string;
  failureType?: "cpu_timeout" | "wall_timeout" | "out_of_memory" | "runtime";
  logs: string[];
}

export interface CodeBuildBinaryUpload {
  id: string;
  kind: "attachment" | "media";
  fileName: string;
  contentType: string;
  dataBase64: string;
}

export interface CodeBuildMetadata {
  buildId: string;
  repoId: string;
  branch: string;
  status: CodeBuildStatus;
  requestedAt: string;
  completedAt: string;
  requestedBy: string;
  durationMs: number;
  summary: CodeBuildRecord["summary"];
  diagnosticsPreview: CodeDiagnostic[];
  build?: CodeBuildRecord;
}

export interface CodePreview {
  ok: true;
  repoId: string;
  dataset: string;
  source: "build_execution";
  buildId: string;
  artifactSha256: string;
  entrypoint: string;
  generatedAt: string;
  durationMs: number;
  columns: string[];
  rows: Array<Record<string, unknown>>;
  logs: string[];
}

export interface CodePreviewRequest {
  buildId?: string;
  input?: Record<string, unknown>;
}

export interface CodeNpmDependency {
  name: string;
  spec: string;
  resolvedVersion?: string;
  locked: boolean;
  builtin: boolean;
}

export interface CodeNpmDependenciesResponse {
  ok: true;
  repoId: string;
  ecosystem: "npm";
  manifestPath: "package.json";
  lockPath: "package-lock.json";
  manifestModifiedAt?: string;
  lockModifiedAt?: string;
  registryEnabled: boolean;
  registryReason?: string;
  dependencies: CodeNpmDependency[];
}

export interface CodeNpmDependencyInstallRequest {
  name: string;
  spec: string;
  expectedManifestModifiedAt?: string;
  expectedLockModifiedAt?: string;
}

export interface CodeNpmDependencyInstallResponse extends CodeNpmDependenciesResponse {
  installed: CodeNpmDependency;
  logs: string[];
}

export interface CodeProposalRecord {
  proposalId: string;
  repoId: string;
  branch: string;
  targetBranch: string;
  projectContext?: CodeProjectContext;
  title: string;
  description: string;
  status: CodeProposalStatus;
  createdAt: string;
  createdBy: string;
  sourceCommitHash?: string;
  targetCommitHash?: string;
  validationBuildId?: string;
  validationSourceDigest?: string;
  changeSummary: CodeChangeSummary;
  checks: CodeCheck[];
  comments: CodeProposalComment[];
  reviews: CodeProposalReview[];
  mergedAt?: string;
  mergedBy?: string;
  mergeMode?: CodeMergeMode;
  mergeCommit?: CodeCommit;
}

export interface CodeProposalComment {
  commentId: string;
  body: string;
  createdAt: string;
  createdBy: string;
  path?: string;
  line?: number;
  side?: CodeProposalCommentSide;
}

export interface CodeProposalReview {
  reviewId: string;
  state: CodeProposalReviewState;
  body?: string;
  createdAt: string;
  createdBy: string;
  reviewerGroups?: string[];
}

export interface CodeBuildResponse {
  build: CodeBuildRecord;
}

export interface CodeBuildsResponse {
  builds: CodeBuildRecord[];
}

export interface CodeChecksResponse {
  repoId?: string;
  checks: CodeCheck[];
}

export interface CodeRunChecksResponse {
  build: CodeBuildRecord;
  checks: CodeCheck[];
}

export interface CodeProposalResponse {
  proposal: CodeProposalRecord;
}

export interface CodeProposalMergeResponse extends CodeProposalResponse {
  merge: CodeBranchMergeResult;
}

export interface CodeProposalsResponse {
  proposals: CodeProposalRecord[];
}

export interface CodeRepositoriesResponse {
  repos: CodeRepository[];
}

export interface CodeRepositoryResponse {
  repo: CodeRepository;
}

export interface CodeRepositoryTemplatesResponse {
  templates: CodeRepositoryTemplate[];
}

export interface CodeBranchesResponse {
  repoId?: string;
  branches: CodeBranch[];
}

export interface CodeBranchResponse extends CodeBranchesResponse {
  ok: true;
  branch: CodeBranch;
}

export interface CodeTreeResponse {
  repoId: string;
  path: string;
  root: CodeTreeItem;
}

export interface CodeFileResponse {
  file: CodeFile;
}

export interface CodeBuildSourceFileResponse extends CodeFileResponse {
  source: { branch: string; commitHash: string };
}

export interface CodeBranchComparisonResponse {
  comparison: CodeBranchComparison;
}

export interface CodeChangeSummaryResponse {
  changes: CodeChangeSummary;
}

export interface CodeDiffResponse {
  diff: CodeDiff;
}

export interface CodeCommitsResponse {
  commits: CodeCommit[];
}

export interface CodeCommitResponse {
  ok: true;
  commit: CodeCommit;
  changes: CodeChangeSummary;
}

export type FoundryCodeNodeKind = CodeNodeKind;
export type FoundryCodeBuildStatus = CodeBuildStatus;
export type FoundryCodeDiagnosticSeverity = CodeDiagnosticSeverity;
export type FoundryCodeCheckStatus = CodeCheckStatus;
export type FoundryCodeWorkspaceResponse = CodeWorkspace;
export type FoundryCodeProjectContext = CodeProjectContext;
export type FoundryCodeRepositoryKind = CodeRepositoryKind;
export type FoundryCodeRepositoryStatus = CodeRepositoryStatus;
export type FoundryCodeRepo = CodeRepository;
export type FoundryCodeRepositoryTemplate = CodeRepositoryTemplate;
export type FoundryCodeRepositoryCreateResult = CodeRepositoryCreateResult;
export type FoundryCodeRepositoryUpdateResult = CodeRepositoryUpdateResult;
export type FoundryCodeRepositoryDeleteResult = CodeRepositoryDeleteResult;
export type FoundryCodeBranch = CodeBranch;
export type FoundryCodeTag = CodeTag;
export type FoundryCodeTreeItem = CodeTreeItem;
export type FoundryCodeFileSearchResult = CodeFileSearchResult;
export type FoundryCodeFile = CodeFile;
export type FoundryCodeFileSaveResult = CodeFileSaveResult;
export type FoundryCodeFileDiscardResult = CodeFileDiscardResult;
export type FoundryCodeFileRenameResult = CodeFileRenameResult;
export type FoundryCodeFileDeleteResult = CodeFileDeleteResult;
export type FoundryCodeDiagnostic = CodeDiagnostic;
export type FoundryCodeCheck = CodeCheck;
export type FoundryCodeTransform = CodeTransform;
export type FoundryCodeLineageNode = CodeLineageNode;
export type FoundryCodeLineageEdge = CodeLineageEdge;
export type FoundryCodeLineage = CodeLineage;
export type FoundryCodeBuildRecord = CodeBuildRecord;
export type FoundryCodeBuildMetadata = CodeBuildMetadata;
export type FoundryCodePreview = CodePreview;
export type FoundryCodeChangeFile = CodeChangeFile;
export type FoundryCodeChangeSummary = CodeChangeSummary;
export type FoundryCodeDiff = CodeDiff;
export type FoundryCodeCommit = CodeCommit;
export type FoundryCodeBranchComparison = CodeBranchComparison;
export type FoundryCodeBranchMergeResult = CodeBranchMergeResult;
export type FoundryCodeProposal = CodeProposalRecord;
export type FoundryCodeProposalRecord = CodeProposalRecord;
