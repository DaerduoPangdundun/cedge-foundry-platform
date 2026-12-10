import {runtimeAuthorizedActionType} from "../../../actions/registry/service.js";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentValidationField,
  PlatformAgentValidationIssue,
  PlatformAgentValidationResult,
  PlatformAgentValidationSeverity
} from "#shared/agents";
import type { ActionTypeDefinition } from "#shared/actions";
import type { LogicFunctionDefinition } from "#shared/logic";
import type {
  PlatformActionService,
  PlatformLogicService,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformToolService
} from "../../../core/runtime/platform_runtime_services.js";
import { isPlatformAgentSessionScopedToolName } from "../awareness/platform_agent_awareness_tool_names.js";
import { agentOutputContractProfileErrors, nowIso } from "../models/platform_agent_model.js";
import { agentObjectReadAccess } from "../access/platform_agent_object_access.js";

const AGENT_QUERY_OBJECTS_TOOL = "agent.query_objects";
const AGENT_CALL_FUNCTION_TOOL = "agent.call_function";
const AGENT_APPLY_ACTION_TOOL = "agent.apply_action";
const AGENT_UPDATE_APPLICATION_VARIABLE_TOOL = "agent.update_application_variable";

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).map((item) => item.trim())
    : [];
}

function toolBindingObjectTypeIds(config: Record<string, unknown>): string[] {
  return Array.from(new Set([
    stringValue(config.objectTypeId),
    ...stringArray(config.objectTypeIds),
    ...stringArray(config.objectTypes)
  ].filter((value): value is string => Boolean(value))));
}

function toolBindingAllowedObjectTypeIds(config: Record<string, unknown>): string[] {
  return Array.from(new Set([
    ...stringArray(config.allowedObjectTypeIds),
    ...stringArray(config.allowedObjectTypes)
  ].filter((value): value is string => Boolean(value))));
}

function logicDefinitionVisibleForAgent(
  definition: LogicFunctionDefinition,
  draft: PlatformAgentDraftRecord,
  resourceId?: string
): boolean {
  const binding = definition.projectBinding;
  if (binding?.projectId && binding.projectId !== draft.projectId) return false;
  if (resourceId && binding?.resourceId && binding.resourceId !== resourceId) return false;
  return true;
}

function actionProjectId(action: ActionTypeDefinition): string | undefined {
  return action.projectId ?? action.projectBinding?.projectId;
}

function actionAcceptsObjectType(action: ActionTypeDefinition, objectTypeId: string): boolean {
  return action.objectTypes.includes(objectTypeId)
    || action.ontology?.primaryObjectType === objectTypeId
    || (action.ontology?.affectedObjectTypes ?? []).includes(objectTypeId)
    || (action.ontology?.effectObjectTypes ?? []).includes(objectTypeId);
}

