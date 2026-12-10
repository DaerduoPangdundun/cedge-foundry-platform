import type { ActionEffectDefinition } from "#shared/actions";
import type {
  ActionParameter,
  ActionType,
  LogicFunctionDefinition,
  LogicParameterDefinition
} from "../../../shared/types";
import { actionTypeRulesRevisionPayload } from "./ActionTypeRevisionModel";
import { interfaceActionPropertyParameterType } from "../../../shared/ontology-action-type-model";

export type EditableOntologyRuleKind = "create" | "update" | "delete";

export type ActionTypeRuleMappingSource =
  | "parameter"
  | "static"
  | "current_user"
  | "current_time"
  | "object_parameter_property"
  | "writeback_response"
  | "schedule_run_rid";

export interface ActionTypeRuleMappingInput {
  propertyId: string;
  source: ActionTypeRuleMappingSource;
  parameterId?: string;
  objectPropertyId?: string;
  webhookEffectId?: string;
  outputPath?: string[];
  scheduleEffectId?: string;
  value?: unknown;
  structFieldMappings?: NonNullable<ActionEffectDefinition["propertyMappings"]>[number]["structFieldMappings"];
}

export interface ActionTypeRuleInput {
  id?: string;
  kind: EditableOntologyRuleKind;
  target: string;
  description: string;
  propertyIds?: string[];
  mappings?: ActionTypeRuleMappingInput[];
}

export interface ActionTypeFunctionRuleInput {
  description?: string;
  functionId: string;
  version: string;
  versionRange?: string;
  autoUpgrade: boolean;
  inputMappings?: Array<{ functionInputId: string; parameterId: string }>;
  functionInputs?: LogicParameterDefinition[];
  provenanceObjectTypeIds?: string[];
}

export function actionTypeFunctionLabel(definition: LogicFunctionDefinition): string {
  return typeof definition.title === "string"
    ? definition.title
    : definition.title.default;
}

export function actionTypeSelectableFunctions(
  definitions: readonly LogicFunctionDefinition[]
): LogicFunctionDefinition[] {
  return definitions
    .filter((definition) => definition.status === "beta" || definition.status === "stable")
    .sort((left, right) => actionTypeFunctionLabel(left).localeCompare(actionTypeFunctionLabel(right)));
}

export function actionParameterSupportsFunctionInput(
  parameter: ActionParameter,
  input: { type: string; objectTypeId?: string }
): boolean {
  if (["number", "double", "float", "integer", "long", "short"].includes(input.type)) {
    return parameter.type === "number";
  }
  if (input.type === "string") return parameter.type === "string" || parameter.type === "enum";
  if (input.type === "boolean") return parameter.type === "boolean";
  if (input.type === "array" || input.type === "list" || input.type === "set") {
    return parameter.type === "array";
  }
  if (input.type === "object") {
    return (parameter.type === "object_ref" || parameter.type === "interface_ref")
      && (!input.objectTypeId || parameter.objectType === input.objectTypeId);
  }
  if (input.type === "media") {
    return parameter.type === "media_reference"
      || parameter.type === "attachment"
      || parameter.type === "file";
  }
  return false;
}

export interface ActionTypeLinkRuleInput {
  id?: string;
  kind: "create_link" | "delete_link";
  linkTypeId: string;
  sourceObjectTypeId: string;
  targetObjectTypeId: string;
  description: string;
}

export interface ActionTypeScheduleRuleInput {
  id?: string;
  scheduleRid: string;
  description: string;
  parameterMappings: NonNullable<ActionEffectDefinition["schedule"]>["parameterMappings"];
}

export interface ActionTypeInterfaceRuleInput {
  id?: string;
  kind: "create_interface" | "update_interface" | "delete_interface" | "create_interface_link" | "delete_interface_link";
  interfaceId: string;
  implementingObjectTypeIds: string[];
  description: string;
  propertyIds: string[];
  propertyTypes?: Record<string, string>;
  requiredPropertyIds?: string[];
  linkConstraintId?: string;
  targetKind?: "objectType" | "interface";
  targetId?: string;
  targetObjectTypeIds?: string[];
}

