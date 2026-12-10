import { randomUUID } from "node:crypto";
import type {
  LogicEvalSuiteCreateRequest,
  LogicEvalBuiltInEvaluatorBinding,
  LogicEvalCustomEvaluatorBinding,
  LogicEvalCustomEvaluatorInputMapping,
  LogicEvalSuiteDefinition,
  LogicEvalResultDatasetBinding,
  LogicEvalObjectSetCaseSource,
  LogicEvalObjectSetCaseValueMapping,
  LogicEvalSuiteUpdateRequest,
  LogicFunctionDefinition
} from "#shared/logic";
import { logicEvalBuiltInMetricIds } from "#shared/logic";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { defaultEvalCaseDefinition } from "./platform_logic_dynamic_eval_suites.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import {
  validLogicEvalTemporalRange,
  validStaticOntologyObject,
  validLogicEvalRegexPattern,
  validLogicEvalNumericRange,
  validObjectSetSizeRange,
  validatedBuiltInEvaluatorOptions,
  validStaticObjectSet,
  validatedLogicEvalLinkedLimit,
  isLogicEvalJsonValue
} from "./platform_logic_eval_builtin_value_validation.js";
import {
  evaluationSuiteReadAccess,
  serviceErrorStatus,
  suiteFromResource,
  type PersistedLogicEvalSuite
} from "./platform_logic_eval_suite_resource_projection.js";
import { validatedLogicEvalMetrics } from "./platform_logic_eval_suite_metric_validation.js";
import { validatePlatformObjectFilterExpression } from "#shared/objects";
import { logicProjectAccessOptions } from "../resources/platform_logic_project_resources.js";
import { logicFunctionExecutionScope } from "../access/platform_logic_execution_scope.js";
import { validateLogicEvalScalarArrayBinding } from "./platform_logic_eval_builtin_scalar_array_validation.js";
import {
  validatedBuiltInActualMapping,
  validatedBuiltInExpectedMapping,
  validatedBuiltInOutputMappings
} from "./platform_logic_eval_builtin_mapping_validation.js";

export interface PlatformLogicEvalSuiteManagement {
  createEvalSuite(
    request: LogicEvalSuiteCreateRequest,
    actor: string,
    scope: PlatformTenantScope & PlatformProjectAccessOptions & { projectId?: string }
  ): Promise<LogicEvalSuiteDefinition>;
  updateEvalSuite(
    suiteId: string,
    request: LogicEvalSuiteUpdateRequest,
    actor: string,
    scope: PlatformTenantScope & PlatformProjectAccessOptions & { projectId?: string }
  ): Promise<LogicEvalSuiteDefinition>;
}

export async function listPersistedLogicEvalSuites(
  projects: PlatformProjectService | undefined,
  scope: PlatformTenantScope & PlatformProjectAccessOptions & { projectId?: string } = {}
): Promise<PersistedLogicEvalSuite[]> {
  if (!projects || !scope.projectId) return [];
  const listed = await projects.listResources(scope.projectId, {
    limit: 500,
    status: "active",
    readShape: "directory",
    ...evaluationSuiteReadAccess(scope)
  });
  return listed.items.map(suiteFromResource).filter((suite): suite is PersistedLogicEvalSuite => Boolean(suite));
}

export async function getPersistedLogicEvalSuite(
  projects: PlatformProjectService | undefined,
  suiteId: string,
  scope: PlatformTenantScope & PlatformProjectAccessOptions & { projectId?: string } = {}
): Promise<PersistedLogicEvalSuite | null> {
  if (!projects?.getResource || !scope.projectId) return null;
  try {
    const response = await projects.getResource(scope.projectId, suiteId,
      evaluationSuiteReadAccess(scope));
    return suiteFromResource(response.resource);
  } catch (error) {
    if (serviceErrorStatus(error) === 404) return null;
    throw error;
  }
}

export async function createPersistedLogicEvalSuite(options: {
  persistence?: PlatformPersistenceService;
  storage: PlatformStorageOptions;
  projects?: PlatformProjectService;
  request: LogicEvalSuiteCreateRequest;
  definition: LogicFunctionDefinition;
  actor: string;
  scope: PlatformTenantScope & PlatformProjectAccessOptions & { projectId?: string };
}): Promise<PersistedLogicEvalSuite> {
  const persistence = requirePersistence(options.persistence);
  if (!options.projects?.getResourceCreateOperations) {
    throw new LogicServiceError("atomic Evaluation Suite project resource persistence is unavailable", 503);
  }
  const title = requiredText(options.request.title, "Evaluation Suite title");
  const projectId = requiredText(options.request.projectId, "Evaluation Suite projectId");
  const actor = requiredText(options.actor, "Evaluation Suite actor");
  if (options.scope.projectId && options.scope.projectId !== projectId) {
    throw new LogicServiceError("Evaluation Suite project does not match the authorized project scope", 403);
  }
  if (options.definition.projectBinding?.projectId && options.definition.projectBinding.projectId !== projectId) {
    throw new LogicServiceError("Evaluation Suite and Function must belong to the same project", 409);
  }
  const suiteId = `logic-eval-suite-${randomUUID()}`;
  const resourceId = suiteId;
  const at = new Date().toISOString();
  const suite: PersistedLogicEvalSuite = {
    id: suiteId,
    functionId: options.definition.id,
    title,
    status: "active",
    cases: 1,
    metrics: ["completes_read_only"],
    evaluatorObjectives: { completes_read_only: { kind: "boolean", expected: true } },
    caseDefinitions: [defaultEvalCaseDefinition(options.definition, suiteId)],
    projectId,
    resourceId,
    createdAt: at,
    createdBy: actor,
    updatedAt: at,
    updatedBy: actor
  };
  const planned = await options.projects.getResourceCreateOperations(projectId, {
    resourceId,
    name: title,
    kind: "workspace",
    resourceType: "runtime-logic",
    icon: "lab-test",
    status: "active",
    section: "agentStudio",
    actor,
    tags: ["aip-eval-suite"],
    metadata: { artifactType: "aip-eval-suite", suiteId, functionId: options.definition.id, suite },
    ...logicProjectAccessOptions(actor, options.scope)
  });
  await persistence.writeBatch(planned.operations);
  return suiteFromResource(planned.resource) ?? suite;
}