async function validateToolBindings(
  draft: PlatformAgentDraftRecord,
  objects: PlatformObjectService | undefined,
  tools: PlatformToolService | undefined,
  actions: PlatformActionService | undefined,
  logic: PlatformLogicService | undefined,
  mode: "draft" | "publish" | "test-run" | "run",
  issues: PlatformAgentValidationIssue[],
  objectAccess?: PlatformObjectSetAccessRequest
): Promise<void> {
  const strict = mode !== "draft";
  const bindings = draft.toolBindings ?? [];
  const evidenceBindings = bindings.filter((binding) => binding.phase === "evidence");
  if (draft.executionMode === "evidence_first" && !evidenceBindings.length) {
    pushValidationIssue(
      issues,
      strict ? "error" : "warning",
      "executionMode",
      "Evidence-first execution requires at least one tool binding assigned to the evidence phase."
    );
  }
  if (draft.executionMode !== "evidence_first" && evidenceBindings.length) {
    pushValidationIssue(
      issues,
      strict ? "error" : "warning",
      "executionMode",
      "Evidence-phase bindings require executionMode 'evidence_first'."
    );
  }
  if (!bindings.length) return;
  const hasObjectSetVariableType = draft.variables.some((variable) => variable.kind === "objectSet" && Boolean(variable.objectTypeId));
  const logicRegistry = logic ? await logic.registry().catch(() => null) : null;
  const needsObjectProviderRegistry = bindings.some((binding) =>
    stringValue(binding.toolName) === AGENT_QUERY_OBJECTS_TOOL &&
    (
      toolBindingObjectTypeIds(recordValue(binding.config)).length > 0 ||
      toolBindingAllowedObjectTypeIds(recordValue(binding.config)).length > 0
    )
  );
  let draftObjectAccess: PlatformObjectSetAccessRequest | undefined;
  try {
    draftObjectAccess = agentObjectReadAccess(
      { actor: objectAccess?.principal?.id },
      { projectId: draft.projectId, resourceId: draft.resourceId, resourceType: draft.resourceType },
      objectAccess
    );
  } catch {
    draftObjectAccess = undefined;
  }
  const objectProviderRegistry = needsObjectProviderRegistry && objects?.providers && draftObjectAccess
    ? await objects.providers({
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType,
        scope: "project"
      }, draftObjectAccess).catch(() => null)
    : null;
  for (const binding of bindings) {
    const toolName = stringValue(binding.toolName);
    if (!toolName) {
      pushValidationIssue(issues, strict ? "error" : "warning", "toolBindings", "Tool binding must declare toolName.");
      continue;
    }
    if (isPlatformAgentSessionScopedToolName(toolName)) {
      continue;
    }
    const descriptor = tools?.describe(toolName);
    if (!descriptor) {
      pushValidationIssue(
        issues,
        tools ? strict ? "error" : "warning" : "warning",
        "toolBindings",
        tools
          ? `Configured Agent Studio tool '${toolName}' is not registered.`
          : `Configured Agent Studio tool '${toolName}' could not be verified because core.tools is unavailable.`,
        toolName
      );
    }
    const config = recordValue(binding.config);
    if (config.searchDefaultOperators !== undefined) {
      const policy = config.searchDefaultOperators;
      const allowed = new Set([...toolBindingObjectTypeIds(config), ...toolBindingAllowedObjectTypeIds(config)]);
      const validRecord = policy !== null && typeof policy === "object" && !Array.isArray(policy);
      if (toolName !== AGENT_QUERY_OBJECTS_TOOL || !validRecord
        || Object.entries(recordValue(policy)).some(([objectTypeId, operator]) =>
          !allowed.has(objectTypeId) || (operator !== "and" && operator !== "or"))) {
        pushValidationIssue(issues, strict ? "error" : "warning", "toolBindings",
          "searchDefaultOperators must map bound or allowed object type IDs to 'and' or 'or' on agent.query_objects.", toolName);
      }
    }
    if (binding.phase === "evidence") {
      if (descriptor?.permission === "write") {
        pushValidationIssue(
          issues,
          strict ? "error" : "warning",
          "toolBindings",
          `Evidence-phase tool '${toolName}' must be read-only.`,
          toolName
        );
      }
      if (
        toolName === AGENT_QUERY_OBJECTS_TOOL &&
        !toolBindingObjectTypeIds(config).length &&
        !toolBindingAllowedObjectTypeIds(config).length
      ) {
        pushValidationIssue(
          issues,
          strict ? "error" : "warning",
          "toolBindings",
          "Evidence-phase object query must declare a fixed or allowed object type.",
          toolName
        );
      }
      if (
        toolName === AGENT_QUERY_OBJECTS_TOOL &&
        !Number.isFinite(Number(config.maxRows ?? config.limit))
      ) {
        pushValidationIssue(
          issues,
          strict ? "error" : "warning",
          "toolBindings",
          "Evidence-phase object query must declare a bounded maxRows or limit.",
          toolName
        );
      }
    }
    if (toolName === AGENT_UPDATE_APPLICATION_VARIABLE_TOOL) {
      const variableId = stringValue(config.variableId);
      const variable = variableId
        ? draft.variables.find((candidate) => candidate.variableId === variableId)
        : undefined;
      if (!variableId || !variable) {
        pushValidationIssue(
          issues,
          strict ? "error" : "warning",
          "toolBindings",
          "Application variable update binding must reference a configured variable before publish or run.",
          toolName
        );
      } else if (variable.accessMode !== "READ_WRITE") {
        pushValidationIssue(
          issues,
          strict ? "error" : "warning",
          "toolBindings",
          `Application variable '${variable.name}' is READ_ONLY and cannot be bound to an update tool.`,
          variable.variableId
        );
      }
    }
    if (toolName === AGENT_CALL_FUNCTION_TOOL && !stringValue(config.functionId)) {
      pushValidationIssue(
        issues,
        strict ? "error" : "warning",
        "toolBindings",
        "Logic function tool binding must declare functionId before publish or run.",
        toolName
      );
    } else if (toolName === AGENT_CALL_FUNCTION_TOOL) {
      const functionId = stringValue(config.functionId);
      const functionResourceId = stringValue(config.functionResourceId) ?? stringValue(config.logicResourceId);
      if (!logicRegistry) {
        pushValidationIssue(
          issues,
          "warning",
          "toolBindings",
          "Logic function binding could not be verified because core.logic is unavailable.",
          toolName
        );
      } else {
        const definition = logicRegistry.functions.find((candidate) => candidate.id === functionId) ?? null;
        if (!definition) {
          pushValidationIssue(
            issues,
            strict ? "error" : "warning",
            "toolBindings",
            `Configured Logic function '${functionId}' is not published or is not visible in the agent project resource scope.`,
            toolName
          );
        } else if (!logicDefinitionVisibleForAgent(definition, draft, functionResourceId)) {
          pushValidationIssue(
            issues,
            strict ? "error" : "warning",
            "toolBindings",
            `Configured Logic function '${functionId}' is outside the agent project resource scope.`,
            toolName
          );
        }
      }
    }
    if (toolName === AGENT_APPLY_ACTION_TOOL) {
      const actionTypeId = stringValue(config.actionTypeId);
      const objectTypeIds = toolBindingObjectTypeIds(config);
      if (!actionTypeId) {
        pushValidationIssue(
          issues,
          strict ? "error" : "warning",
          "toolBindings",
          "Action proposal tool binding must declare actionTypeId before publish or run.",
          toolName
        );
      }
      if (!objectTypeIds.length) {
        pushValidationIssue(
          issues,
          strict ? "error" : "warning",
          "toolBindings",
          "Action proposal tool binding must declare objectTypeId or objectTypeIds before publish or run.",
          toolName
        );
      } else if (actionTypeId) {
        const action = actions && draftObjectAccess ? await runtimeAuthorizedActionType(actions, actionTypeId, {
          projectId: draft.projectId,
          resourceId: draft.resourceId,
          resourceType: draft.resourceType,
          scope: "project"
        }, draftObjectAccess) ?? null : null;
        if (!actions) {
          pushValidationIssue(
            issues,
            "warning",
            "toolBindings",
            "Action proposal binding could not be verified because core.actions is unavailable.",
            toolName
          );
        } else if (!action) {
          pushValidationIssue(
            issues,
            strict ? "error" : "warning",
            "toolBindings",
            `Configured action type '${actionTypeId}' is not registered in the agent project scope.`,
            toolName
          );
        } else {
          const projectId = actionProjectId(action);
          if (projectId && projectId !== draft.projectId) {
            pushValidationIssue(
              issues,
              strict ? "error" : "warning",
              "toolBindings",
              `Configured action type '${actionTypeId}' is outside the agent project scope.`,
              toolName
            );
          }
          for (const objectTypeId of objectTypeIds) {
            if (!actionAcceptsObjectType(action, objectTypeId)) {
              pushValidationIssue(
                issues,
                strict ? "error" : "warning",
                "toolBindings",
                `Configured action type '${actionTypeId}' does not accept ontology object type '${objectTypeId}'.`,
                toolName
              );
            }
          }
        }
      }
    }
    if (
      toolName === AGENT_QUERY_OBJECTS_TOOL &&
      !toolBindingObjectTypeIds(config).length &&
      !toolBindingAllowedObjectTypeIds(config).length &&
      !hasObjectSetVariableType
    ) {
      pushValidationIssue(
        issues,
        "warning",
        "toolBindings",
        "Object query tool binding has no configured object type allowlist; runtime must rely on model-supplied objectTypeIds.",
        toolName
      );
    } else if (toolName === AGENT_QUERY_OBJECTS_TOOL) {
      const objectTypeIds = Array.from(new Set([
        ...toolBindingObjectTypeIds(config),
        ...toolBindingAllowedObjectTypeIds(config)
      ]));
      if (objectTypeIds.length && !objects?.providers) {
        pushValidationIssue(
          issues,
          "warning",
          "toolBindings",
          "Object query tool binding could not be verified because core.objects provider registry is unavailable.",
          toolName
        );
      } else if (objectTypeIds.length && !objectProviderRegistry) {
        pushValidationIssue(
          issues,
          "warning",
          "toolBindings",
          "Object query tool binding could not be verified because the scoped object provider registry failed to load.",
          toolName
        );
      } else if (objectTypeIds.length && objectProviderRegistry) {
        const visibleObjectTypes = new Set(objectProviderRegistry.providers.map((provider) => provider.objectTypeId));
        for (const objectTypeId of objectTypeIds) {
          if (!visibleObjectTypes.has(objectTypeId)) {
            pushValidationIssue(
              issues,
              strict ? "error" : "warning",
              "toolBindings",
              `Configured object query type '${objectTypeId}' is not available in the agent project resource scope or dynamic allowlist.`,
              toolName
            );
          }
        }
      }
    }
  }
}

