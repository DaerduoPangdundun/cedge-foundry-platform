import type {
  LogicActionBinding,
  ActionType,
  LogicActionBlockPlacement,
  LogicBlockDefinition,
  LogicFunctionDefinition,
  LogicParameterDefinition,
  OntologyProperty,
  OntologyRegistryResponse,
  RegistryObjectType
} from "../../../shared/types";
import type { I18nApi } from "../../../i18n";
import { logicDisplayText } from "../shared/logic-format";

export type LogicBlockClipboard = {
  actionBindings: LogicActionBinding[];
  blocks: LogicBlockDefinition[];
  outputs: LogicParameterDefinition[];
  rootBlockId: string;
};

export function addActionBlockToDraftDefinition(
  definition: LogicFunctionDefinition,
  action: ActionType,
  placement?: LogicActionBlockPlacement
): LogicFunctionDefinition {
  const actionLabel = action.name ?? action.title ?? action.id;
  const blockIndex = definition.blocks.filter((block) => block.kind === "apply_action").length + 1;
  const blockId = uniqueBlockId("apply-action", definition.blocks, blockIndex);
  const outputId = uniqueOutputId(`${parameterIdFromLabel(actionLabel) || "action"}Proposal`, definition.outputs);
  const parameterRefs = (action.parameters ?? []).map((parameter) => parameter.id).filter(Boolean);
  const actionObjectTypeIds = [
    ...(action.objectTypes ?? []),
    action.ontology?.primaryObjectType,
    ...(action.ontology?.affectedObjectTypes ?? []),
    ...(action.ontology?.effectObjectTypes ?? [])
  ].filter((value): value is string => Boolean(value));
  const block: LogicBlockDefinition = {
    id: blockId,
    kind: "apply_action",
    label: actionLabel,
    description: action.description,
    actionTypeId: action.id,
    parentBlockId: placement?.parentBlockId,
    parentPath: placement?.parentPath,
    inputRefs: parameterRefs,
    inputBindings: {},
    outputKey: outputId,
    guardrails: action.guardrails?.slice(0, 6)
  };
  const output: LogicParameterDefinition = {
    id: outputId,
    label: `${actionLabel} proposal`,
    type: "action_proposal",
    required: true,
    description: action.description
  };
  const reviewPolicy = action.approvalRequired ? "approval_required" as const : "proposal_required" as const;
  const actionBindings = definition.actionBindings.some((binding) => binding.actionTypeId === action.id)
    ? definition.actionBindings
    : [
        ...definition.actionBindings,
        {
          actionTypeId: action.id,
          mode: "proposal_only" as const,
          reviewPolicy
        }
      ];
  return {
    ...definition,
    blocks: [...definition.blocks, block],
    outputs: [...definition.outputs, output],
    actionBindings,
    ontologyBinding: {
      ...definition.ontologyBinding,
      objectTypeIds: [...new Set([...definition.ontologyBinding.objectTypeIds, ...actionObjectTypeIds])]
    },
    execution: {
      ...definition.execution,
      defaultMode: "proposal",
      allowedModes: [...new Set([...definition.execution.allowedModes, "proposal" as const])],
      reviewPolicy
    },
    updatedAt: new Date().toISOString()
  };
}

export function copyLogicBlockFromDraftDefinition(
  definition: LogicFunctionDefinition,
  blockId: string
): LogicBlockClipboard | null {
  const rootBlock = definition.blocks.find((block) => block.id === blockId);
  if (!rootBlock) return null;
  const copiedBlockIds = new Set<string>([rootBlock.id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const block of definition.blocks) {
      if (block.parentBlockId && copiedBlockIds.has(block.parentBlockId) && !copiedBlockIds.has(block.id)) {
        copiedBlockIds.add(block.id);
        changed = true;
      }
    }
  }
  const blocks = definition.blocks
    .filter((block) => copiedBlockIds.has(block.id))
    .map(copyBlockDefinition);
  const copiedOutputIds = new Set(blocks.map((block) => block.outputKey).filter((value): value is string => Boolean(value)));
  const outputs = definition.outputs
    .filter((output) => copiedOutputIds.has(output.id))
    .map(copyParameterDefinition);
  const copiedActionTypeIds = new Set(
    blocks
      .filter((block) => block.kind === "apply_action")
      .map((block) => block.actionTypeId)
      .filter((value): value is string => Boolean(value))
  );
  const actionBindings = definition.actionBindings
    .filter((binding) => copiedActionTypeIds.has(binding.actionTypeId))
    .map((binding) => ({ ...binding }));
  return {
    actionBindings,
    blocks,
    outputs,
    rootBlockId: rootBlock.id
  };
}

