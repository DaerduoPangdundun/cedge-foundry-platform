import type {
  LogicDraftDeleteResponse,
  LogicDraftRecord,
  LogicDraftResponse,
  LogicDraftUpsertRequest,
  LogicEvalRunComparisonResponse,
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition,
  LogicFunctionDeploymentRecord,
  LogicFunctionDeploymentSaveRequest,
  LogicFunctionPreviewResponse,
  LogicFunctionRunRecord,
  LogicFunctionRunRequest,
  LogicFunctionRuntimeConfiguration,
  LogicFunctionReleaseMetadata,
  LogicFunctionRollbackRequest,
  LogicPublicationSurface,
  LogicRegistryResponse,
} from "#shared/logic";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformObjectService, PlatformOntologyService, PlatformVectorStoreService } from "../../core/runtime/platform_runtime_services.js";
import { getPersistedLogicDraft, listAllPersistedLogicDrafts, listPersistedLogicDrafts, persistLogicDraft } from "./platform_logic_drafts.js";
import { compareAndPersistLogicEvalRuns } from "./platform_logic_eval_comparisons.js";
import { getPersistedLogicEvalRun, listPersistedLogicEvalRuns } from "./platform_logic_eval_runs.js";
import {
  getPersistedLogicRun,
  getPersistedLogicRunHistoryActiveView,
  getPersistedLogicRunHistoryKernelRead,
  listPersistedLogicRuns
} from "./platform_logic_runs.js";
import { createDefaultLogicLlmClient, type LogicLlmClient } from "./platform_logic_llm_model.js";
import { createDefaultLogicEmbeddingClient, type LogicEmbeddingClient } from "./platform_logic_embedding_model.js";
import {
  createDefaultLogicSpeechClient,
  type LogicSpeechClient
} from "./platform_logic_speech_model.js";
import {
  archiveLogicDraftRecord,
  logicFunctionVisibleInScope,
  logicRecordVisibleInScope,
  scopedLogicRecord
} from "./platform_logic_project_binding_model.js";
import { logicHistoryRecordVisibleToActor } from "./platform_logic_execution_scope.js";
import type { PlatformLogicService, PlatformToolService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../projects/platform_project_contract.js";
import type { PlatformProjectContextFilters } from "../projects/project_context_filtering.js";
import {
  assertRequestObject,
  LogicServiceError
} from "./platform_logic_errors.js";
import {
  executeLogicRun,
  validateLogicMode,
  type LogicActionProposalPersistenceRuntime,
  type LogicExecutionRuntime
} from "./platform_logic_execution.js";
import {
  assertRequestedFunctionVersion,
  assertRuntimeConfigurationSupported,
  compareFunctionVersions,
  functionVersionSatisfiesRange,
  functionUsesIsolatedExecutor,
  parseFunctionVersion,
  withFunctionExecutionTimeout
} from "./platform_logic_function_management.js";
import {
  assertFunctionBuildReference,
  executeIsolatedLogicFunction,
  withFunctionBuildQueryMetadata,
  type LogicIsolatedArtifactExecutor
} from "./platform_logic_isolated_execution.js";
import {
  assertLogicPublicationSurfaces,
  assertOntologyQueryDefinition,
  assertUniqueOntologyQueryApiName,
  buildLogicDraftRecord,
  groupDueMonitorsByFunction,
  logicDraftPublishesFunction,
  normalizedRuntimeConfiguration,
  previewDefinition,
  publishedFunctionDefinitionFromDraft,
  publishedFunctionIdForDraft,
  uniqueStrings,
  withFunctionManagementMetadata,
  withPublicationSurfaces,
  withRuntimeConfiguration
} from "./platform_logic_function_model.js";
import {
  effectiveLogicFunctionVersion,
  getPersistedLogicFunctionVersion,
  immutableFunctionVersionWriteOperation,
  logicDraftWithPublishedRuntimeConfiguration,
  listPersistedLogicFunctionVersions,
  persistLogicFunctionVersionRuntimeConfiguration,
  resolvePersistedLogicFunctionVersion
} from "./platform_logic_function_versions.js";
import {
  functionBranchName,
  functionDraftVisibleOnBranch,
  functionVersionTarget
} from "./platform_logic_function_branching.js";
import {
  publishLogicDraftIntoCache,
  type PublishedLogicDraftCache
} from "./platform_logic_function_cache.js";
import {
  functionBranchMergeDraftRequest,
  functionBranchRebaseDraftRequest,
  type PlatformLogicFunctionBranchOperations
} from "./platform_logic_function_branch_operations.js";
import { getPersistedLogicFunctionMonitoring } from "./platform_logic_monitoring.js";
import {
  listDueLogicFunctionMonitors,
  listLogicFunctionMonitors,
  reconcileLogicFunctionMonitors,
  upsertLogicFunctionAlertSubscription,
  upsertLogicFunctionMonitor
} from "./platform_logic_monitor_rules.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../tenancy/platform_tenant_scope.js";
import type { PlatformModelResourceRegistryService } from "../model-resources/platform_model_resource_registry.js";
import type { LogicFunctionMonitorScopeResolver } from "./platform_logic_monitor_scopes.js";
import {
  getLogicFunctionDeployment,
  requireRunningLogicFunctionDeployment,
  saveLogicFunctionDeployment,
  stopLogicFunctionDeployment,
  type LogicFunctionDeploymentRuntime
} from "./platform_logic_function_deployments.js";
import type { LogicFunctionTelemetryExporter } from "./platform_logic_otlp_exporter.js";
import { platformLogicFunctionInterfaces } from "./platform_logic_function_interfaces.js";
import {
  logicExecutionRequest,
  logicRunWithCaller,
  logicRunWithInputBindingAudit
} from "./platform_logic_run_input_audit.js";
import { logicProjectAccessOptions, logicProjectResourceWriteOperations } from "./platform_logic_project_resources.js";
import { createLogicRegistryManagementMethods } from "./platform_logic_registry_management.js";
import { requireLogicFunctionExecutionAccessForRun } from "./platform_logic_function_execution_access.js";
import { persistCompletedLogicRun } from "./platform_logic_run_persistence.js";
import { logicRequestWithResolvedOntologyInputs } from "./platform_logic_ontology_inputs.js";
import {
  assertLogicOntologyBindingCurrent,
  logicDraftWithOntologyValidation
} from "./platform_logic_ontology_binding.js";
import { logicRunWithOntologyInputAudit } from "./platform_logic_ontology_input_audit.js";
import { runLogicEvalSuite, type LogicDynamicFunctionRunner } from "./platform_logic_eval_service.js";
import { findPersistedPublishedLogicDraft } from "./platform_logic_published_drafts.js";

export { LogicServiceError, LogicUserFacingError } from "./platform_logic_errors.js";

export interface StaticLogicServiceOptions {
  version: string;
  functions: LogicFunctionDefinition[];
  evalSuites: LogicEvalSuiteDefinition[];
  gaps: string[];
  nextActions: string[];
  appRoot: string;
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  tools?: PlatformToolService;
  objects?: PlatformObjectService;
  ontology?: Pick<PlatformOntologyService, "registry">;
  vectorStore?: PlatformVectorStoreService;
  projects?: PlatformProjectService;
  llm?: LogicLlmClient;
  embeddings?: LogicEmbeddingClient;
  speech?: LogicSpeechClient;
  modelResources?: PlatformModelResourceRegistryService;
  maxPublishedDraftTenantCaches?: number;
  dynamicFunctions?: (
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ) => Promise<LogicFunctionDefinition[]>;
  updateDynamicFunctionPublicationSurfaces?: (
    functionId: string,
    surfaces: LogicPublicationSurface[],
    options?: { actor?: string; filters?: PlatformProjectContextFilters & PlatformTenantScope }
  ) => Promise<LogicFunctionDefinition>;
  updateDynamicFunctionRuntimeConfiguration?: (
    functionId: string,
    configuration: LogicFunctionRuntimeConfiguration,
    options?: { actor?: string; filters?: PlatformProjectContextFilters & PlatformTenantScope }
  ) => Promise<LogicFunctionDefinition>;
  runDynamicFunction?: LogicDynamicFunctionRunner;
  isolatedArtifactExecutor?: (
    tenant: PlatformTenantScope
  ) => LogicIsolatedArtifactExecutor | undefined;
  deploymentRuntime?: LogicFunctionDeploymentRuntime;
  resolveMonitorScope?: LogicFunctionMonitorScopeResolver;
  telemetryExporter?: LogicFunctionTelemetryExporter;
  actionProposals?: LogicActionProposalPersistenceRuntime;
}

export function createStaticLogicService(
  options: StaticLogicServiceOptions
): PlatformLogicService & PlatformLogicFunctionBranchOperations {
  const baseFunctionsById = new Map(options.functions.map((definition) => {
    const normalized = withFunctionManagementMetadata(definition, "system");
    return [normalized.id, normalized] as const;
  }));
  const baseEvalSuitesById = new Map(options.evalSuites.map((suite) => [suite.id, suite]));
  const publishedDraftCaches = new Map<string, PublishedLogicDraftCache>();
  const maxPublishedDraftTenantCaches = Math.max(
    1,
    Math.min(Math.floor(options.maxPublishedDraftTenantCaches ?? 256), 4096)
  );
  const storage = options.storage ?? {};
  const executionRuntime: LogicExecutionRuntime = {
    functionsById: baseFunctionsById,
    tools: options.tools,
    objects: options.objects,
    llm: options.llm ?? createDefaultLogicLlmClient(options),
    embeddings: options.embeddings ?? createDefaultLogicEmbeddingClient(options),
    speech: options.speech ?? createDefaultLogicSpeechClient(options),
    vectorStore: options.vectorStore,
    actionProposals: options.actionProposals,
    depth: 0
  };

  const persistCompletedRun = (run: LogicFunctionRunRecord, tenant: PlatformTenantScope) =>
    persistCompletedLogicRun({ run, tenant, appRoot: options.appRoot, storage,
      persistence: options.persistence, telemetryExporter: options.telemetryExporter });

  function publishedDraftCache(scope: PlatformTenantScope = {}): PublishedLogicDraftCache {
    const tenant = platformTenantScope(scope);
    const branchName = functionBranchName(scope);
    const key = `${tenant.organizationId}\0${tenant.spaceId}\0${branchName ?? "main"}`;
    let cache = publishedDraftCaches.get(key);
    if (cache) {
      publishedDraftCaches.delete(key);
      publishedDraftCaches.set(key, cache);
      return cache;
    }
    while (publishedDraftCaches.size >= maxPublishedDraftTenantCaches) {
      const oldestKey = publishedDraftCaches.keys().next().value as string | undefined;
      if (!oldestKey) break;
      publishedDraftCaches.delete(oldestKey);
    }
    cache = {
      functionsById: new Map(baseFunctionsById),
      evalSuitesById: new Map(baseEvalSuitesById),
      ...(branchName ? { branchName } : {}),
      loaded: false
    };
    publishedDraftCaches.set(key, cache);
    return cache;
  }

  function publishDraftInMemory(draft: LogicDraftRecord, scope: PlatformTenantScope = {}): void {
    const cache = publishedDraftCache(scope);
    publishLogicDraftIntoCache(draft, cache, cache.branchName);
  }

  async function persistDraftWithProjectResource(
    draft: LogicDraftRecord,
    actor: string,
    tenantScope: PlatformTenantScope = {},
    archiveResource = false,
    additionalOperations: readonly PlatformPersistenceWriteOperation[] = []
  ): Promise<void> {
    const projectOperations = options.projects && draft.projectId && draft.resourceId
      ? await logicProjectResourceWriteOperations(
          options.projects,
          draft,
          logicProjectAccessOptions(actor, tenantScope),
          archiveResource
        )
      : [];
    await persistLogicDraft(
      options.appRoot,
      draft,
      storage,
      options.persistence,
      platformTenantScope(tenantScope),
      [...projectOperations, ...additionalOperations]
    );
  }

  async function resolveRequestedFunctionVersion(
    definition: LogicFunctionDefinition,
    requestedVersion: string | undefined,
    requestedRange: string | undefined,
    tenantScope: PlatformTenantScope
  ): Promise<LogicFunctionDefinition> {
    if (requestedVersion && requestedRange) {
      throw new LogicServiceError("Function execution cannot request both a pinned version and a version range", 400);
    }
    const branchName = functionBranchName(tenantScope);
    const versionTarget = functionVersionTarget(tenantScope);
    let effectiveVersion = requestedVersion;
    let effectiveRange = requestedRange;
    if (requestedRange && definition.runtime?.deployment === "deployed") {
      const repositoryId = definition.source?.repositoryId;
      if (!repositoryId) {
        throw new LogicServiceError("deployed Function version range requires a Code Repository", 409);
      }
      const deployment = await getLogicFunctionDeployment(
        options.persistence,
        storage,
        repositoryId,
        tenantScope
      );
      const deployedVersion = deployment?.functionVersions[definition.id];
      if (
        !deployment
        || deployment.desiredState !== "running"
        || deployment.observedState !== "running"
        || !deployedVersion
      ) {
        throw new LogicServiceError("deployed Function repository is not running", 503);
      }
      if (!functionVersionSatisfiesRange(deployedVersion, requestedRange)) {
        throw new LogicServiceError(
          `deployed Function version ${deployedVersion} does not satisfy range ${requestedRange}`,
          409
        );
      }
      effectiveVersion = deployedVersion;
      effectiveRange = undefined;
    }
    if (
      !branchName
      && !versionTarget
      && !effectiveRange
      && (!effectiveVersion || effectiveVersion === definition.version)
    ) {
      return definition;
    }
    const persisted = await resolvePersistedLogicFunctionVersion(
      options.persistence,
      storage,
      definition.id,
      {
        branchName,
        requestedVersion: effectiveVersion,
        requestedRange: effectiveRange,
        versionTarget,
        tenantScope
      }
    );
    return persisted ? effectiveLogicFunctionVersion(persisted).definition : definition;
  }

  async function ensurePublishedDraftCache(scope: PlatformTenantScope = {}): Promise<PublishedLogicDraftCache> {
    const cache = publishedDraftCache(scope);
    if (cache.loaded) return cache;
    const { functionsById, evalSuitesById } = cache;
    for (const key of [...functionsById.keys()]) {
      if (!baseFunctionsById.has(key)) functionsById.delete(key);
    }
    for (const key of [...evalSuitesById.keys()]) {
      if (!baseEvalSuitesById.has(key)) evalSuitesById.delete(key);
    }
    const drafts = await listAllPersistedLogicDrafts(options.appRoot, storage, options.persistence, {
      ...platformTenantScope(scope),
      ...(functionBranchName(scope) ? { branchName: functionBranchName(scope) } : {})
    });
    const orderedDrafts = [
      ...drafts.filter((draft) => !draft.branch),
      ...drafts.filter((draft) => draft.branch?.branchName === cache.branchName)
    ];
    for (const draft of orderedDrafts) {
      publishLogicDraftIntoCache(draft, cache, cache.branchName);
      const hasImmutablePublication = !draft.archivedAt
        && Boolean(draft.publishedFunctionId || (draft.branch && draft.definition.familyId));
      if (!logicDraftPublishesFunction(draft) && !hasImmutablePublication) continue;
      const publishedFunctionId = publishedFunctionIdForDraft(draft);
      if (!draft.archivedAt && !cache.functionsById.has(publishedFunctionId)) {
        const latestPublishedVersion = await resolvePersistedLogicFunctionVersion(
          options.persistence,
          storage,
          publishedFunctionId,
          {
            branchName: cache.branchName,
            tenantScope: scope
          }
        );
        if (latestPublishedVersion) {
          cache.functionsById.set(
            publishedFunctionId,
            effectiveLogicFunctionVersion(latestPublishedVersion).definition
          );
        }
      }
      const published = cache.functionsById.get(publishedFunctionId);
      if (published) {
        const version = await getPersistedLogicFunctionVersion(
          options.persistence,
          storage,
          published.id,
          published.version,
          scope,
          cache.branchName
        );
        if (version) {
          cache.functionsById.set(published.id, effectiveLogicFunctionVersion(version).definition);
        }
      }
    }
    cache.loaded = true;
    return cache;
  }

  async function dynamicFunctionsById(
    filters: PlatformProjectContextFilters & PlatformTenantScope = {}
  ): Promise<Map<string, LogicFunctionDefinition>> {
    const dynamicFunctions = await options.dynamicFunctions?.(filters) ?? [];
    return new Map(dynamicFunctions.map((definition) => {
      const normalized = withFunctionManagementMetadata(definition);
      return [normalized.id, normalized] as const;
    }));
  }

  async function mergedFunctionsById(scope: PlatformTenantScope = {}): Promise<Map<string, LogicFunctionDefinition>> {
    const cache = await ensurePublishedDraftCache(scope);
    const merged = new Map(cache.functionsById);
    for (const [functionId, definition] of await dynamicFunctionsById(scope)) {
      merged.set(functionId, definition);
    }
    if (functionBranchName(scope) || functionVersionTarget(scope)) {
      for (const [functionId, definition] of merged) {
        merged.set(functionId, await resolveRequestedFunctionVersion(definition, undefined, undefined, scope));
      }
    }
    return merged;
  }

  async function dynamicFunction(
    functionId: string,
    filters: PlatformProjectContextFilters & PlatformTenantScope = {}
  ): Promise<LogicFunctionDefinition | null> {
    return (await dynamicFunctionsById(filters)).get(functionId) ?? null;
  }

  async function upsertLogicDraft(
    request: LogicDraftUpsertRequest & PlatformProjectAccessOptions & PlatformTenantScope,
    release?: LogicFunctionReleaseMetadata
  ): Promise<LogicDraftResponse> {
    assertRequestObject(request, "logic draft upsert");
    const tenant = platformTenantScope(request);
    const actor = requiredLogicActor(request.actor, "logic draft upsert");
    const existing = request.draftId
      ? await getPersistedLogicDraft(options.appRoot, request.draftId, storage, options.persistence, tenant)
      : null;
    let normalizedRequest = request;
    let publicationBuild: Awaited<ReturnType<LogicIsolatedArtifactExecutor["getBuild"]>> | undefined;
    if (request.status === "publish_ready" && functionUsesIsolatedExecutor(request.definition)) {
      const executor = options.isolatedArtifactExecutor?.(tenant);
      if (!executor) {
        throw new LogicServiceError(`isolated Function publication runtime not attached: ${request.definition.id}`, 503);
      }
      publicationBuild = await executor.getBuild(request.definition.source!.artifact!.buildId);
      normalizedRequest = {
        ...request,
        definition: withFunctionBuildQueryMetadata(request.definition, publicationBuild)
      };
    }
    let draft = logicDraftWithOntologyValidation(
      buildLogicDraftRecord(normalizedRequest, existing, actor),
      options.ontology
    );
    if (draft.status === "publish_ready") {
      const publishedDefinition = publishedFunctionDefinitionFromDraft(draft);
      assertUniqueOntologyQueryApiName(
        publishedDefinition,
        (await mergedFunctionsById(tenant)).values(),
        publishedDefinition.id
      );
    }
    if (draft.status === "publish_ready" && functionUsesIsolatedExecutor(draft.definition)) {
      const executor = options.isolatedArtifactExecutor?.(tenant);
      if (!executor) {
        throw new LogicServiceError(`isolated Function publication runtime not attached: ${draft.definition.id}`, 503);
      }
      const buildId = draft.definition.source!.artifact!.buildId;
      assertFunctionBuildReference(
        draft.definition,
        publicationBuild ?? await executor.getBuild(buildId)
      );
    }
    const persist = async () => {
      const versionOperation = draft.status === "publish_ready"
        && !draft.validationProblems.some((problem) => problem.severity === "error")
        ? await immutableFunctionVersionWriteOperation(
            options.persistence,
            storage,
            publishedFunctionDefinitionFromDraft(draft),
            draft.publishedAt ?? draft.updatedAt,
            draft.publishedBy ?? actor,
            tenant,
            draft.branch,
            release
          )
        : undefined;
      draft = logicDraftWithPublishedRuntimeConfiguration(draft, versionOperation);
      await persistDraftWithProjectResource(
        draft, actor, request, false, versionOperation ? [versionOperation] : []
      );
    };
    const publicationLockKey = [
      "logic-function-publication",
      tenant.organizationId,
      tenant.spaceId,
      draft.draftId
    ].join(":");
    if (draft.status === "publish_ready" && options.persistence?.withAdvisoryLock) {
      await options.persistence.withAdvisoryLock(publicationLockKey, persist);
    } else {
      await persist();
    }
    publishDraftInMemory(draft, {
      ...tenant,
      ...(draft.branch?.branchName ? { branchName: draft.branch.branchName } : {})
    });
    return { ok: true, generatedAt: nowIso(), draft };
  }

  async function deployedExecutionOptions(
    definition: LogicFunctionDefinition,
    tenantScope: PlatformTenantScope
  ) {
    if (definition.runtime?.deployment !== "deployed") return {};
    const runtime = options.deploymentRuntime;
    if (!runtime) {
      throw new LogicServiceError(
        `deployed Function runtime not attached: ${definition.id}`,
        503
      );
    }
    const deployment = await requireRunningLogicFunctionDeployment({
      persistence: options.persistence,
      storage,
      definition,
      tenantScope
    });
    const executor = options.isolatedArtifactExecutor?.(platformTenantScope(tenantScope));
    if (!executor) {
      throw new LogicServiceError(
        `deployed Function artifact runtime not attached: ${definition.id}`,
        503
      );
    }
    const build = await executor.getBuild(deployment.buildId);
    assertFunctionBuildReference(definition, build);
    return {
      executeDeployed: (request: Parameters<LogicFunctionDeploymentRuntime["execute"]>[2]) =>
        runtime.execute(deployment, definition, request, {
          tenantScope: platformTenantScope(tenantScope),
          artifact: build.artifact!
        })
    };
  }

  return {
    ...createLogicRegistryManagementMethods({
      options,
      storage,
      baseFunctionsById,
      ensurePublishedDraftCache,
      mergedFunctionsById,
      dynamicFunction,
      persistedPublishedDraftForFunction: (functionId, filters) => findPersistedPublishedLogicDraft(
        options.appRoot,
        storage,
        options.persistence,
        functionId,
        filters
      ),
      persistDraftWithProjectResource,
      publishDraftInMemory
    }),
    listDrafts: async (limit, filters = {}) =>
      listPersistedLogicDrafts(options.appRoot, limit, storage, options.persistence, filters),
    getDraft: async (draftId, filters) => {
      const draft = scopedLogicRecord(
        await getPersistedLogicDraft(options.appRoot, draftId, storage, options.persistence, filters),
        filters
      );
      return draft && functionDraftVisibleOnBranch(draft, functionBranchName(filters)) ? draft : null;
    },
    upsertDraft: upsertLogicDraft,
    rebaseFunctionBranch: async (functionId, request, actor, filters = {}) =>
      upsertLogicDraft({
        ...await functionBranchRebaseDraftRequest(
          options.persistence,
          storage,
          functionId,
          request,
          filters
        ),
        actor,
        ...filters
      }),
    mergeFunctionBranch: async (functionId, request, actor, filters = {}) =>
      upsertLogicDraft({
        ...await functionBranchMergeDraftRequest(
          options.appRoot,
          options.persistence,
          storage,
          functionId,
          request,
          filters
        ),
        actor,
        ...filters
      }),
    rollbackFunctionVersion: async (
      functionId: string,
      request: LogicFunctionRollbackRequest,
      actor: string,
      filters = {}
    ) => {
      const sourceVersion = request.sourceVersion?.trim();
      const targetVersion = request.targetVersion?.trim();
      const reason = request.reason?.trim();
      const parsedTarget = parseFunctionVersion(targetVersion);
      if (!sourceVersion || !parsedTarget || parsedTarget.prerelease || !reason) {
        throw new LogicServiceError(
          "Function rollback requires sourceVersion, a stable targetVersion, and reason",
          400
        );
      }
      const versions = (await listPersistedLogicFunctionVersions(
        options.persistence,
        storage,
        functionId,
        filters
      )).filter((record) => !record.branch);
      const source = versions.find((record) => record.version === sourceVersion);
      if (!source) {
        throw new LogicServiceError(
          `logic function rollback source not found: ${functionId}@${sourceVersion}`,
          404
        );
      }
      const current = versions
        .filter((record) => !parseFunctionVersion(record.version)?.prerelease)
        .sort((left, right) => compareFunctionVersions(right.version, left.version))[0];
      if (!current || compareFunctionVersions(targetVersion, current.version) <= 0) {
        throw new LogicServiceError(
          `rollback target version must be newer than current ${current?.version ?? "release"}`,
          409
        );
      }
      const effectiveSource = effectiveLogicFunctionVersion(source).definition;
      const artifact = effectiveSource.source?.artifact;
      const publishedDraft = await findPersistedPublishedLogicDraft(
        options.appRoot,
        storage,
        options.persistence,
        functionId,
        filters
      );
      if (!publishedDraft || publishedDraft.branch) {
        throw new LogicServiceError(
          "Function rollback requires a draft-published Function family",
          409
        );
      }
      return upsertLogicDraft({
        draftId: publishedDraft.draftId,
        status: "publish_ready",
        title: effectiveSource.title,
        definition: {
          ...effectiveSource,
          version: targetVersion,
          status: "stable",
          updatedAt: nowIso()
        },
        validationProblems: [],
        actor,
        ...filters
      }, {
        kind: "rollback",
        sourceVersion,
        reason,
        ...(artifact ? {
          buildId: artifact.buildId,
          artifactSha256: artifact.artifactSha256
        } : {})
      });
    },
    deleteDraft: async (draftId, actor, filters) => {
      const tenant = platformTenantScope(filters);
      const verifiedActor = requiredLogicActor(actor, "logic draft deletion");
      const existing = await getPersistedLogicDraft(options.appRoot, draftId, storage, options.persistence, tenant);
      if (
        !existing
        || !logicRecordVisibleInScope(existing, filters)
        || !functionDraftVisibleOnBranch(existing, functionBranchName(filters))
      ) {
        throw new LogicServiceError(`logic draft not found: ${draftId}`, 404);
      }
      const archived = archiveLogicDraftRecord(existing, verifiedActor);
      await persistDraftWithProjectResource(archived, verifiedActor, tenant, true);
      publishDraftInMemory(archived, {
        ...tenant,
        ...(archived.branch?.branchName ? { branchName: archived.branch.branchName } : {})
      });
      return {
        ok: true,
        generatedAt: nowIso(),
        draft: archived
      } satisfies LogicDraftDeleteResponse;
    },
    listRuns: async (limit, filters) => listPersistedLogicRuns(options.appRoot, limit, storage, options.persistence, filters),
    runHistoryActiveView: async (filters) =>
      getPersistedLogicRunHistoryActiveView(storage, options.persistence, filters),
    runHistoryKernelRead: async (filters) =>
      getPersistedLogicRunHistoryKernelRead(storage, options.persistence, filters),
    getRun: async (runId, filters) => {
      const run = scopedLogicRecord(
        await getPersistedLogicRun(options.appRoot, runId, storage, options.persistence, filters),
        filters
      );
      return run && logicHistoryRecordVisibleToActor(run, filters) ? run : null;
    },
    listEvalRuns: async (limit, filters) => listPersistedLogicEvalRuns(options.appRoot, limit, storage, options.persistence, filters),
    getEvalRun: async (evalRunId, filters) => {
      const evalRun = scopedLogicRecord(
        await getPersistedLogicEvalRun(options.appRoot, evalRunId, storage, options.persistence, filters),
        filters
      );
      return evalRun && logicHistoryRecordVisibleToActor(evalRun, filters) ? evalRun : null;
    },
    compareEvalRuns: async (request, filters) => {
      const baseline = await getPersistedLogicEvalRun(options.appRoot, request.baselineEvalRunId, storage, options.persistence, filters);
      const candidate = await getPersistedLogicEvalRun(options.appRoot, request.candidateEvalRunId, storage, options.persistence, filters);
      if (!baseline || !logicRecordVisibleInScope(baseline, filters) || !logicHistoryRecordVisibleToActor(baseline, filters)) {
        throw new LogicServiceError(`logic baseline eval run not found: ${request.baselineEvalRunId}`, 404);
      }
      if (!candidate || !logicRecordVisibleInScope(candidate, filters) || !logicHistoryRecordVisibleToActor(candidate, filters)) {
        throw new LogicServiceError(`logic candidate eval run not found: ${request.candidateEvalRunId}`, 404);
      }
      const comparison = await compareAndPersistLogicEvalRuns(
        options.appRoot,
        baseline,
        candidate,
        storage,
        options.persistence,
        filters
      );
      return {
        ok: true,
        generatedAt: nowIso(),
        comparison,
        baseline,
        candidate
      } satisfies LogicEvalRunComparisonResponse;
    },
    previewFunction: async (request, runOptions = {}) => {
      const availableFunctionsById = await mergedFunctionsById(request);
      const currentDefinition = previewDefinition(request, availableFunctionsById);
      const definition = request.function
        ? currentDefinition
        : await resolveRequestedFunctionVersion(currentDefinition, request.version, undefined, request);
      availableFunctionsById.set(definition.id, definition);
      await requireLogicFunctionExecutionAccessForRun(
        definition, { ...request, functionId: definition.id }, runOptions, options.projects
      );
      const mode = request.mode ?? definition.execution.defaultMode;
      validateLogicMode(definition, mode);
      assertRequestedFunctionVersion(definition, request.version);
      assertLogicOntologyBindingCurrent(definition, options.ontology);
      const resolvedRequest = await logicRequestWithResolvedOntologyInputs(
        definition,
        { ...request, functionId: definition.id, mode },
        options.objects,
        {
          tenant: platformTenantScope(request),
          principal: runOptions.principal,
          objectAccess: runOptions.objectAccess,
          projectCredential: runOptions.projectCredential
        }
      );
      if (functionUsesIsolatedExecutor(definition)) {
        const executor = options.isolatedArtifactExecutor?.(platformTenantScope(request));
        if (!executor) {
          throw new LogicServiceError(`isolated Function runtime not attached: ${definition.id}`, 503);
        }
        const run = await executeIsolatedLogicFunction(
          definition,
          { ...resolvedRequest, dryRun: true },
          mode,
          executor,
          {
            preview: true,
            signal: runOptions.signal,
            ...await deployedExecutionOptions(definition, request)
          }
        );
        return {
          ok: true,
          preview: true,
          generatedAt: nowIso(),
          run: logicRunWithOntologyInputAudit(run, definition)
        } satisfies LogicFunctionPreviewResponse;
      }
      const dynamicDefinition = request.functionId ? await dynamicFunction(request.functionId, request) : null;
      if (dynamicDefinition) {
        if (!options.runDynamicFunction) {
          throw new LogicServiceError(`logic function runtime not attached: ${definition.id}`, 503);
        }
        const run = await withFunctionExecutionTimeout(
          definition,
          true,
          runOptions.signal,
          (signal) => options.runDynamicFunction!(
            { ...resolvedRequest, dryRun: true },
            dynamicDefinition,
            { preview: true, signal }
          )
        );
        return {
          ok: true,
          preview: true,
          generatedAt: nowIso(),
          run: logicRunWithOntologyInputAudit(run, definition)
        } satisfies LogicFunctionPreviewResponse;
      }
      const run = await withFunctionExecutionTimeout(
        definition,
        true,
        runOptions.signal,
        (signal) => executeLogicRun(definition, {
          functionId: definition.id,
          version: request.version,
          input: resolvedRequest.input,
          mode,
          actor: request.actor,
          credentialActor: request.credentialActor,
          dryRun: true
        }, mode, {
          ...executionRuntime,
          functionsById: availableFunctionsById,
          signal,
          tenant: platformTenantScope(request),
          principal: runOptions.principal,
          objectAccess: runOptions.objectAccess,
          projectCredential: runOptions.projectCredential
        })
      );
      return {
        ok: true,
        preview: true,
        generatedAt: nowIso(),
        run: logicRunWithOntologyInputAudit(run, definition)
      } satisfies LogicFunctionPreviewResponse;
    },
    runFunction: async (request, runOptions = {}) => {
      assertRequestObject(request, "logic run");
      if (typeof request.functionId !== "string" || !request.functionId.trim()) {
        throw new LogicServiceError("logic run requires functionId", 400);
      }
      const availableFunctionsById = await mergedFunctionsById(request);
      const currentDefinition = availableFunctionsById.get(request.functionId);
      if (!currentDefinition) {
        throw new LogicServiceError(`logic function not installed: ${request.functionId}`, 404);
      }
      const definition = await resolveRequestedFunctionVersion(
        currentDefinition,
        request.version,
        request.versionRange,
        request
      );
      availableFunctionsById.set(definition.id, definition);
      await requireLogicFunctionExecutionAccessForRun(definition, request, runOptions, options.projects);
      const mode = request.mode ?? definition.execution.defaultMode;
      validateLogicMode(definition, mode);
      assertRequestedFunctionVersion(definition, request.version);
      assertLogicOntologyBindingCurrent(definition, options.ontology);
      if (request.versionRange && !functionVersionSatisfiesRange(definition.version, request.versionRange)) {
        throw new LogicServiceError(
          `Function ${definition.familyId ?? definition.id} has no version satisfying ${request.versionRange}`,
          409
        );
      }
      const executionRequest = await logicRequestWithResolvedOntologyInputs(
        definition,
        logicExecutionRequest(request),
        options.objects,
        {
          tenant: platformTenantScope(request),
          principal: runOptions.principal,
          objectAccess: runOptions.objectAccess,
          projectCredential: runOptions.projectCredential
        }
      );
      if (functionUsesIsolatedExecutor(definition)) {
        const tenant = platformTenantScope(request);
        const executor = options.isolatedArtifactExecutor?.(tenant);
        if (!executor) {
          throw new LogicServiceError(`isolated Function runtime not attached: ${definition.id}`, 503);
        }
        const run = await executeIsolatedLogicFunction(
          definition,
          executionRequest,
          mode,
          executor,
          {
            preview: false,
            signal: runOptions.signal,
            ...(runOptions.onStreamChunk ? { onStreamChunk: runOptions.onStreamChunk } : {}),
            ...(runOptions.platformClient ? { platformClient: runOptions.platformClient } : {}),
            ...(runOptions.brokerClient ? { brokerClient: runOptions.brokerClient } : {}),
            ...await deployedExecutionOptions(definition, executionRequest)
          }
        );
        const auditedRun = logicRunWithCaller(
          logicRunWithInputBindingAudit(
            logicRunWithOntologyInputAudit(run, definition),
            request.inputBindings
          ),
          runOptions.caller
        );
        await persistCompletedRun(auditedRun, tenant);
        return { ok: true, run: auditedRun };
      }
      const dynamicDefinition = await dynamicFunction(request.functionId, request);
      if (dynamicDefinition) {
        if (!options.runDynamicFunction) {
          throw new LogicServiceError(`logic function runtime not attached: ${definition.id}`, 503);
        }
        const run = await withFunctionExecutionTimeout(
          definition,
          false,
          runOptions.signal,
          (signal) => options.runDynamicFunction!(
            executionRequest,
            dynamicDefinition,
            { preview: false, signal }
          )
        );
        const auditedRun = logicRunWithCaller(
          logicRunWithInputBindingAudit(
            logicRunWithOntologyInputAudit(run, definition),
            request.inputBindings
          ),
          runOptions.caller
        );
        await persistCompletedRun(auditedRun, platformTenantScope(request));
        return { ok: true, run: auditedRun };
      }
      const run = await withFunctionExecutionTimeout(
        definition,
        false,
        runOptions.signal,
        (signal) => executeLogicRun(definition, executionRequest, mode, {
          ...executionRuntime,
          functionsById: availableFunctionsById,
          signal,
          tenant: platformTenantScope(request),
          principal: runOptions.principal,
          objectAccess: runOptions.objectAccess,
          projectCredential: runOptions.projectCredential
        })
      );
      const auditedRun = logicRunWithCaller(
        logicRunWithInputBindingAudit(
          logicRunWithOntologyInputAudit(run, definition),
          request.inputBindings
        ),
        runOptions.caller
      );
      await persistCompletedRun(auditedRun, platformTenantScope(request));
      return { ok: true, run: auditedRun };
    },
    runEvalSuite: async (request, runOptions = {}) => runLogicEvalSuite({
      request,
      runOptions,
      publishedCache: await ensurePublishedDraftCache(request),
      dynamicFunctions: await dynamicFunctionsById(request),
      executionRuntime,
      appRoot: options.appRoot,
      storage,
      persistence: options.persistence,
      projects: options.projects,
      objects: options.objects,
      ontology: options.ontology,
      runDynamicFunction: options.runDynamicFunction
    })
  };

}

function nowIso(): string { return new Date().toISOString(); }

function requiredLogicActor(value: string | undefined, label: string): string {
  const actor = typeof value === "string" ? value.trim() : "";
  if (!actor) throw new LogicServiceError(`${label} verified actor is required`, 401);
  return actor;
}