export async function updatePersistedLogicEvalSuite(options: {
  persistence?: PlatformPersistenceService;
  projects?: PlatformProjectService;
  definition: LogicFunctionDefinition;
  availableFunctionsById: Map<string, LogicFunctionDefinition>;
  suiteId: string;
  request: LogicEvalSuiteUpdateRequest;
  actor: string;
  scope: PlatformTenantScope & PlatformProjectAccessOptions & { projectId?: string };
}): Promise<PersistedLogicEvalSuite> {
  const persistence = requirePersistence(options.persistence);
  const projects = options.projects;
  if (!projects?.getResource || !projects.getResourceUpdateOperations) {
    throw new LogicServiceError("atomic Evaluation Suite project resource persistence is unavailable", 503);
  }
  const projectId = requiredText(options.scope.projectId, "Evaluation Suite projectId");
  const suiteId = requiredText(options.suiteId, "Evaluation Suite id");
  const actor = requiredText(options.actor, "Evaluation Suite actor");
  const access = logicProjectAccessOptions(actor, options.scope);
  const existingResource = (await projects.getResource(projectId, suiteId, access)).resource;
  const existing = suiteFromResource(existingResource);
  if (!existing) throw new LogicServiceError("Evaluation Suite project resource not found", 404);
  if (existingResource.status === "archived") throw new LogicServiceError("Evaluation Suite is archived", 410);
  const title = requiredText(options.request.title, "Evaluation Suite title");
  const expectedUpdatedAt = requiredText(options.request.expectedUpdatedAt, "Evaluation Suite expectedUpdatedAt");
  const caseDefinitions = validatedCaseDefinitions(options.request.caseDefinitions);
  const objectSetCaseSources = options.request.objectSetCaseSources === undefined
    ? existing.objectSetCaseSources ?? []
    : options.request.objectSetCaseSources === null
      ? undefined
      : validateLogicEvalObjectSetCaseSources(options.request.objectSetCaseSources, options.definition);
  const resultDataset = options.request.resultDataset === undefined
    ? existing.resultDataset
    : options.request.resultDataset === null
      ? undefined
      : await validatedLogicEvalResultDataset(
          options.request.resultDataset,
          options.definition,
          projectId,
          projects,
          access
        );
  if (!caseDefinitions.length && !objectSetCaseSources?.length) {
    throw new LogicServiceError("Evaluation Suite requires at least one manual or ObjectSet test case", 400);
  }
  const declaredCaseCount = caseDefinitions.length
    + (objectSetCaseSources?.reduce((total, source) => total + source.limit, 0) ?? 0);
  if (declaredCaseCount > 50) {
    throw new LogicServiceError("Evaluation Suite must not declare more than 50 manual and ObjectSet cases", 400);
  }
  const customEvaluators = validatedCustomEvaluators(
    options.request.customEvaluators ?? existing.customEvaluators ?? [],
    options.definition,
    options.availableFunctionsById
  );
  const builtInEvaluators = validatedBuiltInEvaluators(
    options.request.builtInEvaluators ?? existing.builtInEvaluators ?? [],
    options.definition,
    objectSetCaseSources ?? []
  );
  const duplicateConfiguredMetrics = builtInEvaluators
    .flatMap((binding) => logicEvalBuiltInMetricIds(binding))
    .filter((metricId) => customEvaluators.some((binding) => Object.hasOwn(binding.outputMappings, metricId)));
  if (duplicateConfiguredMetrics.length) {
    throw new LogicServiceError(
      `Evaluation Suite configured metric is duplicated: ${duplicateConfiguredMetrics.join(", ")}`,
      400
    );
  }
  const metrics = validatedLogicEvalMetrics(options.request.metrics, options.definition, builtInEvaluators, customEvaluators);
  const configuredMetricKinds = customEvaluatorMetricKinds(customEvaluators, options.availableFunctionsById);
  for (const binding of builtInEvaluators) {
    for (const metricId of logicEvalBuiltInMetricIds(binding)) {
      configuredMetricKinds.set(metricId, binding.evaluatorId === "levenshtein_distance" ? "number" : "boolean");
    }
  }
  const evaluatorObjectives = validatedEvaluatorObjectives(
    options.request.evaluatorObjectives,
    metrics,
    configuredMetricKinds
  );
  const suite: PersistedLogicEvalSuite = {
    ...existing,
    title,
    cases: declaredCaseCount,
    metrics,
    evaluatorObjectives,
    builtInEvaluators,
    customEvaluators,
    caseDefinitions,
    objectSetCaseSource: undefined,
    ...(objectSetCaseSources?.length ? { objectSetCaseSources } : { objectSetCaseSources: undefined }),
    ...(resultDataset ? { resultDataset } : { resultDataset: undefined }),
    updatedAt: new Date().toISOString(),
    updatedBy: actor
  };
  const planned = await projects.getResourceUpdateOperations(projectId, suiteId, {
    ...access,
    expectedUpdatedAt,
    name: title,
    status: "active",
    section: "agentStudio",
    tags: ["aip-eval-suite"],
    metadata: {
      ...(existingResource.metadata ?? {}),
      artifactType: "aip-eval-suite",
      suiteId,
      functionId: existing.functionId,
      suite
    }
  });
  await persistence.writeBatch(planned.operations);
  const updated = suiteFromResource(planned.resource);
  if (!updated) throw new LogicServiceError("Evaluation Suite update produced an invalid project resource", 500);
  return updated;
}