export function pasteLogicBlockClipboardIntoDraftDefinition(
  definition: LogicFunctionDefinition,
  clipboard: LogicBlockClipboard | null,
  placement?: LogicActionBlockPlacement
): LogicFunctionDefinition {
  if (!clipboard?.blocks.length) return definition;
  const rootBlock = clipboard.blocks.find((block) => block.id === clipboard.rootBlockId) ?? clipboard.blocks[0];
  const originalBlockIds = new Set(clipboard.blocks.map((block) => block.id));
  const blockIdMap = new Map<string, string>();
  const outputIdMap = new Map<string, string>();
  const usedBlockIds = new Set(definition.blocks.map((block) => block.id));
  const usedOutputIds = new Set(definition.outputs.map((output) => output.id));

  for (const block of clipboard.blocks) {
    const nextId = uniqueBlockIdFromBase(`${block.id}-copy`, usedBlockIds);
    usedBlockIds.add(nextId);
    blockIdMap.set(block.id, nextId);
  }

  for (const output of clipboard.outputs) {
    const nextId = uniqueOutputIdFromBase(`${output.id}Copy`, usedOutputIds);
    usedOutputIds.add(nextId);
    outputIdMap.set(output.id, nextId);
  }
  for (const block of clipboard.blocks) {
    if (block.outputKey && !outputIdMap.has(block.outputKey)) {
      const nextId = uniqueOutputIdFromBase(`${block.outputKey}Copy`, usedOutputIds);
      usedOutputIds.add(nextId);
      outputIdMap.set(block.outputKey, nextId);
    }
  }

  const pastedOutputs = clipboard.outputs.map((output) => ({
    ...copyParameterDefinition(output),
    id: outputIdMap.get(output.id) ?? output.id
  }));
  const pastedBlocks = clipboard.blocks.map((block) => {
    const pastedBlock: LogicBlockDefinition = {
      ...copyBlockDefinition(block),
      id: blockIdMap.get(block.id) ?? block.id,
      inputBindings: remapInputBindings(block.inputBindings, outputIdMap),
      outputKey: block.outputKey ? outputIdMap.get(block.outputKey) ?? block.outputKey : undefined
    };
    if (block.id === rootBlock.id) {
      pastedBlock.parentBlockId = placement?.parentBlockId;
      pastedBlock.parentPath = placement?.parentPath;
    } else if (block.parentBlockId && originalBlockIds.has(block.parentBlockId)) {
      pastedBlock.parentBlockId = blockIdMap.get(block.parentBlockId);
      pastedBlock.parentPath = block.parentPath;
    } else {
      pastedBlock.parentBlockId = undefined;
      pastedBlock.parentPath = undefined;
    }
    return pastedBlock;
  });

  return {
    ...definition,
    actionBindings: mergeActionBindings(definition.actionBindings, clipboard.actionBindings),
    blocks: [...definition.blocks, ...pastedBlocks],
    outputs: [...definition.outputs, ...pastedOutputs],
    updatedAt: new Date().toISOString()
  };
}

export function updateActionInputBindingInDraftDefinition(
  definition: LogicFunctionDefinition,
  blockId: string,
  parameterId: string,
  valueRef: string
): LogicFunctionDefinition {
  const blocks = definition.blocks.map((block) => {
    if (block.id !== blockId || block.kind !== "apply_action") return block;
    const inputBindings = { ...(block.inputBindings ?? {}) };
    if (valueRef) {
      inputBindings[parameterId] = valueRef;
    } else {
      delete inputBindings[parameterId];
    }
    return { ...block, inputBindings };
  });
  if (blocks.every((block, index) => block === definition.blocks[index])) return definition;
  return {
    ...definition,
    blocks,
    updatedAt: new Date().toISOString()
  };
}

export function normalizeConditionActionBranchPlacements(definition: LogicFunctionDefinition): LogicFunctionDefinition {
  const replacements = new Map<string, LogicBlockDefinition>();

  for (const conditionBlock of definition.blocks.filter((block) => block.kind === "condition")) {
    const childActionBlocks = definition.blocks.filter((block) =>
      block.kind === "apply_action" && block.parentBlockId === conditionBlock.id
    );
    if (!childActionBlocks.length) continue;

    for (const childActionBlock of childActionBlocks) {
      const nextParentPath = childActionBlock.parentPath === "else"
        ? "else"
        : "then";
      if (childActionBlock.parentPath !== nextParentPath) {
        replacements.set(childActionBlock.id, {
          ...childActionBlock,
          parentPath: nextParentPath
        });
      }
    }
  }

  if (!replacements.size) return definition;
  return {
    ...definition,
    blocks: definition.blocks.map((block) => replacements.get(block.id) ?? block),
    updatedAt: new Date().toISOString()
  };
}