export function actionTypeInterfaceRuleRevisionPayload(
  actionType: ActionType,
  input: ActionTypeInterfaceRuleInput
): Record<string, unknown> {
  if ((actionType.effects ?? []).some((effect) => effect.kind === "function")) {
    throw new Error("Interface rules cannot be combined with a Function rule.");
  }
  const interfaceId = input.interfaceId.trim();
  const implementingObjectTypeIds = uniqueStrings(input.implementingObjectTypeIds);
  if (!interfaceId || !implementingObjectTypeIds.length) {
    throw new Error("Interface and at least one implementing object type are required.");
  }
  const operation = input.kind === "create_interface_link"
    ? "create_link"
    : input.kind === "delete_interface_link"
      ? "delete_link"
      : input.kind.replace("_interface", "") as "create" | "update" | "delete";
  const id = input.id?.trim() || uniqueRuleId(actionType.effects ?? [], `${input.kind}-${interfaceId}`);
  const existing = (actionType.effects ?? []).find((effect) => effect.id === id)?.interface;
  const baseParameters = input.id ? parametersAfterReplacingRule(actionType, id) : actionType.parameters ?? [];
  if (operation === "create_link" || operation === "delete_link") {
    const linkConstraintId = input.linkConstraintId?.trim();
    const targetId = input.targetId?.trim();
    const targetObjectTypeIds = uniqueStrings(input.targetObjectTypeIds ?? []);
    if (!linkConstraintId || !targetId || !input.targetKind || !targetObjectTypeIds.length) {
      throw new Error("Interface link rules require a link constraint and resolvable target implementations.");
    }
    const sourceParameterId = existing?.sourceParameterId ?? `${identifier(interfaceId)}_source`;
    const targetParameterId = existing?.targetParameterId ?? `${identifier(targetId)}_target`;
    const generatedParameters: ActionParameter[] = [{
      id: sourceParameterId,
      label: `${interfaceId} source`,
      type: "interface_ref" as const,
      required: true,
      interfaceId,
      allowedObjectTypeIds: implementingObjectTypeIds,
      inputMode: "user_input" as const,
      visibility: "visible" as const
    }, {
      id: targetParameterId,
      label: `${targetId} target`,
      type: input.targetKind === "interface" ? "interface_ref" as const : "object_ref" as const,
      required: true,
      ...(input.targetKind === "interface" ? { interfaceId: targetId } : {}),
      allowedObjectTypeIds: targetObjectTypeIds,
      inputMode: "user_input" as const,
      visibility: "visible" as const
    }].filter((parameter) => !baseParameters.some((candidate) => candidate.id === parameter.id));
    const effect: ActionEffectDefinition = {
      id,
      kind: input.kind,
      target: interfaceId,
      description: input.description.trim() || `${humanize(input.kind)} ${linkConstraintId}`,
      interface: {
        interfaceId,
        operation,
        implementingObjectTypeIds: uniqueStrings([
          ...implementingObjectTypeIds,
          ...targetObjectTypeIds
        ]),
        linkConstraintId,
        sourceParameterId,
        targetParameterId
      }
    };
    const effects = replaceOrAppendEffect(actionType.effects ?? [], effect);
    return actionTypeRulesRevisionPayload(actionType, effects, [...baseParameters, ...generatedParameters]);
  }
  const interfaceReferenceParameterId = existing?.interfaceReferenceParameterId ?? `${identifier(interfaceId)}_object`;
  const objectTypeParameterId = existing?.objectTypeParameterId ?? `${identifier(interfaceId)}_object_type`;
  const propertyIds = operation === "delete" ? [] : uniqueStrings(input.propertyIds);
  const requiredPropertyIds = new Set(input.requiredPropertyIds ?? []);
  const generatedParameters: ActionParameter[] = [
    operation === "create"
      ? {
          id: objectTypeParameterId,
          label: `${interfaceId} object type`,
          type: "object_type" as const,
          required: true,
          interfaceId,
          allowedObjectTypeIds: implementingObjectTypeIds,
          enumValues: implementingObjectTypeIds,
          inputMode: "multiple_choice" as const,
          visibility: "visible" as const
        }
      : {
          id: interfaceReferenceParameterId,
          label: `${interfaceId} object`,
          type: "interface_ref" as const,
          required: true,
          interfaceId,
          allowedObjectTypeIds: implementingObjectTypeIds,
          inputMode: "user_input" as const,
          visibility: "visible" as const
        },
    ...propertyIds.map((propertyId): ActionParameter => ({
      id: identifier(propertyId),
      label: humanize(propertyId),
      type: interfaceActionPropertyParameterType(input.propertyTypes?.[propertyId]),
      required: operation === "create" && requiredPropertyIds.has(propertyId),
      inputMode: "user_input",
      visibility: "visible"
    }))
  ].filter((parameter) => !baseParameters.some((candidate) => candidate.id === parameter.id));
  const effect: ActionEffectDefinition = {
    id,
    kind: input.kind,
    target: interfaceId,
    description: input.description.trim() || `${humanize(input.kind)} ${interfaceId}`,
    interface: {
      interfaceId,
      operation,
      implementingObjectTypeIds,
      ...(operation === "create" ? { objectTypeParameterId } : { interfaceReferenceParameterId })
    },
    ...(propertyIds.length ? {
      propertyMappings: propertyIds.map((propertyId) => ({
        propertyId,
        value: { source: "parameter", parameterId: identifier(propertyId) }
      }))
    } : {})
  };
  const effects = replaceOrAppendEffect(actionType.effects ?? [], effect);
  return actionTypeRulesRevisionPayload(actionType, effects, [...baseParameters, ...generatedParameters]);
}