async function validatedLogicEvalResultDataset(
  value: unknown,
  definition: LogicFunctionDefinition,
  suiteProjectId: string,
  projects: PlatformProjectService,
  access: PlatformProjectAccessOptions
): Promise<LogicEvalResultDatasetBinding> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new LogicServiceError("Evaluation Suite result Dataset binding must be an object", 400);
  }
  if (logicFunctionExecutionScope(definition) !== "project_scoped") {
    throw new LogicServiceError("Evaluation Suite result Datasets require project-scoped Function execution", 409);
  }
  const binding = value as Partial<LogicEvalResultDatasetBinding>;
  const projectId = requiredText(binding.projectId, "Evaluation Suite result Dataset projectId");
  const resourceId = requiredText(binding.resourceId, "Evaluation Suite result Dataset resourceId");
  if (binding.schemaVersion !== "1") {
    throw new LogicServiceError("Evaluation Suite result Dataset schemaVersion must be 1", 400);
  }
  if (projectId !== suiteProjectId || definition.projectBinding?.projectId !== projectId) {
    throw new LogicServiceError("Evaluation Suite result Dataset must belong to the Function project", 409);
  }
  if (!projects.getResource) {
    throw new LogicServiceError("Evaluation Suite result Dataset validation is unavailable", 503);
  }
  const resource = (await projects.getResource(projectId, resourceId, access)).resource;
  if (resource.projectId !== projectId || resource.resourceType !== "dataset" || resource.status !== "active") {
    throw new LogicServiceError("Evaluation Suite result Dataset must be an active Dataset in the Function project", 409);
  }
  return { projectId, resourceId, schemaVersion: "1" };
}

function requirePersistence(persistence?: PlatformPersistenceService): PlatformPersistenceService {
  if (!persistence) throw new LogicServiceError("PostgreSQL persistence is required for Evaluation Suites", 503);
  return persistence;
}

function requiredText(value: unknown, label: string): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw new LogicServiceError(`${label} is required`, 400);
  if (text.length > 200) throw new LogicServiceError(`${label} must not exceed 200 characters`, 400);
  return text;
}

