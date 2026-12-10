import {createMemoryDeleteSourceContext, prepareMemoryAgentSessionFileDocument, createMemoryJobAuthorizer, createMemoryReadSourceContext, prepareMemoryProjectFileDocument, prepareMemoryNotepadDocument, resolveMemoryConsumer} from "../../../memory/retrieval/memory_source_authority.js";
import type {MemoryRuntimeAuthorityOptions, MemoryInvocationOptions, MemoryRetrievalOptions} from "../../../memory/retrieval/memory_runtime_authority.js";
import {memoryPersistenceNamespace} from "../../../memory/memory_core.js";
import { open } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { CodeBuildService } from "../../../code/build/build_service.js";
import { PostgresCodeRepositoryProvider } from "../../../code/providers/postgres_code.js";
import {
  approveMemoryProposal,
  createMemoryProposal,
  deleteLongTurnMemoryDataset,
  getLongTurnMemoryIngestJob,
  getMemoryProposal,
  getMemorySkill,
  getMemorySnapshot,
  getLongTurnMemoryIngestJobMetrics,
  hasLongTurnMemorySourceUri,
  authorizeLongTurnMemoryChunks,
  ingestLongTurnMemory,
  listLongTurnMemoryIngestJobs,
  listMemorySkillsPage,
  listMemoryProposalsPage,
  listMemoryProposals,
  listLongTurnMemory,
  readLongTurnMemoryDataset,
  listMemorySkills,
  rejectMemoryProposal,
  replayLongTurnMemoryIngestJob,
  runQueuedLongTurnMemoryIngestJobs,
  startLongTurnMemoryIngestJob,
  searchLongTurnMemory,
  searchMemory
} from "../../../memory/memory.js";
import {
  createFoundryCodeBuild,
  createFoundryCodeProposal,
  getFoundryCodeBuild,
  getFoundryCodeChanges,
  getFoundryCodeLineage,
  getFoundryCodeRepo,
  getFoundryCodeTree,
  getFoundryCodeWorkspace,
  listFoundryCodeBranches,
  listFoundryCodeBuilds,
  listFoundryCodeChecks,
  listFoundryCodeFiles,
  listFoundryCodeRepos,
  readFoundryCodeFile,
  saveFoundryCodeFile
} from "../../../code/core/foundry_code.js";
import type {
  PlatformCodeService,
  PlatformLogicService,
  PlatformObjectService,
  PlatformLongTurnSourceMediaResponse,
  PlatformMemoryService,
  PlatformVectorStoreService,
  PlatformWorkshopService
} from "../platform_runtime_services.js";
import { createPlatformProjectService } from "../../../platform/projects/platform_projects.js";
import type { PlatformProjectService } from "../../../platform/projects/platform_project_contract.js";
import type { PlatformStorageOptions } from "../../persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../../platform/tenancy/platform_tenant_scope.js";
import {
  getPublishedWorkshopApp,
  getWorkshopDraft,
  deleteWorkshopDraft,
  listPublishedWorkshopApps,
  listWorkshopDrafts,
  publishWorkshopDraft,
  rollbackPublishedWorkshopApp,
  saveWorkshopDraft,
  updatePublishedWorkshopAppSharePolicy
} from "../../../workshop/workshop.js";
import { searchWorkshopDocuments } from "../../../workshop/workshop_document_search.js";
import type { PlatformPersistenceService } from "../../persistence/platform_persistence_service.js";
import type { PlatformModelResourceRegistryService } from "../../../platform/model-resources/platform_model_resource_registry.js";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type {CodeBuildAuthorityOptions, ResolveCodeBuildDependencies} from "../../../code/build/code_build_dependency_contract.js";
import type { DataConnectionService } from "../../../data_connection/service_contract.js";

