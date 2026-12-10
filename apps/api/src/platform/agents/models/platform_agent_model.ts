import { randomUUID } from "node:crypto";
import type {
  PlatformAgentApplicationVariable,
  PlatformAgentCreateRequest,
  PlatformAgentDraftRecord,
  PlatformAgentDraftResponse,
  PlatformAgentGovernanceSettings,
  PlatformAgentKnowledgeSourceBinding,
  PlatformAgentOutputContract,
  PlatformAgentOutputFieldContract,
  PlatformAgentRetrievalContextBinding,
  PlatformAgentPublishSettings,
  PlatformAgentProjectBinding,
  PlatformAgentResourceType,
  PlatformAgentRunFeedbackRating,
  PlatformAgentResourceScope,
  PlatformAgentToolBinding,
  PlatformAgentTypeId,
  PlatformAgentValidationResult,
  PlatformAgentVariableKind
} from "#shared/agents";
import { isPlatformAgentSessionScopedToolName } from "../awareness/platform_agent_awareness_tool_names.js";
import { PlatformAgentError } from "./platform_agent_error.js";
export { PlatformAgentError } from "./platform_agent_error.js";

export const AGENT_RESOURCE_TYPE: PlatformAgentResourceType = "runtime-agent";

export function nowIso(): string {
  return new Date().toISOString();
}

export function stringValue(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function boundedLimit(value: number): number {
  return Math.max(1, Math.min(Number.isFinite(value) ? Math.floor(value) : 25, 100));
}

export function normalizeAgentType(value: unknown): PlatformAgentTypeId {
  return value === "assist" ? "assist" : "standard";
}

export function isLegacyRuntimeAssistantAgent(value: unknown): boolean {
  const record = recordValue(value);
  return record.agentType === "assist" &&
    record.resourceType === undefined &&
    record.projectBinding === undefined;
}

export function normalizeAgentResourceType(value: unknown): PlatformAgentResourceType {
  if (value === AGENT_RESOURCE_TYPE) return AGENT_RESOURCE_TYPE;
  throw new PlatformAgentError("agent resourceType must be runtime-agent", 400);
}

export function normalizeTemperature(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(value, 1));
}

export function normalizeRunFeedbackRating(value: unknown): PlatformAgentRunFeedbackRating {
  if (value === "helpful" || value === "unhelpful") return value;
  throw new PlatformAgentError("agent run feedback rating must be helpful or unhelpful", 400);
}

export function normalizeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function normalizeToolBindings(value: unknown, fallbackToolNames: string[] = []): PlatformAgentToolBinding[] {
  const bindings = Array.isArray(value)
    ? value.flatMap((item): PlatformAgentToolBinding[] => {
        const input = recordValue(item);
        const toolName = stringValue(input.toolName, "");
        if (!toolName) return [];
        const mode = input.mode === "sql" || input.mode === "dsl" || input.mode === "native"
          ? input.mode
          : undefined;
        const phase = input.phase === "evidence" || input.phase === "reasoning"
          ? input.phase
          : undefined;
        return [{
          toolName,
          ...(mode ? { mode } : {}),
          ...(phase ? { phase } : {}),
          ...(typeof input.required === "boolean" ? { required: input.required } : {}),
          ...(typeof input.description === "string" && input.description.trim()
            ? { description: input.description.trim() }
            : {}),
          ...(input.config && typeof input.config === "object" && !Array.isArray(input.config)
            ? { config: input.config as Record<string, unknown> }
            : {})
        }];
      })
    : [];
  const seen = new Set<string>();
  const normalized = bindings.filter((binding) => {
    if (isPlatformAgentSessionScopedToolName(binding.toolName)) return false;
    if (seen.has(binding.toolName)) return false;
    seen.add(binding.toolName);
    return true;
  });
  for (const toolName of fallbackToolNames) {
    if (isPlatformAgentSessionScopedToolName(toolName)) continue;
    if (!seen.has(toolName)) {
      normalized.push({ toolName });
      seen.add(toolName);
    }
  }
  return normalized;
}

export const CAD_BOQ_OUTPUT_VIEWS = ["ledger", "measurement_basis"] as const;
export const CAD_BOQ_OUTPUT_REVIEW_TOPICS = ["units", "annotation_association", "segment_boundaries",
  "physical_scope", "unannotated_geometry", "pricing", "professional_review"] as const;