function validatedBuiltInEvaluators(
  value: unknown,
  definition: LogicFunctionDefinition,
  objectSetCaseSources: readonly LogicEvalObjectSetCaseSource[]
): LogicEvalBuiltInEvaluatorBinding[] {
  if (!Array.isArray(value)) throw new LogicServiceError("Evaluation Suite built-in evaluators must be an array", 400);
  if (value.length > 50) throw new LogicServiceError("Evaluation Suite must not exceed 50 built-in evaluators", 400);
  const bindingIds = new Set<string>();
  const metricIds = new Set<string>();
  return value.map((candidate, index) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      throw new LogicServiceError(`Evaluation Suite built-in evaluator ${index + 1} must be an object`, 400);
    }
    const record = candidate as Partial<LogicEvalBuiltInEvaluatorBinding>;
    const id = requiredText(record.id, `Evaluation Suite built-in evaluator ${index + 1} id`);
    if (bindingIds.has(id)) throw new LogicServiceError(`Evaluation Suite built-in evaluator id is duplicated: ${id}`, 400);
    bindingIds.add(id);
    if (
      record.evaluatorId !== "exact_match"
      && record.evaluatorId !== "exact_boolean_match"
      && record.evaluatorId !== "exact_boolean_array_match"
      && record.evaluatorId !== "exact_string_match"
      && record.evaluatorId !== "exact_string_array_match"
      && record.evaluatorId !== "regex_match"
      && record.evaluatorId !== "levenshtein_distance"
      && record.evaluatorId !== "string_length"
      && record.evaluatorId !== "keyword_checker"
      && record.evaluatorId !== "exact_numeric_match"
      && record.evaluatorId !== "exact_numeric_array_match"
      && record.evaluatorId !== "exact_object_match"
      && record.evaluatorId !== "integer_range"
      && record.evaluatorId !== "floating_point_range"
      && record.evaluatorId !== "temporal_range"
      && record.evaluatorId !== "object_set_contains"
      && record.evaluatorId !== "object_set_size_range"
    ) {
      throw new LogicServiceError(`Evaluation Suite built-in evaluator ${id} is unsupported`, 400);
    }
    const outputMappings = validatedBuiltInOutputMappings(record.outputMappings, id);
    for (const metricId of Object.keys(outputMappings)) {
      if (metricIds.has(metricId)) {
        throw new LogicServiceError(`Evaluation Suite built-in metric is duplicated: ${metricId}`, 400);
      }
      metricIds.add(metricId);
    }
    const actual = validatedBuiltInActualMapping(record.actual, definition, id);
    const expected = validatedBuiltInExpectedMapping(record.expected, id);
    const options = validatedBuiltInEvaluatorOptions(record, id);
    validateLogicEvalScalarArrayBinding({
      evaluatorId: record.evaluatorId,
      id,
      actual,
      expected,
      definition,
      objectSetCaseSources
    });
    if (record.evaluatorId === "exact_string_match") {
      const rootId = actual.path.split(".")[0]!;
      const parameters = actual.kind === "tested_input" ? definition.inputs : definition.outputs;
      const parameter = parameters.find((candidate) => candidate.id === rootId);
      if (parameter?.type !== "string") {
        throw new LogicServiceError(
          `Evaluation Suite built-in evaluator ${id} requires a string actual value`,
          400
        );
      }
      if (expected.kind === "static" && typeof expected.value !== "string") {
        throw new LogicServiceError(
          `Evaluation Suite built-in evaluator ${id} requires a string static expected value`,
          400
        );
      }
    }
    if (record.evaluatorId === "regex_match") {
      const rootId = actual.path.split(".")[0]!;
      const parameters = actual.kind === "tested_input" ? definition.inputs : definition.outputs;
      const parameter = parameters.find((candidate) => candidate.id === rootId);
      if (parameter?.type !== "string") {
        throw new LogicServiceError(
          `Evaluation Suite built-in evaluator ${id} requires a string actual value`,
          400
        );
      }
      if (expected.kind === "static" && !validLogicEvalRegexPattern(expected.value)) {
        throw new LogicServiceError(
          `Evaluation Suite built-in evaluator ${id} requires a valid safe regular expression`,
          400
        );
      }
    }
    if (record.evaluatorId === "integer_range" || record.evaluatorId === "floating_point_range") {
      const integerOnly = record.evaluatorId === "integer_range";
      const rootId = actual.path.split(".")[0]!;
      const parameters = actual.kind === "tested_input" ? definition.inputs : definition.outputs;
      const parameter = parameters.find((candidate) => candidate.id === rootId);
      const acceptedTypes = integerOnly
        ? ["integer", "long", "short"]
        : ["number", "double", "float", "integer", "long", "short"];
      if (!parameter || !acceptedTypes.includes(parameter.type)) {
        throw new LogicServiceError(
          `Evaluation Suite built-in evaluator ${id} requires a ${integerOnly ? "safe integer" : "finite numeric"} actual value`,
          400
        );
      }
      if (expected.kind === "static" && !validLogicEvalNumericRange(expected.value, integerOnly)) {
        throw new LogicServiceError(
          `Evaluation Suite built-in evaluator ${id} requires a valid ${integerOnly ? "integer" : "numeric"} range`,
          400
        );
      }
      if (expected.kind === "expected") {
        const expectedColumnId = expected.path.split(".")[0]!;
        if (expected.path !== expectedColumnId) {
          throw new LogicServiceError(
            `Evaluation Suite built-in evaluator ${id} requires a range expected column without a nested path`,
            400
          );
        }
        for (const source of objectSetCaseSources) {
          const mapping = source.expectedMappings?.[expectedColumnId];
          if (!mapping || mapping.kind !== "static" || !validLogicEvalNumericRange(mapping.value, integerOnly)) {
            throw new LogicServiceError(
              `Evaluation Suite ObjectSet source ${source.id} must map expected column ${expectedColumnId} to a static ${integerOnly ? "integer" : "numeric"} range`,
              400
            );
          }
        }
      }
    }
    if (record.evaluatorId === "temporal_range") {
      const rootId = actual.path.split(".")[0]!;
      const parameters = actual.kind === "tested_input" ? definition.inputs : definition.outputs;
      const parameter = parameters.find((candidate) => candidate.id === rootId);
      if (parameter?.type !== "date" && parameter?.type !== "timestamp") {
        throw new LogicServiceError(
          `Evaluation Suite built-in evaluator ${id} requires a Date or Timestamp actual value`,
          400
        );
      }
      const temporalType = parameter.type;
      if (expected.kind === "static" && !validLogicEvalTemporalRange(expected.value, temporalType)) {
        throw new LogicServiceError(
          `Evaluation Suite built-in evaluator ${id} requires a valid ${temporalType} range`,
          400
        );
      }
      if (expected.kind === "expected") {
        const expectedColumnId = expected.path.split(".")[0]!;
        if (expected.path !== expectedColumnId) {
          throw new LogicServiceError(
            `Evaluation Suite built-in evaluator ${id} requires a temporal range expected column without a nested path`,
            400
          );
        }
        for (const source of objectSetCaseSources) {
          const mapping = source.expectedMappings?.[expectedColumnId];
          if (!mapping || mapping.kind !== "static"
            || !validLogicEvalTemporalRange(mapping.value, temporalType)) {
            throw new LogicServiceError(
              `Evaluation Suite ObjectSet source ${source.id} must map expected column ${expectedColumnId} to a static ${temporalType} range`,
              400
            );
          }
        }
      }
    }
    if (record.evaluatorId === "exact_object_match") {
      const rootId = actual.path.split(".")[0]!;
      const parameters = actual.kind === "tested_input" ? definition.inputs : definition.outputs;
      const parameter = parameters.find((candidate) => candidate.id === rootId);
      if (parameter?.type !== "object") {
        throw new LogicServiceError(
          `Evaluation Suite built-in evaluator ${id} requires an Ontology object actual value`,
          400
        );
      }
      if (expected.kind === "static" && !validStaticOntologyObject(expected.value)) {
        throw new LogicServiceError(
          `Evaluation Suite built-in evaluator ${id} requires an Ontology object identity as its static expected value`,
          400
        );
      }
    }
    if (record.evaluatorId === "object_set_contains") {
      const rootId = actual.path.split(".")[0]!;
      const parameters = actual.kind === "tested_input" ? definition.inputs : definition.outputs;
      const parameter = parameters.find((candidate) => candidate.id === rootId);
      if (parameter?.type !== "object") {
        throw new LogicServiceError(
          `Evaluation Suite built-in evaluator ${id} requires an Ontology object actual value`,
          400
        );
      }
      if (expected.kind === "static" && !validStaticObjectSet(expected.value)) {
        throw new LogicServiceError(
          `Evaluation Suite built-in evaluator ${id} requires an ObjectSet identity array as its static expected value`,
          400
        );
      }
      if (expected.kind === "expected") {
        const expectedColumnId = expected.path.split(".")[0]!;
        if (expected.path !== expectedColumnId) {
          throw new LogicServiceError(
            `Evaluation Suite built-in evaluator ${id} requires an ObjectSet expected column without a nested path`,
            400
          );
        }
        for (const source of objectSetCaseSources) {
          const mapping = source.expectedMappings?.[expectedColumnId];
          if (!mapping || (
            mapping.kind !== "linked_object_set"
            && !(mapping.kind === "static" && validStaticObjectSet(mapping.value))
          )) {
            throw new LogicServiceError(
              `Evaluation Suite ObjectSet source ${source.id} must map expected column ${expectedColumnId} to an ObjectSet`,
              400
            );
          }
        }
      }
    }
    if (record.evaluatorId === "object_set_size_range") {
      const rootId = actual.path.split(".")[0]!;
      const parameters = actual.kind === "tested_input" ? definition.inputs : definition.outputs;
      const parameter = parameters.find((candidate) => candidate.id === rootId);
      if (parameter?.type !== "object_set") {
        throw new LogicServiceError(
          `Evaluation Suite built-in evaluator ${id} requires an Ontology ObjectSet actual value`,
          400
        );
      }
      if (expected.kind === "static" && !validObjectSetSizeRange(expected.value)) {
        throw new LogicServiceError(
          `Evaluation Suite built-in evaluator ${id} requires a non-negative integer size range`,
          400
        );
      }
      if (expected.kind === "expected") {
        const expectedColumnId = expected.path.split(".")[0]!;
        if (expected.path !== expectedColumnId) {
          throw new LogicServiceError(
            `Evaluation Suite built-in evaluator ${id} requires a size-range expected column without a nested path`,
            400
          );
        }
        for (const source of objectSetCaseSources) {
          const mapping = source.expectedMappings?.[expectedColumnId];
          if (!mapping || mapping.kind !== "static" || !validObjectSetSizeRange(mapping.value)) {
            throw new LogicServiceError(
              `Evaluation Suite ObjectSet source ${source.id} must map expected column ${expectedColumnId} to a static size range`,
              400
            );
          }
        }
      }
    }
    return { id, evaluatorId: record.evaluatorId, outputMappings, actual, expected, ...(options ? { options } : {}) };
  });
}

