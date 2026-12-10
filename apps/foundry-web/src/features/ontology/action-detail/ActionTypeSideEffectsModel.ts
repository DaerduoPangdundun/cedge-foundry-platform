import type {
  ActionReminderDefinition,
  ActionEffectDefinition,
  ActionNotificationRecipientDefinition,
  ActionRulePropertyMappingDefinition,
  ActionWebhookOutputDefinition,
  ActionWebhookEffectConfiguration
} from "#shared/actions";
import {parseActionReminder, actionParameterIsTimestamp} from "#shared/actions";
import type { ActionType } from "../../../shared/types";
import { actionTypeRulesRevisionPayload } from "./ActionTypeRevisionModel";

export type ActionSideEffectEditorInput =
  | {
      id?: string;
      kind: "webhook";
      description: string;
      webhookId: string;
      mode: ActionWebhookEffectConfiguration["mode"];
      inputMappings?: ActionSideEffectMappingInput[];
      inputFunctionId?: string;
      inputFunctionVersion?: string;
      inputFunctionExternalCalls?: boolean;
      outputSchema?: ActionSideEffectOutputInput[];
      requiredWebhookInputIds?: string[];
      governedWebhookIds?: string[];
      governedFunctionIds?: string[];
    }
  | {
      id?: string;
      kind: "notify";
      reminder?: ActionReminderDefinition | null;
      description: string;
      recipients: ActionNotificationRecipientDefinition[];
      subject?: string;
      body?: string;
      link?: string;
      linkLabel?: string;
      contentFunctionId?: string;
      governedFunctionIds?: string[];
    };

export interface ActionSideEffectMappingInput {
  inputId: string;
  source: ActionRulePropertyMappingDefinition["value"]["source"];
  parameterId?: string;
  objectParameterId?: string;
  objectPropertyId?: string;
  value?: unknown;
}

export interface ActionSideEffectOutputInput {
  id: string;
  path: string;
  type: ActionWebhookOutputDefinition["type"];
  required: boolean;
}

export function actionTypeSideEffectRevisionPayload(
  actionType: ActionType,
  input: ActionSideEffectEditorInput
): Record<string, unknown> {
  const effects = actionType.effects ?? [];
  const id = input.id?.trim() || uniqueEffectId(effects, `${input.kind}-${input.description}`);
  const effect = sideEffectDefinition(id, input, actionType.parameters ?? []);
  const reminder = effects.find(candidate => candidate.id === id)?.notification?.reminder;
  if (effect.notification && reminder) effect.notification.reminder = structuredClone(reminder);
  if (effect.notification && input.kind === "notify" && input.reminder !== undefined) {
    if (input.reminder === null) delete effect.notification.reminder;
    else {
      const next = parseActionReminder(input.reminder);
      if (!actionType.parameters?.some(p=>p.id === next.atParameterId && actionParameterIsTimestamp(p))
        || !actionType.parameters?.some(p=>p.id === next.objectParameterId && p.type === "object_ref")) throw new Error("Reminder requires timestamp and object parameters");
      effect.notification.reminder = next;
    }
  }
  const nextEffects = effects.some((candidate) => candidate.id === id)
    ? effects.map((candidate) => candidate.id === id ? effect : candidate)
    : [...effects, effect];
  assertSingleWriteback(nextEffects);
  assertWritebackDependencies(nextEffects);
  return actionTypeRulesRevisionPayload(actionType, nextEffects, actionType.parameters ?? []);
}

export function removeActionTypeSideEffectRevisionPayload(
  actionType: ActionType,
  effectId: string
): Record<string, unknown> {
  const effects = actionType.effects ?? [];
  const dependents = writebackDependents(effects, effectId);
  if (dependents.length) {
    throw new Error(`Side effect '${effectId}' is still used by rule(s): ${dependents.join(", ")}. Remove those mappings first.`);
  }
  return actionTypeRulesRevisionPayload(
    actionType,
    effects.filter((effect) => effect.id !== effectId),
    actionType.parameters ?? []
  );
}

export function actionSideEffects(actionType: ActionType): ActionEffectDefinition[] {
  return (actionType.effects ?? []).filter((effect) =>
    effect.kind === "webhook" || effect.kind === "notify"
  );
}

