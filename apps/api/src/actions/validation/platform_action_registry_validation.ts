import type { ActionTypeDefinition, ActionTypeRegistryResponse } from "#shared/actions";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { OntologyPropertyDefinition } from "#shared/ontology";
import { ontologyPropertyTypeAcceptsSourceType } from "#shared/ontology";
import type { PlatformToolService } from "../../core/runtime/platform_runtime_services.js";
import { validatePlatformActionAuthorization } from "./platform_action_authorization_validation.js";
import { validatePlatformActionBranching } from "./platform_action_branching_validation.js";
import { validatePlatformActionDataConnectionExecutor } from "./platform_action_data_connection_executor_validation.js";
import { validatePlatformActionSubmissionCriteria } from "./platform_action_submission_criteria_validation.js";
import {
  validatePlatformActionParameterConstraints,
  validatePlatformActionParameterOverride
} from "./platform_action_parameter_override_validation.js";
import {
  actionInterfacePropertiesFromOntology,
  actionStructTypesFromOntology,
  validateActionParameterDefault,
  validateStructParameter,
  validateStructPropertyMappings
} from "./platform_action_schema_validation.js";

export type PlatformActionRegistryValidationField =
  | "actionTypes"
  | "objectTypes"
  | "toolboxes"
  | "parameters"
  | "validationRules"
  | "effects"
  | "ontology"
  | "authorization"
  | "submissionCriteria"
  | "branching"
  | "executor"
  | "monitoring"
  | "governance";

export interface PlatformActionRegistryValidationIssue {
  severity: "error" | "warning";
  field: PlatformActionRegistryValidationField;
  value: string;
  actionTypeId?: string;
  message: string;
}

export interface PlatformActionRegistryValidationResult {
  ok: boolean;
  generatedAt: string;
  summary: {
    actionTypes: number;
    errors: number;
    warnings: number;
  };
  issues: PlatformActionRegistryValidationIssue[];
}

export interface PlatformActionTypeDefinitionValidationOptions {
  knownActionTypeIds?: Iterable<string>;
  objectTypeIds?: Iterable<string>;
  objectTypePropertyIds?: ReadonlyMap<string, Iterable<string>>;
  objectTypeProperties?: ReadonlyMap<string, Iterable<OntologyPropertyDefinition>>;
  interfaceProperties?: ReadonlyMap<string, Iterable<OntologyPropertyDefinition>>;
  structTypes?: ReadonlyMap<string, ReadonlyMap<string, string>>;
  interfaceIds?: Iterable<string>;
  toolboxIds?: Iterable<string>;
  requireOperationMatchesId?: boolean;
}

export interface PlatformActionRegistryValidationContext {
  knownActionTypeIds?: Iterable<string>;
  ontology?: OntologyRegistryResponse;
  tools?: PlatformToolService;
  toolboxIds?: Iterable<string>;
  requireOperationMatchesId?: boolean;
}

export function validatePlatformActionRegistry(
  registry: ActionTypeRegistryResponse,
  context: PlatformActionRegistryValidationContext = {}
): PlatformActionRegistryValidationResult {
  const result = validatePlatformActionTypeDefinitions(registry.actionTypes, {
    knownActionTypeIds: context.knownActionTypeIds,
    objectTypeIds: context.ontology?.objectTypes.map((item) => item.id),
    objectTypePropertyIds: context.ontology
      ? new Map(context.ontology.objectTypes.map((item) => [
          item.id,
          item.properties.map((property) => property.id)
        ]))
      : undefined,
    objectTypeProperties: context.ontology
      ? new Map(context.ontology.objectTypes.map((item) => [item.id, item.properties]))
      : undefined,
    interfaceProperties: context.ontology
      ? actionInterfacePropertiesFromOntology(context.ontology)
      : undefined,
    structTypes: context.ontology ? actionStructTypesFromOntology(context.ontology) : undefined,
    interfaceIds: context.ontology?.interfaces?.map((item) => item.id),
    toolboxIds: context.toolboxIds ?? context.tools?.listToolboxes().map((item) => item.id),
    requireOperationMatchesId: context.requireOperationMatchesId
  });
  const issues = [
    ...result.issues,
    ...registry.configuration.validation.errors.map((message): PlatformActionRegistryValidationIssue => ({
      severity: "error",
      field: "governance",
      value: registry.configuration.files.map((file) => file.path).join(","),
      message
    }))
  ];
  return actionValidationResult(registry.actionTypes.length, issues);
}