function validatedEvaluatorObjectives(
  value: unknown,
  metrics: string[],
  customMetricKinds = new Map<string, "boolean" | "number" | "unknown">()
): NonNullable<LogicEvalSuiteDefinition["evaluatorObjectives"]> {
  if (value !== undefined && (!value || typeof value !== "object" || Array.isArray(value))) {
    throw new LogicServiceError("Evaluation Suite evaluator objectives must be an object", 400);
  }
  const record = (value ?? {}) as Record<string, unknown>;
  const unknown = Object.keys(record).filter((metric) => !metrics.includes(metric));
  if (unknown.length) {
    throw new LogicServiceError(`Evaluation Suite evaluator objectives reference unconfigured evaluators: ${unknown.join(", ")}`, 400);
  }
  return Object.fromEntries(metrics.map((metric) => {
    const candidate = record[metric];
    if (candidate === undefined) {
      if (customMetricKinds.has(metric)) {
        throw new LogicServiceError(`Evaluation Suite custom evaluator ${metric} requires an explicit objective`, 400);
      }
      return [metric, { kind: "boolean" as const, expected: true }];
    }
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      throw new LogicServiceError(`Evaluation Suite evaluator objective ${metric} must be an object`, 400);
    }
    const objective = candidate as {
      kind?: unknown;
      expected?: unknown;
      operator?: unknown;
      target?: unknown;
      tolerance?: unknown;
    };
    if (objective.kind === "boolean" && typeof objective.expected === "boolean") {
      if (customMetricKinds.get(metric) === "number") {
        throw new LogicServiceError(`Evaluation Suite numeric evaluator ${metric} requires a numeric objective`, 400);
      }
      return [metric, { kind: "boolean" as const, expected: objective.expected }];
    }
    if (
      objective.kind === "number"
      && ["equal", "greater_than", "greater_than_or_equal", "less_than", "less_than_or_equal"].includes(
        String(objective.operator)
      )
      && typeof objective.target === "number"
      && Number.isFinite(objective.target)
      && (objective.tolerance === undefined || (
        typeof objective.tolerance === "number" && Number.isFinite(objective.tolerance) && objective.tolerance >= 0
      ))
    ) {
      if (!customMetricKinds.has(metric) || customMetricKinds.get(metric) === "boolean") {
        throw new LogicServiceError(`Evaluation Suite Boolean evaluator ${metric} requires a Boolean objective`, 400);
      }
      return [metric, {
        kind: "number" as const,
        operator: objective.operator as "equal" | "greater_than" | "greater_than_or_equal" | "less_than" | "less_than_or_equal",
        target: objective.target,
        ...(objective.tolerance !== undefined ? { tolerance: objective.tolerance as number } : {})
      }];
    }
    throw new LogicServiceError(
      `Evaluation Suite evaluator objective ${metric} must declare a Boolean or finite numeric objective`,
      400
    );
  }));
}

function customEvaluatorMetricKinds(
  bindings: LogicEvalCustomEvaluatorBinding[],
  availableFunctionsById: Map<string, LogicFunctionDefinition>
): Map<string, "boolean" | "number" | "unknown"> {
  const kinds = new Map<string, "boolean" | "number" | "unknown">();
  for (const binding of bindings) {
    const evaluator = availableFunctionsById.get(binding.functionId);
    for (const [metric, mapping] of Object.entries(binding.outputMappings)) {
      const output = evaluator?.outputs.find((candidate) => candidate.id === mapping.outputId);
      kinds.set(metric, output?.type === "boolean"
        ? "boolean"
        : output && ["number", "double", "float", "integer", "long", "short"].includes(output.type)
          ? "number"
          : "unknown");
    }
  }
  return kinds;
}