export function actionTypeLinkRuleRevisionPayload(
  actionType: ActionType,
  input: ActionTypeLinkRuleInput
): Record<string, unknown> {
  if ((actionType.effects ?? []).some((effect) => effect.kind === "function")) {
    throw new Error("A Function rule cannot be combined with other Ontology rules. Remove the Function rule first.");
  }
  const linkTypeId = input.linkTypeId.trim();
  const sourceObjectTypeId = input.sourceObjectTypeId.trim();
  const targetObjectTypeId = input.targetObjectTypeId.trim();
  if (!linkTypeId || !sourceObjectTypeId || !targetObjectTypeId) {
    throw new Error("Link type and both endpoint object types are required.");
  }
  const id = input.id?.trim() || uniqueRuleId(actionType.effects ?? [], `${input.kind}-${linkTypeId}`);
  const existing = (actionType.effects ?? []).find((effect) => effect.id === id)?.link;
  const baseParameters = input.id ? parametersAfterReplacingRule(actionType, id) : actionType.parameters ?? [];
  const sourceObjectParameterId = existing?.sourceObjectParameterId ?? `${identifier(sourceObjectTypeId)}_source`;
  const targetObjectParameterId = existing?.targetObjectParameterId ?? `${identifier(targetObjectTypeId)}_target`;
  const generatedParameters: ActionParameter[] = [
    { id: sourceObjectParameterId, label: `${sourceObjectTypeId} source`, type: "object_ref" as const, objectType: sourceObjectTypeId, required: true },
    { id: targetObjectParameterId, label: `${targetObjectTypeId} target`, type: "object_ref" as const, objectType: targetObjectTypeId, required: true }
  ].filter((parameter) => !baseParameters.some((candidate) => candidate.id === parameter.id));
  const effect: ActionEffectDefinition = {
    id,
    kind: input.kind,
    target: linkTypeId,
    description: input.description.trim() || `${humanize(input.kind)} ${linkTypeId}`,
    link: {
      linkTypeId,
      sourceObjectTypeId,
      targetObjectTypeId,
      sourceObjectParameterId,
      targetObjectParameterId
    }
  };
  const effects = replaceOrAppendEffect(actionType.effects ?? [], effect);
  return actionTypeRulesRevisionPayload(actionType, effects, [...baseParameters, ...generatedParameters]);
}