function sideEffectDefinition(
  id: string,
  input: ActionSideEffectEditorInput,
  actionTypeParameters: NonNullable<ActionType["parameters"]>
): ActionEffectDefinition {
  if (input.kind === "webhook") {
    const webhookId = input.webhookId.trim();
    if (!webhookId) throw new Error("A governed webhook ID is required.");
    if (input.governedWebhookIds && !input.governedWebhookIds.includes(webhookId)) {
      throw new Error(`Webhook '${webhookId}' is not available in the current project catalog.`);
    }
    if (input.inputFunctionId?.trim() && !input.inputFunctionVersion?.trim()) {
      throw new Error("A webhook input Function requires an immutable saved version.");
    }
    if (input.inputFunctionId?.trim() && typeof input.inputFunctionExternalCalls !== "boolean") {
      throw new Error("A webhook input Function requires an explicit external-call capability declaration.");
    }
    if (input.inputFunctionId?.trim()
      && input.governedFunctionIds
      && !input.governedFunctionIds.includes(input.inputFunctionId.trim())) {
      throw new Error(`Function '${input.inputFunctionId.trim()}' is not available in the current project catalog.`);
    }
    const inputMappings = normalizedInputMappings(actionTypeParameters, input.inputMappings ?? []);
    if (!input.inputFunctionId?.trim()) {
      const missingRequiredInput = (input.requiredWebhookInputIds ?? [])
        .map((inputId) => inputId.trim())
        .filter(Boolean)
        .find((inputId) => !inputMappings.some((mapping) => mapping.inputId === inputId));
      if (missingRequiredInput) {
        throw new Error(`Webhook required input '${missingRequiredInput}' must be mapped.`);
      }
    }
    return {
      id,
      kind: "webhook",
      target: webhookId,
      description: input.description.trim() || webhookId,
      webhook: {
        webhookId,
        mode: input.mode,
        inputMappings,
        ...(input.mode === "writeback" ? {
          outputSchema: normalizedOutputSchema(input.outputSchema ?? [])
        } : {}),
        ...(input.inputFunctionId?.trim() ? {
          inputFunctionId: input.inputFunctionId.trim(),
          ...(input.inputFunctionVersion?.trim()
            ? { inputFunctionVersion: input.inputFunctionVersion.trim() }
            : {}),
          ...(typeof input.inputFunctionExternalCalls === "boolean"
            ? { inputFunctionExternalCalls: input.inputFunctionExternalCalls }
            : {})
        } : {})
      }
    };
  }
  const recipients = input.recipients.filter(validRecipient);
  if (!recipients.length) throw new Error("At least one governed notification recipient source is required.");
  for (const recipient of recipients) {
    if (recipient.source === "parameter"
      && !actionTypeParameters.some((parameter) => parameter.id === recipient.parameterId?.trim())) {
      throw new Error(`Notification recipient references unknown Action parameter '${recipient.parameterId ?? ""}'.`);
    }
    if (recipient.source === "object_parameter_property"
      && !actionTypeParameters.some((parameter) => parameter.id === recipient.objectParameterId?.trim())) {
      throw new Error(`Notification recipient references unknown object parameter '${recipient.objectParameterId ?? ""}'.`);
    }
    if (recipient.source === "function"
      && input.governedFunctionIds
      && !input.governedFunctionIds.includes(recipient.functionId?.trim() ?? "")) {
      throw new Error(`Function '${recipient.functionId ?? ""}' is not available in the current project catalog.`);
    }
  }
  const contentFunctionId = input.contentFunctionId?.trim();
  if (contentFunctionId
    && input.governedFunctionIds
    && !input.governedFunctionIds.includes(contentFunctionId)) {
    throw new Error(`Function '${contentFunctionId}' is not available in the current project catalog.`);
  }
  const subject = input.subject?.trim();
  const body = input.body?.trim();
  if (!contentFunctionId && (!subject || !body)) {
    throw new Error("Notification template subject and body, or a content Function, are required.");
  }
  return {
    id,
    kind: "notify",
    target: "foundry-notifications",
    description: input.description.trim() || subject || contentFunctionId || id,
    notification: {
      recipients,
      ...(subject ? { subject } : {}),
      ...(body ? { body } : {}),
      ...(input.link?.trim() ? { link: input.link.trim() } : {}),
      ...(input.linkLabel?.trim() ? { linkLabel: input.linkLabel.trim() } : {}),
      ...(contentFunctionId ? { contentFunctionId } : {})
    }
  };
}