/** A bound presentation may never be widened into a model-authored answer. */
export function agentOutputContractProfileErrors(value: unknown): string[] {
  const input = recordValue(value);
  if (input.evidenceProfile === undefined) return [];
  if (input.evidenceProfile !== "cad_boq_measurement_v1") return ["Unknown Agent output evidence profile."];
  const errors: string[] = [];
  if (input.mode !== "structured" || input.answerField !== "evidenceView")
    errors.push("CAD BoQ output profile requires structured mode and answerField=evidenceView.");
  if (input.displayFields !== undefined && (!Array.isArray(input.displayFields) || input.displayFields.length))
    errors.push("CAD BoQ output profile does not allow model-authored display fields.");
  const fields = Array.isArray(input.fields) ? input.fields.map(recordValue) : [];
  const names = ["evidenceView", "evidenceResultIds", "reviewTopics"];
  if (fields.length !== names.length || new Set(fields.map(field => field.name)).size !== names.length
    || fields.some(field => !names.includes(String(field.name))))
    errors.push("CAD BoQ output profile must declare exactly evidenceView, evidenceResultIds and reviewTopics.");
  const sameEnum = (value: unknown, expected: readonly string[]) => Array.isArray(value)
    && value.length === expected.length && new Set(value).size === expected.length
    && value.every(entry => typeof entry === "string" && expected.includes(entry));
  for (const name of names) {
    const field = fields.find(candidate => candidate.name === name);
    if (!field || (field.required !== undefined && field.required !== true)
      || field.minLength !== undefined || field.maxLength !== undefined || field.nullable === true || field.constValue !== undefined) {
      errors.push(`CAD BoQ output field '${name}' must be required with its fixed profile constraints.`); continue;
    }
    if (name === "evidenceView") {
      if (field.type !== "string" || !sameEnum(field.enum, CAD_BOQ_OUTPUT_VIEWS)
        || field.minItems !== undefined || field.maxItems !== undefined)
        errors.push("CAD BoQ evidenceView must be the ledger or measurement_basis enum.");
    } else if (field.type !== "string_array" || field.minItems !== (name === "evidenceResultIds" ? 1 : 0)
      || field.maxItems !== (name === "evidenceResultIds" ? 8 : CAD_BOQ_OUTPUT_REVIEW_TOPICS.length)
      || (name === "evidenceResultIds" ? field.enum !== undefined : !sameEnum(field.enum, CAD_BOQ_OUTPUT_REVIEW_TOPICS))) {
      errors.push(`CAD BoQ output field '${name}' must retain the fixed array bounds and allowed values.`);
    }
  }
  return errors;
}