export function actionTypeScheduleRuleRevisionPayload(
  actionType: ActionType,
  input: ActionTypeScheduleRuleInput
): Record<string, unknown> {
  if ((actionType.effects ?? []).some((effect) => effect.kind === "function")) {
    throw new Error("A Function rule cannot be combined with a schedule rule. Remove the Function rule first.");
  }
  const scheduleRid = input.scheduleRid.trim();
  if (!scheduleRid) throw new Error("A project-scoped schedule RID is required.");
  const seen = new Set<string>();
  const parameterMappings = input.parameterMappings.map((mapping) => {
    const scheduleParameterId = mapping.scheduleParameterId.trim();
    if (!scheduleParameterId || seen.has(scheduleParameterId)) {
      throw new Error("Schedule parameter mappings require unique parameter IDs.");
    }
    if (
      mapping.value.source === "parameter"
      && (!mapping.value.parameterId
        || !(actionType.parameters ?? []).some((parameter) =>
          parameter.id === mapping.value.parameterId
        ))
    ) {
      throw new Error(`Schedule parameter '${scheduleParameterId}' references an unknown Action parameter.`);
    }
    if (mapping.value.source === "schedule_run_rid") {
      throw new Error("Schedule inputs cannot reference a schedule run RID.");
    }
    seen.add(scheduleParameterId);
    return {
      scheduleParameterId,
      value: structuredClone(mapping.value)
    };
  });
  const id = input.id?.trim()
    || uniqueRuleId(actionType.effects ?? [], `schedule-${scheduleRid.split(".").at(-1) ?? "build"}`);
  const effect: ActionEffectDefinition = {
    id,
    kind: "schedule",
    target: scheduleRid,
    description: input.description.trim() || `Trigger ${scheduleRid}`,
    schedule: {
      scheduleRid,
      parameterMappings
    }
  };
  const currentEffects = actionType.effects ?? [];
  const effects = replaceOrAppendEffect(currentEffects, effect);
  return actionTypeRulesRevisionPayload(actionType, effects, actionType.parameters ?? []);
}