function validatedCustomEvaluators(
  value: unknown,
  testedDefinition: LogicFunctionDefinition,
  availableFunctionsById: Map<string, LogicFunctionDefinition>
): LogicEvalCustomEvaluatorBinding[] {
  if (!Array.isArray(value)) throw new LogicServiceError("Evaluation Suite custom evaluators must be an array", 400);
  if (value.length > 20) throw new LogicServiceError("Evaluation Suite must not exceed 20 custom evaluator Functions", 400);
  const bindingIds = new Set<string>();
  const metricIds = new Set<string>();
  return value.map((candidate, index) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      throw new LogicServiceError(`Evaluation Suite custom evaluator ${index + 1} must be an object`, 400);
    }
    const record = candidate as Partial<LogicEvalCustomEvaluatorBinding>;
    const id = requiredText(record.id, `Evaluation Suite custom evaluator ${index + 1} id`);
    const functionId = requiredText(record.functionId, `Evaluation Suite custom evaluator ${id} functionId`);
    if (bindingIds.has(id)) throw new LogicServiceError(`Evaluation Suite custom evaluator id is duplicated: ${id}`, 400);
    bindingIds.add(id);
    const evaluator = availableFunctionsById.get(functionId);
    if (!evaluator) throw new LogicServiceError(`Evaluation Suite evaluator Function is unavailable: ${functionId}`, 404);
    if (evaluator.id === testedDefinition.id) {
      throw new LogicServiceError("Evaluation Suite cannot use the tested Function as its own evaluator", 409);
    }
    if (
      !testedDefinition.projectBinding?.projectId
      || evaluator.projectBinding?.projectId !== testedDefinition.projectBinding.projectId
    ) {
      throw new LogicServiceError(`Evaluation Suite evaluator Function must belong to the tested Function project: ${functionId}`, 409);
    }
    if (logicFunctionExecutionScope(evaluator) !== logicFunctionExecutionScope(testedDefinition)) {
      throw new LogicServiceError(`Evaluation Suite evaluator Function must use the tested Function execution scope: ${functionId}`, 409);
    }
    if (!evaluator.execution.allowedModes.includes("read_only") || evaluator.actionBindings.length) {
      throw new LogicServiceError(`Evaluation Suite evaluator Function must be read-only and have no Action bindings: ${functionId}`, 409);
    }
    const inputMappings = validatedCustomEvaluatorInputs(record.inputMappings, evaluator, id);
    if (!record.outputMappings || typeof record.outputMappings !== "object" || Array.isArray(record.outputMappings)) {
      throw new LogicServiceError(`Evaluation Suite custom evaluator ${id} outputMappings must be an object`, 400);
    }
    const outputMappings = Object.fromEntries(Object.entries(record.outputMappings).map(([metricIdValue, mapping]) => {
      const metricId = requiredText(metricIdValue, `Evaluation Suite custom evaluator ${id} metric id`);
      if (metricIds.has(metricId)) throw new LogicServiceError(`Evaluation Suite custom metric is duplicated: ${metricId}`, 400);
      if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) {
        throw new LogicServiceError(`Evaluation Suite custom metric ${metricId} mapping must be an object`, 400);
      }
      const outputId = requiredText(
        (mapping as { outputId?: unknown }).outputId,
        `Evaluation Suite custom metric ${metricId} outputId`
      );
      const output = evaluator.outputs.find((candidateOutput) => candidateOutput.id === outputId);
      if (!output) throw new LogicServiceError(`Evaluator Function ${functionId} has no output ${outputId}`, 400);
      const pathValue = (mapping as { path?: unknown }).path;
      const path = pathValue === undefined ? undefined : requiredText(pathValue, `Evaluation Suite custom metric ${metricId} path`);
      const scalar = output.type === "boolean" || ["number", "double", "float", "integer", "long", "short"].includes(output.type);
      if (!scalar && (output.type !== "object" || !path)) {
        throw new LogicServiceError(
          `Evaluator output ${functionId}.${outputId} must be Boolean, numeric, or an object with a metric path`,
          400
        );
      }
      if (scalar && path) {
        throw new LogicServiceError(`Scalar evaluator output ${functionId}.${outputId} cannot declare a metric path`, 400);
      }
      metricIds.add(metricId);
      return [metricId, { outputId, ...(path ? { path } : {}) }];
    }));
    if (!Object.keys(outputMappings).length) {
      throw new LogicServiceError(`Evaluation Suite custom evaluator ${id} requires at least one output mapping`, 400);
    }
    return { id, functionId, inputMappings, outputMappings };
  });
}

function validatedCustomEvaluatorInputs(
  value: unknown,
  evaluator: LogicFunctionDefinition,
  bindingId: string
): Record<string, LogicEvalCustomEvaluatorInputMapping> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new LogicServiceError(`Evaluation Suite custom evaluator ${bindingId} inputMappings must be an object`, 400);
  }
  const record = value as Record<string, unknown>;
  const declared = new Set(evaluator.inputs.map((input) => input.id));
  const unknown = Object.keys(record).filter((inputId) => !declared.has(inputId));
  if (unknown.length) {
    throw new LogicServiceError(`Evaluation Suite custom evaluator ${bindingId} maps unknown inputs: ${unknown.join(", ")}`, 400);
  }
  const missing = evaluator.inputs.filter((input) => input.required && !(input.id in record)).map((input) => input.id);
  if (missing.length) {
    throw new LogicServiceError(`Evaluation Suite custom evaluator ${bindingId} is missing required inputs: ${missing.join(", ")}`, 400);
  }
  return Object.fromEntries(Object.entries(record).map(([inputId, mapping]) => {
    if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) {
      throw new LogicServiceError(`Evaluation Suite custom evaluator ${bindingId} input ${inputId} mapping is invalid`, 400);
    }
    const candidate = mapping as { kind?: unknown; path?: unknown; value?: unknown };
    if (candidate.kind === "static" && isLogicEvalJsonValue(candidate.value)) {
      return [inputId, { kind: "static" as const, value: structuredClone(candidate.value) }];
    }
    if (candidate.kind === "tested_input" || candidate.kind === "tested_output" || candidate.kind === "expected") {
      return [inputId, {
        kind: candidate.kind,
        path: requiredText(candidate.path, `Evaluation Suite custom evaluator ${bindingId} input ${inputId} path`)
      }];
    }
    throw new LogicServiceError(`Evaluation Suite custom evaluator ${bindingId} input ${inputId} mapping is invalid`, 400);
  }));
}