export function createCodeService(
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  projects?: PlatformProjectService,
  tenant: PlatformTenantScope = {},
  ontology?: () => OntologyRegistryResponse,
  dataConnection?: Pick<DataConnectionService, "registry" | "runOperation">,
  modelResources?: Pick<PlatformModelResourceRegistryService, "registry">,
  objects?: Pick<PlatformObjectService, "aggregate">,
  logic?: Pick<PlatformLogicService, "registry" | "runFunction">,
  resolveDependencies?: ResolveCodeBuildDependencies
): PlatformCodeService {
  const repositories = new PostgresCodeRepositoryProvider(appRoot, storage, persistence, projects, tenant);
  const builds = new CodeBuildService(
    appRoot,
    storage,
    persistence,
    tenant,
    ontology,
    dataConnection ? () => dataConnection.registry(tenant) : undefined,
    dataConnection,
    modelResources,
    objects?.aggregate ? { aggregate: objects.aggregate.bind(objects) } : undefined,
    logic,
    {repositories, resolveDependencies,projects}
  );
  return {
    forTenant: (scope) => createCodeService(
      appRoot,
      storage,
      persistence,
      projects,
      scope,
      ontology,
      dataConnection,
      modelResources,
      objects,
      logic,
      resolveDependencies
    ),
    repositories,
    builds,
    foundry: {
      workspace: () => getFoundryCodeWorkspace(appRoot, storage, persistence, tenant),
      listRepositories: (projectContext) => listFoundryCodeRepos(appRoot, projectContext, storage, persistence, tenant),
      getRepository: (repoId, projectContext) => getFoundryCodeRepo(appRoot, repoId, projectContext, storage, persistence, tenant),
      listBranches: (repoId, projectContext) => listFoundryCodeBranches(appRoot, repoId, projectContext, storage, persistence, tenant),
      listChecks: (repoId) => listFoundryCodeChecks(appRoot, repoId, storage, persistence, tenant),
      runChecks: (repoId, request, authority?: CodeBuildAuthorityOptions) => builds.runChecks(repoId, request.actor ?? "", request, authority),
      getChanges: (repoId, projectContext) => getFoundryCodeChanges(appRoot, repoId, projectContext, storage, persistence, tenant),
      getTree: (repoId, path = "", recursive = true) => getFoundryCodeTree(appRoot, repoId, path, recursive, storage, persistence, tenant),
      readFile: (repoId, path) => readFoundryCodeFile(appRoot, repoId, path, storage, persistence, tenant),
      listFiles: (repoId) => listFoundryCodeFiles(appRoot, repoId, storage, persistence, tenant),
      saveFile: (repoId, request) => saveFoundryCodeFile(appRoot, repoId, request, storage, persistence, tenant),
      listBuilds: (options) => listFoundryCodeBuilds(appRoot, options, storage, persistence, tenant),
      createBuild: (repoId, request, authority?: CodeBuildAuthorityOptions) => builds.createBuild(repoId, request.actor ?? "", authority),
      getBuild: (buildId) => getFoundryCodeBuild(appRoot, buildId, storage, persistence, tenant),
      getLineage: (repoId) => getFoundryCodeLineage(appRoot, repoId, storage, persistence, tenant),
      preview: (repoId, actor, request) => builds.preview(repoId, actor, request),
      createProposal: (repoId, request) => createFoundryCodeProposal(appRoot, repoId, request, storage, persistence, tenant)
    }
  };
}

export function createProjectService(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
) {
  return createPlatformProjectService(appRoot, storage, persistence);
}

