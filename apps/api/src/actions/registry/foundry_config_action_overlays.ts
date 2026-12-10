import type { AgentRiskLevel } from "#shared";
import {parseActionReminder, parseActionPrincipalAssignment, parseActionAutomation, parseActionAgentInput, parseActionAgentLifecycle, parseActionLogicEvidencePolicy} from "#shared/actions";
import type {
  ActionDataConnectionExecutorBinding,
  ActionAuthorizationDefinition,
  ActionBranchingPolicy,
  ActionEffectDefinition,
  ActionExecutionMode,
  ActionFormDefinition,
  ActionMonitoringDefinition,
  ActionMonitoringRuleDefinition,
  ActionParameterDefinition,
  ActionParameterConstraintsDefinition,
  ActionParameterDefaultValueDefinition,
  ActionParameterDropdownDefinition,
  ActionParameterOverrideDefinition,
  ActionParameterType,
  ActionPreflightDefinition,
  ActionPreflightEvidenceRuleDefinition,
  ActionPreflightTrainingContractDefinition,
  ActionTypeDefinition,
  ActionSubmissionConditionDefinition,
  ActionSubmissionCriteriaNodeDefinition,
  ActionSubmissionCriteriaDefinition,
  ActionSubmissionGroupDefinition,
  ActionSubmissionValueDefinition,
  ActionValidationPhase,
  ActionValidationRuleDefinition
} from "#shared/actions";
import type { OntologyObjectTypeId } from "#shared/ontology";
import type { FoundryConfigDraftRecord } from "../../platform/foundry-config/contracts/foundry_config_types.js";

const PARAMETER_TYPES = new Set<ActionParameterType>([
  "string", "number", "boolean", "enum", "file", "attachment", "media_reference",
  "object_ref", "interface_ref", "object_type", "struct", "array"
]);
const EFFECT_KINDS = new Set<ActionEffectDefinition["kind"]>([
  "validate", "create", "update", "delete", "link", "create_link", "delete_link",
  "create_interface", "update_interface", "delete_interface", "create_interface_link", "delete_interface_link",
  "function", "upload", "notify", "webhook", "schedule", "audit", "blocked"
]);
const RISK_LEVELS = new Set<AgentRiskLevel>(["low", "medium", "high"]);
const EXECUTION_MODES = new Set<ActionExecutionMode>(["proposal_only", "dry_run_only", "executor_v0", "blocked"]);
const VALIDATION_PHASES = new Set<ActionValidationPhase>(["proposal", "approval", "dry_run", "execute"]);
const MODEL_STUDIO_TASK_TYPES = new Set(["regression", "classification", "forecasting"] as const);
const MODEL_STUDIO_FRAMEWORKS = new Set(["sklearn", "pytorch", "onnx", "xgboost", "custom"] as const);
const MODEL_STUDIO_SCHEMA_TYPES = new Set(["string", "integer", "double", "boolean", "timestamp"] as const);

type DraftScope = Pick<ActionTypeDefinition, "projectId" | "resourceId" | "resourceType" | "resourceName" | "projectBinding">;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stringField(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = localizedString(record[key]);
    if (value) return value;
  }
  return undefined;
}

function localizedString(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (!isRecord(value)) return undefined;
  return stringValue(value.default) || undefined;
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function stringArrayField(record: Record<string, unknown>, ...keys: string[]): string[] {
  const values: string[] = [];
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) {
      values.push(...value.filter((item): item is string => typeof item === "string"));
    }
  }
  return uniqueStrings(values);
}