export function validatePlatformActionTypeDefinitions(
  actionTypes: ActionTypeDefinition[],
  options: PlatformActionTypeDefinitionValidationOptions = {}
): PlatformActionRegistryValidationResult {
  const knownActionTypeIds = options.knownActionTypeIds ? new Set(options.knownActionTypeIds) : undefined;
  const objectTypeIds = options.objectTypeIds ? new Set(options.objectTypeIds) : undefined;
  const objectTypePropertyIds = options.objectTypePropertyIds
    ? new Map([...options.objectTypePropertyIds].map(([objectTypeId, propertyIds]) => [
        objectTypeId,
        new Set(propertyIds)
      ]))
    : undefined;
  const objectTypeProperties = options.objectTypeProperties
    ? new Map([...options.objectTypeProperties].map(([objectTypeId, properties]) => [
        objectTypeId,
        new Map([...properties].map((property) => [property.id, property]))
      ]))
    : undefined;
  const interfaceProperties = options.interfaceProperties
    ? new Map([...options.interfaceProperties].map(([interfaceId, properties]) => [
        interfaceId,
        new Map([...properties].map((property) => [property.id, property]))
      ]))
    : undefined;
  const structTypes = options.structTypes;
  const interfaceIds = options.interfaceIds ? new Set(options.interfaceIds) : undefined;
  const toolboxIds = options.toolboxIds ? new Set(options.toolboxIds) : undefined;
  const requireOperationMatchesId = options.requireOperationMatchesId ?? false;
  const issues: PlatformActionRegistryValidationIssue[] = [];

  for (const duplicate of duplicateActionTypeIdentities(actionTypes)) {
    issues.push(issue("error", "actionTypes", duplicate.label, `Duplicate ActionType id: ${duplicate.label}`));
  }

  for (const actionType of actionTypes) {
    const actionTypeId = actionType.id;
    if (knownActionTypeIds && !knownActionTypeIds.has(actionType.id)) {
      issues.push(issue("error", "actionTypes", actionType.id, `Unknown ActionType id: ${actionType.id}`, actionTypeId));
    }
    if (requireOperationMatchesId && actionType.operation !== actionType.id) {
      issues.push(issue("error", "actionTypes", actionType.id, `ActionType ${actionType.id} operation must match id.`, actionTypeId));
    }
    if (!actionType.version) {
      issues.push(issue("error", "actionTypes", actionType.id, `ActionType ${actionType.id} is missing version.`, actionTypeId));
    }
    if (!actionType.title) {
      issues.push(issue("error", "actionTypes", actionType.id, `ActionType ${actionType.id} is missing title.`, actionTypeId));
    }
    if (!actionType.parameters.length) {
      issues.push(issue("warning", "parameters", actionType.id, `ActionType ${actionType.id} has no parameter definitions.`, actionTypeId));
    }
    if (!actionType.validationRules.length) {
      issues.push(issue("warning", "validationRules", actionType.id, `ActionType ${actionType.id} has no validation rules.`, actionTypeId));
    }
    if (!actionType.effects.length) {
      issues.push(issue("warning", "effects", actionType.id, `ActionType ${actionType.id} has no effects.`, actionTypeId));
    }
    if (!actionType.ontology.primaryObjectType) {
      issues.push(issue("error", "ontology", actionType.id, `ActionType ${actionType.id} is missing ontology.primaryObjectType.`, actionTypeId));
    }
    if (actionType.revertButtonAfterSubmission && actionType.executor?.revertSupported !== true) {
      issues.push(issue(
        "error",
        "executor",
        actionType.executor?.name ?? actionType.id,
        `ActionType ${actionType.id} cannot enable Action revert without an explicitly version-aware revert executor.`,
        actionTypeId
      ));
    }
    issues.push(...validatePlatformActionBranching(actionType));
    issues.push(...validatePlatformActionSubmissionCriteria(actionType).map((entry) => issue(
      entry.severity,
      "submissionCriteria",
      entry.value,
      entry.message,
      actionTypeId
    )));

    for (const duplicate of duplicateIds(actionType.parameters.map((item) => item.id))) {
      issues.push(issue("error", "parameters", duplicate, `ActionType ${actionType.id} has duplicate parameter id: ${duplicate}`, actionTypeId));
    }
    const parametersById = new Map(actionType.parameters.map((parameter) => [parameter.id, parameter]));
    const configuredParameterOrder = actionType.form?.contentOrder ?? actionType.formContentOrder ?? [];
    const parameterOrder = [
      ...configuredParameterOrder.filter((parameterId) => parametersById.has(parameterId)),
      ...actionType.parameters.map((parameter) => parameter.id)
        .filter((parameterId) => !configuredParameterOrder.includes(parameterId))
    ];
    const parameterIndexes = new Map(parameterOrder.map((parameterId, index) => [parameterId, index]));
    const formSections = actionType.form?.sections ?? [];
    for (const duplicate of duplicateIds(formSections.map((section) => section.id))) {
      issues.push(issue("error", "parameters", duplicate, `ActionType ${actionType.id} has duplicate form section id: ${duplicate}`, actionTypeId));
    }
    const sectionParameterIds = formSections.flatMap((section) => section.parameterIds);
    for (const duplicate of duplicateIds(sectionParameterIds)) {
      issues.push(issue(
        "error",
        "parameters",
        duplicate,
        `ActionType ${actionType.id} assigns parameter ${duplicate} to more than one form section.`,
        actionTypeId
      ));
    }
    for (const section of formSections) {
      if (!section.title.trim()) {
        issues.push(issue("error", "parameters", section.id, `ActionType ${actionType.id} form section ${section.id} requires a title.`, actionTypeId));
      }
      for (const parameterId of section.parameterIds) {
        if (!parametersById.has(parameterId)) {
          issues.push(issue(
            "error",
            "parameters",
            parameterId,
            `ActionType ${actionType.id} form section ${section.id} references unknown parameter ${parameterId}.`,
            actionTypeId
          ));
        }
      }
      const secondColumnIds = section.secondColumnParameterIds ?? [];
      if (section.columns !== 2 && secondColumnIds.length) {
        issues.push(issue(
          "error",
          "parameters",
          section.id,
          `ActionType ${actionType.id} form section ${section.id} cannot assign a second column when configured for one column.`,
          actionTypeId
        ));
      }
      for (const parameterId of secondColumnIds) {
        if (!section.parameterIds.includes(parameterId)) {
          issues.push(issue(
            "error",
            "parameters",
            parameterId,
            `ActionType ${actionType.id} form section ${section.id} assigns unknown section parameter ${parameterId} to column two.`,
            actionTypeId
          ));
        }
      }
      for (const duplicate of duplicateIds((section.overrides ?? []).map((override) => override.id))) {
        issues.push(issue(
          "error",
          "parameters",
          duplicate,
          `ActionType ${actionType.id} form section ${section.id} has duplicate override id: ${duplicate}.`,
          actionTypeId
        ));
      }
      const sectionCanHide = section.visibility === "hidden"
        || (section.overrides ?? []).some((override) => override.visibility === "hidden");
      if (sectionCanHide) {
        for (const parameterId of section.parameterIds) {
          const parameter = parametersById.get(parameterId);
          const hasGovernedDefault = Boolean(
            parameter?.defaultValue
            || parameter?.overrides?.some((override) => override.defaultValue)
          );
          if (parameter?.required && !hasGovernedDefault) {
            issues.push(issue(
              "error",
              "parameters",
              parameterId,
              `ActionType ${actionType.id} form section ${section.id} can hide required parameter ${parameterId} without a governed default.`,
              actionTypeId
            ));
          }
        }
      }
      for (const override of section.overrides ?? []) {
        for (const value of [override.condition.left, override.condition.right]) {
          if (value.source === "parameter" && (!value.parameterId || !parametersById.has(value.parameterId))) {
            issues.push(issue(
              "error",
              "parameters",
              value.parameterId ?? override.id,
              `ActionType ${actionType.id} form section ${section.id} override ${override.id} references an unknown condition parameter.`,
              actionTypeId
            ));
          } else if (value.source === "parameter" && value.parameterId) {
            const firstSectionParameterIndex = Math.min(
              ...section.parameterIds
                .map((parameterId) => parameterIndexes.get(parameterId))
                .filter((index): index is number => index !== undefined)
            );
            const dependencyIndex = parameterIndexes.get(value.parameterId);
            if (Number.isFinite(firstSectionParameterIndex)
              && dependencyIndex !== undefined
              && dependencyIndex >= firstSectionParameterIndex) {
              issues.push(issue(
                "error",
                "parameters",
                value.parameterId,
                `ActionType ${actionType.id} form section ${section.id} override ${override.id} may reference only parameters above the section.`,
                actionTypeId
              ));
            }
          }
        }
      }
    }
    for (const parameter of actionType.parameters) {
      validateStructParameter(actionType, parameter, structTypes, issues);
      const typeClassKeys = (parameter.typeClasses ?? []).map(({ kind, name }) => (
        `${kind.trim().toLowerCase()}:${name.trim().toLowerCase()}`
      ));
      if ((parameter.typeClasses ?? []).some(({ kind, name }) => !kind.trim() || !name.trim())
        || new Set(typeClassKeys).size !== typeClassKeys.length) {
        issues.push(issue(
          "error",
          "parameters",
          parameter.id,
          `ActionType ${actionType.id} parameter ${parameter.id} has invalid or duplicate type classes.`,
          actionTypeId
        ));
      }
      const geoTypeClasses = typeClassKeys.filter((key) => key.startsWith("geo:"));
      if (geoTypeClasses.some((key) => (
        ["geo:geopoint", "geo:geojson"].includes(key) && parameter.type !== "string"
      ))) {
        issues.push(issue(
          "error",
          "parameters",
          parameter.id,
          `ActionType ${actionType.id} geo point and GeoJSON parameters must use the string type.`,
          actionTypeId
        ));
      }
      if (geoTypeClasses.some((key) => (
        ["geo:latitude", "geo:longitude"].includes(key) && parameter.type !== "number"
      ))) {
        issues.push(issue(
          "error",
          "parameters",
          parameter.id,
          `ActionType ${actionType.id} latitude and longitude parameters must use the number type.`,
          actionTypeId
        ));
      }
      if (parameter.type === "file") {
        issues.push(issue(
          "warning",
          "parameters",
          parameter.id,
          `ActionType ${actionType.id} parameter ${parameter.id} uses the legacy file type; use attachment or media_reference.`,
          actionTypeId
        ));
      }
      if (parameter.allowMultiple && parameter.type !== "attachment") {
        issues.push(issue(
          "error",
          "parameters",
          parameter.id,
          `ActionType ${actionType.id} parameter ${parameter.id} may allow multiple files only for attachment parameters.`,
          actionTypeId
        ));
      }
      if (parameter.type === "media_reference" && !parameter.mediaSourceRid?.trim()) {
        issues.push(issue(
          "error",
          "parameters",
          parameter.id,
          `ActionType ${actionType.id} media parameter ${parameter.id} requires a governed Media Set RID.`,
          actionTypeId
        ));
      }
      if (parameter.type === "attachment" || parameter.type === "media_reference") {
        const mappings = actionType.effects.flatMap((effect) =>
          (effect.propertyMappings ?? [])
            .filter((mapping) =>
              mapping.value.source === "parameter"
              && mapping.value.parameterId === parameter.id
            )
            .map((mapping) => ({ effect, mapping }))
        );
        if (!mappings.length) {
          issues.push(issue(
            "error",
            "parameters",
            parameter.id,
            `ActionType ${actionType.id} ${parameter.type} parameter ${parameter.id} must map to an Ontology property.`,
            actionTypeId
          ));
        }
        for (const { effect, mapping } of mappings) {
          const createReturnsAuthoritativeId = actionType.executor?.name === "data_connection_writeback"
            && actionType.executor.dataConnection?.action === "create"
            && actionType.executor.dataConnection.createdObjectTypeId === effect.target;
          if (
            parameter.type === "attachment"
            && effect.kind === "create"
            && !createReturnsAuthoritativeId
          ) {
            issues.push(issue(
              "error",
              "parameters",
              parameter.id,
              `ActionType ${actionType.id} attachment parameter ${parameter.id} cannot target a create rule until its executor returns the authoritative created object ID.`,
              actionTypeId
            ));
          }
          const property = objectTypeProperties?.get(effect.target)?.get(mapping.propertyId);
          if (!property) continue;
          const validAttachment = parameter.type === "attachment"
            && (parameter.allowMultiple
              ? property.type === "array" && property.arrayItemType === "attachment"
              : property.type === "attachment");
          const validMedia = parameter.type === "media_reference"
            && property.type === "media_reference"
            && property.mediaSourceRid === parameter.mediaSourceRid;
          if (!validAttachment && !validMedia) {
            issues.push(issue(
              "error",
              "parameters",
              mapping.propertyId,
              parameter.type === "attachment"
                ? `ActionType ${actionType.id} attachment parameter ${parameter.id} does not match ${effect.target}.${mapping.propertyId} cardinality and attachment type.`
                : `ActionType ${actionType.id} media parameter ${parameter.id} must match the Media Set RID on ${effect.target}.${mapping.propertyId}.`,
              actionTypeId
            ));
          }
        }
      }
      validateActionParameterDefault(
        actionType,
        parameter.id,
        parameter.defaultValue,
        parametersById,
        objectTypePropertyIds,
        issues
      );
      issues.push(...validatePlatformActionParameterConstraints(actionType, parameter, parameter.constraints));
      for (const duplicate of duplicateIds((parameter.overrides ?? []).map((override) => override.id))) {
        issues.push(issue(
          "error",
          "parameters",
          duplicate,
          `ActionType ${actionType.id} parameter ${parameter.id} has duplicate override id: ${duplicate}`,
          actionTypeId
        ));
      }
      for (const override of parameter.overrides ?? []) {
        validateActionParameterDefault(
          actionType,
          `${parameter.id} override ${override.id}`,
          override.defaultValue,
          parametersById,
          objectTypePropertyIds,
          issues
        );
        issues.push(...validatePlatformActionParameterOverride(
          actionType,
          parameter,
          override,
          parametersById,
          parameterIndexes
        ));
      }
      const dropdown = parameter.dropdown;
      if (dropdown) {
        if (objectTypeIds && !objectTypeIds.has(dropdown.objectTypeId)) {
          issues.push(issue(
            "error",
            "parameters",
            dropdown.objectTypeId,
            `ActionType ${actionType.id} parameter ${parameter.id} dropdown references unknown object type: ${dropdown.objectTypeId}`,
            actionTypeId
          ));
        }
        if ((parameter.type === "object_ref" || parameter.type === "interface_ref")
          && parameter.objectType
          && parameter.objectType !== dropdown.objectTypeId) {
          issues.push(issue(
            "error",
            "parameters",
            dropdown.objectTypeId,
            `ActionType ${actionType.id} parameter ${parameter.id} dropdown object type must match the parameter object type.`,
            actionTypeId
          ));
        }
        if (parameter.type !== "object_ref" && parameter.type !== "interface_ref" && !dropdown.valuePropertyId) {
          issues.push(issue(
            "error",
            "parameters",
            parameter.id,
            `ActionType ${actionType.id} parameter ${parameter.id} object-set dropdown requires valuePropertyId.`,
            actionTypeId
          ));
        }
        const dropdownPropertyIds = objectTypePropertyIds?.get(dropdown.objectTypeId);
        for (const propertyId of [
          ...(dropdown.valuePropertyId ? [dropdown.valuePropertyId] : []),
          ...(dropdown.filters ?? []).map((filter) => filter.propertyId)
        ]) {
          if (dropdownPropertyIds && !dropdownPropertyIds.has(propertyId)) {
            issues.push(issue(
              "error",
              "parameters",
              propertyId,
              `ActionType ${actionType.id} parameter ${parameter.id} dropdown references unknown property ${dropdown.objectTypeId}.${propertyId}.`,
              actionTypeId
            ));
          }
        }
        for (const duplicate of duplicateIds((dropdown.filters ?? []).map((filter) => filter.id))) {
          issues.push(issue(
            "error",
            "parameters",
            duplicate,
            `ActionType ${actionType.id} parameter ${parameter.id} has duplicate dropdown filter id: ${duplicate}`,
            actionTypeId
          ));
        }
        for (const filter of dropdown.filters ?? []) {
          if (!filter.values.length) {
            issues.push(issue(
              "error",
              "parameters",
              filter.id,
              `ActionType ${actionType.id} parameter ${parameter.id} dropdown filter ${filter.id} requires at least one value.`,
              actionTypeId
            ));
          }
          for (const value of filter.values) {
            if (value.source !== "parameter") continue;
            const sourceParameter = value.parameterId ? parametersById.get(value.parameterId) : undefined;
            if (!sourceParameter) {
              issues.push(issue(
                "error",
                "parameters",
                value.parameterId ?? filter.id,
                `ActionType ${actionType.id} parameter ${parameter.id} dropdown filter ${filter.id} references an unknown parameter.`,
                actionTypeId
              ));
              continue;
            }
            if (parameterIndexes.get(sourceParameter.id)! >= parameterIndexes.get(parameter.id)!) {
              issues.push(issue(
                "error",
                "parameters",
                sourceParameter.id,
                `ActionType ${actionType.id} parameter ${parameter.id} dropdown filter ${filter.id} may reference only parameters above it in the form order.`,
                actionTypeId
              ));
            }
            if (value.propertyId) {
              const sourceObjectTypeId = sourceParameter.objectType;
              const sourcePropertyIds = sourceObjectTypeId
                ? objectTypePropertyIds?.get(sourceObjectTypeId)
                : undefined;
              if (sourceParameter.type !== "object_ref" && sourceParameter.type !== "interface_ref") {
                issues.push(issue(
                  "error",
                  "parameters",
                  sourceParameter.id,
                  `ActionType ${actionType.id} parameter ${parameter.id} dropdown filter ${filter.id} property source must be an object parameter.`,
                  actionTypeId
                ));
              } else if (sourcePropertyIds && !sourcePropertyIds.has(value.propertyId)) {
                issues.push(issue(
                  "error",
                  "parameters",
                  value.propertyId,
                  `ActionType ${actionType.id} parameter ${parameter.id} dropdown filter ${filter.id} references unknown source property ${sourceObjectTypeId}.${value.propertyId}.`,
                  actionTypeId
                ));
              }
            }
          }
        }
      }
    }
    for (const duplicate of duplicateIds(actionType.validationRules.map((item) => item.id))) {
      issues.push(issue("error", "validationRules", duplicate, `ActionType ${actionType.id} has duplicate validation rule id: ${duplicate}`, actionTypeId));
    }
    for (const duplicate of duplicateIds(actionType.effects.map((item) => item.id))) {
      issues.push(issue("error", "effects", duplicate, `ActionType ${actionType.id} has duplicate effect id: ${duplicate}`, actionTypeId));
    }
    for (const duplicate of duplicateIds((actionType.monitoring?.rules ?? []).map((item) => item.id))) {
      issues.push(issue("error", "monitoring", duplicate, `ActionType ${actionType.id} has duplicate monitor rule id: ${duplicate}`, actionTypeId));
    }
    for (const rule of actionType.monitoring?.rules ?? []) {
      if (!rule.id.trim() || !Number.isInteger(rule.windowMinutes) || rule.windowMinutes <= 0) {
        issues.push(issue("error", "monitoring", rule.id, `ActionType ${actionType.id} monitor ${rule.id || "unnamed"} requires an id and a positive whole-minute window.`, actionTypeId));
      }
      if (rule.kind === "duration_p95"
        ? !Number.isInteger(rule.thresholdMs) || rule.thresholdMs <= 0
        : !Number.isInteger(rule.thresholdCount) || rule.thresholdCount <= 0) {
        issues.push(issue("error", "monitoring", rule.id, `ActionType ${actionType.id} monitor ${rule.id || "unnamed"} requires a positive threshold.`, actionTypeId));
      }
    }

    for (const objectType of actionType.objectTypes) {
      if (objectTypeIds && !objectTypeIds.has(objectType)) {
        issues.push(issue("error", "objectTypes", objectType, `ActionType ${actionType.id} references unknown object type: ${objectType}`, actionTypeId));
      }
    }
    if (!actionType.objectTypes.includes(actionType.ontology.primaryObjectType)) {
      issues.push(issue("error", "ontology", actionType.ontology.primaryObjectType, `ActionType ${actionType.id} ontology.primaryObjectType must be listed in objectTypes.`, actionTypeId));
    }
    for (const objectType of actionType.ontology.affectedObjectTypes) {
      if (objectTypeIds && !objectTypeIds.has(objectType)) {
        issues.push(issue("error", "objectTypes", objectType, `ActionType ${actionType.id} ontology references unknown affected object type: ${objectType}`, actionTypeId));
      }
    }
    for (const objectType of actionType.objectTypes) {
      if (!actionType.ontology.affectedObjectTypes.includes(objectType)) {
        issues.push(issue("error", "ontology", objectType, `ActionType ${actionType.id} object type ${objectType} is missing from ontology.affectedObjectTypes.`, actionTypeId));
      }
    }
    if (new Set(actionType.ontology.effectObjectTypes).size > 50) {
      issues.push(issue(
        "error",
        "effects",
        actionType.id,
        `ActionType ${actionType.id} exceeds the 50 object type edit limit.`,
        actionTypeId
      ));
    }
    const writebackWebhooks = actionType.effects.filter((effect) =>
      effect.kind === "webhook" && effect.webhook?.mode === "writeback"
    );
    const functionRules = actionType.effects.filter((effect) => effect.kind === "function");
    const interfaceRules = actionType.effects.filter((effect) => Boolean(effect.interface));
    const ontologyRules = actionType.effects.filter((effect) =>
      !["function", "webhook", "notify"].includes(effect.kind)
    );
    if (functionRules.length > 1 || (functionRules.length && ontologyRules.length)) {
      issues.push(issue(
        "error",
        "effects",
        actionType.id,
        `ActionType ${actionType.id} must use exactly one Function rule without other Ontology rules.`,
        actionTypeId
      ));
    }
    if (writebackWebhooks.length > 1) {
      issues.push(issue("error", "effects", actionType.id, `ActionType ${actionType.id} may configure only one writeback webhook.`, actionTypeId));
    }
    const scheduleEffectIndexes = new Map(
      actionType.effects.flatMap((effect, index) =>
        effect.kind === "schedule" ? [[effect.id, index] as const] : []
      )
    );
    const writebackEffectIndexes = new Map(
      actionType.effects.flatMap((effect, index) =>
        effect.kind === "webhook" && effect.webhook?.mode === "writeback"
          ? [[effect.id, index] as const]
          : []
      )
    );
    const writebackEffectsById = new Map(writebackWebhooks.map((effect) => [effect.id, effect] as const));
    for (const [effectIndex, effect] of actionType.effects.entries()) {
      if (effect.kind === "webhook" && effect.webhook?.mode === "writeback") {
        const ids = new Set<string>();
        const paths = new Set<string>();
        for (const output of effect.webhook.outputSchema ?? []) {
          const path = output.path.map((segment) => segment.trim()).filter(Boolean).join(".");
          if (!output.id.trim() || !path) {
            issues.push(issue(
              "error",
              "effects",
              effect.id,
              `ActionType ${actionType.id} webhook ${effect.id} has an output without an ID and JSON path.`,
              actionTypeId
            ));
            continue;
          }
          if (ids.has(output.id.trim()) || paths.has(path)) {
            issues.push(issue(
              "error",
              "effects",
              effect.id,
              `ActionType ${actionType.id} webhook ${effect.id} has a duplicate output ID or JSON path.`,
              actionTypeId
            ));
          }
          ids.add(output.id.trim());
          paths.add(path);
        }
      }
      if (effect.kind === "webhook" && effect.webhook?.inputFunctionId) {
        if (!effect.webhook.inputFunctionVersion?.trim()) {
          issues.push(issue(
            "error",
            "effects",
            effect.id,
            `ActionType ${actionType.id} webhook ${effect.id} input Function requires an immutable saved version.`,
            actionTypeId
          ));
        }
        if (typeof effect.webhook.inputFunctionExternalCalls !== "boolean") {
          issues.push(issue(
            "error",
            "effects",
            effect.id,
            `ActionType ${actionType.id} webhook ${effect.id} input Function requires an explicit external-call capability declaration.`,
            actionTypeId
          ));
        }
      }
      validateStructPropertyMappings(
        actionType,
        effect,
        parametersById,
        objectTypeProperties,
        interfaceProperties,
        structTypes,
        issues
      );
      for (const mapping of effect.propertyMappings ?? []) {
        if (mapping.value.source === "writeback_response") {
          const webhookEffectId = mapping.value.webhookEffectId?.trim();
          const writebackIndex = webhookEffectId
            ? writebackEffectIndexes.get(webhookEffectId)
            : undefined;
          if (writebackIndex === undefined || writebackIndex >= effectIndex) {
            issues.push(issue(
              "error",
              "effects",
              mapping.propertyId,
              `ActionType ${actionType.id} property ${mapping.propertyId} must reference an earlier writeback webhook.`,
              actionTypeId
            ));
          }
          if (!mapping.value.outputPath?.length || mapping.value.outputPath.some((segment) => !segment.trim())) {
            issues.push(issue(
              "error",
              "effects",
              mapping.propertyId,
              `ActionType ${actionType.id} property ${mapping.propertyId} requires a non-empty writeback response output path.`,
              actionTypeId
            ));
          } else if (webhookEffectId) {
            const writeback = writebackEffectsById.get(webhookEffectId);
            const outputPath = mapping.value.outputPath.map((segment) => segment.trim()).join(".");
            const declaredOutput = writeback?.webhook?.outputSchema?.find((output) =>
              output.path.map((segment) => segment.trim()).join(".") === outputPath
            );
            if (!declaredOutput) {
              issues.push(issue(
                "error",
                "effects",
                mapping.propertyId,
                `ActionType ${actionType.id} property ${mapping.propertyId} references undeclared writeback output path ${outputPath}.`,
                actionTypeId
              ));
            } else {
              const property = objectTypeProperties?.get(effect.target)?.get(mapping.propertyId);
              if (property && !ontologyPropertyTypeAcceptsSourceType(property.type, declaredOutput.type)) {
                issues.push(issue(
                  "error",
                  "effects",
                  mapping.propertyId,
                  `ActionType ${actionType.id} writeback output ${webhookEffectId}.${declaredOutput.id} type ${declaredOutput.type} is incompatible with ${effect.target}.${mapping.propertyId} type ${property.type}.`,
                  actionTypeId
                ));
              }
            }
          }
          continue;
        }
        if (mapping.value.source !== "schedule_run_rid") continue;
        const scheduleEffectId = mapping.value.scheduleEffectId?.trim();
        const scheduleIndex = scheduleEffectId
          ? scheduleEffectIndexes.get(scheduleEffectId)
          : undefined;
        if (scheduleIndex === undefined || scheduleIndex >= effectIndex) {
          issues.push(issue(
            "error",
            "effects",
            mapping.propertyId,
            `ActionType ${actionType.id} property ${mapping.propertyId} must reference an earlier schedule rule.`,
            actionTypeId
          ));
        }
        const property = objectTypeProperties?.get(effect.target)?.get(mapping.propertyId);
        if (property && property.type !== "string") {
          issues.push(issue(
            "error",
            "effects",
            mapping.propertyId,
            `ActionType ${actionType.id} schedule run RID target ${effect.target}.${mapping.propertyId} must be a string property.`,
            actionTypeId
          ));
        }
      }
      if (effect.kind === "schedule") {
        const binding = effect.schedule;
        if (!binding?.scheduleRid.trim()) {
          issues.push(issue(
            "error",
            "effects",
            effect.id,
            `ActionType ${actionType.id} schedule rule ${effect.id} requires a project-scoped schedule RID.`,
            actionTypeId
          ));
          continue;
        }
        for (const duplicate of duplicateIds(
          binding.parameterMappings.map((mapping) => mapping.scheduleParameterId)
        )) {
          issues.push(issue(
            "error",
            "effects",
            duplicate,
            `ActionType ${actionType.id} schedule rule ${effect.id} maps parameter ${duplicate} more than once.`,
            actionTypeId
          ));
        }
        for (const mapping of binding.parameterMappings) {
          if (!mapping.scheduleParameterId.trim()) {
            issues.push(issue(
              "error",
              "effects",
              effect.id,
              `ActionType ${actionType.id} schedule rule ${effect.id} has an empty schedule parameter id.`,
              actionTypeId
            ));
          }
          if (mapping.value.source === "schedule_run_rid") {
            issues.push(issue(
              "error",
              "effects",
              mapping.scheduleParameterId,
              `ActionType ${actionType.id} schedule parameters cannot reference a schedule run RID.`,
              actionTypeId
            ));
          }
          if (
            mapping.value.source === "parameter"
            && (!mapping.value.parameterId || !parametersById.has(mapping.value.parameterId))
          ) {
            issues.push(issue(
              "error",
              "parameters",
              mapping.value.parameterId ?? mapping.scheduleParameterId,
              `ActionType ${actionType.id} schedule parameter ${mapping.scheduleParameterId} references an unknown Action parameter.`,
              actionTypeId
            ));
          }
        }
        continue;
      }
      if (effect.kind === "function") {
        const binding = effect.function;
        if (!binding?.functionId || !binding.version) {
          issues.push(issue("error", "effects", effect.id, `ActionType ${actionType.id} Function rule ${effect.id} is missing a pinned function and version.`, actionTypeId));
          continue;
        }
        if (binding.autoUpgrade && /^0\./.test(binding.version)) {
          issues.push(issue("error", "effects", effect.id, `ActionType ${actionType.id} cannot auto-upgrade Function version ${binding.version}.`, actionTypeId));
        }
        for (const duplicate of duplicateIds(binding.inputMappings.map((mapping) => mapping.functionInputId))) {
          issues.push(issue("error", "effects", duplicate, `ActionType ${actionType.id} maps Function input ${duplicate} more than once.`, actionTypeId));
        }
        const parameterIds = new Set(actionType.parameters.map((parameter) => parameter.id));
        for (const mapping of binding.inputMappings) {
          if (!parameterIds.has(mapping.parameterId)) {
            issues.push(issue("error", "parameters", mapping.parameterId, `ActionType ${actionType.id} Function input ${mapping.functionInputId} references unknown parameter ${mapping.parameterId}.`, actionTypeId));
          }
        }
        const batch = binding.batchExecution;
        if (batch) {
          if (!batch.listInputId || !batch.itemMappings.length) {
            issues.push(issue("error", "effects", effect.id, `ActionType ${actionType.id} batched Function rule must define one list input and at least one item field mapping.`, actionTypeId));
          }
          if (binding.inputMappings.length) {
            issues.push(issue("error", "effects", effect.id, `ActionType ${actionType.id} batched Function rule cannot also define top-level Function input mappings.`, actionTypeId));
          }
          for (const duplicate of duplicateIds(batch.itemMappings.map((mapping) => mapping.fieldId))) {
            issues.push(issue("error", "effects", duplicate, `ActionType ${actionType.id} maps batch item field ${duplicate} more than once.`, actionTypeId));
          }
          for (const mapping of batch.itemMappings) {
            if (!parameterIds.has(mapping.parameterId)) {
              issues.push(issue("error", "parameters", mapping.parameterId, `ActionType ${actionType.id} batch item field ${mapping.fieldId} references unknown parameter ${mapping.parameterId}.`, actionTypeId));
            }
          }
        }
        for (const objectTypeId of binding.provenanceObjectTypeIds) {
          if (!actionType.ontology.effectObjectTypes.includes(objectTypeId)) {
            issues.push(issue("error", "ontology", objectTypeId, `ActionType ${actionType.id} Function provenance ${objectTypeId} is outside ontology.effectObjectTypes.`, actionTypeId));
          }
        }
        continue;
      }
      if (effect.kind === "webhook") {
        if (!effect.webhook?.webhookId || !effect.webhook.mode) {
          issues.push(issue("error", "effects", effect.id, `ActionType ${actionType.id} webhook ${effect.id} is missing its governed webhook binding.`, actionTypeId));
        }
        continue;
      }
      if (effect.kind === "notify") {
        const contentConfigured = Boolean(
          effect.notification?.contentFunctionId
          || (effect.notification?.subject && effect.notification?.body)
        );
        if (!effect.notification?.recipients.length || !contentConfigured) {
          issues.push(issue("error", "effects", effect.id, `ActionType ${actionType.id} notification ${effect.id} is missing recipients or content.`, actionTypeId));
        }
        const staticRecipientCount = new Set(
          effect.notification?.recipients.flatMap((recipient) =>
            recipient.source === "static"
              ? [...(recipient.userIds ?? []), ...(recipient.groupIds ?? [])]
              : []
          ) ?? []
        ).size;
        const staticRecipientLimit = effect.notification?.contentFunctionId ? 50 : 500;
        if (staticRecipientCount > staticRecipientLimit) {
          issues.push(issue(
            "error",
            "effects",
            effect.id,
            `ActionType ${actionType.id} notification ${effect.id} configures ${staticRecipientCount.toLocaleString("en-US")} static recipients, exceeding the ${staticRecipientLimit} recipient limit${effect.notification?.contentFunctionId ? " for Function-rendered content" : ""}.`,
            actionTypeId
          ));
        }
        continue;
      }
      if ([
        "create_interface",
        "update_interface",
        "delete_interface",
        "create_interface_link",
        "delete_interface_link"
      ].includes(effect.kind)) {
        const binding = effect.interface;
        if (!binding || binding.interfaceId !== effect.target) {
          issues.push(issue("error", "effects", effect.id, `ActionType ${actionType.id} interface rule ${effect.id} is missing its governed interface binding.`, actionTypeId));
          continue;
        }
        if (interfaceIds && !interfaceIds.has(binding.interfaceId)) {
          issues.push(issue("error", "ontology", binding.interfaceId, `ActionType ${actionType.id} references unknown interface ${binding.interfaceId}.`, actionTypeId));
        }
        const expectedKind = `${binding.operation}_interface`.replace("create_link_interface", "create_interface_link").replace("delete_link_interface", "delete_interface_link");
        if (expectedKind !== effect.kind) {
          issues.push(issue("error", "effects", effect.id, `ActionType ${actionType.id} interface rule ${effect.id} kind does not match operation ${binding.operation}.`, actionTypeId));
        }
        const parameters = new Map(actionType.parameters.map((parameter) => [parameter.id, parameter]));
        const requiredParameterId = binding.operation === "create"
          ? binding.objectTypeParameterId
          : binding.operation === "update" || binding.operation === "delete"
            ? binding.interfaceReferenceParameterId
            : undefined;
        if (requiredParameterId) {
          const parameter = parameters.get(requiredParameterId);
          const requiredType = binding.operation === "create" ? "object_type" : "interface_ref";
          if (!parameter || parameter.type !== requiredType || parameter.interfaceId !== binding.interfaceId) {
            issues.push(issue("error", "parameters", requiredParameterId, `ActionType ${actionType.id} interface rule ${effect.id} requires ${requiredType} parameter ${requiredParameterId}.`, actionTypeId));
          }
        } else if (binding.operation === "create" || binding.operation === "update" || binding.operation === "delete") {
          issues.push(issue("error", "parameters", effect.id, `ActionType ${actionType.id} interface rule ${effect.id} is missing its generated reference parameter.`, actionTypeId));
        }
        if (binding.operation === "create_link" || binding.operation === "delete_link") {
          if (!binding.linkConstraintId || !binding.sourceParameterId || !binding.targetParameterId) {
            issues.push(issue("error", "parameters", effect.id, `ActionType ${actionType.id} interface link rule ${effect.id} is missing its constraint or endpoint parameters.`, actionTypeId));
          } else {
            const source = parameters.get(binding.sourceParameterId);
            const target = parameters.get(binding.targetParameterId);
            if (!source || source.type !== "interface_ref" || source.interfaceId !== binding.interfaceId) {
              issues.push(issue("error", "parameters", binding.sourceParameterId, `ActionType ${actionType.id} interface link source requires interface_ref parameter ${binding.sourceParameterId}.`, actionTypeId));
            }
            if (!target || (target.type !== "interface_ref" && target.type !== "object_ref")) {
              issues.push(issue("error", "parameters", binding.targetParameterId, `ActionType ${actionType.id} interface link target requires interface_ref or object_ref parameter ${binding.targetParameterId}.`, actionTypeId));
            }
          }
        }
        for (const objectTypeId of binding.implementingObjectTypeIds) {
          if (objectTypeIds && !objectTypeIds.has(objectTypeId)) {
            issues.push(issue("error", "objectTypes", objectTypeId, `ActionType ${actionType.id} interface rule ${effect.id} references unknown implementing object type ${objectTypeId}.`, actionTypeId));
          }
          if (!actionType.ontology.effectObjectTypes.includes(objectTypeId)) {
            issues.push(issue("error", "effects", objectTypeId, `ActionType ${actionType.id} interface implementation ${objectTypeId} is missing from ontology.effectObjectTypes.`, actionTypeId));
          }
        }
        continue;
      }
      if (effect.kind === "create_link" || effect.kind === "delete_link") {
        const link = effect.link;
        if (!link || link.linkTypeId !== effect.target) {
          issues.push(issue("error", "effects", effect.id, `ActionType ${actionType.id} link rule ${effect.id} is missing its governed link binding.`, actionTypeId));
          continue;
        }
        const parameterIds = new Set(actionType.parameters.map((parameter) => parameter.id));
        for (const parameterId of [link.sourceObjectParameterId, link.targetObjectParameterId]) {
          if (!parameterIds.has(parameterId)) {
            issues.push(issue("error", "parameters", parameterId, `ActionType ${actionType.id} link rule ${effect.id} references unknown parameter ${parameterId}.`, actionTypeId));
          }
        }
        for (const endpointObjectType of [link.sourceObjectTypeId, link.targetObjectTypeId]) {
          if (objectTypeIds && !objectTypeIds.has(endpointObjectType)) {
            issues.push(issue("error", "objectTypes", endpointObjectType, `ActionType ${actionType.id} link rule ${effect.id} references unknown object type ${endpointObjectType}.`, actionTypeId));
          }
          if (!actionType.ontology.effectObjectTypes.includes(endpointObjectType)) {
            issues.push(issue("error", "effects", endpointObjectType, `ActionType ${actionType.id} link endpoint ${endpointObjectType} is missing from ontology.effectObjectTypes.`, actionTypeId));
          }
        }
        continue;
      }
      if (objectTypeIds && !objectTypeIds.has(effect.target)) {
        issues.push(issue("error", "objectTypes", effect.target, `ActionType ${actionType.id} effect ${effect.id} targets unknown ontology object type: ${effect.target}`, actionTypeId));
      }
      if (!actionType.ontology.effectObjectTypes.includes(effect.target)) {
        issues.push(issue("error", "effects", effect.target, `ActionType ${actionType.id} effect target ${effect.target} is missing from ontology.effectObjectTypes.`, actionTypeId));
      }
    }
    for (const objectType of actionType.ontology.effectObjectTypes) {
      if (objectTypeIds && !objectTypeIds.has(objectType)) {
        issues.push(issue("error", "objectTypes", objectType, `ActionType ${actionType.id} ontology references unknown effect object type: ${objectType}`, actionTypeId));
      }
    }
    for (const toolbox of actionType.requiredToolboxes) {
      if (toolboxIds && !toolboxIds.has(toolbox)) {
        issues.push(issue("error", "toolboxes", toolbox, `ActionType ${actionType.id} references unknown toolbox: ${toolbox}`, actionTypeId));
      }
    }
    if (actionType.executionMode === "blocked" && actionType.executor?.supported) {
      issues.push(issue("error", "executor", actionType.id, `ActionType ${actionType.id} is blocked but executor.supported is true.`, actionTypeId));
    }
    if (actionType.executionMode === "executor_v0" && actionType.executor?.supported === false) {
      issues.push(issue("warning", "executor", actionType.id, `ActionType ${actionType.id} is executor_v0 but executor.supported is false.`, actionTypeId));
    }
    if (actionType.executor?.name === "logic_function") {
      if (functionRules.length !== 1 || ontologyRules.length) {
        issues.push(issue("error", "executor", actionType.id, `ActionType ${actionType.id} logic_function executor requires exactly one Function rule without other Ontology rules.`, actionTypeId));
      }
      if (actionType.executor.supported === true && actionType.executionMode !== "executor_v0") {
        issues.push(issue("error", "executor", actionType.id, `ActionType ${actionType.id} supported logic_function executor requires executor_v0 execution mode.`, actionTypeId));
      }
      if (actionType.executor.supported === true && !actionType.approvalRequired) {
        issues.push(issue("error", "executor", actionType.id, `ActionType ${actionType.id} production Function writes must require approval.`, actionTypeId));
      }
    } else if (functionRules.length && actionType.executor?.supported === true) {
      issues.push(issue("error", "executor", actionType.id, `ActionType ${actionType.id} executable Function rule requires the logic_function executor.`, actionTypeId));
    }
    if (actionType.executor?.name === "interface_data_connection_writeback") {
      if (actionType.executionMode !== "executor_v0" || actionType.executor.supported !== true) {
        issues.push(issue(
          "error",
          "executor",
          actionType.id,
          `ActionType ${actionType.id} Interface Data Connection binding requires a supported executor_v0 execution mode.`,
          actionTypeId
        ));
      }
      if (!actionType.approvalRequired) {
        issues.push(issue(
          "error",
          "executor",
          actionType.id,
          `ActionType ${actionType.id} production Interface writes must require approval.`,
          actionTypeId
        ));
      }
      if (
        actionType.effects.length !== 1
        || interfaceRules.length !== 1
        || (interfaceRules[0]?.interface?.operation !== "create"
          && interfaceRules[0]?.interface?.operation !== "update"
          && interfaceRules[0]?.interface?.operation !== "delete"
          && interfaceRules[0]?.interface?.operation !== "create_link"
          && interfaceRules[0]?.interface?.operation !== "delete_link")
      ) {
        issues.push(issue(
          "error",
          "executor",
          actionType.id,
          `ActionType ${actionType.id} production Interface executor supports exactly one create, update, delete, create-link, or delete-link Interface rule.`,
          actionTypeId
        ));
      }
      if (actionType.executor.dataConnection) {
        issues.push(issue(
          "error",
          "executor",
          actionType.id,
          `ActionType ${actionType.id} Interface execution resolves its Data Connection from the concrete Ontology implementation and cannot use a fixed binding.`,
          actionTypeId
        ));
      }
    } else if (interfaceRules.length && actionType.executor?.supported === true) {
      issues.push(issue(
        "error",
        "executor",
        actionType.id,
        `ActionType ${actionType.id} executable Interface rules require the interface_data_connection_writeback executor.`,
        actionTypeId
      ));
    }
    if (actionType.executor?.isolation === "external_worker" && !actionType.executor.governedTaskId) {
      issues.push(issue("error", "executor", actionType.id, `ActionType ${actionType.id} uses external_worker isolation but has no governedTaskId.`, actionTypeId));
    }
    if (actionType.executor?.governedTaskId && actionType.executor.isolation !== "external_worker") {
      issues.push(issue("error", "executor", actionType.id, `ActionType ${actionType.id} declares governedTaskId but does not use external_worker isolation.`, actionTypeId));
    }
    if (actionType.executor?.isolation === "external_worker" && actionType.executionMode !== "blocked") {
      issues.push(issue("error", "executor", actionType.id, `ActionType ${actionType.id} uses external_worker isolation and must remain blocked from in-process execution.`, actionTypeId));
    }
    if (actionType.executor?.isolation === "external_worker" && actionType.executor.supported) {
      issues.push(issue("error", "executor", actionType.id, `ActionType ${actionType.id} uses external_worker isolation and cannot enable an in-process executor.`, actionTypeId));
    }
    if (actionType.executor?.isolation === "external_worker" && !actionType.approvalRequired) {
      issues.push(issue("error", "executor", actionType.id, `ActionType ${actionType.id} uses external_worker isolation and must require approval.`, actionTypeId));
    }
    issues.push(...validatePlatformActionDataConnectionExecutor(actionType));
    issues.push(...validatePlatformActionAuthorization(actionType));
  }

  return actionValidationResult(actionTypes.length, issues);
}

