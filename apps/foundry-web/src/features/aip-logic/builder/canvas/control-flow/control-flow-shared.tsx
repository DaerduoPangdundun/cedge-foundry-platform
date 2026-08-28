import { useEffect, type ReactNode, type RefObject } from "react";
import type { useI18n } from "../../../../../i18n/context";
import type { ActionType, LogicActionBlockPlacement, LogicBlockDefinition, LogicParameterDefinition, LogicValueType } from "../../../../../shared/types";
import { logicDisplayText } from "../../../shared/logic-format";

export type ControlFlowBlockKind = Extract<LogicBlockDefinition["kind"], "condition" | "loop" | "array_to_list" | "create_array" | "create_variable" | "query_objects">;
export type LogicBuilderAddBlockKind = ControlFlowBlockKind | Extract<LogicBlockDefinition["kind"], "execute_function">;
export type ActionLogicBlock = LogicBlockDefinition & { kind: "apply_action" };
export type FunctionLogicBlock = LogicBlockDefinition & { kind: "execute_function" };

export type ConditionVariableOption = {
  detail: string;
  fields?: ConditionVariableFieldOption[];
  icon: string;
  id: string;
  label: string;
  matchKeys?: string[];
};

export function loopVariableOptions(
  i18n: ReturnType<typeof useI18n>,
  block?: LogicBlockDefinition,
  fields: ConditionVariableFieldOption[] = []
): ConditionVariableOption[] {
  const elementVariable = loopElementVariable(block);
  const indexVariable = loopIndexVariable(block);
  return [
    {
      detail: i18n.t("logic.loopVariable"),
      fields,
      icon: "cube",
      id: elementVariable,
      label: elementVariable,
      matchKeys: [
        "element",
        "currentItem",
        elementVariable,
        i18n.t("logic.loopElementVariable"),
        ...fields.flatMap((field) => [field.id, field.label, ...(field.matchKeys ?? [])])
      ]
    },
    {
      detail: i18n.t("logic.loopVariable"),
      icon: "numerical",
      id: indexVariable,
      label: indexVariable,
      matchKeys: ["index", indexVariable, i18n.t("logic.loopIndexVariable")]
    }
  ];
}

export function actionVariableOptions(
  blocks: LogicBlockDefinition[],
  blockId: string,
  inputs: LogicParameterDefinition[],
  outputs: LogicParameterDefinition[],
  i18n: ReturnType<typeof useI18n>
): ConditionVariableOption[] {
  const block = blocks.find((candidate) => candidate.id === blockId);
  const options = conditionVariableOptions(blocks, blockId, inputs, outputs, i18n);
  const loopBlock = block?.parentBlockId ? parentLoopBlock(blocks, block.parentBlockId) : null;
  return loopBlock
    ? [...loopVariableOptions(i18n, loopBlock, loopElementFields(blocks, loopBlock, inputs, outputs, i18n)), ...options]
    : options;
}

export type ConditionVariableFieldOption = {
  icon: string;
  id: string;
  label: string;
  matchKeys?: string[];
  type: LogicValueType;
};

export type ControlPathActions = {
  actionTypes: ActionType[];
  canPasteBlock: boolean;
  onAddAction: (action: ActionType, placement?: LogicActionBlockPlacement) => void;
  onAddControlFlowBlock: (kind: ControlFlowBlockKind) => void;
  onAddSemanticSearch: () => void;
  onAddUseLlm: () => void;
  onPasteBlock: (placement?: LogicActionBlockPlacement) => void;
};

export function conditionVariableOptions(
  blocks: LogicBlockDefinition[],
  blockId: string,
  inputs: LogicParameterDefinition[],
  outputs: LogicParameterDefinition[],
  i18n: ReturnType<typeof useI18n>
): ConditionVariableOption[] {
  const currentIndex = blocks.findIndex((block) => block.id === blockId);
  const upstreamBlocks = currentIndex >= 0 ? blocks.slice(0, currentIndex) : blocks;
  const outputById = new Map(outputs.map((output) => [output.id, output]));
  const blockOutputOptions = upstreamBlocks.flatMap((block) => {
    if (!block.outputKey) return [];
    const parentLabel = logicDisplayText(block.label, i18n, block.outputKey);
    const output = outputById.get(block.outputKey);
    return [
      {
        detail: i18n.t("logic.blockOutput"),
        fields: (output?.structFields ?? [])
          .map((field): ConditionVariableFieldOption | null => {
            const fieldName = (field.name || field.id).trim();
            if (!fieldName) return null;
            return {
              icon: actionValueTypeIcon(field.type),
              id: fieldName,
              label: fieldName,
              matchKeys: [field.id, field.name, fieldName, `${block.outputKey}.${fieldName}`, `${parentLabel} ${fieldName}`].filter(Boolean) as string[],
              type: field.type
            };
          })
          .filter((field): field is ConditionVariableFieldOption => Boolean(field)),
        icon: block.kind === "use_llm" ? "data-lineage" : "cube",
        id: block.outputKey,
        label: parentLabel,
        matchKeys: [block.outputKey, parentLabel]
      }
    ];
  });
  const inputOptions = inputs.map((input) => {
    const label = logicDisplayText(input.label, i18n, input.id);
    return {
      detail: i18n.t("logic.functionInput"),
      fields: parameterStructFieldOptions(input, input.id, label),
      icon: "citation",
      id: input.id,
      label,
      matchKeys: [input.id, label]
    };
  });
  return [...blockOutputOptions, ...inputOptions];
}

