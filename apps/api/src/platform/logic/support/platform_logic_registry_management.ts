import type {
  LogicDraftRecord,
  LogicFunctionDefinition,
  LogicFunctionDeploymentRecord,
  LogicFunctionDeploymentSaveRequest,
  LogicFunctionRuntimeConfiguration,
  LogicPublicationSurface
} from "#shared/logic";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformLogicService } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectContextFilters } from "../../projects/access/project_context_filtering.js";
import type { PlatformProjectAccessOptions } from "../../projects/platform_project_contract.js";
import { platformTenantScope, type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { StaticLogicServiceOptions } from "../platform_logic.js";
import { dynamicEvalSuitesFromFunctions } from "../evaluation/platform_logic_dynamic_eval_suites.js";
import {
  createPersistedLogicEvalSuite,
  getPersistedLogicEvalSuite,
  listPersistedLogicEvalSuites,
  updatePersistedLogicEvalSuite,
  type PlatformLogicEvalSuiteManagement
} from "../evaluation/platform_logic_eval_suites.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import {
  getLogicFunctionDeployment,
  saveLogicFunctionDeployment,
  stopLogicFunctionDeployment
} from "../functions/platform_logic_function_deployments.js";
import { functionBranchName } from "../functions/platform_logic_function_branching.js";
import type { PublishedLogicDraftCache } from "../functions/platform_logic_function_cache.js";
import {
  assertLogicPublicationSurfaces,
  assertOntologyQueryDefinition,
  assertUniqueOntologyQueryApiName,
  groupDueMonitorsByFunction,
  normalizedRuntimeConfiguration,
  withFunctionManagementMetadata,
  withPublicationSurfaces,
  withRuntimeConfiguration
} from "../functions/platform_logic_function_model.js";
import {
  assertRuntimeConfigurationSupported,
  compareFunctionVersions
} from "../functions/platform_logic_function_management.js";
import {
  effectiveLogicFunctionVersion,
  getPersistedLogicFunctionVersion,
  listPersistedLogicFunctionVersions,
  persistLogicFunctionVersionRuntimeConfiguration
} from "../functions/platform_logic_function_versions.js";
import { platformLogicFunctionInterfaces } from "../functions/platform_logic_function_interfaces.js";
import { getPersistedLogicFunctionMonitoring } from "../monitoring/platform_logic_monitoring.js";
import {
  listDueLogicFunctionMonitors,
  listLogicFunctionMonitors,
  reconcileLogicFunctionMonitors,
  upsertLogicFunctionAlertSubscription,
  upsertLogicFunctionMonitor
} from "../monitoring/platform_logic_monitor_rules.js";
import { logicFunctionVisibleInScope } from "../access/platform_logic_project_binding_model.js";

type Scope = PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope;

export interface LogicRegistryManagementContext {
  options: StaticLogicServiceOptions;
  storage: PlatformStorageOptions;
  baseFunctionsById: Map<string, LogicFunctionDefinition>;
  ensurePublishedDraftCache: (scope?: Scope) => Promise<PublishedLogicDraftCache>;
  mergedFunctionsById: (scope?: Scope) => Promise<Map<string, LogicFunctionDefinition>>;
  dynamicFunction: (functionId: string, scope?: Scope) => Promise<LogicFunctionDefinition | null>;
  persistedPublishedDraftForFunction: (functionId: string, scope?: Scope) => Promise<LogicDraftRecord | null>;
  persistDraftWithProjectResource: (
    draft: LogicDraftRecord,
    actor: string,
    scope?: PlatformTenantScope,
    archiveResource?: boolean
  ) => Promise<void>;
  publishDraftInMemory: (draft: LogicDraftRecord, scope?: PlatformTenantScope) => void;
}

type RegistryManagementMethods = Pick<PlatformLogicService,
  | "registry"
  | "listFunctions"
  | "getFunction"
  | "listFunctionVersions"
  | "functionMonitoring"
  | "listFunctionMonitors"
  | "upsertFunctionMonitor"
  | "upsertFunctionAlertSubscription"
  | "reconcileFunctionMonitors"
  | "reconcileDueFunctionMonitors"
  | "updateFunctionPublicationSurfaces"
  | "updateFunctionRuntimeConfiguration"
  | "getFunctionDeployment"
  | "saveFunctionDeployment"
  | "stopFunctionDeployment"