export function normalizeAgentOutputContract(value: unknown): PlatformAgentOutputContract | undefined {
  const input = recordValue(value);
  const profileErrors = agentOutputContractProfileErrors(input);
  if (profileErrors.length) throw new PlatformAgentError(profileErrors.join(" "), 400);
  if (input.mode !== "structured") return undefined;
  const fields = Array.isArray(input.fields)
    ? input.fields.flatMap((item): PlatformAgentOutputFieldContract[] => {
        const field = recordValue(item);
        const name = stringValue(field.name, "");
        if (!name) return [];
        const type = field.type === "number" || field.type === "integer" || field.type === "boolean" || field.type === "string_array"
          ? field.type
          : "string";
        const enumValues = normalizeStringList(field.enum);
        const fixed = field.constValue;
        if (fixed !== undefined) {
          const validFixed = type === "string" ? typeof fixed === "string"
            : type === "boolean" ? typeof fixed === "boolean"
            : type === "integer" ? typeof fixed === "number" && Number.isInteger(fixed)
            : type === "number" ? typeof fixed === "number" && Number.isFinite(fixed) : false;
          if (!validFixed || field.nullable === true || (typeof fixed === "string" && enumValues.length > 0 && !enumValues.includes(fixed))) {
            throw new PlatformAgentError(`Output field '${name}' has an incompatible fixed constant value.`, 400);
          }
        }
        const minLength = typeof field.minLength === "number" && Number.isFinite(field.minLength)
          ? Math.max(0, Math.floor(field.minLength))
          : undefined;
        const maxLength = typeof field.maxLength === "number" && Number.isFinite(field.maxLength)
          ? Math.max(0, Math.floor(field.maxLength))
          : undefined;
        const minItems = typeof field.minItems === "number" && Number.isFinite(field.minItems)
          ? Math.max(0, Math.floor(field.minItems))
          : undefined;
        const maxItems = typeof field.maxItems === "number" && Number.isFinite(field.maxItems)
          ? Math.max(0, Math.floor(field.maxItems))
          : undefined;
        return [{
          name,
          type,
          required: field.required !== false,
          ...(typeof field.nullable === "boolean" ? { nullable: field.nullable } : {}),
          ...(fixed !== undefined ? { constValue: fixed as string | number | boolean } : {}),
          ...(typeof field.description === "string" && field.description.trim()
            ? { description: field.description.trim() }
            : {}),
          ...(enumValues.length ? { enum: enumValues } : {}),
          ...(minLength !== undefined ? { minLength } : {}),
          ...(maxLength !== undefined ? { maxLength } : {}),
          ...(type === "string" && Array.isArray(field.excludedPhrases) ? {
            excludedPhrases: [...new Set(field.excludedPhrases.filter((item): item is string => typeof item === "string" && !!item.trim()).map(item => item.trim().slice(0, 200)))].slice(0, 32)
          } : {}),
          ...(minItems !== undefined ? { minItems } : {}),
          ...(maxItems !== undefined ? { maxItems } : {})
        }];
      })
    : [];
  const deduplicated = fields.filter((field, index) => fields.findIndex((candidate) => candidate.name === field.name) === index);
  const answerField = stringValue(input.answerField, deduplicated[0]?.name ?? "answer");
  const displayFields = normalizeStringList(input.displayFields).filter((name) => name !== answerField);
  return {
    mode: "structured",
    ...(input.evidenceProfile === "cad_boq_measurement_v1" ? { evidenceProfile: "cad_boq_measurement_v1" as const } : {}),
    fields: deduplicated,
    answerField,
    ...(displayFields.length ? { displayFields } : {}),
    maxRepairAttempts: input.maxRepairAttempts === 0 ? 0 : input.maxRepairAttempts === 2 ? 2 : 1,
    failureMode: input.failureMode === "failed" ? "failed" : "incomplete"
  };
}

export function normalizeVariables(value: unknown): PlatformAgentApplicationVariable[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): PlatformAgentApplicationVariable[] => {
    if (!item || typeof item !== "object") return [];
    const input = item as Partial<PlatformAgentApplicationVariable>;
    const name = stringValue(input.name, "");
    if (!name) return [];
    const kind: PlatformAgentVariableKind = input.kind === "objectSet" ? "objectSet" : "string";
    return [{
      variableId: stringValue(input.variableId, randomUUID()),
      kind,
      name,
      ...(typeof input.description === "string" ? { description: input.description } : {}),
      ...(input.defaultValue !== undefined ? { defaultValue: input.defaultValue } : {}),
      ...(typeof input.llmVisible === "boolean" ? { llmVisible: input.llmVisible } : {}),
      accessMode: input.accessMode === "READ_WRITE" ? "READ_WRITE" : "READ_ONLY",
      ...(typeof input.objectTypeId === "string" && input.objectTypeId.trim()
        ? { objectTypeId: input.objectTypeId.trim() }
        : {}),
      ...(typeof input.savedObjectSetId === "string" && input.savedObjectSetId.trim()
        ? { savedObjectSetId: input.savedObjectSetId.trim() }
        : {}),
      ...(typeof input.objectSetTotal === "number" && Number.isFinite(input.objectSetTotal)
        ? { objectSetTotal: Math.max(0, Math.floor(input.objectSetTotal)) }
        : {}),
      ...(typeof input.membershipVersion === "string" && input.membershipVersion.trim()
        ? { membershipVersion: input.membershipVersion.trim() }
        : {}),
      ...(typeof input.objectSetSavedAt === "string" && input.objectSetSavedAt.trim()
        ? { objectSetSavedAt: input.objectSetSavedAt.trim() }
        : {})
    }];
  });
}

export function objectSetIdsFromVariables(variables: PlatformAgentApplicationVariable[]): string[] {
  return Array.from(new Set(
    variables
      .map((variable) => variable.savedObjectSetId)
      .filter((value): value is string => Boolean(value))
  ));
}

export function mergeObjectSetIds(
  variables: PlatformAgentApplicationVariable[],
  explicitIds: string[] = []
): string[] {
  return Array.from(new Set([...objectSetIdsFromVariables(variables), ...explicitIds]));
}

export function defaultGovernance(): PlatformAgentGovernanceSettings {
  return {
    citationsRequired: true,
    approvalRequiredForWrites: true,
    feedbackEnabled: true
  };
}