export function createMemoryService(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  vectorStore?: PlatformVectorStoreService,
  modelResources?: PlatformModelResourceRegistryService,
  runtimeAuthority?: MemoryRuntimeAuthorityOptions
): PlatformMemoryService {
  const namespace = memoryPersistenceNamespace(storage);
  const readable = (scope: import("#shared/memory").PlatformLongTurnMemoryAccessScope, options: MemoryRetrievalOptions = {}): MemoryRetrievalOptions => runtimeAuthority
    ? {...options, ...createMemoryReadSourceContext(appRoot, namespace, runtimeAuthority, scope, options)} : options;
  const jobOptions = (scope: import("#shared/memory").PlatformLongTurnMemoryAccessScope, options: MemoryInvocationOptions = {}): MemoryInvocationOptions => runtimeAuthority
    ? {...options, runtimeAuthority, authorizeJob: createMemoryJobAuthorizer(appRoot, namespace, runtimeAuthority, scope, options)} : options;
  return {
    prepareLongTurnAgentSessionFile: runtimeAuthority ? (selection, scope, options) => prepareMemoryAgentSessionFileDocument(appRoot, namespace, runtimeAuthority, scope, selection, options) : undefined,
    prepareLongTurnNotepadDocument: runtimeAuthority ? (selection, scope, options) => prepareMemoryNotepadDocument(appRoot, namespace, runtimeAuthority, scope, selection, options) : undefined,
    prepareLongTurnProjectFile: runtimeAuthority ? (selection, scope, options) => prepareMemoryProjectFileDocument(appRoot, namespace, runtimeAuthority, scope, selection, options) : undefined,
    snapshot: (tenant) => getMemorySnapshot(appRoot, storage, persistence, tenant),
    search: (query, tenant) => searchMemory(appRoot, query, storage, persistence, tenant),
    ingestLongTurn: (request, options) => ingestLongTurnMemory(appRoot, request, storage, persistence, vectorStore, modelResources, {...options, runtimeAuthority}),
    startLongTurnIngestJob: (request, options) => startLongTurnMemoryIngestJob(appRoot, request, storage, persistence, {...options, runtimeAuthority}, modelResources),
    listLongTurnIngestJobs: (scope, limit, options) => listLongTurnMemoryIngestJobs(storage, persistence, scope, limit, jobOptions(scope, options)),
    getLongTurnIngestJobMetrics: (scope, options) => getLongTurnMemoryIngestJobMetrics(storage, persistence, scope, jobOptions(scope, options)),
    getLongTurnIngestJob: (jobId, scope, options) => getLongTurnMemoryIngestJob(jobId, storage, persistence, scope, jobOptions(scope, options)),
    replayLongTurnIngestJob: (jobId, request, scope, options) => replayLongTurnMemoryIngestJob(jobId, request, storage, persistence, scope, jobOptions(scope, options)),
    runLongTurnIngestJobs: async (scope, limit, options) => {if (runtimeAuthority) await resolveMemoryConsumer(runtimeAuthority, scope, options?.modelAccess, true); return runQueuedLongTurnMemoryIngestJobs(appRoot, storage, persistence, vectorStore, modelResources, scope, limit, jobOptions(scope, options));},
    authorizeLongTurnChunks: (scope, receipts, options) => authorizeLongTurnMemoryChunks(appRoot, receipts, storage, persistence, scope, readable(scope, options)),
    listLongTurn: (scope, options) => listLongTurnMemory(appRoot, storage, persistence, scope, readable(scope, options)),
    readLongTurnDataset: (datasetId, scope, options) =>
      readLongTurnMemoryDataset(appRoot, datasetId, storage, persistence, scope, {...options, ...readable(scope, options)}),
    deleteLongTurnDataset: async (datasetId, scope, options) => {
      const hooks = runtimeAuthority ? createMemoryDeleteSourceContext(appRoot, namespace, runtimeAuthority, scope, options ?? {}, datasetId) : {};
      if (runtimeAuthority && scope.resourceType !== "runtime-agent-session") await resolveMemoryConsumer(runtimeAuthority, scope, options?.modelAccess, true);
      return deleteLongTurnMemoryDataset(appRoot, datasetId, storage, persistence, vectorStore, scope, {...options, ...hooks});
    },
    searchLongTurn: (query, datasetId, limit, scope, options) => searchLongTurnMemory(appRoot, query, datasetId, limit, storage, persistence, vectorStore, modelResources, scope, readable(scope, options)),
    readLongTurnSourceMedia: (sourceUri, scope) =>
      runtimeAuthority ? Promise.resolve({ok: false as const, status: 403 as const}) : readLongTurnSourceMedia(appRoot, sourceUri, storage, persistence, scope),
    listSkills: (tenant) => listMemorySkills(appRoot, storage, persistence, tenant),
    listSkillsPage: (options) => listMemorySkillsPage(appRoot, options, storage, persistence),
    getSkill: (name, tenant) => getMemorySkill(appRoot, name, storage, persistence, tenant),
    listProposals: (limit, tenant) => listMemoryProposals(appRoot, limit, storage, persistence, tenant),
    listProposalsPage: (options) => listMemoryProposalsPage(appRoot, options, storage, persistence),
    createProposal: (request, tenant) => createMemoryProposal(appRoot, request, storage, persistence, tenant),
    getProposal: (proposalId, tenant) => getMemoryProposal(appRoot, proposalId, storage, persistence, tenant),
    approveProposal: (proposalId, request, tenant) => approveMemoryProposal(appRoot, proposalId, request, storage, persistence, tenant),
    rejectProposal: (proposalId, request, tenant) => rejectMemoryProposal(appRoot, proposalId, request, storage, persistence, tenant)
  };
}