> & PlatformLogicEvalSuiteManagement;

export function createLogicRegistryManagementMethods(
  context: LogicRegistryManagementContext
): RegistryManagementMethods {
  const {
    options,
    storage,
    baseFunctionsById,
    ensurePublishedDraftCache,
    mergedFunctionsById,
    dynamicFunction,
    persistedPublishedDraftForFunction,
    persistDraftWithProjectResource,
    publishDraftInMemory
  } = context;
  const listFunctions = async (filters: Scope = {}) =>
    [...(await mergedFunctionsById(filters)).values()]
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

  return {
    listFunctions,
    registry: async (filters = {}) => {
      const cache = await ensurePublishedDraftCache(filters);
      const mergedFunctions = await mergedFunctionsById(filters);
      const dynamicEvalSuites = dynamicEvalSuitesFromFunctions(mergedFunctions.values());
      const persistedEvalSuites = await listPersistedLogicEvalSuites(options.projects, filters);
      return {
        ok: true,
        generatedAt: nowIso(),
        version: options.version,
        functions: [...mergedFunctions.values()].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
        functionInterfaces: platformLogicFunctionInterfaces(),
        evalSuites: [...new Map([...dynamicEvalSuites, ...cache.evalSuitesById,
          ...persistedEvalSuites.map((suite) => [suite.id, suite] as const)]).values()].sort((left, right) =>
          (right.lastRunAt ?? "").localeCompare(left.lastRunAt ?? "") || right.id.localeCompare(left.id)
        ),
        gaps: options.gaps,
        nextActions: options.nextActions
      };
    },
    createEvalSuite: async (request, actor, filters) => {
      const definition = await requireVisibleFunction(mergedFunctionsById, request.functionId, filters);
      return createPersistedLogicEvalSuite({
        persistence: options.persistence,
        storage,
        projects: options.projects,
        request,
        definition,
        actor: requiredActor(actor, "Evaluation Suite creation"),
        scope: filters
      });
    },
    updateEvalSuite: async (suiteId, request, actor, filters) => {
      const verifiedActor = requiredActor(actor, "Evaluation Suite update");
      const scopedFilters = { ...filters, actor: verifiedActor };
      const suite = await getPersistedLogicEvalSuite(options.projects, suiteId, scopedFilters);
      if (!suite) throw new LogicServiceError("Evaluation Suite not found", 404);
      const definition = await requireVisibleFunction(mergedFunctionsById, suite.functionId, scopedFilters);
      const availableFunctionsById = await mergedFunctionsById(scopedFilters);
      return updatePersistedLogicEvalSuite({
        persistence: options.persistence,
        projects: options.projects,
        definition,
        availableFunctionsById,
        suiteId,
        request,
        actor: verifiedActor,
        scope: scopedFilters
      });
    },
    getFunction: async (functionId, filters = {}) => (await mergedFunctionsById(filters)).get(functionId) ?? null,
    listFunctionVersions: async (functionId, filters = {}) => {
      const branchName = functionBranchName(filters);
      const version = filters.version;
      const records = version && !branchName
        ? [await getPersistedLogicFunctionVersion(options.persistence, storage, functionId, version, filters)]
        : await listPersistedLogicFunctionVersions(options.persistence, storage, functionId, filters, branchName);
      return records
        .filter(record => record !== null)
        .filter(record => !version || record.version === version)
        .map(effectiveLogicFunctionVersion)
        .map(record => ({ ...record, definition: withFunctionManagementMetadata(record.definition) }))
        .sort((left, right) => compareFunctionVersions(right.version, left.version));
    },
    functionMonitoring: async (functionId, from, to, filters = {}) => {
      await requireVisibleFunction(mergedFunctionsById, functionId, filters);
      return getPersistedLogicFunctionMonitoring(options.persistence, storage, functionId, from, to, filters);
    },
    listFunctionMonitors: async (functionId, filters = {}) => {
      await requireVisibleFunction(mergedFunctionsById, functionId, filters);
      return listLogicFunctionMonitors(options.persistence, storage, functionId, filters);
    },
    upsertFunctionMonitor: async (request, actor, filters = {}) => {
      const definition = await requireVisibleFunction(mergedFunctionsById, request.functionId, filters);
      return upsertLogicFunctionMonitor(
        options.persistence,
        storage,
        request,
        definition,
        requiredActor(actor, "Function monitor update"),
        filters,
        options.resolveMonitorScope
      );
    },
    upsertFunctionAlertSubscription: async (request, userId, filters = {}) => {
      const definition = await requireVisibleFunction(mergedFunctionsById, request.functionId, filters);
      return upsertLogicFunctionAlertSubscription(
        options.persistence,
        storage,
        request,
        definition,
        requiredActor(userId, "Function alert subscription"),
        filters
      );
    },
    reconcileFunctionMonitors: async (functionId, filters = {}) => {
      const definition = await requireVisibleFunction(mergedFunctionsById, functionId, filters);
      return reconcileLogicFunctionMonitors(
        options.persistence, storage, definition, filters, new Date(), undefined, options.resolveMonitorScope
      );
    },
    reconcileDueFunctionMonitors: async (limit, filters = {}, now = new Date()) => {
      const tenant = platformTenantScope(filters);
      const reconcile = async () => {
        const due = await listDueLogicFunctionMonitors(
          options.persistence, storage, now.toISOString(), limit, tenant
        );
        if (!due.length) return { due: 0, evaluated: 0, alertStates: 0 };
        const functions = await mergedFunctionsById(filters);
        let evaluated = 0;
        let alertStates = 0;
        for (const [functionId, monitors] of groupDueMonitorsByFunction(due)) {
          const definition = functions.get(functionId);
          if (!definition || !logicFunctionVisibleInScope(definition, filters)) continue;
          const alerts = await reconcileLogicFunctionMonitors(
            options.persistence,
            storage,
            definition,
            tenant,
            now,
            new Set(monitors.map((monitor) => monitor.monitorId)),
            options.resolveMonitorScope
          );
          evaluated += monitors.length;
          alertStates += alerts.length;
        }
        return { due: due.length, evaluated, alertStates };
      };
      const lockKey = ["logic-function-monitor-scheduler", tenant.organizationId, tenant.spaceId].join(":");
      return options.persistence?.withAdvisoryLock
        ? options.persistence.withAdvisoryLock(lockKey, reconcile)
        : reconcile();
    },
    updateFunctionPublicationSurfaces: async (functionId, surfaces, updateOptions = {}) => {
      assertLogicPublicationSurfaces(surfaces);
      const actor = requiredActor(updateOptions.actor, "logic function publication update");
      const filters = updateOptions.filters ?? {};
      const dynamicDefinition = await dynamicFunction(functionId, filters);
      if (dynamicDefinition) {
        if (!options.updateDynamicFunctionPublicationSurfaces) {
          throw new LogicServiceError(`logic function publication update is not attached: ${functionId}`, 503);
        }
        return options.updateDynamicFunctionPublicationSurfaces(functionId, surfaces, { actor, filters });
      }
      const cache = await ensurePublishedDraftCache(filters);
      const current = cache.functionsById.get(functionId);
      if (!current || !logicFunctionVisibleInScope(current, filters)) {
        throw new LogicServiceError(`logic function not installed: ${functionId}`, 404);
      }
      const updated = withPublicationSurfaces(current, surfaces);
      assertOntologyQueryDefinition(updated);
      assertUniqueOntologyQueryApiName(updated, cache.functionsById.values(), current.id);
      if (!baseFunctionsById.has(functionId)) {
        const publishedDraft = await persistedPublishedDraftForFunction(functionId, filters);
        if (publishedDraft) {
          const updatedAt = nowIso();
          const updatedDraft: LogicDraftRecord = {
            ...publishedDraft,
            definition: withPublicationSurfaces(publishedDraft.definition, surfaces),
            updatedAt,
            publishedAt: publishedDraft.publishedAt ?? updatedAt,
            publishedBy: publishedDraft.publishedBy ?? actor
          };
          await persistDraftWithProjectResource(updatedDraft, actor, filters);
          publishDraftInMemory(updatedDraft, filters);
          return cache.functionsById.get(functionId) ?? updated;
        }
      }
      cache.functionsById.set(functionId, updated);
      return updated;
    },
    updateFunctionRuntimeConfiguration: async (functionId, configuration, updateOptions = {}) => {
      const actor = requiredActor(updateOptions.actor, "logic function runtime configuration update");
      const filters = updateOptions.filters ?? {};
      const dynamicDefinition = await dynamicFunction(functionId, filters);
      if (dynamicDefinition) {
        if (updateOptions.version && updateOptions.version !== dynamicDefinition.version) {
          throw new LogicServiceError(`logic function version not found: ${functionId}@${updateOptions.version}`, 404);
        }
        assertRuntimeConfigurationSupported(dynamicDefinition, configuration);
        const normalized = normalizedRuntimeConfiguration(configuration, dynamicDefinition, actor);
        if (!options.updateDynamicFunctionRuntimeConfiguration) {
          throw new LogicServiceError(`logic function runtime configuration update is not attached: ${functionId}`, 503);
        }
        return options.updateDynamicFunctionRuntimeConfiguration(functionId, normalized, { actor, filters });
      }
      const cache = await ensurePublishedDraftCache(filters);
      const current = cache.functionsById.get(functionId);
      if (!current || !logicFunctionVisibleInScope(current, filters)) {
        throw new LogicServiceError(`logic function not installed: ${functionId}`, 404);
      }
      const targetVersion = updateOptions.version ?? current.version;
      const persistedVersion = await getPersistedLogicFunctionVersion(
        options.persistence, storage, functionId, targetVersion, filters
      );
      if (updateOptions.version && !persistedVersion && targetVersion !== current.version) {
        throw new LogicServiceError(`logic function version not found: ${functionId}@${targetVersion}`, 404);
      }
      const target = persistedVersion ? effectiveLogicFunctionVersion(persistedVersion).definition : current;
      assertRuntimeConfigurationSupported(target, configuration);
      const normalized = normalizedRuntimeConfiguration(configuration, target, actor);
      const updated = withRuntimeConfiguration(target, normalized);
      if (persistedVersion) {
        await persistLogicFunctionVersionRuntimeConfiguration(
          options.persistence, storage, functionId, targetVersion, normalized, filters
        );
        if (targetVersion === current.version) cache.functionsById.set(functionId, updated);
        return updated;
      }
      if (updateOptions.version && targetVersion !== current.version) {
        throw new LogicServiceError(`logic function version not found: ${functionId}@${targetVersion}`, 404);
      }
      cache.functionsById.set(functionId, updated);
      return updated;
    },
    getFunctionDeployment: async (functionId, filters = {}) => {
      const definition = await requireDeployableFunction(dynamicFunction, mergedFunctionsById, functionId, filters);
      const repositoryId = definition.source!.repositoryId!;
      const deployment = await getLogicFunctionDeployment(options.persistence, storage, repositoryId, filters);
      if (!deployment || deployment.desiredState !== "running" || !options.deploymentRuntime?.inspect) return deployment;
      try {
        const status = await options.deploymentRuntime.inspect(deployment, { tenantScope: platformTenantScope(filters) });
        return status.running
          ? { ...deployment, observedState: "running" as const, runtimeId: status.runtimeId, replicas: status.replicas, failureCode: undefined, failureMessage: undefined }
          : { ...deployment, observedState: "failed" as const, replicas: 0, runtimeId: undefined, failureCode: "deployment_runtime_missing", failureMessage: "The deployment worker has no live repository fleet." };
      } catch (error) {
        return { ...deployment, observedState: "failed" as const, failureCode: "deployment_runtime_unreachable", failureMessage: error instanceof Error ? error.message : String(error) };
      }
    },
    saveFunctionDeployment: async (
      functionId: string,
      request: LogicFunctionDeploymentSaveRequest,
      actor: string,
      filters = {}
    ): Promise<LogicFunctionDeploymentRecord> => {
      if (!request || typeof request !== "object") throw new LogicServiceError("Function deployment save request is required", 400);
      if (typeof request.version !== "string" || !request.version.trim()) {
        throw new LogicServiceError("Function deployment save requires version", 400);
      }
      if (typeof request.start !== "boolean") throw new LogicServiceError("Function deployment save requires a boolean start flag", 400);
      if (!request.configuration || typeof request.configuration !== "object") {
        throw new LogicServiceError("Function deployment configuration is required", 400);
      }
      await requireVisibleFunction(mergedFunctionsById, functionId, filters);
      const persisted = await getPersistedLogicFunctionVersion(options.persistence, storage, functionId, request.version, filters);
      if (!persisted) throw new LogicServiceError(`logic function version not found: ${functionId}@${request.version}`, 404);
      const definition = effectiveLogicFunctionVersion(persisted).definition;
      const executor = options.isolatedArtifactExecutor?.(platformTenantScope(filters));
      if (!executor) throw new LogicServiceError("Function artifact executor is not attached", 503);
      const repositoryId = definition.source?.repositoryId;
      if (!repositoryId) throw new LogicServiceError("deployed Function has no Code Repository binding", 409);
      const apply = () => saveLogicFunctionDeployment({
        persistence: options.persistence,
        storage,
        definition,
        configuration: request.configuration,
        start: request.start,
        actor,
        tenantScope: filters,
        artifactExecutor: executor,
        runtime: options.deploymentRuntime
      });
      const lockKey = ["logic-function-deployment", filters.organizationId, filters.spaceId, repositoryId].join(":");
      return options.persistence?.withAdvisoryLock ? options.persistence.withAdvisoryLock(lockKey, apply) : apply();
    },
    stopFunctionDeployment: async (functionId, actor, filters = {}) => {
      const definition = await requireDeployableFunction(dynamicFunction, mergedFunctionsById, functionId, filters);
      const repositoryId = definition.source!.repositoryId!;
      const stop = () => stopLogicFunctionDeployment({
        persistence: options.persistence,
        storage,
        repositoryId,
        actor,
        tenantScope: filters,
        runtime: options.deploymentRuntime
      });
      const lockKey = ["logic-function-deployment", filters.organizationId, filters.spaceId, repositoryId].join(":");
      return options.persistence?.withAdvisoryLock ? options.persistence.withAdvisoryLock(lockKey, stop) : stop();
    }
  };
}