/**
 * The API keeps the initial instruction body empty so the UI can supply its
 * localized seed without the backend hard-coding a visible language.
 */
export function defaultInstructions(): string {
  return "";
}

export function mergeGovernance(
  current: PlatformAgentGovernanceSettings,
  update: Partial<PlatformAgentGovernanceSettings> | undefined
): PlatformAgentGovernanceSettings {
  return {
    citationsRequired: typeof update?.citationsRequired === "boolean"
      ? update.citationsRequired
      : current.citationsRequired,
    approvalRequiredForWrites: typeof update?.approvalRequiredForWrites === "boolean"
      ? update.approvalRequiredForWrites
      : current.approvalRequiredForWrites,
    feedbackEnabled: typeof update?.feedbackEnabled === "boolean"
      ? update.feedbackEnabled
      : current.feedbackEnabled
  };
}

export function defaultPublishSettings(): PlatformAgentPublishSettings {
  return {
    function: {
      enabled: false
    }
  };
}

export type AgentProjectBindingInput = {
  projectId?: unknown;
  resourceId?: unknown;
  resourceType?: unknown;
  projectBinding?: PlatformAgentProjectBinding;
};

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function normalizeAgentPublishSettings(
  value: unknown,
  fallback: PlatformAgentPublishSettings = defaultPublishSettings()
): PlatformAgentPublishSettings {
  const input = recordValue(value);
  const functionInput = recordValue(input.function);
  const fallbackFunction = fallback.function ?? defaultPublishSettings().function;
  const ontologyId = optionalText(functionInput.ontologyId) ?? fallbackFunction.ontologyId;
  const functionName = optionalText(functionInput.functionName) ?? fallbackFunction.functionName;
  const apiName = optionalText(functionInput.apiName) ?? fallbackFunction.apiName;
  const description = typeof functionInput.description === "string"
    ? functionInput.description.trim()
    : fallbackFunction.description;
  const conversationInput = Object.prototype.hasOwnProperty.call(input, "conversation")
    ? recordValue(input.conversation)
    : recordValue(fallback.conversation);
  const conversationInputPlaceholder = optionalText(conversationInput.inputPlaceholder);
  const conversationSuggestedPrompts = normalizeAgentSuggestedPrompts(conversationInput.suggestedPrompts);
  const knowledgeSources = normalizeAgentKnowledgeSources(input.knowledgeSources ?? fallback.knowledgeSources);
  const retrievalContexts = normalizeAgentRetrievalContexts(input.retrievalContexts ?? fallback.retrievalContexts);
  return {
    function: {
      enabled: typeof functionInput.enabled === "boolean"
        ? functionInput.enabled
        : fallbackFunction.enabled,
      ...(ontologyId ? { ontologyId } : {}),
      ...(functionName ? { functionName } : {}),
      ...(apiName ? { apiName } : {}),
      ...(description ? { description } : {})
    },
    ...(conversationInputPlaceholder || conversationSuggestedPrompts.length
      ? {
          conversation: {
            ...(conversationInputPlaceholder ? { inputPlaceholder: conversationInputPlaceholder } : {}),
            ...(conversationSuggestedPrompts.length ? { suggestedPrompts: conversationSuggestedPrompts } : {})
          }
        }
      : {}),
    ...(knowledgeSources.length ? { knowledgeSources } : {}),
    ...(retrievalContexts.length ? { retrievalContexts } : {})
  };
}

function normalizeAgentSuggestedPrompts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((prompt): string[] => {
    const normalized = optionalText(prompt);
    if (!normalized || seen.has(normalized)) return [];
    seen.add(normalized);
    return [normalized];
  });
}