function actionValidationResult(
  actionTypes: number,
  issues: PlatformActionRegistryValidationIssue[]
): PlatformActionRegistryValidationResult {
  const errors = issues.filter((item) => item.severity === "error").length;
  const warnings = issues.filter((item) => item.severity === "warning").length;
  return {
    ok: errors === 0,
    generatedAt: new Date().toISOString(),
    summary: {
      actionTypes,
      errors,
      warnings
    },
    issues
  };
}

function issue(
  severity: PlatformActionRegistryValidationIssue["severity"],
  field: PlatformActionRegistryValidationField,
  value: string,
  message: string,
  actionTypeId?: string
): PlatformActionRegistryValidationIssue {
  return {
    severity,
    field,
    value,
    ...(actionTypeId ? { actionTypeId } : {}),
    message
  };
}

function duplicateIds(values: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values.filter(Boolean)) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return Array.from(duplicates);
}

function duplicateActionTypeIdentities(actionTypes: ActionTypeDefinition[]): Array<{ label: string }> {
  const labels = new Map<string, string>();
  const seen = new Set<string>();
  const duplicates = new Map<string, string>();
  for (const actionType of actionTypes) {
    const key = actionTypeIdentityKey(actionType);
    const label = actionTypeIdentityLabel(actionType);
    labels.set(key, label);
    if (seen.has(key)) duplicates.set(key, label);
    seen.add(key);
  }
  return Array.from(duplicates, ([key, label]) => ({ label: label || labels.get(key) || key }));
}

function actionTypeIdentityKey(actionType: ActionTypeDefinition): string {
  const binding = actionType.projectBinding;
  return [
    actionType.id,
    actionType.projectId ?? binding?.projectId ?? "",
    actionType.resourceId ?? binding?.resourceId ?? "",
    actionType.resourceType ?? binding?.resourceType ?? ""
  ].join("\n");
}

function actionTypeIdentityLabel(actionType: ActionTypeDefinition): string {
  const binding = actionType.projectBinding;
  const scope = [
    actionType.projectId ?? binding?.projectId,
    actionType.resourceId ?? binding?.resourceId,
    actionType.resourceType ?? binding?.resourceType
  ].filter(Boolean).join("/");
  return scope ? `${actionType.id} (${scope})` : actionType.id;
}