function validatedCaseDefinitions(value: unknown): NonNullable<LogicEvalSuiteDefinition["caseDefinitions"]> {
  if (!Array.isArray(value)) throw new LogicServiceError("Evaluation Suite test cases must be an array", 400);
  if (value.length > 500) throw new LogicServiceError("Evaluation Suite must not exceed 500 test cases", 400);
  const cases = value.map((candidate, index) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      throw new LogicServiceError(`Evaluation Suite test case ${index + 1} must be an object`, 400);
    }
    const testCase = candidate as NonNullable<LogicEvalSuiteDefinition["caseDefinitions"]>[number];
    const id = requiredText(testCase.id, `Evaluation Suite test case ${index + 1} id`);
    const title = requiredText(typeof testCase.title === "string" ? testCase.title : testCase.title?.default,
      `Evaluation Suite test case ${index + 1} title`);
    if (!testCase.input || typeof testCase.input !== "object" || Array.isArray(testCase.input)) {
      throw new LogicServiceError(`Evaluation Suite test case ${index + 1} input must be an object`, 400);
    }
    if (testCase.expected !== undefined && (
      !testCase.expected || typeof testCase.expected !== "object" || Array.isArray(testCase.expected) || !isLogicEvalJsonValue(testCase.expected)
    )) {
      throw new LogicServiceError(`Evaluation Suite test case ${index + 1} expected values must be a JSON object`, 400);
    }
    if (testCase.mode && !["read_only", "proposal", "auto_execute"].includes(testCase.mode)) {
      throw new LogicServiceError(`Evaluation Suite test case ${index + 1} mode is invalid`, 400);
    }
    if (testCase.expectedStatus && !["queued", "running", "completed", "blocked", "failed"].includes(testCase.expectedStatus)) {
      throw new LogicServiceError(`Evaluation Suite test case ${index + 1} expected status is invalid`, 400);
    }
    return {
      ...testCase,
      id,
      title,
      input: structuredClone(testCase.input),
      ...(testCase.expected ? { expected: structuredClone(testCase.expected) } : {})
    };
  });
  if (new Set(cases.map((testCase) => testCase.id)).size !== cases.length) {
    throw new LogicServiceError("Evaluation Suite test case ids must be unique", 400);
  }
  return cases;
}

export function validateLogicEvalObjectSetCaseSource(
  value: unknown,
  definition: LogicFunctionDefinition
): LogicEvalObjectSetCaseSource {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new LogicServiceError("Evaluation Suite ObjectSet case source must be an object", 400);
  }
  const source = value as LogicEvalObjectSetCaseSource;
  const id = requiredText(source.id, "Evaluation Suite ObjectSet source id");
  const objectTypeId = requiredText(source.objectTypeId, "Evaluation Suite ObjectSet object type");
  if (source.kind !== "object_set") {
    throw new LogicServiceError("Evaluation Suite case source kind must be object_set", 400);
  }
  if (!definition.ontologyBinding.objectTypeIds.includes(objectTypeId)) {
    throw new LogicServiceError(`Evaluation Suite ObjectSet type ${objectTypeId} is not imported by the Function`, 409);
  }
  if (!Number.isInteger(source.limit) || source.limit < 1 || source.limit > 50) {
    throw new LogicServiceError("Evaluation Suite ObjectSet limit must be an integer from 1 to 50", 400);
  }
  const filterError = validatePlatformObjectFilterExpression(source.filterExpression);
  if (filterError) throw new LogicServiceError(`Evaluation Suite ObjectSet filter is invalid: ${filterError}`, 400);
  if (!source.inputMappings || typeof source.inputMappings !== "object" || Array.isArray(source.inputMappings)) {
    throw new LogicServiceError("Evaluation Suite ObjectSet input mappings must be an object", 400);
  }
  const parameters = new Map(definition.inputs.map((parameter) => [parameter.id, parameter]));
  const mappings = Object.fromEntries(Object.entries(source.inputMappings).map(([inputId, mapping]) => {
    const parameter = parameters.get(inputId);
    if (!parameter) throw new LogicServiceError(`Evaluation Suite ObjectSet mapping references unknown Function input ${inputId}`, 400);
    return [inputId, validatedObjectSetValueMapping(mapping, inputId, objectTypeId, definition, parameter)];
  }));
  const expectedMappings = source.expectedMappings === undefined
    ? undefined
    : validatedExpectedMappings(source.expectedMappings, objectTypeId, definition);
  const missingRequired = definition.inputs
    .filter((parameter) => parameter.required && !Object.hasOwn(mappings, parameter.id))
    .map((parameter) => parameter.id);
  if (missingRequired.length) {
    throw new LogicServiceError(`Evaluation Suite ObjectSet mappings omit required Function inputs: ${missingRequired.join(", ")}`, 400);
  }
  return {
    id,
    kind: "object_set",
    objectTypeId,
    limit: source.limit,
    inputMappings: mappings,
    ...(expectedMappings && Object.keys(expectedMappings).length ? { expectedMappings } : {}),
    ...(source.filterExpression ? { filterExpression: source.filterExpression } : {})
  };
}