export function normalizeAgentKnowledgeSources(value: unknown): PlatformAgentKnowledgeSourceBinding[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item): PlatformAgentKnowledgeSourceBinding[] => {
    const input = recordValue(item);
    const sourceType = input.sourceType === "notepad" ? "notepad" : input.sourceType === "dataset" ? "dataset" : undefined;
    const sourceId = optionalText(input.sourceId);
    const title = optionalText(input.title);
    if (!sourceType || !sourceId || !title) return [];
    const key = `${sourceType}:${sourceId}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{
      sourceType,
      sourceId,
      title,
      ...(optionalText(input.projectId) ? { projectId: optionalText(input.projectId) } : {}),
      ...(optionalText(input.resourceId) ? { resourceId: optionalText(input.resourceId) } : {}),
      ...(optionalText(input.resourceType) ? { resourceType: optionalText(input.resourceType) } : {}),
      ...(optionalText(input.description) ? { description: optionalText(input.description) } : {}),
      ...(optionalText(input.content) ? { content: optionalText(input.content) } : {})
    }];
  });
}

function optionalBoundedInteger(value: unknown, min: number, max: number): number | undefined {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return undefined;
  return Math.max(min, Math.min(max, Math.floor(numeric)));
}

function optionalBoundedNumber(value: unknown, min: number, max: number): number | undefined {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return undefined;
  return Math.max(min, Math.min(max, numeric));
}

export function normalizeAgentRetrievalContexts(value: unknown): PlatformAgentRetrievalContextBinding[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item): PlatformAgentRetrievalContextBinding[] => {
    const input = recordValue(item);
    if (input.sourceType === "function") {
      const contextId = optionalText(input.contextId) ?? "function-context";
      const functionId = optionalText(input.functionId);
      const key = `function:${contextId}`;
      if (seen.has(key)) return [];
      seen.add(key);
      const applicationVariableIds = Array.isArray(input.applicationVariableIds)
        ? Array.from(new Set(input.applicationVariableIds
          .map(optionalText)
          .filter((variableId): variableId is string => Boolean(variableId))))
        : [];
      const projectId = optionalText(input.projectId);
      const resourceId = optionalText(input.resourceId);
      const resourceType = optionalText(input.resourceType);
      const maxContextChars = optionalBoundedInteger(input.maxContextChars, 1000, 20000);
      return [{
        contextId,
        sourceType: "function",
        ...(functionId ? { functionId } : {}),
        title: optionalText(input.title) ?? "Function-backed context",
        ...(applicationVariableIds.length ? { applicationVariableIds } : {}),
        ...(projectId ? { projectId } : {}),
        ...(resourceId ? { resourceId } : {}),
        ...(resourceType ? { resourceType } : {}),
        ...(maxContextChars !== undefined ? { maxContextChars } : {})
      }];
    }
    if (input.sourceType !== "long_turn_memory" && input.sourceType !== "ontology") return [];
    if (input.sourceType === "ontology") {
      const contextId = optionalText(input.contextId) ?? "ontology-context";
      const key = `ontology:${contextId}`;
      if (seen.has(key)) return [];
      seen.add(key);
      const objectTypeId = optionalText(input.objectTypeId);
      const inputVariableId = optionalText(input.inputVariableId);
      const propertyIds = Array.isArray(input.propertyIds)
        ? Array.from(new Set(input.propertyIds.map(optionalText).filter((propertyId): propertyId is string => Boolean(propertyId))))
        : [];
      const limit = optionalBoundedInteger(input.limit, 1, 20);
      const maxContextChars = optionalBoundedInteger(input.maxContextChars, 1000, 20000);
      const projectId = optionalText(input.projectId);
      const resourceId = optionalText(input.resourceId);
      const resourceType = optionalText(input.resourceType);
      return [{
        contextId,
        sourceType: "ontology",
        title: optionalText(input.title) ?? objectTypeId ?? "Ontology context",
        ontologyInputMode: input.ontologyInputMode === "variable" ? "variable" : "static",
        ontologyRetrievalMode: input.ontologyRetrievalMode === "semantic" ? "semantic" : "fixed",
        ...(objectTypeId ? { objectTypeId } : {}),
        ...(inputVariableId ? { inputVariableId } : {}),
        ...(propertyIds.length ? { propertyIds } : {}),
        ...(projectId ? { projectId } : {}),
        ...(resourceId ? { resourceId } : {}),
        ...(resourceType ? { resourceType } : {}),
        ...(limit !== undefined ? { limit } : {}),
        ...(maxContextChars !== undefined ? { maxContextChars } : {})
      }];
    }
    const contextId = optionalText(input.contextId) ?? "long-turn-memory";
    const title = optionalText(input.title) ?? optionalText(input.datasetId) ?? "Long-turn memory";
    const mode = input.mode === "full_text" ? "full_text" : "relevant_chunks";
    const key = `long_turn_memory:${contextId}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const limit = optionalBoundedInteger(input.limit, 1, 12);
    const scoreThreshold = optionalBoundedNumber(input.scoreThreshold, 0, 1);
    const maxContextChars = optionalBoundedInteger(input.maxContextChars, 1000, 20000);
    const projectId = optionalText(input.projectId);
    const resourceId = optionalText(input.resourceId);
    const resourceType = optionalText(input.resourceType);
    const datasetId = optionalText(input.datasetId);
    const collectionName = optionalText(input.collectionName);
    const vectorNamespace = optionalText(input.vectorNamespace);
    const indexId = optionalText(input.indexId);
    return [{
      contextId,
      sourceType: "long_turn_memory",
      title,
      mode,
      ...(projectId ? { projectId } : {}),
      ...(resourceId ? { resourceId } : {}),
      ...(resourceType ? { resourceType } : {}),
      ...(datasetId ? { datasetId } : {}),
      ...(collectionName ? { collectionName } : {}),
      ...(vectorNamespace ? { vectorNamespace } : {}),
      ...(indexId ? { indexId } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(scoreThreshold !== undefined ? { scoreThreshold } : {}),
      ...(maxContextChars !== undefined ? { maxContextChars } : {})
    }];
  });
}

