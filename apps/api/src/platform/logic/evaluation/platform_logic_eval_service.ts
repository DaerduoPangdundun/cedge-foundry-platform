import type {
  LogicEvalSuiteRunRequest,
  LogicEvalSuiteRunResponse,
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  LogicFunctionRunRequest
} from "#shared/logic";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type {
  PlatformObjectService,
  PlatformOntologyService
} from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformLogicOntologyExecutionOptions } from "../../../core/runtime/services/platform_runtime_logic_service_options.js";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { dynamicEvalSuitesFromFunctions } from "./platform_logic_dynamic_eval_suites.js";
import { logicEvalRequestedIterations, simulateLogicEvalRun } from "./platform_logic_eval_execution.js";
import {
  createLogicEvalExperimentPlan,
  logicEvalExperimentRunMetadata,
  logicEvalSuiteWithExperimentParameters
} from "./platform_logic_eval_experiments.js";
import { materializeLogicEvalObjectSetCases } from "./platform_logic_eval_object_set_cases.js";
import { appendLogicEvalResultsDataset } from "./platform_logic_eval_results_dataset.js";
import { getPersistedLogicEvalSuite } from "./platform_logic_eval_suites.js";
import { persistLogicEvalExperimentRuns, persistLogicEvalSuiteRun } from "./platform_logic_eval_runs.js";
import { LogicServiceError, assertRequestObject } from "../models/platform_logic_errors.js";
import { executeLogicRun, validateLogicMode, type LogicExecutionRuntime } from "../execution/platform_logic_execution.js";
import type { PublishedLogicDraftCache } from "../functions/platform_logic_function_cache.js";
import { requireLogicFunctionExecutionAccessForRun } from "../functions/platform_logic_function_execution_access.js";
import { assertLogicOntologyBindingCurrent } from "../access/platform_logic_ontology_binding.js";
import { logicRequestWithResolvedOntologyInputs } from "../models/platform_logic_ontology_inputs.js";

export type LogicDynamicFunctionRunner = (
  request: LogicFunctionRunRequest,
  definition: LogicFunctionDefinition,
  options: {
    preview: boolean;
    signal?: AbortSignal;
    objects?: PlatformObjectService;
    objectAccess?: PlatformObjectSetAccessRequest;
    modelAccess?: import("../../../aip_control/aip_control.js").AipModelAccessContext;
  }
) => Promise<LogicFunctionRunRecord>;

export interface LogicEvalServiceContext {
  request: LogicEvalSuiteRunRequest;
  runOptions: PlatformLogicOntologyExecutionOptions;
  publishedCache: PublishedLogicDraftCache;
  dynamicFunctions: Map<string, LogicFunctionDefinition>;
  executionRuntime: LogicExecutionRuntime;
  appRoot: string;
  storage: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  projects?: PlatformProjectService;
  objects?: PlatformObjectService;
  ontology?: Pick<PlatformOntologyService, "registry">;
  runDynamicFunction?: LogicDynamicFunctionRunner;
}