export function actionTypeRuleRevisionPayload(
  actionType: ActionType,
  input: ActionTypeRuleInput
): Record<string, unknown> {
  if ((actionType.effects ?? []).some((effect) => effect.kind === "function")) {
    throw new Error("A Function rule cannot be combined with other Ontology rules. Remove the Function rule first.");
  }
  const target = input.target.trim();
  const id = input.id?.trim() || uniqueRuleId(actionType.effects ?? [], `${input.kind}-${target}`);
  const objectParameterId = input.kind === "update" || input.kind === "delete"
    ? `${identifier(target)}_object`
    : undefined;
  const mappings = normalizedMappings(input);
  const propertyParameterIds = uniqueStrings(mappings
    .filter((mapping) => mapping.source === "parameter")
    .map((mapping) => mapping.parameterId || identifier(mapping.propertyId)));
  const existingParameters = actionType.parameters ?? [];
  const generatedParameters: ActionParameter[] = [
    ...(objectParameterId && !existingParameters.some((parameter) => parameter.id === objectParameterId)
      ? [{
          id: objectParameterId,
          label: `${target} object`,
          type: "object_ref" as const,
          required: true,
          objectType: target
        }]
      : []),
    ...propertyParameterIds.flatMap((parameterId) => {
      const propertyId = mappings.find((mapping) =>
        mapping.source === "parameter"
        && (mapping.parameterId || identifier(mapping.propertyId)) === parameterId
      )?.propertyId ?? parameterId;
      if (existingParameters.some((parameter) => parameter.id === parameterId)) return [];
      const resolvedParameterId = uniqueParameterId(existingParameters, parameterId);
      return existingParameters.some((parameter) => parameter.id === resolvedParameterId)
        ? []
        : [{
            id: resolvedParameterId,
            label: humanize(propertyId),
            type: "string" as const,
            required: true,
            inputMode: "user_input" as const,
            visibility: "visible" as const
          }];
    })
  ];
  const parameters = [...existingParameters, ...generatedParameters];
  const effect: ActionEffectDefinition = {
    id,
    kind: input.kind,
    target,
    description: input.description.trim() || `${humanize(input.kind)} ${target}`,
    ...(objectParameterId ? { objectParameterId } : {}),
    ...(mappings.length ? {
      propertyMappings: mappings.map((mapping) => ({
        propertyId: mapping.propertyId,
        ...(mapping.structFieldMappings?.length
          ? { structFieldMappings: mapping.structFieldMappings }
          : {}),
        value: ruleMappingValue(mapping, parameters, objectParameterId)
      }))
    } : {})
  };
  const effects = replaceOrAppendEffect(actionType.effects ?? [], effect);
  return actionTypeRulesRevisionPayload(actionType, effects, parameters);
}

export function moveActionTypeRuleRevisionPayload(
  actionType: ActionType,
  effectId: string,
  direction: "up" | "down"
): Record<string, unknown> {
  const effects = [...(actionType.effects ?? [])];
  const ruleIndexes = effects.flatMap((effect, index) =>
    effect.kind === "webhook" || effect.kind === "notify" ? [] : [index]
  );
  const ruleIndex = ruleIndexes.findIndex((index) => effects[index]?.id === effectId);
  const targetRuleIndex = direction === "up" ? ruleIndex - 1 : ruleIndex + 1;
  if (ruleIndex < 0 || targetRuleIndex < 0 || targetRuleIndex >= ruleIndexes.length) {
    throw new Error(`Rule '${effectId}' cannot move ${direction}.`);
  }
  const index = ruleIndexes[ruleIndex]!;
  const targetIndex = ruleIndexes[targetRuleIndex]!;
  [effects[index], effects[targetIndex]] = [effects[targetIndex]!, effects[index]!];
  const effectIndexes = new Map(effects.map((effect, effectIndex) => [effect.id, effectIndex]));
  for (const [consumerIndex, effect] of effects.entries()) {
    for (const dependencyId of ruleDependencyEffectIds(effect)) {
      const dependencyIndex = effectIndexes.get(dependencyId);
      if (dependencyIndex === undefined || dependencyIndex >= consumerIndex) {
        throw new Error(`Rule '${effect.id}' must remain after its dependency '${dependencyId}'.`);
      }
    }
  }
  return actionTypeRulesRevisionPayload(actionType, effects, actionType.parameters ?? []);
}

function replaceOrAppendEffect(
  effects: ActionEffectDefinition[],
  replacement: ActionEffectDefinition
): ActionEffectDefinition[] {
  return effects.some((effect) => effect.id === replacement.id)
    ? effects.map((effect) => effect.id === replacement.id ? replacement : effect)
    : [...effects, replacement];
}

function ruleDependencyEffectIds(effect: ActionEffectDefinition): string[] {
  return [...new Set((effect.propertyMappings ?? []).flatMap((mapping) => {
    if (mapping.value.source === "writeback_response" && mapping.value.webhookEffectId) {
      return [mapping.value.webhookEffectId];
    }
    if (mapping.value.source === "schedule_run_rid" && mapping.value.scheduleEffectId) {
      return [mapping.value.scheduleEffectId];
    }
    return [];
  }))];
}