function stringRecordField(record: Record<string, unknown>, key: string): Record<string, string> | undefined {
  const value = record[key];
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value).flatMap(([entryKey, entryValue]) => {
    const normalizedKey = entryKey.trim();
    const normalizedValue = stringValue(entryValue);
    return normalizedKey && normalizedValue ? [[normalizedKey, normalizedValue] as const] : [];
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function finiteNumberField(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  return Array.from(new Set(values.map((value) => value?.trim() ?? "").filter(Boolean)));
}

function parameterType(value: unknown): ActionParameterType {
  const candidate = stringValue(value) as ActionParameterType;
  return PARAMETER_TYPES.has(candidate) ? candidate : "string";
}

function effectKind(value: unknown): ActionEffectDefinition["kind"] {
  const candidate = stringValue(value) as ActionEffectDefinition["kind"];
  return EFFECT_KINDS.has(candidate) ? candidate : "audit";
}

function riskLevel(value: unknown): AgentRiskLevel {
  const candidate = stringValue(value) as AgentRiskLevel;
  return RISK_LEVELS.has(candidate) ? candidate : "medium";
}

function executionMode(value: unknown): ActionExecutionMode {
  const candidate = stringValue(value) as ActionExecutionMode;
  return EXECUTION_MODES.has(candidate) ? candidate : "blocked";
}

function validationPhase(value: unknown): ActionValidationPhase {
  const candidate = stringValue(value) as ActionValidationPhase;
  return VALIDATION_PHASES.has(candidate) ? candidate : "proposal";
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function actionDataConnectionExecutorBinding(
  value: unknown
): ActionDataConnectionExecutorBinding | undefined {
  if (!isRecord(value)) return undefined;
  const sourceTypeId = stringField(value, "sourceTypeId");
  const sourceId = stringField(value, "sourceId");
  const objectRef = stringField(value, "objectRef");
  const action = stringField(value, "action");
  const createdObjectTypeId = stringField(value, "createdObjectTypeId");
  if (!sourceTypeId || !sourceId || !objectRef || (action !== "create" && action !== "update")) {
    return undefined;
  }
  const objectStorageVersion = value.objectStorageVersion === "osv2"
    ? value.objectStorageVersion
    : undefined;
  const recordIdParameterId = stringField(value, "recordIdParameterId");
  const expectedRevisionParameterId = stringField(value, "expectedRevisionParameterId");
  const expectedRevisionParameterIdsByObjectParameterId = stringRecordField(
    value,
    "expectedRevisionParameterIdsByObjectParameterId"
  );
  const multiRecordWriteMode = value.multiRecordWriteMode === "partial_with_reconciliation"
    ? value.multiRecordWriteMode
    : undefined;
  return {
    sourceTypeId,
    sourceId,
    objectRef,
    action,
    ...(createdObjectTypeId ? { createdObjectTypeId } : {}),
    ...(objectStorageVersion ? { objectStorageVersion } : {}),
    ...(value.branchWritebackSupported === true ? { branchWritebackSupported: true as const } : {}),
    ...(recordIdParameterId ? { recordIdParameterId } : {}),
    ...(expectedRevisionParameterId ? { expectedRevisionParameterId } : {}),
    ...(expectedRevisionParameterIdsByObjectParameterId
      ? { expectedRevisionParameterIdsByObjectParameterId }
      : {}),
    ...(multiRecordWriteMode ? { multiRecordWriteMode } : {})
  };
}

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback;
}

function percentage(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value < 100 ? value : fallback;
}

function fraction(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return fallback;
  if (value < 1) return value;
  return value < 100 ? value / 100 : fallback;
}

function draftScope(draft: FoundryConfigDraftRecord, payload: Record<string, unknown>): DraftScope {
  const binding = isRecord(payload.projectBinding) ? payload.projectBinding : {};
  const projectId = stringValue(payload.projectId) || stringValue(draft.projectId) || stringValue(binding.projectId);
  if (!projectId) return {};
  const resourceId = stringValue(payload.resourceId) || stringValue(draft.resourceId) || stringValue(binding.resourceId);
  const resourceType = stringValue(payload.resourceType) || stringValue(draft.resourceType) || stringValue(binding.resourceType);
  const resourceName = stringValue(payload.resourceName) || stringValue(draft.resourceName) || stringValue(binding.resourceName);
  return {
    projectId,
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(resourceName ? { resourceName } : {}),
    projectBinding: {
      projectId,
      ...(resourceId ? { resourceId } : {}),
      ...(resourceType ? { resourceType } : {}),
      ...(resourceName ? { resourceName } : {})
    }
  };
}

function actionParameters(payload: Record<string, unknown>): ActionParameterDefinition[] {
  return recordArray(payload.parameters).map((parameter): ActionParameterDefinition | null => {
    const id = stringField(parameter, "id", "name");
    if (!id) return null;
    const objectType = stringField(parameter, "objectType", "objectTypeId");
    const interfaceId = stringField(parameter, "interfaceId");
    const structTypeId = stringField(parameter, "structTypeId");
    const structFields = recordArray(parameter.structFields).flatMap((field) => {
      const fieldId = stringField(field, "id");
      const fieldType = stringField(field, "type");
      if (
        !fieldId
        || !fieldType
        || !["boolean", "date", "double", "geopoint", "integer", "long", "string", "timestamp"].includes(fieldType)
      ) return [];
      return [{
        id: fieldId,
        label: stringField(field, "label") ?? fieldId,
        type: fieldType as NonNullable<ActionParameterDefinition["structFields"]>[number]["type"],
        required: field.required !== false,
        ...(stringField(field, "description") ? { description: stringField(field, "description") } : {}),
        ...(typeof field.min === "number" ? { min: field.min } : {}),
        ...(typeof field.max === "number" ? { max: field.max } : {}),
        ...(typeof field.minLength === "number" ? { minLength: field.minLength } : {}),
        ...(typeof field.maxLength === "number" ? { maxLength: field.maxLength } : {}),
        ...(stringField(field, "pattern") ? { pattern: stringField(field, "pattern") } : {})
      }];
    });
    const allowedObjectTypeIds = stringArrayField(parameter, "allowedObjectTypeIds");
    const enumValues = stringArrayField(parameter, "enumValues", "options");
    const typeClasses = recordArray(parameter.typeClasses).flatMap((typeClass) => {
      const kind = stringField(typeClass, "kind");
      const name = stringField(typeClass, "name", "value");
      return kind && name ? [{ kind, name }] : [];
    });
    return {
      id,
      label: stringField(parameter, "label", "title", "name") ?? id,
      type: parameterType(parameter.type),
      required: booleanValue(parameter.required, false),
      ...(stringField(parameter, "description") ? { description: stringField(parameter, "description") } : {}),
      ...(enumValues.length ? { enumValues } : {}),
      ...(typeof parameter.allowMultiple === "boolean" ? { allowMultiple: parameter.allowMultiple } : {}),
      ...(stringField(parameter, "mediaSourceRid") ? { mediaSourceRid: stringField(parameter, "mediaSourceRid") } : {}),
      ...(objectType ? { objectType } : {}),
      ...(interfaceId ? { interfaceId } : {}),
      ...(structTypeId ? { structTypeId } : {}),
      ...(structFields.length ? { structFields } : {}),
      ...(allowedObjectTypeIds.length ? { allowedObjectTypeIds } : {}),
      ...(typeClasses.length ? { typeClasses } : {}),
      ...(typeof parameter.secret === "boolean" ? { secret: parameter.secret } : {}),
      ...(parameter.inputMode === "user_input" || parameter.inputMode === "multiple_choice" || parameter.inputMode === "read_only"
        ? { inputMode: parameter.inputMode }
        : {}),
      ...(parameter.visibility === "visible" || parameter.visibility === "hidden"
        ? { visibility: parameter.visibility }
        : {}),
      ...(actionParameterDefaultValue(parameter.defaultValue)
        ? { defaultValue: actionParameterDefaultValue(parameter.defaultValue) }
        : {}),
      ...(actionParameterConstraints(parameter.constraints)
        ? { constraints: actionParameterConstraints(parameter.constraints) }
        : {}),
      ...(actionParameterOverrides(parameter.overrides).length
        ? { overrides: actionParameterOverrides(parameter.overrides) }
        : {}),
      ...(actionParameterDropdown(parameter.dropdown)
        ? { dropdown: actionParameterDropdown(parameter.dropdown) }
        : {})
    };
  }).filter((parameter): parameter is ActionParameterDefinition => Boolean(parameter));
}

function actionParameterDropdown(value: unknown): ActionParameterDropdownDefinition | undefined {
  if (!isRecord(value) || value.source !== "object_set") return undefined;
  const objectTypeId = stringField(value, "objectTypeId");
  if (!objectTypeId) return undefined;
  const filters = recordArray(value.filters).flatMap((filter) => {
    const id = stringField(filter, "id");
    const propertyId = stringField(filter, "propertyId");
    const values = recordArray(filter.values).flatMap((entry) => {
      const source = stringField(entry, "source");
      if (source !== "parameter" && source !== "current_user" && source !== "static") return [];
      const parsed: ActionSubmissionValueDefinition = {
        source,
        ...(stringField(entry, "parameterId") ? { parameterId: stringField(entry, "parameterId") } : {}),
        ...(stringField(entry, "propertyId") ? { propertyId: stringField(entry, "propertyId") } : {}),
        ...(stringField(entry, "userAttribute") ? { userAttribute: stringField(entry, "userAttribute") } : {}),
        ...("value" in entry ? { value: entry.value } : {})
      };
      return [parsed];
    });
    return id && propertyId && values.length ? [{ id, propertyId, values }] : [];
  });
  return {
    source: "object_set",
    objectTypeId,
    ...(stringField(value, "valuePropertyId") ? { valuePropertyId: stringField(value, "valuePropertyId") } : {}),
    ...(filters.length ? { filters } : {})
  };
}

function actionParameterDefaultValue(value: unknown): ActionParameterDefaultValueDefinition | undefined {
  if (!isRecord(value)) return undefined;
  const kind = stringField(value, "kind");
  if (!kind || !["static", "object_property", "current_user", "current_time", "current_object"].includes(kind)) {
    return undefined;
  }
  return {
    kind: kind as ActionParameterDefaultValueDefinition["kind"],
    ...("value" in value ? { value: value.value } : {}),
    ...(stringField(value, "objectParameterId") ? { objectParameterId: stringField(value, "objectParameterId") } : {}),
    ...(stringField(value, "propertyId") ? { propertyId: stringField(value, "propertyId") } : {})
  };
}

function actionParameterConstraints(value: unknown): ActionParameterConstraintsDefinition | undefined {
  if (!isRecord(value)) return undefined;
  const min = finiteNumberField(value, "min");
  const max = finiteNumberField(value, "max");
  const minLength = finiteNumberField(value, "minLength");
  const maxLength = finiteNumberField(value, "maxLength");
  const minItems = finiteNumberField(value, "minItems");
  const maxItems = finiteNumberField(value, "maxItems");
  const pattern = stringField(value, "pattern");
  const allowedValues = stringArrayField(value, "allowedValues");
  const constraints: ActionParameterConstraintsDefinition = {
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(minLength !== undefined ? { minLength } : {}),
    ...(maxLength !== undefined ? { maxLength } : {}),
    ...(minItems !== undefined ? { minItems } : {}),
    ...(maxItems !== undefined ? { maxItems } : {}),
    ...(pattern ? { pattern } : {}),
    ...(allowedValues.length ? { allowedValues } : {})
  };
  return Object.keys(constraints).length ? constraints : undefined;
}

function actionSubmissionCondition(value: unknown): ActionSubmissionConditionDefinition | undefined {
  if (!isRecord(value) || !isRecord(value.left) || !isRecord(value.right)) return undefined;
  const id = stringField(value, "id");
  const operator = stringField(value, "operator");
  const operators: ActionSubmissionConditionDefinition["operator"][] = [
    "is", "is_not", "includes", "includes_any", "less_than", "less_than_or_equal",
    "greater_than", "greater_than_or_equal", "matches"
  ];
  const leftSource = stringField(value.left, "source");
  const rightSource = stringField(value.right, "source");
  if (!id || !operator || !operators.includes(operator as ActionSubmissionConditionDefinition["operator"])) return undefined;
  if (!leftSource || !rightSource
    || !["parameter", "current_user", "execution_context", "static"].includes(leftSource)
    || !["parameter", "current_user", "execution_context", "static"].includes(rightSource)) {
    return undefined;
  }
  const valueDefinition = (record: Record<string, unknown>) => ({
    source: stringField(record, "source") as ActionSubmissionConditionDefinition["left"]["source"],
    ...(stringField(record, "parameterId") ? { parameterId: stringField(record, "parameterId") } : {}),
    ...(stringField(record, "propertyId") ? { propertyId: stringField(record, "propertyId") } : {}),
    ...(stringField(record, "userAttribute") ? { userAttribute: stringField(record, "userAttribute") } : {}),
    ...(stringField(record, "executionContextAttribute") === "ontology_scenario"
      ? { executionContextAttribute: "ontology_scenario" as const }
      : {}),
    ...("value" in record ? { value: record.value } : {})
  });
  return {
    id,
    left: valueDefinition(value.left),
    operator: operator as ActionSubmissionConditionDefinition["operator"],
    right: valueDefinition(value.right)
  };
}

function actionParameterOverrides(value: unknown): ActionParameterOverrideDefinition[] {
  return recordArray(value).flatMap((override) => {
    const id = stringField(override, "id");
    if (!id) return [];
    const version = stringField(override, "version");
    const parsedWhen = version === "expression-v1" ? actionSubmissionGroup(override.when, 0) : undefined;
    const legacyCondition = actionSubmissionCondition(override.condition);
    const when = parsedWhen
      ?? (legacyCondition ? {
        id: `${id}-when`,
        kind: "group" as const,
        operator: "all" as const,
        children: [{ kind: "condition" as const, condition: legacyCondition, failureMessage: "" }],
        failureMessage: ""
      } : invalidSubmissionGroup(
        `${id}-invalid-when`,
        "Action parameter override expression is invalid."
      ));
    const expressionCondition = flattenSubmissionConditions(when)[0];
    const condition = expressionCondition ?? legacyCondition ?? invalidSubmissionCondition(`${id}-invalid-condition`);
    return [{
      id,
      version: "expression-v1" as const,
      when,
      condition,
      ...(typeof override.required === "boolean" ? { required: override.required } : {}),
      ...(override.visibility === "visible" || override.visibility === "hidden" ? { visibility: override.visibility } : {}),
      ...(override.inputMode === "user_input" || override.inputMode === "multiple_choice" || override.inputMode === "read_only"
        ? { inputMode: override.inputMode }
        : {}),
      ...(actionParameterDefaultValue(override.defaultValue)
        ? { defaultValue: actionParameterDefaultValue(override.defaultValue) }
        : {}),
      ...(actionParameterConstraints(override.constraints)
        ? { constraints: actionParameterConstraints(override.constraints) }
        : {})
    }];
  });
}

function actionForm(payload: Record<string, unknown>): ActionFormDefinition | undefined {
  const form = isRecord(payload.form) ? payload.form : {};
  const contentOrder = stringArrayField(form, "contentOrder").length
    ? stringArrayField(form, "contentOrder")
    : stringArrayField(payload, "formContentOrder");
  if (!contentOrder.length && !isRecord(payload.form)) return undefined;
  const sections = actionFormSections(form.sections);
  return {
    layout: form.layout === "table" ? "table" : "form",
    contentOrder,
    ...(sections.length ? { sections } : {})
  };
}

function actionFormSections(value: unknown): NonNullable<ActionFormDefinition["sections"]> {
  return recordArray(value).flatMap((section): NonNullable<ActionFormDefinition["sections"]> => {
    const id = stringField(section, "id");
    const title = stringField(section, "title");
    if (!id || !title) return [];
    const overrides = recordArray(section.overrides).flatMap((override) => {
      const overrideId = stringField(override, "id");
      const condition = actionSubmissionCondition(override.condition);
      if (!overrideId || !condition) return [];
      return [{
        id: overrideId,
        condition,
      ...(override.visibility === "visible" || override.visibility === "hidden"
          ? { visibility: override.visibility as "visible" | "hidden" }
          : {}),
        ...(typeof override.collapsed === "boolean" ? { collapsed: override.collapsed } : {})
      }];
    });
    return [{
      id,
      title,
      ...(stringField(section, "description") ? { description: stringField(section, "description") } : {}),
      columns: section.columns === 2 ? 2 as const : 1 as const,
      parameterIds: stringArrayField(section, "parameterIds"),
      ...(stringArrayField(section, "secondColumnParameterIds").length
        ? { secondColumnParameterIds: stringArrayField(section, "secondColumnParameterIds") }
        : {}),
      ...(section.collapsible === true ? { collapsible: true } : {}),
      ...(section.initiallyCollapsed === true ? { initiallyCollapsed: true } : {}),
      ...(section.visibility === "hidden" ? { visibility: "hidden" as const } : {}),
      ...(overrides.length ? { overrides } : {})
    }];
  });
}

function actionSubmissionCriteria(payload: Record<string, unknown>): ActionSubmissionCriteriaDefinition | undefined {
  if (!isRecord(payload.submissionCriteria)) return undefined;
  const criteria = payload.submissionCriteria;
  const conditions = recordArray(criteria.conditions)
    .map(actionSubmissionCondition)
    .filter((condition): condition is ActionSubmissionConditionDefinition => Boolean(condition));
  const scope = stringField(criteria, "scope");
  const submitterMode = stringField(criteria, "submitterMode");
  const submittingActions = stringField(criteria, "submittingActions");
  const version = stringField(criteria, "version");
  const root = version === "expression-v1" ? actionSubmissionGroup(criteria.root, 0) : undefined;
  const expressionConditions = root ? flattenSubmissionConditions(root) : conditions;
  return {
    ...(version === "expression-v1" ? {
      version: "expression-v1" as const,
      root: root ?? invalidSubmissionGroup(
        "invalid-root",
        "Action submission criteria expression is invalid."
      )
    } : {}),
    logic: root?.operator === "any" ? "any" : criteria.logic === "any" ? "any" : "all",
    conditions: expressionConditions,
    failureMessage: root?.failureMessage ?? stringField(criteria, "failureMessage") ?? "",
    ...(scope === "organization" || scope === "group" || scope === "user" ? { scope } : {}),
    ...(submitterMode === "everyone_in_scope" || submitterMode === "specific_submitters" || submitterMode === "object_collaborators"
      ? { submitterMode }
      : {}),
    ...(submittingActions === "visible_to_submitters" || submittingActions === "hidden" ? { submittingActions } : {})
  };
}

function invalidSubmissionCondition(id: string): ActionSubmissionConditionDefinition {
  return {
    id,
    left: { source: "execution_context" },
    operator: "is",
    right: { source: "static", value: true }
  };
}

function invalidSubmissionGroup(id: string, failureMessage: string): ActionSubmissionGroupDefinition {
  return {
    id,
    kind: "group",
    operator: "all",
    children: [{
      kind: "condition",
      condition: invalidSubmissionCondition(`${id}-condition`),
      failureMessage
    }],
    failureMessage
  };
}

function actionSubmissionGroup(value: unknown, depth: number): ActionSubmissionGroupDefinition | undefined {
  if (!isRecord(value) || depth > 16) return undefined;
  const id = stringField(value, "id");
  const operator = stringField(value, "operator");
  if (!id || (operator !== "all" && operator !== "any" && operator !== "none")) return undefined;
  const children = recordArray(value.children).flatMap((child): ActionSubmissionCriteriaNodeDefinition[] => {
    if (child.kind === "group") {
      const group = actionSubmissionGroup(child, depth + 1);
      return group ? [group] : [];
    }
    if (child.kind !== "condition") return [];
    const condition = actionSubmissionCondition(child.condition);
    return condition ? [{
      kind: "condition",
      condition,
      failureMessage: stringField(child, "failureMessage") ?? ""
    }] : [];
  });
  return {
    id,
    kind: "group",
    operator,
    children,
    failureMessage: stringField(value, "failureMessage") ?? ""
  };
}

function flattenSubmissionConditions(root: ActionSubmissionGroupDefinition): ActionSubmissionConditionDefinition[] {
  return root.children.flatMap((node): ActionSubmissionConditionDefinition[] => (
    node.kind === "condition" ? [node.condition] : flattenSubmissionConditions(node)
  ));
}

function actionBranchingPolicy(payload: Record<string, unknown>): ActionBranchingPolicy | undefined {
  if (!isRecord(payload.branching)) return undefined;
  const branching = payload.branching;
  const webhooks = stringField(branching, "webhooks");
  const functionsWithExternalCalls = stringField(branching, "functionsWithExternalCalls");
  const notifications = stringField(branching, "notifications");
  const policy: ActionBranchingPolicy = {
    ...(webhooks === "enabled" ? { webhooks: "enabled" } : { webhooks: "disabled" }),
    ...(functionsWithExternalCalls === "enabled"
      ? { functionsWithExternalCalls: "enabled" }
      : { functionsWithExternalCalls: "blocked" }),
    ...(notifications === "branch_owner" || notifications === "default_recipients"
      ? { notifications }
      : { notifications: "disabled" })
  };
  return policy;
}

function actionMonitoring(payload: Record<string, unknown>): ActionMonitoringDefinition | undefined {
  if (!isRecord(payload.monitoring)) return undefined;
  const rules = recordArray(payload.monitoring.rules).flatMap((rule): ActionMonitoringRuleDefinition[] => {
    const id = stringField(rule, "id");
    const kind = stringField(rule, "kind");
    const windowMinutes = positiveInteger(rule.windowMinutes, 0);
    const severity = stringField(rule, "severity");
    const normalizedSeverity = severity === "info" || severity === "critical" ? severity : "warning";
    if (!id || !windowMinutes) return [];
    if (kind === "duration_p95") {
      const thresholdMs = positiveInteger(rule.thresholdMs, 0);
      return thresholdMs ? [{
        id,
        kind,
        windowMinutes,
        thresholdMs,
        severity: normalizedSeverity,
        enabled: rule.enabled !== false
      }] : [];
    }
    if (kind === "failures") {
      const thresholdCount = positiveInteger(rule.thresholdCount, 0);
      return thresholdCount ? [{
        id,
        kind,
        windowMinutes,
        thresholdCount,
        severity: normalizedSeverity,
        enabled: rule.enabled !== false
      }] : [];
    }
    return [];
  });
  return rules.length ? { rules } : undefined;
}

function actionEffects(payload: Record<string, unknown>): ActionEffectDefinition[] {
  return recordArray(payload.effects).map((effect): ActionEffectDefinition | null => {
    const id = stringField(effect, "id", "name");
    const target = stringField(effect, "target", "objectType", "objectTypeId");
    if (!id || !target) return null;
    return {
      id,
      kind: effectKind(effect.kind),
      target,
      description: stringField(effect, "description") ?? id,
      ...(stringField(effect, "endpoint") ? { endpoint: stringField(effect, "endpoint") } : {}),
      ...(stringField(effect, "objectParameterId") ? { objectParameterId: stringField(effect, "objectParameterId") } : {}),
      ...(actionRulePropertyMappings(effect.propertyMappings).length
        ? { propertyMappings: actionRulePropertyMappings(effect.propertyMappings) }
        : {}),
      ...(actionLinkConfiguration(effect.link) ? { link: actionLinkConfiguration(effect.link) } : {}),
      ...(actionInterfaceConfiguration(effect.interface)
        ? { interface: actionInterfaceConfiguration(effect.interface) }
        : {}),
      ...(actionFunctionConfiguration(effect.function)
        ? { function: actionFunctionConfiguration(effect.function) }
        : {}),
      ...(actionWebhookConfiguration(effect.webhook) ? { webhook: actionWebhookConfiguration(effect.webhook) } : {}),
      ...(actionNotificationConfiguration(effect.notification)
        ? { notification: actionNotificationConfiguration(effect.notification) }
        : {})
    };
  }).filter((effect): effect is ActionEffectDefinition => Boolean(effect));
}

function actionInterfaceConfiguration(value: unknown): ActionEffectDefinition["interface"] {
  if (!isRecord(value)) return undefined;
  const interfaceId = stringField(value, "interfaceId");
  const operation = stringField(value, "operation");
  if (!interfaceId || !operation || !["create", "update", "delete", "create_link", "delete_link"].includes(operation)) {
    return undefined;
  }
  return {
    interfaceId,
    operation: operation as NonNullable<ActionEffectDefinition["interface"]>["operation"],
    implementingObjectTypeIds: stringArrayField(value, "implementingObjectTypeIds"),
    ...(stringField(value, "interfaceReferenceParameterId")
      ? { interfaceReferenceParameterId: stringField(value, "interfaceReferenceParameterId") }
      : {}),
    ...(stringField(value, "objectTypeParameterId")
      ? { objectTypeParameterId: stringField(value, "objectTypeParameterId") }
      : {}),
    ...(stringField(value, "linkConstraintId") ? { linkConstraintId: stringField(value, "linkConstraintId") } : {}),
    ...(stringField(value, "sourceParameterId") ? { sourceParameterId: stringField(value, "sourceParameterId") } : {}),
    ...(stringField(value, "targetParameterId") ? { targetParameterId: stringField(value, "targetParameterId") } : {})
  };
}

function actionLinkConfiguration(value: unknown): ActionEffectDefinition["link"] {
  if (!isRecord(value)) return undefined;
  const linkTypeId = stringField(value, "linkTypeId");
  const sourceObjectTypeId = stringField(value, "sourceObjectTypeId");
  const targetObjectTypeId = stringField(value, "targetObjectTypeId");
  const sourceObjectParameterId = stringField(value, "sourceObjectParameterId");
  const targetObjectParameterId = stringField(value, "targetObjectParameterId");
  if (!linkTypeId || !sourceObjectTypeId || !targetObjectTypeId || !sourceObjectParameterId || !targetObjectParameterId) {
    return undefined;
  }
  return {
    linkTypeId,
    sourceObjectTypeId,
    targetObjectTypeId,
    sourceObjectParameterId,
    targetObjectParameterId
  };
}

function actionFunctionConfiguration(value: unknown): ActionEffectDefinition["function"] {
  if (!isRecord(value)) return undefined;
  const functionId = stringField(value, "functionId");
  const version = stringField(value, "version");
  if (!functionId || !version) return undefined;
  const batch = isRecord(value.batchExecution) && value.batchExecution.enabled === true
    ? {
        enabled: true as const,
        listInputId: stringField(value.batchExecution, "listInputId") ?? "",
        itemMappings: recordArray(value.batchExecution.itemMappings).flatMap((mapping) => {
          const fieldId = stringField(mapping, "fieldId");
          const parameterId = stringField(mapping, "parameterId");
          return fieldId && parameterId ? [{ fieldId, parameterId }] : [];
        })
      }
    : undefined;
  return {
    functionId,
    version,
    ...(stringField(value, "versionRange") ? { versionRange: stringField(value, "versionRange") } : {}),
    autoUpgrade: value.autoUpgrade === true,
    inputMappings: recordArray(value.inputMappings).flatMap((mapping) => {
      const functionInputId = stringField(mapping, "functionInputId");
      const parameterId = stringField(mapping, "parameterId");
      return functionInputId && parameterId ? [{ functionInputId, parameterId }] : [];
    }),
    provenanceObjectTypeIds: stringArrayField(value, "provenanceObjectTypeIds"),
    ...(typeof value.externalCalls === "boolean" ? { externalCalls: value.externalCalls } : {}),
    ...(batch ? { batchExecution: batch } : {})
  };
}

function actionWebhookConfiguration(value: unknown): ActionEffectDefinition["webhook"] {
  if (!isRecord(value)) return undefined;
  const webhookId = stringField(value, "webhookId");
  const mode = stringField(value, "mode");
  if (!webhookId || (mode !== "writeback" && mode !== "side_effect")) return undefined;
  return {
    webhookId,
    mode,
    ...(stringField(value, "inputFunctionId") ? { inputFunctionId: stringField(value, "inputFunctionId") } : {}),
    ...(stringField(value, "inputFunctionVersion")
      ? { inputFunctionVersion: stringField(value, "inputFunctionVersion") }
      : {}),
    ...(typeof value.inputFunctionExternalCalls === "boolean"
      ? { inputFunctionExternalCalls: value.inputFunctionExternalCalls }
      : {}),
    ...(mode === "writeback" ? {
      outputSchema: recordArray(value.outputSchema).flatMap((output) => {
        const id = stringField(output, "id");
        const type = stringField(output, "type");
        const path = stringArrayField(output, "path");
        if (
          !id
          || !path.length
          || !type
          || !["string", "integer", "long", "double", "boolean", "date", "timestamp", "json"].includes(type)
        ) return [];
        return [{
          id,
          path,
          type: type as NonNullable<NonNullable<ActionEffectDefinition["webhook"]>["outputSchema"]>[number]["type"],
          required: output.required === true
        }];
      })
    } : {}),
    inputMappings: recordArray(value.inputMappings).flatMap((mapping) => {
      const inputId = stringField(mapping, "inputId");
      const mapped = actionRulePropertyMappings([{
        propertyId: inputId,
        value: mapping.value
      }])[0];
      return inputId && mapped ? [{ inputId, value: mapped.value }] : [];
    })
  };
}

function actionNotificationConfiguration(value: unknown): ActionEffectDefinition["notification"] {
  if (!isRecord(value)) return undefined;
  const subject = stringField(value, "subject");
  const body = stringField(value, "body");
  const contentFunctionId = stringField(value, "contentFunctionId");
  if ((!subject || !body) && !contentFunctionId) return undefined;
  const recipients = recordArray(value.recipients).flatMap((recipient) => {
    const source = stringField(recipient, "source");
    if (!source || !["static", "parameter", "object_parameter_property", "current_user", "function"].includes(source)) return [];
    return [{
      source: source as NonNullable<ActionEffectDefinition["notification"]>["recipients"][number]["source"],
      ...(stringArrayField(recipient, "userIds").length ? { userIds: stringArrayField(recipient, "userIds") } : {}),
      ...(stringArrayField(recipient, "groupIds").length ? { groupIds: stringArrayField(recipient, "groupIds") } : {}),
      ...(stringField(recipient, "parameterId") ? { parameterId: stringField(recipient, "parameterId") } : {}),
      ...(stringField(recipient, "objectParameterId") ? { objectParameterId: stringField(recipient, "objectParameterId") } : {}),
      ...(stringField(recipient, "objectPropertyId") ? { objectPropertyId: stringField(recipient, "objectPropertyId") } : {}),
      ...(stringField(recipient, "functionId") ? { functionId: stringField(recipient, "functionId") } : {})
    }];
  });
  return {
    recipients,
    ...(subject ? { subject } : {}),
    ...(body ? { body } : {}),
    ...(contentFunctionId ? { contentFunctionId } : {}),
    ...(value.reminder !== undefined ? {reminder: parseActionReminder(value.reminder)} : {}),
    ...(stringField(value, "link") ? { link: stringField(value, "link") } : {}),
    ...(stringField(value, "linkLabel") ? { linkLabel: stringField(value, "linkLabel") } : {})
  };
}

function actionRulePropertyMappings(value: unknown): NonNullable<ActionEffectDefinition["propertyMappings"]> {
  return recordArray(value).flatMap((mapping) => {
    const propertyId = stringField(mapping, "propertyId");
    const ruleValue = isRecord(mapping.value) ? mapping.value : {};
    const source = stringField(ruleValue, "source");
    if (!propertyId || ![
      "parameter",
      "object_parameter_property",
      "static",
      "current_user",
      "current_time",
      "writeback_response",
      "schedule_run_rid"
    ].includes(source ?? "")) {
      return [];
    }
    return [{
      propertyId,
      ...(recordArray(mapping.structFieldMappings).length
        ? {
            structFieldMappings: recordArray(mapping.structFieldMappings).flatMap((fieldMapping) => {
              const propertyFieldId = stringField(fieldMapping, "propertyFieldId");
              const parameterFieldId = stringField(fieldMapping, "parameterFieldId");
              return propertyFieldId && parameterFieldId
                ? [{ propertyFieldId, parameterFieldId }]
                : [];
            })
          }
        : {}),
      value: {
        source: source as NonNullable<ActionEffectDefinition["propertyMappings"]>[number]["value"]["source"],
        ...(stringField(ruleValue, "parameterId") ? { parameterId: stringField(ruleValue, "parameterId") } : {}),
        ...(stringField(ruleValue, "objectParameterId") ? { objectParameterId: stringField(ruleValue, "objectParameterId") } : {}),
        ...(stringField(ruleValue, "objectPropertyId") ? { objectPropertyId: stringField(ruleValue, "objectPropertyId") } : {}),
        ...(stringField(ruleValue, "webhookEffectId") ? { webhookEffectId: stringField(ruleValue, "webhookEffectId") } : {}),
        ...(stringArrayField(ruleValue, "outputPath").length
          ? { outputPath: stringArrayField(ruleValue, "outputPath") }
          : {}),
        ...(stringField(ruleValue, "scheduleEffectId") ? { scheduleEffectId: stringField(ruleValue, "scheduleEffectId") } : {}),
        ...("value" in ruleValue ? { value: ruleValue.value } : {})
      }
    }];
  });
}

function validationRules(payload: Record<string, unknown>): ActionValidationRuleDefinition[] {
  return recordArray(payload.validationRules).map((rule): ActionValidationRuleDefinition | null => {
    const id = stringField(rule, "id", "name");
    const expression = stringField(rule, "expression");
    const message = stringField(rule, "message", "description");
    if (!id || !expression || !message) return null;
    return {
      id,
      phase: validationPhase(rule.phase),
      severity: riskLevel(rule.severity),
      expression,
      message,
      requiredEvidence: stringArrayField(rule, "requiredEvidence", "evidenceRefs")
    };
  }).filter((rule): rule is ActionValidationRuleDefinition => Boolean(rule));
}

function actionAuthorization(payload: Record<string, unknown>): ActionAuthorizationDefinition | undefined {
  if (!isRecord(payload.authorization)) return undefined;
  const authorization = payload.authorization;
  const accessConstraintsRecord = isRecord(authorization.accessConstraints)
    ? authorization.accessConstraints
    : undefined;
  const accessConstraints = accessConstraintsRecord?.enabled === true
    ? {
        enabled: true as const,
        version: (stringField(accessConstraintsRecord, "version") || "invalid") as "read-write-v1",
        read: actionSecurityBoundary(accessConstraintsRecord.read),
        write: actionSecurityBoundary(accessConstraintsRecord.write)
      }
    : undefined;
  const actorMarkingGrants = recordArray(authorization.actorMarkingGrants).flatMap((grant) => {
    const marking = stringField(grant, "marking");
    if (!marking) return [];
    const roles = stringArrayField(grant, "roles");
    const groups = stringArrayField(grant, "groups");
    const permissions = stringArrayField(grant, "permissions");
    if (!roles.length && !groups.length && !permissions.length) return [];
    return [{
      marking,
      ...(roles.length ? { roles } : {}),
      ...(groups.length ? { groups } : {}),
      ...(permissions.length ? { permissions } : {})
    }];
  });
  return {
    allowedRoles: stringArrayField(authorization, "allowedRoles"),
    allowedGroups: stringArrayField(authorization, "allowedGroups"),
    approvalRoles: stringArrayField(authorization, "approvalRoles"),
    approvalGroups: stringArrayField(authorization, "approvalGroups"),
    deniedRoles: stringArrayField(authorization, "deniedRoles"),
    requiredActorMarkings: stringArrayField(authorization, "requiredActorMarkings"),
    allowedObjectMarkings: stringArrayField(authorization, "allowedObjectMarkings"),
    blockedObjectMarkings: stringArrayField(authorization, "blockedObjectMarkings"),
    ...(accessConstraints ? { accessConstraints } : {}),
    ...(actorMarkingGrants.length ? { actorMarkingGrants } : {}),
    notes: stringArrayField(authorization, "notes")
  };
}

function actionSecurityBoundary(value: unknown): NonNullable<
  ActionAuthorizationDefinition["accessConstraints"]
>["read"] {
  const boundary = isRecord(value) ? value : {};
  const classification = isRecord(boundary.classification) ? boundary.classification : {};
  return {
    classification: {
      mode: stringField(classification, "mode") === "any" ? "any" : "all",
      markingIds: stringArrayField(classification, "markingIds")
    },
    mandatoryMarkingIds: stringArrayField(boundary, "mandatoryMarkingIds"),
    organizationIds: stringArrayField(boundary, "organizationIds")
  };
}

function actionPreflight(payload: Record<string, unknown>): ActionPreflightDefinition | undefined {
  if (!isRecord(payload.preflight)) return undefined;
  const preflight = payload.preflight;
  const id = stringField(preflight, "id");
  const version = stringField(preflight, "version");
  const objectParameterId = stringField(preflight, "objectParameterId");
  const evidencePropertyIds = stringArrayField(preflight, "evidencePropertyIds");
  if (!id || !version || !objectParameterId || !evidencePropertyIds.length) return undefined;

  const evidenceRules = recordArray(preflight.evidenceRules).map((rule): ActionPreflightEvidenceRuleDefinition | null => {
    const ruleId = stringField(rule, "id");
    const propertyId = stringField(rule, "propertyId");
    const allowedValues = stringArrayField(rule, "allowedValues");
    const readyMessage = stringField(rule, "readyMessage");
    const blockedMessage = stringField(rule, "blockedMessage");
    if (!ruleId || !propertyId || !allowedValues.length || !readyMessage || !blockedMessage) return null;
    const emptyPropertyIds = stringArrayField(rule, "emptyPropertyIds");
    return {
      id: ruleId,
      propertyId,
      allowedValues,
      ...(emptyPropertyIds.length ? { emptyPropertyIds } : {}),
      readyMessage,
      blockedMessage
    };
  }).filter((rule): rule is ActionPreflightEvidenceRuleDefinition => Boolean(rule));

  const model = isRecord(preflight.model) ? preflight.model : undefined;
  const training = model && isRecord(model.training) ? actionPreflightTrainingContract(model.training) : undefined;
  const resultObjectTypeId = model ? stringField(model, "resultObjectTypeId") : undefined;
  return {
    id,
    version,
    objectParameterId,
    evidencePropertyIds,
    ...(evidenceRules.length ? { evidenceRules } : {}),
    ...(model
      ? {
          model: {
            required: booleanValue(model.required, false),
            ...(resultObjectTypeId ? { resultObjectTypeId } : {}),
            ...(training ? { training } : {})
          }
        }
      : {})
  };
}

function actionPreflightTrainingContract(
  training: Record<string, unknown>
): ActionPreflightTrainingContractDefinition | undefined {
  const required = {
    labelObjectTypeId: stringField(training, "labelObjectTypeId"),
    labelPropertyId: stringField(training, "labelPropertyId"),
    labelContractVersion: stringField(training, "labelContractVersion"),
    labelIdPropertyId: stringField(training, "labelIdPropertyId"),
    sourceObjectIdPropertyId: stringField(training, "sourceObjectIdPropertyId"),
    contractVersionPropertyId: stringField(training, "contractVersionPropertyId"),
    workflowStatusPropertyId: stringField(training, "workflowStatusPropertyId"),
    approvedWorkflowStatus: stringField(training, "approvedWorkflowStatus"),
    proposerPropertyId: stringField(training, "proposerPropertyId"),
    reviewerPropertyId: stringField(training, "reviewerPropertyId"),
    evidenceDigestPropertyId: stringField(training, "evidenceDigestPropertyId"),
    evidenceSnapshotPropertyId: stringField(training, "evidenceSnapshotPropertyId"),
    sourceObjectUpdatedAtPropertyId: stringField(training, "sourceObjectUpdatedAtPropertyId"),
    reviewedAtPropertyId: stringField(training, "reviewedAtPropertyId")
  };
  const allowedLabelValues = stringArrayField(training, "allowedLabelValues");
  const approvedLabelDatasetRecord = isRecord(training.approvedLabelDataset)
    ? training.approvedLabelDataset
    : undefined;
  const approvedLabelDataset = approvedLabelDatasetRecord
    ? {
        resourceId: stringField(approvedLabelDatasetRecord, "resourceId"),
        fileName: stringField(approvedLabelDatasetRecord, "fileName"),
        format: stringField(approvedLabelDatasetRecord, "format")
      }
    : undefined;
  const derivedRecord = approvedLabelDatasetRecord && isRecord(approvedLabelDatasetRecord.derivedDatasets)
    ? approvedLabelDatasetRecord.derivedDatasets
    : undefined;
  const derivedTraining = derivedRecord && isRecord(derivedRecord.training) ? derivedRecord.training : undefined;
  const derivedEvaluation = derivedRecord && isRecord(derivedRecord.evaluation) ? derivedRecord.evaluation : undefined;
  const modelStudioTrainingRecord = derivedRecord && isRecord(derivedRecord.modelStudioTraining)
    ? derivedRecord.modelStudioTraining
    : undefined;
  const modelStudioTaskType = modelStudioTrainingRecord
    ? stringField(modelStudioTrainingRecord, "taskType")
    : undefined;
  const modelStudioFramework = modelStudioTrainingRecord
    ? stringField(modelStudioTrainingRecord, "framework")
    : undefined;
  const modelStudioSchema = modelStudioTrainingRecord
    ? recordArray(modelStudioTrainingRecord.schema).flatMap((field) => {
        const id = stringField(field, "id");
        const label = stringField(field, "label") ?? id;
        const type = stringField(field, "type");
        return id && label && type && MODEL_STUDIO_SCHEMA_TYPES.has(type as never)
          ? [{ id, label, type: type as "string" | "integer" | "double" | "boolean" | "timestamp", required: field.required !== false }]
          : [];
      })
    : [];
  const modelStudioTraining = modelStudioTrainingRecord
    && stringField(modelStudioTrainingRecord, "resourceId")
    && stringField(modelStudioTrainingRecord, "name")
    && MODEL_STUDIO_TASK_TYPES.has(modelStudioTaskType as never)
    && MODEL_STUDIO_FRAMEWORKS.has(modelStudioFramework as never)
    && modelStudioSchema.length
    ? {
        resourceId: stringField(modelStudioTrainingRecord, "resourceId")!,
        name: stringField(modelStudioTrainingRecord, "name")!,
        taskType: modelStudioTaskType as "regression" | "classification" | "forecasting",
        framework: modelStudioFramework as "sklearn" | "pytorch" | "onnx" | "xgboost" | "custom",
        trainSplit: fraction(modelStudioTrainingRecord.trainSplit, 0.8),
        validationSplit: fraction(modelStudioTrainingRecord.validationSplit, 0.2),
        schema: modelStudioSchema
      }
    : undefined;
  const derivedDatasets = derivedRecord && derivedTraining && derivedEvaluation
    ? {
        version: stringField(derivedRecord, "version"),
        partitionStrategy: stringField(derivedRecord, "partitionStrategy"),
        partitionSalt: stringField(derivedRecord, "partitionSalt"),
        featurePropertyIds: stringArrayField(derivedRecord, "featurePropertyIds"),
        evaluationPercent: percentage(derivedRecord.evaluationPercent, 20),
        minimumRecordsPerLabelPerPartition: positiveInteger(derivedRecord.minimumRecordsPerLabelPerPartition, 1),
        training: {
          resourceId: stringField(derivedTraining, "resourceId"),
          fileName: stringField(derivedTraining, "fileName"),
          format: stringField(derivedTraining, "format")
        },
        evaluation: {
          resourceId: stringField(derivedEvaluation, "resourceId"),
          fileName: stringField(derivedEvaluation, "fileName"),
          format: stringField(derivedEvaluation, "format")
        }
      }
    : undefined;
  if (Object.values(required).some((value) => !value) || !allowedLabelValues.length) return undefined;
  return {
    labelObjectTypeId: required.labelObjectTypeId!,
    labelPropertyId: required.labelPropertyId!,
    labelContractVersion: required.labelContractVersion!,
    allowedLabelValues,
    labelIdPropertyId: required.labelIdPropertyId!,
    sourceObjectIdPropertyId: required.sourceObjectIdPropertyId!,
    contractVersionPropertyId: required.contractVersionPropertyId!,
    workflowStatusPropertyId: required.workflowStatusPropertyId!,
    approvedWorkflowStatus: required.approvedWorkflowStatus!,
    proposerPropertyId: required.proposerPropertyId!,
    reviewerPropertyId: required.reviewerPropertyId!,
    evidenceDigestPropertyId: required.evidenceDigestPropertyId!,
    evidenceSnapshotPropertyId: required.evidenceSnapshotPropertyId!,
    sourceObjectUpdatedAtPropertyId: required.sourceObjectUpdatedAtPropertyId!,
    reviewedAtPropertyId: required.reviewedAtPropertyId!,
    ...(approvedLabelDataset?.resourceId && approvedLabelDataset.fileName && approvedLabelDataset.format === "csv"
      ? {
          approvedLabelDataset: {
            resourceId: approvedLabelDataset.resourceId,
            fileName: approvedLabelDataset.fileName,
            format: "csv" as const,
            ...(derivedDatasets?.version
              && derivedDatasets.partitionStrategy === "stratified_source_object_hash"
              && derivedDatasets.partitionSalt
              && derivedDatasets.featurePropertyIds.length
              && derivedDatasets.training.resourceId
              && derivedDatasets.training.fileName
              && derivedDatasets.training.format === "csv"
              && derivedDatasets.evaluation.resourceId
              && derivedDatasets.evaluation.fileName
              && derivedDatasets.evaluation.format === "csv"
              ? {
                  derivedDatasets: {
                    version: derivedDatasets.version!,
                    partitionStrategy: "stratified_source_object_hash" as const,
                    partitionSalt: derivedDatasets.partitionSalt!,
                    featurePropertyIds: derivedDatasets.featurePropertyIds,
                    evaluationPercent: derivedDatasets.evaluationPercent,
                    minimumRecordsPerLabelPerPartition: derivedDatasets.minimumRecordsPerLabelPerPartition,
                    training: {
                      resourceId: derivedDatasets.training.resourceId!,
                      fileName: derivedDatasets.training.fileName!,
                      format: "csv" as const
                    },
                    evaluation: {
                      resourceId: derivedDatasets.evaluation.resourceId!,
                      fileName: derivedDatasets.evaluation.fileName!,
                      format: "csv" as const
                    },
                    ...(modelStudioTraining ? { modelStudioTraining } : {})
                  }
                }
              : {})
          }
        }
      : {}),
    minimumLabeledRecords: positiveInteger(training.minimumLabeledRecords, 2),
    minimumDistinctLabelValues: positiveInteger(training.minimumDistinctLabelValues, 2)
  };
}

export function actionTypeDefinitionFromFoundryConfigDraft(
  draft: FoundryConfigDraftRecord,
  options: { allowSavedDraft?: boolean } = {}
): ActionTypeDefinition | null {
  const allowedStatus = draft.status === "published"
    || (options.allowSavedDraft === true && ["draft", "validated", "in_review"].includes(draft.status));
  if (draft.kind !== "action_type" || !allowedStatus || !isRecord(draft.payload)) return null;
  const payload = draft.payload;
  const id = stringField(payload, "id") ?? draft.draftId;
  const title = stringField(payload, "title", "name", "label") ?? draft.title ?? id;
  if (!id || !title) return null;

  const parameters = actionParameters(payload);
  const effects = actionEffects(payload);
  const ontologyEffects = effects.filter((effect) => effect.kind !== "webhook" && effect.kind !== "notify");
  const objectEffects = ontologyEffects.filter((effect) =>
    !effect.link && !effect.interface && effect.kind !== "create_link" && effect.kind !== "delete_link"
  );
  const linkEndpointObjectTypes = ontologyEffects.flatMap((effect) =>
    effect.link ? [effect.link.sourceObjectTypeId, effect.link.targetObjectTypeId] : []
  );
  const interfaceObjectTypes = ontologyEffects.flatMap((effect) => effect.interface?.implementingObjectTypeIds ?? []);
  const ontology = isRecord(payload.ontology) ? payload.ontology : {};
  const executor = isRecord(payload.executor) ? payload.executor : {};
  const executorFunction = isRecord(executor.function) ? executor.function : {};
  const dataConnectionExecutor = actionDataConnectionExecutorBinding(executor.dataConnection);
  const primaryObjectType = stringField(ontology, "primaryObjectType");
  const affectedObjectTypes = stringArrayField(ontology, "affectedObjectTypes");
  const effectObjectTypes = stringArrayField(ontology, "effectObjectTypes");
  const objectTypes = uniqueStrings([
    ...stringArrayField(payload, "objectTypes"),
    ...stringArrayField(executorFunction, "objectTypeIds"),
    primaryObjectType,
    ...affectedObjectTypes,
    ...effectObjectTypes,
    ...parameters.map((parameter) => parameter.objectType),
    ...objectEffects.map((effect) => effect.target),
    ...linkEndpointObjectTypes,
    ...interfaceObjectTypes
  ]) as OntologyObjectTypeId[];
  const resolvedPrimaryObjectType = primaryObjectType ?? objectTypes[0] ?? "";
  const resolvedAffectedObjectTypes = uniqueStrings([
    ...affectedObjectTypes,
    ...objectTypes
  ]) as OntologyObjectTypeId[];
  const resolvedEffectObjectTypes = uniqueStrings([
    ...effectObjectTypes,
    ...objectEffects.map((effect) => effect.target),
    ...linkEndpointObjectTypes,
    ...interfaceObjectTypes
  ]) as OntologyObjectTypeId[];
  const requiredToolboxes = stringArrayField(payload, "requiredToolboxes", "toolboxes");
  const notes = stringArrayField(executor, "notes");
  const governedTaskId = stringField(executor, "governedTaskId", "taskId");
  const isolation = stringField(executor, "isolation") === "external_worker" ? "external_worker" as const : undefined;
  const authorization = actionAuthorization(payload);
  const modelBinding = isRecord(payload.modelBinding) ? payload.modelBinding : {};
  const modelId = stringField(modelBinding, "modelId");
  const modelVersion = stringField(modelBinding, "modelVersion", "version");
  const modelContractDigest = stringField(modelBinding, "contractDigest");
  const modelResultObjectTypeId = stringField(modelBinding, "resultObjectTypeId", "resultObjectType");
  const preflight = actionPreflight(payload);
  const form = actionForm(payload);
  const submissionCriteria = actionSubmissionCriteria(payload);
  const branching = actionBranchingPolicy(payload);
  const monitoring = actionMonitoring(payload);

  return {
    id,
    version: stringField(payload, "version") ?? "1.0.0",
    title,
    description: stringField(payload, "description") ?? "",
    ...(stringField(payload, "icon") ? { icon: stringField(payload, "icon") } : {}),
    ...(stringField(payload, "iconColor") ? { iconColor: stringField(payload, "iconColor") } : {}),
    ...draftScope(draft, payload),
    operation: stringField(payload, "operation") ?? "unknown",
    objectTypes,
    ontology: {
      primaryObjectType: resolvedPrimaryObjectType,
      affectedObjectTypes: resolvedAffectedObjectTypes,
      effectObjectTypes: resolvedEffectObjectTypes
    },
    riskLevel: riskLevel(payload.riskLevel),
    executionMode: executionMode(payload.executionMode),
    approvalRequired: payload.approvalRequired !== false,
    ...(payload.automaticIntakePolicy && typeof payload.automaticIntakePolicy === "object"
      && !Array.isArray(payload.automaticIntakePolicy)
      ? { automaticIntakePolicy: {
          policyId: stringField(payload.automaticIntakePolicy as Record<string, unknown>, "policyId") ?? "",
          submitterPrincipalId: stringField(payload.automaticIntakePolicy as Record<string, unknown>, "submitterPrincipalId") ?? "",
        } } : {}),
    ...(payload.principalAssignment !== undefined ? {principalAssignment: parseActionPrincipalAssignment(payload.principalAssignment, parameters.map(parameter => parameter.id))} : {}),
    ...(payload.automation !== undefined ? {automation: parseActionAutomation(payload.automation, parameters.map(parameter => parameter.id))} : {}),
    ...(payload.agentInput !== undefined ? {agentInput: parseActionAgentInput(payload.agentInput, parameters.map(parameter => parameter.id))} : {}),
    ...(payload.agentLifecycle !== undefined ? {agentLifecycle: parseActionAgentLifecycle(payload.agentLifecycle, parameters.map(parameter => parameter.id))} : {}),
    ...(payload.logicEvidence !== undefined ? {logicEvidence: parseActionLogicEvidencePolicy(payload.logicEvidence, parameters.map(parameter => parameter.id))} : {}),
    realWriteEnvironmentFlag: stringField(payload, "realWriteEnvironmentFlag") ?? "PLATFORM_REAL_WRITE_ENABLED",
    parameters,
    ...(form ? { form, formContentOrder: form.contentOrder } : {}),
    ...(submissionCriteria ? { submissionCriteria } : {}),
    ...(branching ? { branching } : {}),
    ...(typeof payload.revertButtonAfterSubmission === "boolean"
      ? { revertButtonAfterSubmission: payload.revertButtonAfterSubmission }
      : {}),
    ...(monitoring ? { monitoring } : {}),
    validationRules: validationRules(payload),
    effects,
    requiredToolboxes,
    ...(preflight ? { preflight } : {}),
    ...(modelId && modelVersion && modelContractDigest
      ? {
          modelBinding: {
            modelId,
            modelVersion,
            contractDigest: modelContractDigest,
            ...(modelResultObjectTypeId ? { resultObjectTypeId: modelResultObjectTypeId } : {})
          }
        }
      : {}),
    ...(authorization ? { authorization } : {}),
    executor: {
      name: stringField(executor, "name") ?? stringField(payload, "executorName") ?? "foundry_config",
      supported: booleanValue(executor.supported, false),
      ...(typeof executor.revertSupported === "boolean"
        ? { revertSupported: executor.revertSupported }
        : {}),
      notes: notes.length
        ? notes
        : ["Published Foundry Config action type is available as a registry overlay; executor support is controlled by the action definition."],
      ...(governedTaskId ? { governedTaskId } : {}),
      ...(isolation ? { isolation } : {}),
      ...(dataConnectionExecutor ? { dataConnection: dataConnectionExecutor } : {})
    },
    guardrails: stringArrayField(payload, "guardrails")
  };
}

export function actionTypeDefinitionsFromFoundryConfigDrafts(drafts: unknown[]): ActionTypeDefinition[] {
  return drafts
    .filter((draft): draft is FoundryConfigDraftRecord => isRecord(draft))
    .map((draft) => actionTypeDefinitionFromFoundryConfigDraft(draft))
    .filter((actionType): actionType is ActionTypeDefinition => Boolean(actionType));
}

export function actionTypeDeletionTombstonesFromFoundryConfigDrafts(drafts: unknown[]): Array<{ actionTypeId: string; publishedAt: string }> {
  return drafts.flatMap((draft) => {
    if (!isRecord(draft) || draft.kind !== "ontology" || draft.status !== "published" || !isRecord(draft.payload)) return [];
    const publishedAt = stringValue(draft.publishedAt) || stringValue(draft.updatedAt) || stringValue(draft.createdAt);
    return stringArrayField(draft.payload, "deletedActionTypes").map((actionTypeId) => ({ actionTypeId, publishedAt }));
  });
}