export async function runLogicEvalSuite(
  context: LogicEvalServiceContext
): Promise<LogicEvalSuiteRunResponse> {
  const {
    request,
    runOptions,
    publishedCache: { functionsById, evalSuitesById },
    dynamicFunctions,
    executionRuntime
  } = context;
  assertRequestObject(request, "logic eval suite run");
  const dynamicEvalSuites = dynamicEvalSuitesFromFunctions(dynamicFunctions.values());
  if (typeof request.suiteId !== "string" || !request.suiteId.trim()) {
    throw new LogicServiceError("logic eval suite run requires suiteId", 400);
  }
  const persistedSuite = await getPersistedLogicEvalSuite(context.projects, request.suiteId, request);
  const suite = evalSuitesById.get(request.suiteId) ?? dynamicEvalSuites.get(request.suiteId) ?? persistedSuite;
  if (!suite) throw new LogicServiceError(`logic eval suite not installed: ${request.suiteId}`, 404);
  const definition = functionsById.get(request.functionId ?? suite.functionId)
    ?? dynamicFunctions.get(request.functionId ?? suite.functionId);
  if (!definition) {
    throw new LogicServiceError(`logic function not installed: ${request.functionId ?? suite.functionId}`, 404);
  }
  if (definition.id !== suite.functionId) {
    throw new LogicServiceError("logic eval suite is bound to a different function", 409);
  }
  if (request.dryRun === false) {
    throw new LogicServiceError(
      "Logic Evaluation runs are simulation-only; Ontology edits cannot be committed from an Evaluation Suite.",
      400
    );
  }
  assertLogicOntologyBindingCurrent(definition, context.ontology);
  await requireLogicFunctionExecutionAccessForRun(definition, {
    functionId: definition.id,
    input: {},
    actor: request.actor,
    credentialActor: request.credentialActor,
    dryRun: request.dryRun ?? true,
    organizationId: request.organizationId,
    spaceId: request.spaceId
  }, runOptions, context.projects);
  const mode = request.mode ?? definition.execution.defaultMode;
  validateLogicMode(definition, mode);
  const tenant = platformTenantScope(request);
  const materialized = await materializeLogicEvalObjectSetCases(
    suite,
    definition,
    request,
    context.objects,
    context.ontology,
    {
      tenant,
      principal: runOptions.principal,
      objectAccess: runOptions.objectAccess,
      projectCredential: runOptions.projectCredential
    }
  );
  const iterations = logicEvalRequestedIterations(request.iterations);
  const materializedCaseCount = materialized.suite.caseDefinitions?.length
    ?? Math.max(1, Math.min(Math.floor(materialized.suite.cases || 1), 50));
  const experiment = createLogicEvalExperimentPlan(
    request.experiment,
    definition,
    materializedCaseCount,
    iterations
  );
  const execution = {
    ...executionRuntime,
    functionsById: new Map([...functionsById, ...dynamicFunctions]),
    tenant,
    modelPrincipal: runOptions.modelPrincipal ?? (runOptions.principal?.id === request.actor ? runOptions.principal : undefined),
    modelAccess: runOptions.modelAccess,
    principal: runOptions.principal,
    objectAccess: runOptions.objectAccess,
    projectCredential: runOptions.projectCredential
  };
  const executeTestedFunction = dynamicFunctions.has(definition.id) && context.runDynamicFunction
    ? (caseRequest: LogicFunctionRunRequest, _caseMode: typeof mode, caseRuntime: LogicExecutionRuntime) => (
        context.runDynamicFunction!({ ...caseRequest, ...tenant }, definition, {
          preview: request.dryRun ?? true,
          objects: caseRuntime.objects,
          objectAccess: caseRuntime.objectAccess,
          modelAccess: caseRuntime.modelAccess
        })
      )
    : undefined;
  const prepareCaseRequest = (caseRequest: LogicFunctionRunRequest) => logicRequestWithResolvedOntologyInputs(
    definition,
    caseRequest,
    context.objects,
    {
      tenant,
      principal: runOptions.principal,
      objectAccess: runOptions.objectAccess,
      projectCredential: runOptions.projectCredential
    }
  );
  const executeEvaluator = async (
    evaluatorDefinition: LogicFunctionDefinition,
    evaluatorRequest: LogicFunctionRunRequest,
    evaluatorMode: typeof mode,
    evaluatorRuntime: LogicExecutionRuntime
  ) => {
    if (dynamicFunctions.has(evaluatorDefinition.id) && context.runDynamicFunction) {
      return context.runDynamicFunction({ ...evaluatorRequest, ...tenant }, evaluatorDefinition, {
        preview: true,
        signal: evaluatorRuntime.signal,
        objects: evaluatorRuntime.objects,
        objectAccess: evaluatorRuntime.objectAccess,
        modelAccess: evaluatorRuntime.modelAccess
      });
    }
    return executeLogicRun(evaluatorDefinition, evaluatorRequest, evaluatorMode, evaluatorRuntime);
  };
  const combinations = experiment?.combinations ?? [{}];
  const results: Array<{ evalRun: LogicEvalSuiteRunResponse["evalRun"]; functionRuns: LogicFunctionRunRecord[] }> = [];
  for (const [index, parameters] of combinations.entries()) {
    const combinationSuite = experiment
      ? logicEvalSuiteWithExperimentParameters(materialized.suite, definition, parameters)
      : materialized.suite;
    const simulated = await simulateLogicEvalRun(
      combinationSuite,
      definition,
      request,
      mode,
      execution,
      executeTestedFunction,
      prepareCaseRequest,
      materialized.caseSources,
      executeEvaluator
    );
    results.push({
      ...simulated,
      evalRun: experiment
        ? { ...simulated.evalRun, experiment: logicEvalExperimentRunMetadata(experiment, parameters, index + 1) }
        : simulated.evalRun
    });
  }
  const latest = results[results.length - 1]!;
  if (experiment) {
    await persistLogicEvalExperimentRuns(
      context.appRoot,
      results,
      context.storage,
      context.persistence,
      tenant
    );
  } else {
    await persistLogicEvalSuiteRun(
      context.appRoot,
      latest.functionRuns,
      latest.evalRun,
      context.storage,
      context.persistence,
      tenant
    );
  }
  const resultDatasetWrite = await appendLogicEvalResultsDataset({
    suite,
    definition,
    evalRun: latest.evalRun,
    functionRuns: latest.functionRuns,
    ...(experiment ? { experimentRuns: results } : {}),
    projects: context.projects,
    projectCredential: runOptions.projectCredential,
    tenant
  });
  return {
    ok: true,
    evalRun: latest.evalRun,
    functionRuns: latest.functionRuns,
    ...(resultDatasetWrite ? { resultDatasetWrite } : {}),
    ...(experiment ? {
      experiment: {
        experimentId: experiment.experimentId,
        name: experiment.name,
        parameterOptions: experiment.parameterOptions,
        runs: results.map((result) => result.evalRun)
      }
    } : {})
  };
}