function normalizedMappings(input: ActionTypeRuleInput): ActionTypeRuleMappingInput[] {
  const raw: ActionTypeRuleMappingInput[] = input.mappings?.length
    ? input.mappings
    : uniqueStrings(input.propertyIds ?? []).map((propertyId) => ({
        propertyId,
        source: "parameter" as const,
        parameterId: identifier(propertyId)
      }));
  const seen = new Set<string>();
  return raw.flatMap((mapping) => {
    const propertyId = mapping.propertyId.trim();
    if (!propertyId || seen.has(propertyId)) return [];
    if (mapping.source === "object_parameter_property" && input.kind === "create") {
      throw new Error("Object-property mappings require an update or delete rule with a source object parameter.");
    }
    if (mapping.source === "object_parameter_property" && !mapping.objectPropertyId?.trim()) {
      throw new Error(`Source object property is required for '${propertyId}'.`);
    }
    if (mapping.source === "schedule_run_rid" && !mapping.scheduleEffectId?.trim()) {
      throw new Error(`Schedule effect is required for '${propertyId}'.`);
    }
    if (mapping.source === "writeback_response" && !mapping.webhookEffectId?.trim()) {
      throw new Error(`Writeback webhook effect is required for '${propertyId}'.`);
    }
    if (mapping.source === "writeback_response" && !mapping.outputPath?.length) {
      throw new Error(`Writeback response output path is required for '${propertyId}'.`);
    }
    seen.add(propertyId);
    return [{
      ...mapping,
      propertyId,
      ...(mapping.parameterId?.trim() ? { parameterId: identifier(mapping.parameterId) } : {}),
      ...(mapping.objectPropertyId?.trim() ? { objectPropertyId: mapping.objectPropertyId.trim() } : {}),
      ...(mapping.webhookEffectId?.trim() ? { webhookEffectId: mapping.webhookEffectId.trim() } : {}),
      ...(mapping.outputPath?.length
        ? { outputPath: mapping.outputPath.map((segment) => segment.trim()).filter(Boolean) }
        : {}),
      ...(mapping.scheduleEffectId?.trim() ? { scheduleEffectId: mapping.scheduleEffectId.trim() } : {})
    }];
  });
}

function ruleMappingValue(
  mapping: ActionTypeRuleMappingInput,
  parameters: ActionParameter[],
  objectParameterId: string | undefined
): NonNullable<ActionEffectDefinition["propertyMappings"]>[number]["value"] {
  if (mapping.source === "parameter") {
    return {
      source: "parameter",
      parameterId: mapping.parameterId
        ? identifier(mapping.parameterId)
        : parameterIdForProperty(parameters, mapping.propertyId)
    };
  }
  if (mapping.source === "static") return { source: "static", value: mapping.value };
  if (mapping.source === "object_parameter_property") {
    return {
      source: "object_parameter_property",
      ...(objectParameterId ? { objectParameterId } : {}),
      ...(mapping.objectPropertyId ? { objectPropertyId: mapping.objectPropertyId } : {})
    };
  }
  if (mapping.source === "schedule_run_rid") {
    return {
      source: "schedule_run_rid",
      scheduleEffectId: mapping.scheduleEffectId
    };
  }
  if (mapping.source === "writeback_response") {
    return {
      source: "writeback_response",
      webhookEffectId: mapping.webhookEffectId,
      outputPath: mapping.outputPath
    };
  }
  return { source: mapping.source };
}

