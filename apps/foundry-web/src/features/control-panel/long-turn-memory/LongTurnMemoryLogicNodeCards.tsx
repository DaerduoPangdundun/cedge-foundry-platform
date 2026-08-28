import type { Dispatch, SetStateAction } from "react";
import { LongTurnMemoryLogicFunctionBlockCard } from "./LongTurnMemoryLogicFunctionBlockCard";
import { LongTurnMemoryLogicInsertedBlockCard } from "./LongTurnMemoryLogicInsertedBlockCard";
import type {
  LogicActionBindingKey,
  LogicActionBindingOption,
  LogicBlockOption,
  LogicInputKey
} from "./longTurnMemoryLogicDemoModel";

export function LongTurnMemoryLogicNodeCards({
  actionBindingOptionsByKey,
  logicActionBindingMenu,
  logicActionBindings,
  logicExpressionMenuOpen,
  logicFunctionInputMenuOpen,
  logicFunctionInputRef,
  logicInputVariableName,
  logicInsertedBlock,
  logicInsertedBlockExpression,
  logicInsertedBlockItemCount,
  logicMemoryTitleInput,
  logicSelectedFunctionBlock,
  selectLogicExpression,
  setLogicActionBindingMenu,
  setLogicExpressionMenuOpen,
  setLogicFunctionInputMenuOpen,
  setLogicFunctionInputRef,
  setLogicInsertedBlock,
  setLogicInsertedBlockExpression,
  setLogicInsertedBlockItemCount,
  setLogicPreviewOutputValue,
  setLogicSelectedFunctionBlock,
  updateLogicActionBinding,
  visibleLogicInputOrder
}: {
  actionBindingOptionsByKey: Record<LogicActionBindingKey, LogicActionBindingOption[]>;
  logicActionBindingMenu: LogicActionBindingKey | null;
  logicActionBindings: Record<LogicActionBindingKey, string>;
  logicExpressionMenuOpen: boolean;
  logicFunctionInputMenuOpen: boolean;
  logicFunctionInputRef: string;
  logicInputVariableName: string;
  logicInsertedBlock: LogicBlockOption | null;
  logicInsertedBlockExpression: string;
  logicInsertedBlockItemCount: number;
  logicMemoryTitleInput: string;
  logicSelectedFunctionBlock: LogicBlockOption | null;
  selectLogicExpression: (inputKey: LogicInputKey) => void;
  setLogicActionBindingMenu: Dispatch<SetStateAction<LogicActionBindingKey | null>>;
  setLogicExpressionMenuOpen: Dispatch<SetStateAction<boolean>>;
  setLogicFunctionInputMenuOpen: Dispatch<SetStateAction<boolean>>;
  setLogicFunctionInputRef: Dispatch<SetStateAction<string>>;
  setLogicInsertedBlock: Dispatch<SetStateAction<LogicBlockOption | null>>;
  setLogicInsertedBlockExpression: Dispatch<SetStateAction<string>>;
  setLogicInsertedBlockItemCount: Dispatch<SetStateAction<number>>;
  setLogicPreviewOutputValue: Dispatch<SetStateAction<string>>;
  setLogicSelectedFunctionBlock: Dispatch<SetStateAction<LogicBlockOption | null>>;
  updateLogicActionBinding: (key: LogicActionBindingKey, value: string) => void;
  visibleLogicInputOrder: LogicInputKey[];
}) {
  return (
    <>
      {logicInsertedBlock ? (
        <LongTurnMemoryLogicInsertedBlockCard
          actionBindingOptionsByKey={actionBindingOptionsByKey}
          logicActionBindingMenu={logicActionBindingMenu}
          logicActionBindings={logicActionBindings}
          logicExpressionMenuOpen={logicExpressionMenuOpen}
          logicInputVariableName={logicInputVariableName}
          logicInsertedBlock={logicInsertedBlock}
          logicInsertedBlockExpression={logicInsertedBlockExpression}
          logicInsertedBlockItemCount={logicInsertedBlockItemCount}
          logicMemoryTitleInput={logicMemoryTitleInput}
          logicSelectedFunctionBlock={logicSelectedFunctionBlock}
          selectLogicExpression={selectLogicExpression}
          setLogicActionBindingMenu={setLogicActionBindingMenu}
          setLogicExpressionMenuOpen={setLogicExpressionMenuOpen}
          setLogicInsertedBlock={setLogicInsertedBlock}
          setLogicInsertedBlockExpression={setLogicInsertedBlockExpression}
          setLogicInsertedBlockItemCount={setLogicInsertedBlockItemCount}
          setLogicPreviewOutputValue={setLogicPreviewOutputValue}
          setLogicSelectedFunctionBlock={setLogicSelectedFunctionBlock}
          updateLogicActionBinding={updateLogicActionBinding}
          visibleLogicInputOrder={visibleLogicInputOrder}
        />
      ) : null}
      {logicSelectedFunctionBlock ? (
        <LongTurnMemoryLogicFunctionBlockCard
          logicFunctionInputMenuOpen={logicFunctionInputMenuOpen}
          logicFunctionInputRef={logicFunctionInputRef}
          logicInputVariableName={logicInputVariableName}
          logicInsertedBlock={logicInsertedBlock}
          logicMemoryTitleInput={logicMemoryTitleInput}
          logicSelectedFunctionBlock={logicSelectedFunctionBlock}
          setLogicFunctionInputMenuOpen={setLogicFunctionInputMenuOpen}
          setLogicFunctionInputRef={setLogicFunctionInputRef}
          setLogicPreviewOutputValue={setLogicPreviewOutputValue}
          setLogicSelectedFunctionBlock={setLogicSelectedFunctionBlock}
          visibleLogicInputOrder={visibleLogicInputOrder}
        />
      ) : null}
    </>
  );
}
