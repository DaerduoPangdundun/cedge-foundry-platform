import {preparedLogicDraftResourceOperations, type LogicDraftResourcePreparation} from "./drafts/platform_logic_draft_resource_preparation.js";
import {assertLogicDraftWriteConditions, type LogicDraftWriteConditions} from "./drafts/platform_logic_draft_cas.js";
import { advanceAipLogicDraftVersion } from "./drafts/platform_logic_aip_publication.js";
import {executeNativeLogicGraph} from "./execution/platform_logic_native_graph_execution.js";
import {createNativeLogicPureOwner} from "./access/platform_logic_native_pure_authority.js";
import type { StaticLogicServiceOptions } from "./support/platform_logic_service_options.js";
import {logicModelAccessContext} from "./access/platform_logic_model_access.js";
import {publicNativeLogicRun} from "./execution/platform_logic_native_output_proof.js";
import {authorizeNativeLogicOutput} from "./access/platform_logic_native_output_authorization.js";
import {authorizeLogicNativeArtifact} from "./access/platform_logic_native_artifact_authority.js";
import { platformOperationAuthorityDigest } from "../operations/platform_operation_project_authority.js";
import { assertDynamicLogicPublication } from "./drafts/platform_logic_dynamic_publication.js";
import type {
  LogicDraftDeleteResponse,
  LogicDraftRecord,
  LogicDraftResponse,
  LogicDraftUpsertRequest,
  LogicEvalRunComparisonResponse,
  LogicFunctionDefinition,
  LogicFunctionDeploymentRecord,
  LogicFunctionDeploymentSaveRequest,
  LogicFunctionPreviewResponse,
  LogicFunctionRunRecord,
  LogicFunctionRunRequest,
  LogicFunctionReleaseMetadata,
  LogicFunctionRollbackRequest,
  LogicRegistryResponse,
} from "#shared/logic";
import type {
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { getPersistedLogicDraft, listAllPersistedLogicDrafts, listPersistedLogicDrafts, persistLogicDraft } from "./drafts/platform_logic_drafts.js";
import { compareAndPersistLogicEvalRuns } from "./evaluation/platform_logic_eval_comparisons.js";
import { getPersistedLogicEvalRun, listPersistedLogicEvalRuns } from "./evaluation/platform_logic_eval_runs.js";
import {createLogicCodeDependencyReader} from "./resources/platform_logic_code_dependencies.js";
import {
  getPersistedLogicRun,
  getPersistedLogicRunHistoryActiveView,
  getPersistedLogicRunHistoryKernelRead,
  listPersistedLogicRuns
} from "./execution/platform_logic_runs.js";
import { createDefaultLogicLlmClient } from "./models/platform_logic_llm_model.js";
import { createDefaultLogicEmbeddingClient } from "./models/platform_logic_embedding_model.js";
import {
  createDefaultLogicSpeechClient
} from "./models/platform_logic_speech_model.js";
import {
  archiveLogicDraftRecord,
  logicFunctionVisibleInScope,
  logicRecordVisibleInScope,
  scopedLogicRecord
} from "./access/platform_logic_project_binding_model.js";
import { logicHistoryRecordVisibleToActor } from "./access/platform_logic_execution_scope.js";
import type { PlatformLogicService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectAccessOptions } from "../projects/platform_project_contract.js";
import type { PlatformProjectContextFilters } from "../projects/access/project_context_filtering.js";
import {
  assertRequestObject,
  LogicServiceError
} from "./models/platform_logic_errors.js";
import {
  executeLogicRun,
  validateLogicMode,
  type LogicExecutionRuntime
} from "./execution/platform_logic_execution.js";
import {
  assertFunctionRuntimeDescriptor,
  assertImmutableFunctionArtifact,
  assertRequestedFunctionVersion,
  assertRuntimeConfigurationSupported,
  compareFunctionVersions,
  functionVersionSatisfiesRange,
  functionUsesIsolatedExecutor,
  parseFunctionVersion,
  withFunctionExecutionTimeout
} from "./functions/platform_logic_function_management.js";
import {
  assertFunctionBuildReference,
  executeIsolatedLogicFunction,
  withFunctionBuildQueryMetadata,
  type LogicIsolatedArtifactExecutor
} from "./execution/platform_logic_isolated_execution.js";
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
} from "./functions/platform_logic_function_model.js";
import {
  effectiveLogicFunctionVersion,
  getPersistedLogicFunctionVersion,
  immutableFunctionVersionWriteOperation,
  logicDraftWithPublishedRuntimeConfiguration,
  listPersistedLogicFunctionVersions,
  persistLogicFunctionVersionRuntimeConfiguration,
  resolvePersistedLogicFunctionVersion
} from "./functions/platform_logic_function_versions.js";
import {
  functionBranchName,
  functionDraftVisibleOnBranch,
  functionVersionTarget
} from "./functions/platform_logic_function_branching.js";
import {
  publishLogicDraftIntoCache,
  createPublishedLogicDraftCacheStore,
  type PublishedLogicDraftCache
} from "./functions/platform_logic_function_cache.js";
import {
  functionBranchMergeDraftRequest,
  functionBranchRebaseDraftRequest,
  type PlatformLogicFunctionBranchOperations
} from "./functions/platform_logic_function_branch_operations.js";
import { getPersistedLogicFunctionMonitoring } from "./monitoring/platform_logic_monitoring.js";
import {
  listDueLogicFunctionMonitors,
  listLogicFunctionMonitors,
  reconcileLogicFunctionMonitors,
  upsertLogicFunctionAlertSubscription,
  upsertLogicFunctionMonitor
} from "./monitoring/platform_logic_monitor_rules.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../tenancy/platform_tenant_scope.js";
import {
  getLogicFunctionDeployment,
  requireRunningLogicFunctionDeployment,
  saveLogicFunctionDeployment,
  stopLogicFunctionDeployment,
  type LogicFunctionDeploymentRuntime
} from "./functions/platform_logic_function_deployments.js";
import { platformLogicFunctionInterfaces } from "./functions/platform_logic_function_interfaces.js";
import {
  logicExecutionRequest,
  logicRunWithCaller,
  logicRunWithInputBindingAudit
} from "./execution/platform_logic_run_input_audit.js";
import { logicProjectAccessOptions, logicProjectResourceWriteOperations } from "./resources/platform_logic_project_resources.js";
import { createLogicRegistryManagementMethods } from "./support/platform_logic_registry_management.js";
import { requireLogicFunctionExecutionAccessForRun } from "./functions/platform_logic_function_execution_access.js";
import { persistCompletedLogicRun } from "./execution/platform_logic_run_persistence.js";
import { logicRequestWithResolvedOntologyInputs } from "./models/platform_logic_ontology_inputs.js";
import {
  prepareLogicOntologyBinding,
  logicDraftWithOntologyValidation
} from "./access/platform_logic_ontology_binding.js";
import { logicRunWithOntologyInputAudit } from "./support/platform_logic_ontology_input_audit.js";
import { runLogicEvalSuite } from "./evaluation/platform_logic_eval_service.js";
import { findPersistedPublishedLogicDraft } from "./drafts/platform_logic_published_drafts.js";