export function mergeActionTypesWithOntologyGeneratedActions(
  actionTypes: ActionType[],
  ontology: OntologyRegistryResponse | null,
  i18n: I18nApi
): ActionType[] {
  if (!ontology?.objectTypes?.length) return actionTypes;
  const existingIds = new Set(actionTypes.map((action) => action.id));
  const generated = ontology.objectTypes.flatMap((objectType) =>
    ontologyGeneratedActionKinds(objectType).map((kind) => ontologyGeneratedActionType(objectType, kind, i18n))
  ).filter((action) => !existingIds.has(action.id));
  return [...actionTypes, ...generated];
}

function ontologyGeneratedActionKinds(objectType: RegistryObjectType): Array<"create" | "modify" | "delete"> {
  const kinds = objectType.generatedActionKinds?.filter((kind): kind is "create" | "modify" | "delete" =>
    kind === "create" || kind === "modify" || kind === "delete"
  );
  return kinds?.length ? kinds : ["create", "modify", "delete"];
}

function ontologyGeneratedActionType(
  objectType: RegistryObjectType,
  kind: "create" | "modify" | "delete",
  i18n: I18nApi
): ActionType {
  const objectLabel = titleCaseGeneratedActionObject(ontologyObjectLabel(objectType, i18n));
  const actionLabel = `${generatedActionVerb(kind)} ${objectLabel}`;
  const parameters = ontologyActionParameters(objectType, kind);
  const effectKind = kind === "modify" ? "update" : kind;
  return {
    id: `ontology:${objectType.id}:${kind}`,
    version: "ontology-generated-v1",
    title: actionLabel,
    name: actionLabel,
    description: `${actionLabel} from ontology object type ${objectLabel}.`,
    operation: "unknown",
    objectTypes: [objectType.id],
    ontology: {
      primaryObjectType: objectType.id,
      affectedObjectTypes: [objectType.id],
      effectObjectTypes: [objectType.id]
    },
    riskLevel: kind === "delete" ? "high" : "medium",
    executionMode: "proposal_only",
    approvalRequired: kind === "delete",
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters,
    validationRules: [],
    effects: [{
      id: `${kind}-${objectType.id}`,
      kind: effectKind,
      target: objectType.id,
      description: actionLabel
    }],
    requiredToolboxes: [],
    authorization: {
      notes: ["Generated from the active ontology registry for AIP Logic composition."]
    },
    executor: {
      name: "ontology-generated-proposal",
      supported: false,
      notes: ["The Logic runtime creates a governed proposal; no direct executor is attached."]
    },
    guardrails: [
      "Generated ontology edits run as proposals from AIP Logic.",
      "Preview runs do not apply ontology edits."
    ],
    writeCapable: true,
    dryRunSupported: true
  };
}

function ontologyActionParameters(
  objectType: RegistryObjectType,
  kind: "create" | "modify" | "delete"
): ActionType["parameters"] {
  const editableProperties = (objectType.properties ?? []).filter((property) => !isPrimaryOntologyProperty(property));
  const identityParameters: NonNullable<ActionType["parameters"]> = kind === "create"
    ? []
    : [{
        id: "objectId",
        label: "Object ID",
        type: "string" as const,
        required: true,
        description: `Existing ${objectType.id} object identifier.`
      }];
  if (kind === "delete") return identityParameters;
  return [
    ...identityParameters,
    ...editableProperties.map((property) => ({
      id: parameterIdFromOntologyProperty(property),
      label: ontologyPropertyLabel(property),
      type: actionParameterType(property),
      required: Boolean(property.required),
      description: property.description ? String(property.description) : undefined,
      objectType: objectType.id
    }))
  ];
}

function isPrimaryOntologyProperty(property: OntologyProperty): boolean {
  const id = property.id.toLowerCase();
  return id === "id" || property.sourceField === "primary_key";
}

function parameterIdFromOntologyProperty(property: OntologyProperty): string {
  return parameterIdFromLabel(ontologyPropertyLabel(property)) || property.id;
}

function ontologyPropertyLabel(property: OntologyProperty): string {
  return String(property.label ?? property.name ?? property.id);
}