async function requireVisibleFunction(
  mergedFunctionsById: LogicRegistryManagementContext["mergedFunctionsById"],
  functionId: string,
  filters: Scope
): Promise<LogicFunctionDefinition> {
  const definition = (await mergedFunctionsById(filters)).get(functionId);
  if (!definition || !logicFunctionVisibleInScope(definition, filters)) {
    throw new LogicServiceError(`logic function not installed: ${functionId}`, 404);
  }
  return definition;
}

async function requireDeployableFunction(
  dynamicFunction: LogicRegistryManagementContext["dynamicFunction"],
  mergedFunctionsById: LogicRegistryManagementContext["mergedFunctionsById"],
  functionId: string,
  filters: Scope
): Promise<LogicFunctionDefinition> {
  const definition = await dynamicFunction(functionId, filters) ?? (await mergedFunctionsById(filters)).get(functionId);
  if (!definition || definition.source?.kind !== "code_repository" || !definition.source.repositoryId || !logicFunctionVisibleInScope(definition, filters)) {
    throw new LogicServiceError(`logic function not installed: ${functionId}`, 404);
  }
  return definition;
}

function requiredActor(value: string | undefined, label: string): string {
  const actor = typeof value === "string" ? value.trim() : "";
  if (!actor) throw new LogicServiceError(`${label} verified actor is required`, 401);
  return actor;
}

function nowIso(): string {
  return new Date().toISOString();
}