function parentLoopBlock(blocks: LogicBlockDefinition[], parentBlockId: string): LogicBlockDefinition | null {
  return blocks.find((block) => block.id === parentBlockId && block.kind === "loop") ?? null;
}

function loopElementFields(
  blocks: LogicBlockDefinition[],
  loopBlock: LogicBlockDefinition,
  inputs: LogicParameterDefinition[],
  outputs: LogicParameterDefinition[],
  i18n: ReturnType<typeof useI18n>
): ConditionVariableFieldOption[] {
  const collectionRef = loopCollectionRef(loopBlock);
  if (!collectionRef) return [];
  const collectionRoot = collectionRef.split(".")[0] ?? collectionRef;
  const input = inputs.find((candidate) => candidate.id === collectionRoot);
  if (input) {
    return parameterStructFieldOptions(input, loopElementVariable(loopBlock), logicDisplayText(input.label, i18n, input.id));
  }
  const output = outputs.find((candidate) => candidate.id === collectionRoot);
  if (output) {
    return parameterStructFieldOptions(output, loopElementVariable(loopBlock), logicDisplayText(output.label, i18n, output.id));
  }
  const outputBlock = blocks.find((candidate) => candidate.outputKey === collectionRoot);
  const outputParameter = outputBlock?.outputKey ? outputs.find((candidate) => candidate.id === outputBlock.outputKey) : undefined;
  if (!outputParameter) return [];
  return parameterStructFieldOptions(outputParameter, loopElementVariable(loopBlock), logicDisplayText(outputParameter.label, i18n, outputParameter.id));
}

function parameterStructFieldOptions(
  parameter: LogicParameterDefinition,
  sourceId: string,
  sourceLabel: string
): ConditionVariableFieldOption[] {
  return (parameter.structFields ?? [])
    .map((field): ConditionVariableFieldOption | null => {
      const fieldName = (field.name || field.id).trim();
      if (!fieldName) return null;
      return {
        icon: actionValueTypeIcon(field.type),
        id: fieldName,
        label: fieldName,
        matchKeys: [field.id, field.name, fieldName, `${sourceId}.${fieldName}`, `${sourceLabel} ${fieldName}`].filter(Boolean) as string[],
        type: field.type
      };
    })
    .filter((field): field is ConditionVariableFieldOption => Boolean(field));
}

export function loopElementVariable(block?: LogicBlockDefinition): string {
  return normalizedLoopVariable(block?.loop?.elementVariable, "element");
}

export function loopIndexVariable(block?: LogicBlockDefinition): string {
  return normalizedLoopVariable(block?.loop?.indexVariable, "index");
}

function loopCollectionRef(block: LogicBlockDefinition): string {
  return block.loop?.collectionRef?.trim() || block.condition?.trim() || block.inputRefs?.[0] || "";
}

export function normalizedLoopVariable(value: string | undefined, fallback: string): string {
  const normalized = value?.trim().replace(/[^A-Za-z0-9_$]/g, "");
  return normalized || fallback;
}

function actionValueTypeIcon(type: string | undefined): string {
  switch (type) {
    case "number":
      return "numerical";
    case "boolean":
      return "toggle";
    case "object":
    case "object_set":
      return "cube";
    case "action_proposal":
      return "clean";
    case "void":
      return "disable";
    case "string":
    default:
      return "citation";
  }
}

export function useConditionMenuDismiss(
  open: boolean,
  fieldRef: RefObject<HTMLElement>,
  setOpen: (open: boolean) => void
) {
  useEffect(() => {
    if (!open) return;
    function closeOnPointerDown(event: MouseEvent) {
      if (!fieldRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", closeOnPointerDown);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnPointerDown);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [fieldRef, open, setOpen]);
}

export function ControlSection({ children, title }: { children: ReactNode; title: string }) {
  return (
    <section className="logic-builder-control-section">
      <strong>{title}</strong>
      {children}
    </section>
  );
}