export function pushValidationIssue(
  issues: PlatformAgentValidationIssue[],
  severity: PlatformAgentValidationSeverity,
  field: PlatformAgentValidationField,
  message: string,
  id?: string
): void {
  issues.push({ severity, field, message, ...(id ? { id } : {}) });
}

export async function validateAgentDraft(
  draft: PlatformAgentDraftRecord,
  objects: PlatformObjectService | undefined,
  tools: PlatformToolService | undefined,
  actions: PlatformActionService | undefined,
  logic: PlatformLogicService | undefined,
  mode: "draft" | "publish" | "test-run" | "run",
  objectAccess?: PlatformObjectSetAccessRequest
): Promise<PlatformAgentValidationResult> {
  const issues: PlatformAgentValidationIssue[] = [];
  let objectSetVariables = 0;
  let savedObjectSets = 0;

  const outputContract = draft.outputContract;
  if (outputContract) {
    for (const error of agentOutputContractProfileErrors(outputContract))
      pushValidationIssue(issues, "error", "outputContract", error);
    if (!outputContract.fields.length) {
      pushValidationIssue(issues, "error", "outputContract", "Structured output contract must declare at least one field.");
    }
    if (outputContract.fields.length > 32) {
      pushValidationIssue(issues, "error", "outputContract", "Structured output contract supports at most 32 fields.");
    }
    const fieldNames = outputContract.fields.map((field) => field.name);
    if (new Set(fieldNames).size !== fieldNames.length) {
      pushValidationIssue(issues, "error", "outputContract", "Structured output contract field names must be unique.");
    }
    for (const field of outputContract.fields) {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/u.test(field.name)) {
        pushValidationIssue(issues, "error", "outputContract", `Structured output field '${field.name}' must be a stable identifier.`);
      }
      if (field.enum?.length && field.type !== "string" && field.type !== "string_array") {
        pushValidationIssue(issues, "error", "outputContract", `Enum values are supported only for string fields ('${field.name}').`);
      }
      if ((field.minLength !== undefined || field.maxLength !== undefined) && field.type !== "string") {
        pushValidationIssue(issues, "error", "outputContract", `Length constraints are supported only for string fields ('${field.name}').`);
      }
      if (field.minLength !== undefined && field.maxLength !== undefined && field.minLength > field.maxLength) {
        pushValidationIssue(issues, "error", "outputContract", `Field '${field.name}' has minLength greater than maxLength.`);
      }
      if (field.minItems !== undefined && field.maxItems !== undefined && field.minItems > field.maxItems) {
        pushValidationIssue(issues, "error", "outputContract", `Field '${field.name}' has minItems greater than maxItems.`);
      }
    }
    const answerField = outputContract.fields.find((field) => field.name === outputContract.answerField);
    if (!answerField || answerField.type !== "string" || answerField.required === false) {
      pushValidationIssue(issues, "error", "outputContract", "Structured output answerField must reference a required string field.");
    }
    for (const displayField of outputContract.displayFields ?? []) {
      if (!fieldNames.includes(displayField)) {
        pushValidationIssue(issues, "error", "outputContract", `Display field '${displayField}' is not declared in the structured output contract.`);
      }
    }
  }

  for (const variable of draft.variables) {
    if (variable.kind !== "objectSet") continue;
    objectSetVariables += 1;
    if (!variable.objectTypeId) {
      pushValidationIssue(issues, "error", "variables", "ObjectSet application variable must declare objectTypeId.", variable.variableId);
    }
    if (!variable.savedObjectSetId) {
      pushValidationIssue(
        issues,
        mode === "draft" ? "warning" : "error",
        "variables",
        "ObjectSet application variable must bind a saved backend ObjectSet before publish or test-run.",
        variable.variableId
      );
      continue;
    }
    if (!objects?.getSavedObjectSet) {
      pushValidationIssue(
        issues,
        "warning",
        "savedObjectSet",
        "Saved ObjectSet existence could not be verified because core.objects is unavailable.",
        variable.savedObjectSetId
      );
      savedObjectSets += 1;
      continue;
    }
    let savedObjectSetAccess: PlatformObjectSetAccessRequest;
    try {
      savedObjectSetAccess = agentObjectReadAccess(
        { actor: objectAccess?.principal?.id },
        { projectId: draft.projectId, resourceId: draft.resourceId, resourceType: draft.resourceType },
        objectAccess
      );
    } catch (error) {
      pushValidationIssue(
        issues,
        mode === "draft" ? "warning" : "error",
        "savedObjectSet",
        `Saved ObjectSet could not be verified in the current principal scope: ${error instanceof Error ? error.message : String(error)}`,
        variable.savedObjectSetId
      );
      continue;
    }
    const response = await objects.getSavedObjectSet(variable.savedObjectSetId, savedObjectSetAccess);
    const saved = response?.objectSet ?? null;
    if (!saved) {
      pushValidationIssue(issues, "error", "savedObjectSet", "Saved ObjectSet reference was not found.", variable.savedObjectSetId);
      continue;
    }
    savedObjectSets += 1;
    if (variable.objectTypeId && saved.objectTypeId && saved.objectTypeId !== variable.objectTypeId) {
      pushValidationIssue(
        issues,
        "error",
        "savedObjectSet",
        `Saved ObjectSet object type '${saved.objectTypeId}' does not match variable object type '${variable.objectTypeId}'.`,
        variable.savedObjectSetId
      );
    }
  }

  await validateToolBindings(draft, objects, tools, actions, logic, mode, issues, objectAccess);

  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.filter((issue) => issue.severity === "warning").length;
  return {
    ok: errors === 0,
    generatedAt: nowIso(),
    summary: {
      variables: draft.variables.length,
      objectSetVariables,
      savedObjectSets,
      errors,
      warnings
    },
    issues
  };
}
