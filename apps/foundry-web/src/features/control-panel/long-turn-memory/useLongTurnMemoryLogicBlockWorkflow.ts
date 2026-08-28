import type { Dispatch, SetStateAction } from "react";
import type { useI18n } from "../../../i18n/context";
import type {
  LogicActionBindingKey,
  LogicBlockOption,
  LogicDiagnosticsPanel,
  LogicInputKey
} from "./longTurnMemoryLogicDemoModel";
import { logicBlockTechnicalName } from "./longTurnMemoryLogicDemoModel";
import {
  isLogicFunctionBlock,
  logicActionBindingLabel,
  logicActionBindingsForInsertedBlock,
  logicExpressionLabel,
  logicInsertedBlockExpression,
  moveLogicInputOrder
} from "./longTurnMemoryLogicDerivedState";

type LongTurnMemoryI18n = ReturnType<typeof useI18n>;
type StateSetter<T> = Dispatch<SetStateAction<T>>;

type LogicBlockWorkflowOptions = {
  embeddingOutputReference: string;
  i18n: LongTurnMemoryI18n;
  logicInputVariableName: string;
  logicInsertedBlock: LogicBlockOption | null;
  logicMemoryTitleInput: string;
  logicMemoryTitleInputAdded: boolean;
  setActiveLogicInput: StateSetter<LogicInputKey>;
  setLogicActionBindingMenu: StateSetter<LogicActionBindingKey | null>;
  setLogicActionBindings: StateSetter<Record<LogicActionBindingKey, string>>;
  setLogicAssistantAppliedFixes: StateSetter<Record<LogicInputKey, boolean>>;
  setLogicBlockPickerOpen: StateSetter<boolean>;
  setLogicBlockPreviewOption: StateSetter<LogicBlockOption | null>;
  setLogicDiagnosticsPanel: StateSetter<LogicDiagnosticsPanel>;
  setLogicExpressionMenuOpen: StateSetter<boolean>;
  setLogicFunctionInputMenuOpen: StateSetter<boolean>;
  setLogicInputOrder: StateSetter<LogicInputKey[]>;
  setLogicInsertedBlock: StateSetter<LogicBlockOption | null>;
  setLogicInsertedBlockExpression: StateSetter<string>;
  setLogicInsertedBlockItemCount: StateSetter<number>;
  setLogicPreviewOutputValue: StateSetter<string>;
  setLogicSelectedFunctionBlock: StateSetter<LogicBlockOption | null>;
};

export function useLongTurnMemoryLogicBlockWorkflow({
  embeddingOutputReference,
  i18n,
  logicInputVariableName,
  logicInsertedBlock,
  logicMemoryTitleInput,
  logicMemoryTitleInputAdded,
  setActiveLogicInput,
  setLogicActionBindingMenu,
  setLogicActionBindings,
  setLogicAssistantAppliedFixes,
  setLogicBlockPickerOpen,
  setLogicBlockPreviewOption,
  setLogicDiagnosticsPanel,
  setLogicExpressionMenuOpen,
  setLogicFunctionInputMenuOpen,
  setLogicInputOrder,
  setLogicInsertedBlock,
  setLogicInsertedBlockExpression,
  setLogicInsertedBlockItemCount,
  setLogicPreviewOutputValue,
  setLogicSelectedFunctionBlock
}: LogicBlockWorkflowOptions) {
  const applyLogicAssistantFix = (inputKey: LogicInputKey) => {
    setActiveLogicInput(inputKey);
    setLogicAssistantAppliedFixes((fixes) => ({ ...fixes, [inputKey]: true }));
    setLogicDiagnosticsPanel("trace");
    setLogicPreviewOutputValue(
      inputKey === "memoryText"
        ? i18n.t("aipControl.longTurnMemory.logicAssistantMemoryTextApplied")
        : i18n.t("aipControl.longTurnMemory.logicAssistantMemoryTitleApplied")
    );
  };

  const insertLogicBlock = (option: LogicBlockOption) => {
    const blockDisplayName = option.titleKey ? i18n.t(option.titleKey) : option.title;
    if (isLogicFunctionBlock(option)) {
      setLogicSelectedFunctionBlock(option);
      setLogicActionBindings((bindings) => ({
        ...bindings,
        embedding: `${logicBlockTechnicalName(option)}.embeddings`
      }));
      setLogicFunctionInputMenuOpen(false);
      setLogicActionBindingMenu(null);
      setLogicBlockPickerOpen(false);
      setLogicBlockPreviewOption(null);
      setLogicPreviewOutputValue(i18n.t("aipControl.longTurnMemory.logicBlockInsertedOutput", { block: blockDisplayName }));
      return;
    }
    setLogicInsertedBlock(option);
    setLogicInsertedBlockExpression(logicInsertedBlockExpression(option));
    setLogicInsertedBlockItemCount(1);
    setLogicExpressionMenuOpen(false);
    setLogicFunctionInputMenuOpen(false);
    setLogicActionBindingMenu(null);
    setLogicBlockPickerOpen(false);
    setLogicBlockPreviewOption(null);
    setLogicPreviewOutputValue(i18n.t("aipControl.longTurnMemory.logicBlockInsertedOutput", { block: blockDisplayName }));
    if (option.id === "create-agent-memory") {
      setLogicActionBindings((bindings) => logicActionBindingsForInsertedBlock({
        bindings,
        embeddingOutputReference,
        logicInputVariableName,
        logicMemoryTitleInput,
        logicMemoryTitleInputAdded
      }));
      setLogicAssistantAppliedFixes({ memoryText: true, memoryTitle: logicMemoryTitleInputAdded });
      setLogicDiagnosticsPanel("trace");
    }
  };

  const updateLogicActionBinding = (key: LogicActionBindingKey, value: string) => {
    setLogicActionBindings((bindings) => ({ ...bindings, [key]: value }));
    setLogicActionBindingMenu(null);
    setLogicPreviewOutputValue(i18n.t("aipControl.longTurnMemory.logicActionBindingUpdated", {
      field: logicActionBindingLabel(key, i18n),
      value: value || i18n.t("aipControl.longTurnMemory.noValueSet")
    }));
  };

  const selectLogicExpression = (inputKey: LogicInputKey) => {
    const label = logicExpressionLabel({
      inputKey,
      logicInputVariableName,
      logicMemoryTitleInput
    });
    setLogicInsertedBlockExpression(label);
    setActiveLogicInput(inputKey);
    setLogicExpressionMenuOpen(false);
    if (logicInsertedBlock) {
      setLogicPreviewOutputValue(i18n.t("aipControl.longTurnMemory.logicExpressionSelectedOutput", {
        block: logicInsertedBlock.titleKey ? i18n.t(logicInsertedBlock.titleKey) : logicInsertedBlock.title,
        expression: label
      }));
    }
  };

  const moveLogicInput = (input: LogicInputKey) => {
    setActiveLogicInput(input);
    setLogicInputOrder((order) => moveLogicInputOrder(order, input, logicMemoryTitleInputAdded));
  };

  return {
    applyLogicAssistantFix,
    insertLogicBlock,
    moveLogicInput,
    selectLogicExpression,
    updateLogicActionBinding
  };
}