export function agentFunctionApiNameFromName(name: string, agentId: string): string {
  const words = name
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const camel = words.map((word, index) => {
    const lower = word.toLowerCase();
    return index === 0 ? lower : `${lower.charAt(0).toUpperCase()}${lower.slice(1)}`;
  }).join("");
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(camel)) return camel;
  const suffix = agentId.replace(/[^A-Za-z0-9]/g, "").slice(0, 8) || "Agent";
  return `agentFunction${suffix}`;
}

export function nextAgentPublishedFunctionVersion(currentVersion?: string): string {
  if (!currentVersion) return "1.0.0";
  const parts = currentVersion.split(".").map((part) => Number(part));
  if (parts.length !== 3 || parts.some((part) => !Number.isInteger(part) || part < 0)) {
    return "1.0.0";
  }
  return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
}

export function normalizeAgentProjectBinding(
  request: AgentProjectBindingInput,
  options: {
    existing?: { projectId?: string; resourceId?: string; resourceType?: unknown } | null;
    allowExistingFallback?: boolean;
  }
): PlatformAgentProjectBinding {
  const requestBinding = request.projectBinding;
  const existing = options.allowExistingFallback ? options.existing : undefined;
  const projectId = optionalText(request.projectId) ??
    optionalText(requestBinding?.projectId) ??
    optionalText(existing?.projectId);
  const resourceId = optionalText(request.resourceId) ??
    optionalText(requestBinding?.resourceId) ??
    optionalText(existing?.resourceId);
  if (!projectId || !resourceId) {
    throw new PlatformAgentError("agent project binding requires projectId and resourceId", 400);
  }
  const resourceType = normalizeAgentResourceType(
    request.resourceType ?? requestBinding?.resourceType ?? existing?.resourceType
  );
  if (options.existing?.projectId && projectId !== options.existing.projectId) {
    throw new PlatformAgentError("agent projectId cannot change after resource binding is established", 409);
  }
  if (options.existing?.resourceId && resourceId !== options.existing.resourceId) {
    throw new PlatformAgentError("agent resourceId cannot change after resource binding is established", 409);
  }
  return {
    projectId,
    resourceId,
    resourceType
  };
}

export function normalizeAgentDraftRecord(
  draft: PlatformAgentDraftRecord
): PlatformAgentDraftRecord {
  const projectBinding = normalizeAgentProjectBinding({}, {
    existing: draft,
    allowExistingFallback: true
  });
  const toolNames = normalizeStringList(draft.toolNames);
  const toolBindings = normalizeToolBindings(draft.toolBindings, toolNames);
  return {
    ...draft,
    projectId: projectBinding.projectId,
    resourceId: projectBinding.resourceId,
    resourceType: projectBinding.resourceType,
    projectBinding,
    speechModel: stringValue(draft.speechModel, ""),
    executionMode: draft.executionMode === "evidence_first" ? "evidence_first" : "tool_loop",
    outputContract: normalizeAgentOutputContract(draft.outputContract),
    toolNames: toolBindings.map((binding) => binding.toolName),
    toolBindings,
    publishSettings: normalizeAgentPublishSettings(draft.publishSettings),
    ...(draft.publishedFunction ? { publishedFunction: draft.publishedFunction } : {})
  };
}

export function agentDraftResponse(
  draft: PlatformAgentDraftRecord,
  validation?: PlatformAgentValidationResult
): PlatformAgentDraftResponse {
  return {
    ok: true,
    kind: "agent_draft",
    generatedAt: nowIso(),
    draft,
    ...(validation ? { validation } : {})
  };
}