function validatedExpectedMappings(
  value: unknown,
  objectTypeId: string,
  definition: LogicFunctionDefinition
): Record<string, LogicEvalObjectSetCaseValueMapping> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new LogicServiceError("Evaluation Suite ObjectSet expected mappings must be an object", 400);
  }
  const entries = Object.entries(value);
  if (entries.length > 100) {
    throw new LogicServiceError("Evaluation Suite ObjectSet must not exceed 100 expected mappings", 400);
  }
  return Object.fromEntries(entries.map(([expectedId, mapping]) => {
    const id = requiredText(expectedId, "Evaluation Suite ObjectSet expected column id");
    return [id, validatedObjectSetValueMapping(mapping, `expected.${id}`, objectTypeId, definition)];
  }));
}

function validatedObjectSetValueMapping(
  value: unknown,
  columnId: string,
  objectTypeId: string,
  definition: LogicFunctionDefinition,
  parameter?: LogicFunctionDefinition["inputs"][number]
): LogicEvalObjectSetCaseValueMapping {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new LogicServiceError(`Evaluation Suite ObjectSet mapping ${columnId} must be an object`, 400);
  }
  const mapping = value as LogicEvalObjectSetCaseValueMapping;
  if (mapping.kind === "object") {
    if (parameter && (parameter.type !== "object" || parameter.objectTypeId !== objectTypeId)) {
      throw new LogicServiceError(`Evaluation Suite ObjectSet mapping ${columnId} requires a matching object input`, 400);
    }
    return { kind: "object" };
  }
  if (mapping.kind === "property") {
    return { kind: "property", propertyId: requiredText(mapping.propertyId,
      `Evaluation Suite ObjectSet mapping ${columnId} property`) };
  }
  if (
    mapping.kind === "linked_object"
    || mapping.kind === "linked_object_set"
    || mapping.kind === "linked_property"
    || mapping.kind === "linked_properties"
  ) {
    const linkTypeId = requiredText(mapping.linkTypeId, `Evaluation Suite ObjectSet mapping ${columnId} link type`);
    const linkedObjectTypeId = requiredText(mapping.linkedObjectTypeId,
      `Evaluation Suite ObjectSet mapping ${columnId} linked object type`);
    if (!definition.ontologyBinding.linkTypeIds?.includes(linkTypeId)) {
      throw new LogicServiceError(`Evaluation Suite ObjectSet link ${linkTypeId} is not imported by the Function`, 409);
    }
    if (!definition.ontologyBinding.objectTypeIds.includes(linkedObjectTypeId)) {
      throw new LogicServiceError(`Evaluation Suite linked object type ${linkedObjectTypeId} is not imported by the Function`, 409);
    }
    if (mapping.direction !== "incoming" && mapping.direction !== "outgoing") {
      throw new LogicServiceError(`Evaluation Suite ObjectSet mapping ${columnId} link direction is invalid`, 400);
    }
    const base = { linkTypeId, direction: mapping.direction, linkedObjectTypeId };
    if (mapping.kind === "linked_object") {
      if (parameter && (parameter.type !== "object" || parameter.objectTypeId !== linkedObjectTypeId)) {
        throw new LogicServiceError(`Evaluation Suite ObjectSet mapping ${columnId} requires a matching object input`, 400);
      }
      return { kind: "linked_object", ...base };
    }
    if (mapping.kind === "linked_object_set") {
      if (parameter && (parameter.type !== "object_set" || parameter.objectTypeId !== linkedObjectTypeId)) {
        throw new LogicServiceError(`Evaluation Suite ObjectSet mapping ${columnId} requires a matching object-set input`, 400);
      }
      return { kind: "linked_object_set", ...base, limit: validatedLogicEvalLinkedLimit(mapping.limit, columnId) };
    }
    const propertyId = requiredText(mapping.propertyId,
      `Evaluation Suite ObjectSet mapping ${columnId} linked property`);
    if (mapping.kind === "linked_properties") {
      if (parameter && !["array", "list", "set"].includes(parameter.type)) {
        throw new LogicServiceError(`Evaluation Suite ObjectSet mapping ${columnId} requires an array, list, or set input`, 400);
      }
      return {
        kind: "linked_properties",
        ...base,
        propertyId,
        limit: validatedLogicEvalLinkedLimit(mapping.limit, columnId)
      };
    }
    if (parameter && (parameter.type === "object" || parameter.type === "object_set")) {
      throw new LogicServiceError(`Evaluation Suite ObjectSet mapping ${columnId} requires a primitive input`, 400);
    }
    return { kind: "linked_property", ...base, propertyId };
  }
  if (mapping.kind === "static" && Object.hasOwn(mapping, "value")) {
    if (!isLogicEvalJsonValue(mapping.value)) {
      throw new LogicServiceError(`Evaluation Suite ObjectSet mapping ${columnId} static value must be JSON`, 400);
    }
    return { kind: "static", value: structuredClone(mapping.value) };
  }
  throw new LogicServiceError(`Evaluation Suite ObjectSet mapping ${columnId} is invalid`, 400);
}

export function validateLogicEvalObjectSetCaseSources(
  value: unknown,
  definition: LogicFunctionDefinition
): LogicEvalObjectSetCaseSource[] {
  if (!Array.isArray(value)) {
    throw new LogicServiceError("Evaluation Suite ObjectSet case sources must be an array", 400);
  }
  if (value.length > 20) {
    throw new LogicServiceError("Evaluation Suite must not exceed 20 ObjectSet case sources", 400);
  }
  const sources = value.map((source) => validateLogicEvalObjectSetCaseSource(source, definition));
  if (new Set(sources.map((source) => source.id)).size !== sources.length) {
    throw new LogicServiceError("Evaluation Suite ObjectSet source ids must be unique", 400);
  }
  const total = sources.reduce((count, source) => count + source.limit, 0);
  if (total > 50) {
    throw new LogicServiceError("Evaluation Suite ObjectSet sources must not declare more than 50 cases", 400);
  }
  return sources;
}