function actionParameterType(property: OntologyProperty): NonNullable<ActionType["parameters"]>[number]["type"] {
  switch (String(property.type).toLowerCase()) {
    case "number":
    case "integer":
    case "long":
    case "double":
    case "float":
    case "decimal":
      return "number";
    case "boolean":
      return "boolean";
    case "array":
      return "array";
    default:
      return "string";
  }
}

function ontologyObjectLabel(objectType: RegistryObjectType, i18n: I18nApi): string {
  return logicDisplayText(objectType.label ?? objectType.name ?? objectType.id, i18n, objectType.id);
}

function generatedActionVerb(kind: "create" | "modify" | "delete"): string {
  switch (kind) {
    case "create":
      return "Create";
    case "modify":
      return "Edit";
    case "delete":
      return "Delete";
  }
}

function titleCaseGeneratedActionObject(label: string): string {
  const trimmed = label.trim();
  if (!trimmed || /[A-Z]/.test(trimmed)) return trimmed;
  return trimmed.replace(/\b[a-z0-9]/g, (value) => value.toUpperCase());
}

function uniqueBlockId(kind: string, blocks: readonly LogicBlockDefinition[], index: number): string {
  const base = kind.replace(/_/g, "-");
  const candidate = index > 1 ? `${base}-${index}` : base;
  if (!blocks.some((block) => block.id === candidate)) return candidate;
  let suffix = index + 1;
  while (blocks.some((block) => block.id === `${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

function uniqueBlockIdFromBase(rawBase: string, usedBlockIds: ReadonlySet<string>): string {
  const base = rawBase.trim().replace(/_/g, "-") || "block-copy";
  if (!usedBlockIds.has(base)) return base;
  let suffix = 2;
  while (usedBlockIds.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

function uniqueOutputId(base: string, outputs: readonly LogicParameterDefinition[]): string {
  if (!outputs.some((output) => output.id === base)) return base;
  let suffix = 2;
  while (outputs.some((output) => output.id === `${base}${suffix}`)) suffix += 1;
  return `${base}${suffix}`;
}

function uniqueOutputIdFromBase(rawBase: string, usedOutputIds: ReadonlySet<string>): string {
  const base = rawBase.trim() || "outputCopy";
  if (!usedOutputIds.has(base)) return base;
  let suffix = 2;
  while (usedOutputIds.has(`${base}${suffix}`)) suffix += 1;
  return `${base}${suffix}`;
}

function parameterIdFromLabel(raw: string): string {
  const words = raw.trim().match(/[A-Za-z0-9]+/g) ?? [];
  return words.map((word, index) => {
    const normalized = word.toLowerCase();
    return index === 0 ? normalized : `${normalized.slice(0, 1).toUpperCase()}${normalized.slice(1)}`;
  }).join("");
}

function copyBlockDefinition(block: LogicBlockDefinition): LogicBlockDefinition {
  return {
    ...block,
    guardrails: block.guardrails ? [...block.guardrails] : undefined,
    inputBindings: block.inputBindings ? { ...block.inputBindings } : undefined,
    inputRefs: block.inputRefs ? [...block.inputRefs] : undefined
  };
}

function copyParameterDefinition(parameter: LogicParameterDefinition): LogicParameterDefinition {
  return {
    ...parameter,
    structFields: parameter.structFields ? parameter.structFields.map((field) => ({ ...field })) : undefined
  };
}

function remapInputBindings(
  bindings: Record<string, string> | undefined,
  outputIdMap: ReadonlyMap<string, string>
): Record<string, string> | undefined {
  if (!bindings) return undefined;
  return Object.fromEntries(Object.entries(bindings).map(([key, value]) => [key, remapOutputReference(value, outputIdMap)]));
}

function remapOutputReference(valueRef: string, outputIdMap: ReadonlyMap<string, string>): string {
  for (const [sourceOutputId, pastedOutputId] of outputIdMap) {
    if (valueRef === sourceOutputId) return pastedOutputId;
    if (valueRef.startsWith(`${sourceOutputId}.`)) return `${pastedOutputId}${valueRef.slice(sourceOutputId.length)}`;
  }
  return valueRef;
}

function mergeActionBindings(
  current: readonly LogicActionBinding[],
  pasted: readonly LogicActionBinding[]
): LogicActionBinding[] {
  const existing = new Set(current.map((binding) => binding.actionTypeId));
  const missing = pasted.filter((binding) => !existing.has(binding.actionTypeId));
  if (!missing.length) return [...current];
  return [
    ...current.map((binding) => ({ ...binding })),
    ...missing.map((binding) => ({ ...binding }))
  ];
}