export { LogicServiceError, LogicUserFacingError } from "./models/platform_logic_errors.js";

export type { StaticLogicServiceOptions } from "./support/platform_logic_service_options.js";

export function createStaticLogicService(
  options: StaticLogicServiceOptions
): PlatformLogicService & PlatformLogicFunctionBranchOperations {
  const baseFunctionsById = new Map(options.functions.map((definition) => {
    const normalized = withFunctionManagementMetadata(definition, "system");
    return [normalized.id, normalized] as const;
  }));
  const baseEvalSuitesById = new Map(options.evalSuites.map((suite) => [suite.id, suite]));
  const publishedDraftCache = createPublishedLogicDraftCacheStore(
    baseFunctionsById, baseEvalSuitesById, options.maxPublishedDraftTenantCaches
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
    executeIsolatedFunction: executeNestedIsolatedFunction,
    depth: 0
  };

  const persistCompletedRun = (run: LogicFunctionRunRecord, tenant: PlatformTenantScope) =>
    persistCompletedLogicRun({ run, tenant, appRoot: options.appRoot, storage,
      persistence: options.persistence, telemetryExporter: options.telemetryExporter });

  async function executeNestedIsolatedFunction(
    definition: LogicFunctionDefinition,
    request: LogicFunctionRunRequest,
    mode: Parameters<NonNullable<LogicExecutionRuntime["executeIsolatedFunction"]>>[2],
    runtime: LogicExecutionRuntime
  ): Promise<LogicFunctionRunRecord> {
    const tenant = platformTenantScope(runtime.tenant ?? request);
    const scopedRequest = { ...request, ...tenant };
    await requireLogicFunctionExecutionAccessForRun(definition, scopedRequest, {
      principal: runtime.principal,
      objectAccess: runtime.objectAccess,
      projectCredential: runtime.projectCredential
    }, options.projects);
    validateLogicMode(definition, mode);
    await prepareLogicOntologyBinding(definition, options.ontology, tenant);
    const executionRequest = await logicRequestWithResolvedOntologyInputs(definition, scopedRequest, options.objects, {
      tenant,
      principal: runtime.principal,
      objectAccess: runtime.objectAccess,
      projectCredential: runtime.projectCredential
    });
    const executor = options.isolatedArtifactExecutor?.(tenant);
    if (!executor) throw new LogicServiceError(`isolated Function runtime not attached: ${definition.id}`, 503);
    const run = await executeIsolatedLogicFunction(definition, executionRequest, mode, executor, {
      preview: Boolean(request.dryRun),
      principal: runtime.principal,
      modelAccess: runtime.modelAccess ?? logicModelAccessContext(scopedRequest,runtime.modelPrincipal,options.resolveModelPrincipal),
      projectCredential: runtime.projectCredential,
      signal: runtime.signal,
      ...await deployedExecutionOptions(definition, tenant)
    });
    const audited = logicRunWithOntologyInputAudit(run, definition);
    if (!request.dryRun && !runtime.evalOntologyOverlay) await persistCompletedRun(audited, tenant);
    return audited;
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
    additionalOperations: readonly PlatformPersistenceWriteOperation[] = [],
    expectedDraft?: LogicDraftRecord | null,
    preparation?: LogicDraftResourcePreparation
  ): Promise<void> {
    const projectOperations = preparation ? preparedLogicDraftResourceOperations(preparation, draft, actor, tenantScope, expectedDraft) : options.projects && draft.projectId && draft.resourceId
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
      [...projectOperations, ...additionalOperations],
      expectedDraft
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
      && !effectiveVersion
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
    return persisted ? withFunctionManagementMetadata(effectiveLogicFunctionVersion(persisted).definition) : definition;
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
    request: LogicDraftUpsertRequest & LogicDraftWriteConditions & PlatformProjectAccessOptions & PlatformTenantScope,
    release?: LogicFunctionReleaseMetadata,
    preparation?: LogicDraftResourcePreparation
  ): Promise<LogicDraftResponse> {
    assertRequestObject(request, "logic draft upsert");
    const tenant = platformTenantScope(request);
    const actor = requiredLogicActor(request.actor, "logic draft upsert");
    const existing = request.draftId
      ? await getPersistedLogicDraft(options.appRoot, request.draftId, storage, options.persistence, tenant)
      : null;
    assertLogicDraftWriteConditions(request, existing);
    const expectedDraft = existing ? structuredClone(existing) : null;
    let normalizedRequest = await advanceAipLogicDraftVersion(request, existing, options.persistence, storage, tenant);
    let publicationBuild: Awaited<ReturnType<LogicIsolatedArtifactExecutor["getBuild"]>> | undefined;
    if (request.status === "publish_ready" && functionUsesIsolatedExecutor(request.definition)) {
      assertFunctionRuntimeDescriptor(request.definition);
      assertImmutableFunctionArtifact(request.definition);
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
    await options.ontology?.readRegistry?.({ ...tenant, projectId: normalizedRequest.projectId ?? normalizedRequest.definition.projectBinding?.projectId, scope: "project" });
    let draft = logicDraftWithOntologyValidation(
      buildLogicDraftRecord(normalizedRequest, existing, actor),
      options.ontology, tenant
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
        draft, actor, request, false, versionOperation ? [versionOperation] : [], expectedDraft, preparation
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

  const nativePureOwner=createNativeLogicPureOwner(options,{
    resolveDefinition:async(id,requestedVersion,access)=>{
      const current=(await mergedFunctionsById(access)).get(id);
      if(!current)throw new LogicServiceError("Native immutable Function is unavailable",404);
      const record=await getPersistedLogicFunctionVersion(options.persistence,storage,id,requestedVersion??current.version,access,functionBranchName(access));
      if(!record)throw new LogicServiceError("Native immutable Function version is unavailable",404);
      return structuredClone(withFunctionManagementMetadata(effectiveLogicFunctionVersion(record).definition));
    },
    persist:persistCompletedRun,
    read:(id,access)=>getPersistedLogicRun(options.appRoot,id,storage,options.persistence,access),
    executor:tenant=>options.isolatedArtifactExecutor?.(tenant),runtime:executionRuntime
  });
  return {
    prepareNativePurePublication:nativePureOwner.prepare,
    resolveCodeDependencyFunctionVersion:createLogicCodeDependencyReader(options),
    computeNativePureFunction:nativePureOwner.run,
    authorizeNativePureRunOutput:nativePureOwner.authorize,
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
    upsertPreparedProjectDraft: (request, preparation) => upsertLogicDraft(request, undefined, preparation),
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
      await persistDraftWithProjectResource(archived, verifiedActor, tenant, true, [], structuredClone(existing));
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
    authorizeFunctionSource: (definition,access)=>authorizeLogicNativeArtifact(options,definition,access),
    authorizeRunOutput: (runId,definition,access) => authorizeNativeLogicOutput(options,runId,definition,access,
      id=>getPersistedLogicRun(options.appRoot,id,storage,options.persistence,access)),
    listRuns: async (limit, filters) => (await listPersistedLogicRuns(options.appRoot, limit, storage, options.persistence, filters)).map(publicNativeLogicRun),
    runHistoryActiveView: async (filters) =>
      getPersistedLogicRunHistoryActiveView(storage, options.persistence, filters),
    runHistoryKernelRead: async (filters) =>
      getPersistedLogicRunHistoryKernelRead(storage, options.persistence, filters),
    getRun: async (runId, filters) => {
      const run = scopedLogicRecord(
        await getPersistedLogicRun(options.appRoot, runId, storage, options.persistence, filters),
        filters
      );
      return run && logicHistoryRecordVisibleToActor(run, filters) ? publicNativeLogicRun(run) : null;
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
      await prepareLogicOntologyBinding(definition, options.ontology, platformTenantScope(request));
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
            capabilityMode:runOptions.capabilityMode,
            principal: runOptions.principal,
            modelAccess: runOptions.modelAccess ?? logicModelAccessContext(request,runOptions.modelPrincipal ?? (runOptions.principal?.id===request.actor?runOptions.principal:undefined),options.resolveModelPrincipal),
            projectCredential: runOptions.projectCredential,
            signal: runOptions.signal,
            ...await deployedExecutionOptions(definition, request)
          }
        );
        return {
          ok: true,
          preview: true,
          generatedAt: nowIso(),
          run: publicNativeLogicRun(logicRunWithOntologyInputAudit(run, definition))
        } satisfies LogicFunctionPreviewResponse;
      }
      const dynamicDefinition = request.functionId ? await dynamicFunction(request.functionId, request) : null;
      if (dynamicDefinition) {
        assertDynamicLogicPublication(definition, dynamicDefinition);
        if (!options.runDynamicFunction) {
          throw new LogicServiceError(`logic function runtime not attached: ${definition.id}`, 503);
        }
        const run = await withFunctionExecutionTimeout(
          definition,
          true,
          runOptions.signal,
          (signal) => options.runDynamicFunction!(
            { ...resolvedRequest, dryRun: true },
            definition,
            { preview: true, signal, modelAccess: runOptions.modelAccess ?? logicModelAccessContext(request, runOptions.modelPrincipal ?? (runOptions.principal?.id === request.actor ? runOptions.principal : undefined), options.resolveModelPrincipal) }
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
          modelAccess: runOptions.modelAccess,
          modelPrincipal: runOptions.modelPrincipal ?? (runOptions.principal?.id === request.actor ? runOptions.principal : undefined),
          functionsById: availableFunctionsById,
          executeIsolatedFunction: executeNestedIsolatedFunction,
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
      const definition = structuredClone(await resolveRequestedFunctionVersion(
        currentDefinition,
        request.version,
        request.versionRange,
        request
      ));
      if (runOptions.expectedDefinitionSha256 && platformOperationAuthorityDigest(definition) !== runOptions.expectedDefinitionSha256) throw new LogicServiceError("Published Function definition changed before execution", 409);
      if (runOptions.expectedProjectBinding !== undefined) {
        const expected = runOptions.expectedProjectBinding, binding = definition.projectBinding;
        if (expected === null ? Boolean(binding) : !binding || binding.projectId !== expected?.projectId || binding.resourceId !== expected?.resourceId || (binding.resourceType ?? "runtime-logic") !== (expected?.resourceType ?? "runtime-logic")) throw new LogicServiceError("Function repository binding changed before workflow execution", 409);
      }
      availableFunctionsById.set(definition.id, definition);
      await requireLogicFunctionExecutionAccessForRun(definition, request, runOptions, options.projects);
      const mode = request.mode ?? definition.execution.defaultMode;
      validateLogicMode(definition, mode);
      assertRequestedFunctionVersion(definition, request.version);
      await prepareLogicOntologyBinding(definition, options.ontology, platformTenantScope(request));
      if (request.versionRange && !functionVersionSatisfiesRange(definition.version, request.versionRange)) {
        throw new LogicServiceError(
          `Function ${definition.familyId ?? definition.id} has no version satisfying ${request.versionRange}`,
          409
        );
      }
      const dynamicDefinition = await dynamicFunction(request.functionId, request);
      const executionRequest = !functionUsesIsolatedExecutor(definition)&&!dynamicDefinition ? logicExecutionRequest(request) : await logicRequestWithResolvedOntologyInputs(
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
            capabilityMode:runOptions.capabilityMode,
            principal: runOptions.principal,
            modelAccess: runOptions.modelAccess ?? logicModelAccessContext(request,runOptions.modelPrincipal ?? (runOptions.principal?.id===request.actor?runOptions.principal:undefined),options.resolveModelPrincipal),
            projectCredential: runOptions.projectCredential,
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
        return { ok: true, run: publicNativeLogicRun(auditedRun) };
      }
      if (dynamicDefinition) {
        assertDynamicLogicPublication(definition, dynamicDefinition);
        if (!options.runDynamicFunction) {
          throw new LogicServiceError(`logic function runtime not attached: ${definition.id}`, 503);
        }
        const run = await withFunctionExecutionTimeout(
          definition,
          false,
          runOptions.signal,
          (signal) => options.runDynamicFunction!(
            executionRequest,
            definition,
            { preview: false, signal, modelAccess: runOptions.modelAccess ?? logicModelAccessContext(request, runOptions.modelPrincipal ?? (runOptions.principal?.id === request.actor ? runOptions.principal : undefined), options.resolveModelPrincipal) }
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
      return executeNativeLogicGraph(options,definition,request,mode,runOptions,executionRuntime,availableFunctionsById,persistCompletedRun);
    },
    runEvalSuite: async (request, runOptions = {}) => runLogicEvalSuite({
      request,
      runOptions: {
        ...runOptions,
        modelAccess: runOptions.modelAccess ?? logicModelAccessContext(
          request,
          runOptions.modelPrincipal ?? (runOptions.principal?.id === request.actor ? runOptions.principal : undefined),
          options.resolveModelPrincipal
        )
      },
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