export function removeActionTypeRuleRevisionPayload(
  actionType: ActionType,
  effectId: string
): Record<string, unknown> {
  const removed = (actionType.effects ?? []).find((effect) => effect.id === effectId);
  const effects = (actionType.effects ?? []).filter((effect) => effect.id !== effectId);
  const referencedParameterIds = new Set(effects.flatMap((effect) => [
    effect.objectParameterId,
    effect.link?.sourceObjectParameterId,
    effect.link?.targetObjectParameterId,
    effect.interface?.interfaceReferenceParameterId,
    effect.interface?.objectTypeParameterId,
    effect.interface?.sourceParameterId,
    effect.interface?.targetParameterId,
    ...(effect.propertyMappings ?? []).map((mapping) => mapping.value.parameterId)
  ].filter((value): value is string => Boolean(value))));
  const generatedByRemovedRule = new Set([
    removed?.objectParameterId,
    removed?.link?.sourceObjectParameterId,
    removed?.link?.targetObjectParameterId,
    removed?.interface?.interfaceReferenceParameterId,
    removed?.interface?.objectTypeParameterId,
    ...(removed?.propertyMappings ?? []).map((mapping) => mapping.value.parameterId)
  ].filter((value): value is string => Boolean(value)));
  const parameters = (actionType.parameters ?? []).filter((parameter) =>
    parameter.type === "struct"
    || !generatedByRemovedRule.has(parameter.id)
    || referencedParameterIds.has(parameter.id)
  );
  return actionTypeRulesRevisionPayload(actionType, effects, parameters);
}

function parametersAfterReplacingRule(actionType: ActionType, effectId: string): ActionParameter[] {
  const removed = (actionType.effects ?? []).find((effect) => effect.id === effectId);
  if (!removed) return actionType.parameters ?? [];
  const remainingEffects = (actionType.effects ?? []).filter((effect) => effect.id !== effectId);
  const retainedReferences = new Set(remainingEffects.flatMap(effectParameterIds));
  const generatedByRemovedRule = new Set(effectParameterIds(removed));
  return (actionType.parameters ?? []).filter((parameter) =>
    parameter.type === "struct"
    || !generatedByRemovedRule.has(parameter.id)
    || retainedReferences.has(parameter.id)
  );
}

function effectParameterIds(effect: ActionEffectDefinition): string[] {
  return [
    effect.objectParameterId,
    effect.link?.sourceObjectParameterId,
    effect.link?.targetObjectParameterId,
    effect.interface?.interfaceReferenceParameterId,
    effect.interface?.objectTypeParameterId,
    ...(effect.propertyMappings ?? []).map((mapping) => mapping.value.parameterId)
  ].filter((value): value is string => Boolean(value));
}