function normalizedInputMappings(
  parameters: NonNullable<ActionType["parameters"]>,
  mappings: ActionSideEffectMappingInput[]
): ActionWebhookEffectConfiguration["inputMappings"] {
  const normalized: ActionWebhookEffectConfiguration["inputMappings"] = [];
  for (const mapping of mappings) {
    const inputId = mapping.inputId.trim();
    if (!inputId) continue;
    if (mapping.source === "parameter") {
      const parameterId = mapping.parameterId?.trim();
      if (!parameterId || !parameters.some((parameter) => parameter.id === parameterId)) {
        throw new Error(`Webhook input '${inputId}' requires an existing Action parameter.`);
      }
      normalized.push({ inputId, value: { source: "parameter", parameterId } });
    } else if (mapping.source === "object_parameter_property") {
      const objectParameterId = mapping.objectParameterId?.trim();
      const objectPropertyId = mapping.objectPropertyId?.trim();
      if (!objectParameterId
        || !objectPropertyId
        || !parameters.some((parameter) => parameter.id === objectParameterId)) {
        throw new Error(`Webhook input '${inputId}' requires an existing object parameter and property.`);
      }
      normalized.push({
        inputId,
        value: {
          source: "object_parameter_property",
          objectParameterId,
          objectPropertyId
        }
      });
    } else if (mapping.source === "static") {
      normalized.push({ inputId, value: { source: "static", value: mapping.value } });
    } else if (mapping.source === "current_user" || mapping.source === "current_time") {
      normalized.push({ inputId, value: { source: mapping.source } });
    } else {
      throw new Error(`Webhook input '${inputId}' uses unsupported source '${mapping.source}'.`);
    }
  }
  const inputIds = new Set<string>();
  for (const mapping of normalized) {
    if (inputIds.has(mapping.inputId)) {
      throw new Error(`Webhook input '${mapping.inputId}' is mapped more than once.`);
    }
    inputIds.add(mapping.inputId);
  }
  return normalized;
}

function normalizedOutputSchema(outputs: ActionSideEffectOutputInput[]): ActionWebhookOutputDefinition[] {
  const normalized = outputs.flatMap((output) => {
    const id = output.id.trim();
    const path = output.path.split(".").map((segment) => segment.trim()).filter(Boolean);
    if (!id && !path.length) return [];
    if (!id) throw new Error("Every webhook output requires an ID.");
    if (!path.length) throw new Error(`Webhook output '${id}' requires a JSON response path.`);
    return [{ id, path, type: output.type, required: output.required }];
  });
  const ids = new Set<string>();
  const paths = new Set<string>();
  for (const output of normalized) {
    if (ids.has(output.id)) throw new Error(`Webhook output ID '${output.id}' is duplicated.`);
    const path = output.path.join(".");
    if (paths.has(path)) throw new Error(`Webhook output path '${path}' is duplicated.`);
    ids.add(output.id);
    paths.add(path);
  }
  return normalized;
}

function validRecipient(recipient: ActionNotificationRecipientDefinition): boolean {
  if (recipient.source === "current_user") return true;
  if (recipient.source === "static") {
    return Boolean(recipient.userIds?.length || recipient.groupIds?.length);
  }
  if (recipient.source === "parameter") return Boolean(recipient.parameterId?.trim());
  if (recipient.source === "function") return Boolean(recipient.functionId?.trim());
  return Boolean(
    recipient.objectParameterId?.trim()
    && recipient.objectPropertyId?.trim()
  );
}

function assertSingleWriteback(effects: ActionEffectDefinition[]): void {
  const count = effects.filter((effect) =>
    effect.kind === "webhook" && effect.webhook?.mode === "writeback"
  ).length;
  if (count > 1) throw new Error("An Action can configure only one writeback webhook.");
}

function assertWritebackDependencies(effects: ActionEffectDefinition[]): void {
  for (const effect of effects) {
    for (const mapping of effect.propertyMappings ?? []) {
      if (mapping.value.source !== "writeback_response") continue;
      const webhookEffectId = mapping.value.webhookEffectId?.trim();
      const outputPath = mapping.value.outputPath ?? [];
      const webhook = effects.find((candidate) =>
        candidate.id === webhookEffectId
        && candidate.kind === "webhook"
        && candidate.webhook?.mode === "writeback"
      );
      if (!webhook) {
        throw new Error(`Rule '${effect.id}' references missing writeback side effect '${webhookEffectId ?? ""}'.`);
      }
      const declared = webhook.webhook?.outputSchema?.some((output) =>
        output.path.length === outputPath.length
        && output.path.every((segment, index) => segment === outputPath[index])
      );
      if (!declared) {
        throw new Error(`Rule '${effect.id}' references undeclared writeback output '${outputPath.join(".")}'.`);
      }
    }
  }
}

function writebackDependents(effects: ActionEffectDefinition[], effectId: string): string[] {
  return effects.flatMap((effect) => (effect.propertyMappings ?? []).some((mapping) =>
    mapping.value.source === "writeback_response" && mapping.value.webhookEffectId === effectId
  ) ? [effect.id] : []);
}

function uniqueEffectId(effects: ActionEffectDefinition[], seed: string): string {
  let candidate = identifier(seed) || "side_effect";
  let suffix = 2;
  while (effects.some((effect) => effect.id === candidate)) {
    candidate = `${identifier(seed)}_${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function identifier(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}