async function readLongTurnSourceMedia(
  appRoot: string,
  sourceUri: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  scope: Parameters<typeof hasLongTurnMemorySourceUri>[4]
): Promise<PlatformLongTurnSourceMediaResponse> {
  const target = safeLongTurnMediaPath(appRoot, sourceUri);
  const contentType = target ? longTurnMediaContentType(target) : undefined;
  if (!target || !contentType) {
    return { ok: false, status: 403 };
  }
  try {
    if (!await hasLongTurnMemorySourceUri(appRoot, sourceUri, storage, persistence, scope)) {
      return { ok: false, status: 404 };
    }
    const body = await readBoundedLongTurnSourceMedia(target);
    return {
      ok: true,
      contentType,
      body
    };
  } catch {
    return { ok: false, status: 404 };
  }
}

const PLATFORM_LONG_TURN_SOURCE_MEDIA_MAX_BYTES = 32 * 1024 * 1024;

async function readBoundedLongTurnSourceMedia(target: string): Promise<Buffer> {
  const handle = await open(target, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size <= 0 || info.size > PLATFORM_LONG_TURN_SOURCE_MEDIA_MAX_BYTES) {
      throw new Error("Long-turn source media file size is invalid");
    }
    const body = Buffer.allocUnsafe(info.size);
    let offset = 0;
    while (offset < body.length) {
      const { bytesRead } = await handle.read(body, offset, body.length - offset, offset);
      if (!bytesRead) throw new Error("Long-turn source media file ended before its declared size");
      offset += bytesRead;
    }
    return body;
  } finally {
    await handle.close();
  }
}

function longTurnMediaContentType(path: string): string | undefined {
  const ext = extname(path).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  return undefined;
}

function safeLongTurnMediaPath(appRoot: string, sourceUri: string): string | null {
  const normalized = sourceUri.trim().replace(/\\/g, "/");
  if (!normalized || normalized.startsWith("/") || /^[a-z]:/i.test(normalized) || normalized.split("/").includes("..")) {
    return null;
  }
  const target = resolve(appRoot, normalized);
  const allowedRoots = [
    resolve(appRoot, "movie"),
    resolve(appRoot, ".platform", "long-turn-memory")
  ];
  return allowedRoots.some((root) => target === root || target.startsWith(`${root}${sep}`)) ? target : null;
}

export function createWorkshopService(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  projects?: PlatformProjectService,
  vectorStore?: PlatformVectorStoreService,
  modelResources?: PlatformModelResourceRegistryService,
  resolveModelPrincipal?: import("../../../aip_control/aip_control.js").AipModelAccessContext["resolvePrincipal"]
): PlatformWorkshopService {
  return {
    listDrafts: (filters) => listWorkshopDrafts(appRoot, storage, persistence, filters),
    getDraft: (draftId, filters) => getWorkshopDraft(appRoot, draftId, storage, persistence, filters),
    saveDraft: (draftId, request) => saveWorkshopDraft(appRoot, draftId, request, storage, persistence, projects),
    deleteDraft: (draftId, request) => deleteWorkshopDraft(
      draftId,
      request,
      storage,
      persistence,
      projects,
    ),
    listPublishedApps: (filters) => listPublishedWorkshopApps(appRoot, storage, persistence, filters),
    getPublishedApp: (draftId, filters) => getPublishedWorkshopApp(appRoot, draftId, storage, persistence, filters),
    publishDraft: (draftId, request, filters, internal) => publishWorkshopDraft(
      appRoot,
      draftId,
      request,
      storage,
      persistence,
      projects,
      filters,
      internal
    ),
    updateSharePolicy: (draftId, request, filters) =>
      updatePublishedWorkshopAppSharePolicy(appRoot, draftId, request, storage, persistence, projects, filters),
    rollbackPublishedApp: (draftId, request, filters) =>
      rollbackPublishedWorkshopApp(appRoot, draftId, request, storage, persistence, projects, filters),
    searchDocuments: (request, filters) =>
      searchWorkshopDocuments(appRoot, request, storage, persistence, { vectorStore, modelResources, resolveModelPrincipal }, filters)
  };
}