export function actionTypeFunctionRuleRevisionPayload(
  actionType: ActionType,
  effectId: string,
  input: ActionTypeFunctionRuleInput
): Record<string, unknown> {
  const effect = (actionType.effects ?? []).find((candidate) =>
    candidate.id === effectId && candidate.kind === "function"
  );
  if (effectId && !effect?.function) throw new Error("The governed Function rule was not found.");
  const conflictingRule = (actionType.effects ?? []).find((candidate) =>
    candidate.id !== effectId
    && candidate.kind !== "webhook"
    && candidate.kind !== "notify"
  );
  if (conflictingRule) {
    throw new Error("A Function rule cannot be combined with another Ontology, Link, Interface, or Schedule rule.");
  }
  const functionId = input.functionId.trim();
  const version = input.version.trim();
  if (!functionId || !version) throw new Error("Function ID and version are required.");
  const versionRange = input.autoUpgrade
    ? input.versionRange?.trim() || `^${version}`
    : undefined;
  if (versionRange && !/^\^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(versionRange)) {
    throw new Error("Function version range must be a stable caret range such as ^1.2.0.");
  }
  const inputMappings = (input.inputMappings ?? effect?.function?.inputMappings ?? []).flatMap((mapping) => {
    const functionInputId = mapping.functionInputId.trim();
    const parameterId = mapping.parameterId.trim();
    if (!functionInputId && !parameterId) return [];
    if (!functionInputId || !parameterId) {
      throw new Error("Every Function input mapping requires a Function input and an Action parameter.");
    }
    if (!(actionType.parameters ?? []).some((parameter) => parameter.id === parameterId)) {
      throw new Error(`Function input '${functionInputId}' references unknown Action parameter '${parameterId}'.`);
    }
    const functionInput = input.functionInputs?.find((candidate) => candidate.id === functionInputId);
    const actionParameter = (actionType.parameters ?? []).find((parameter) => parameter.id === parameterId);
    if (functionInput && actionParameter && !actionParameterSupportsFunctionInput(actionParameter, functionInput)) {
      throw new Error(`Function input '${functionInputId}' type ${functionInput.type} is incompatible with Action parameter '${parameterId}' type ${actionParameter.type}.`);
    }
    return [{ functionInputId, parameterId }];
  });
  if (new Set(inputMappings.map((mapping) => mapping.functionInputId)).size !== inputMappings.length) {
    throw new Error("Each Function input can be mapped only once.");
  }
  const missingRequiredFunctionInput = input.functionInputs?.find((functionInput) =>
    functionInput.required
    && !inputMappings.some((mapping) => mapping.functionInputId === functionInput.id)
  );
  if (missingRequiredFunctionInput) {
    throw new Error(`Required Function input '${missingRequiredFunctionInput.id}' must be mapped.`);
  }
  const provenanceObjectTypeIds = [...new Set(
    (input.provenanceObjectTypeIds ?? effect?.function?.provenanceObjectTypeIds ?? [])
      .map((objectTypeId) => objectTypeId.trim())
      .filter(Boolean)
  )];
  const invalidProvenance = provenanceObjectTypeIds.find((objectTypeId) =>
    !actionType.ontology.effectObjectTypes.includes(objectTypeId)
  );
  if (invalidProvenance) {
    throw new Error(`Function provenance '${invalidProvenance}' is outside the Action effect object types.`);
  }
  const existingFunctionConfiguration = { ...(effect?.function ?? {}) };
  delete existingFunctionConfiguration.versionRange;
  const nextEffect: ActionEffectDefinition = {
    ...(effect ?? {
      id: uniqueRuleId(actionType.effects ?? [], `function-${functionId}`),
      kind: "function" as const,
      description: input.description?.trim() || actionTypeFunctionLabelFallback(functionId)
    }),
    target: functionId,
    description: input.description?.trim() || effect?.description || actionTypeFunctionLabelFallback(functionId),
    function: {
      ...existingFunctionConfiguration,
      functionId,
      version,
      autoUpgrade: input.autoUpgrade,
      inputMappings,
      provenanceObjectTypeIds,
      ...(versionRange ? { versionRange } : {})
    }
  };
  const effects = replaceOrAppendEffect(actionType.effects ?? [], nextEffect);
  return actionTypeRulesRevisionPayload(actionType, effects, actionType.parameters ?? []);
}

function actionTypeFunctionLabelFallback(functionId: string): string {
  return `Run ${functionId}`;
}

function parameterIdForProperty(parameters: ActionParameter[], propertyId: string): string {
  const normalized = identifier(propertyId);
  return parameters.find((parameter) => parameter.id === normalized)?.id
    ?? parameters.find((parameter) => parameter.label === humanize(propertyId))?.id
    ?? normalized;
}

function uniqueRuleId(effects: ActionEffectDefinition[], seed: string): string {
  const base = identifier(seed) || "rule";
  if (!effects.some((effect) => effect.id === base)) return base;
  let suffix = 2;
  while (effects.some((effect) => effect.id === `${base}_${suffix}`)) suffix += 1;
  return `${base}_${suffix}`;
}

function uniqueParameterId(parameters: ActionParameter[], seed: string): string {
  if (!parameters.some((parameter) => parameter.id === seed)) return seed;
  return seed;
}

function identifier(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function humanize(value: string): string {
  return value.replace(/[_-]+/g, " ").replace(/\b\w/g, (character) => character.toUpperCase());
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
