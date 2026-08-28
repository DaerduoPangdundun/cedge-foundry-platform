import { Button, Card, HTMLSelect, Icon, InputGroup } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import {
  AGENT_MEMORY_LOGIC_INPUT_TYPES,
  AGENT_MEMORY_LOGIC_REQUIRED_OPTIONS,
  type LogicInputKey
} from "./longTurnMemoryLogicDemoModel";

export function LongTurnMemoryLogicInputsCard({
  activeLogicInput,
  logicInputVariableName,
  logicMemoryTextRequired,
  logicMemoryTextType,
  logicMemoryTitleInput,
  logicMemoryTitleInputAdded,
  logicMemoryTitleRequired,
  logicMemoryTitleType,
  moveLogicInput,
  onAddMemoryTitleInput,
  onRemoveMemoryTitleInput,
  setActiveLogicInput,
  setLogicInputVariableName,
  setLogicMemoryTextRequired,
  setLogicMemoryTextType,
  setLogicMemoryTitleInput,
  setLogicMemoryTitleRequired,
  setLogicMemoryTitleType,
  visibleLogicInputOrder
}: {
  activeLogicInput: LogicInputKey;
  logicInputVariableName: string;
  logicMemoryTextRequired: (typeof AGENT_MEMORY_LOGIC_REQUIRED_OPTIONS)[number];
  logicMemoryTextType: (typeof AGENT_MEMORY_LOGIC_INPUT_TYPES)[number];
  logicMemoryTitleInput: string;
  logicMemoryTitleInputAdded: boolean;
  logicMemoryTitleRequired: (typeof AGENT_MEMORY_LOGIC_REQUIRED_OPTIONS)[number];
  logicMemoryTitleType: (typeof AGENT_MEMORY_LOGIC_INPUT_TYPES)[number];
  moveLogicInput: (input: LogicInputKey) => void;
  onAddMemoryTitleInput: () => void;
  onRemoveMemoryTitleInput: () => void;
  setActiveLogicInput: Dispatch<SetStateAction<LogicInputKey>>;
  setLogicInputVariableName: Dispatch<SetStateAction<string>>;
  setLogicMemoryTextRequired: Dispatch<SetStateAction<(typeof AGENT_MEMORY_LOGIC_REQUIRED_OPTIONS)[number]>>;
  setLogicMemoryTextType: Dispatch<SetStateAction<(typeof AGENT_MEMORY_LOGIC_INPUT_TYPES)[number]>>;
  setLogicMemoryTitleInput: Dispatch<SetStateAction<string>>;
  setLogicMemoryTitleRequired: Dispatch<SetStateAction<(typeof AGENT_MEMORY_LOGIC_REQUIRED_OPTIONS)[number]>>;
  setLogicMemoryTitleType: Dispatch<SetStateAction<(typeof AGENT_MEMORY_LOGIC_INPUT_TYPES)[number]>>;
  visibleLogicInputOrder: LogicInputKey[];
}) {
  const i18n = useI18n();

  return (
    <Card className="aip-control-long-turn-logic-inputs">
      <header>
        <strong><Icon icon="log-in" />{i18n.t("aipControl.longTurnMemory.inputs")}</strong>
        <Button icon="add" small>{i18n.t("aipControl.longTurnMemory.addInterface")}</Button>
      </header>
      {visibleLogicInputOrder.map((inputKey) => {
        const isMemoryText = inputKey === "memoryText";
        const inputName = isMemoryText ? logicInputVariableName : logicMemoryTitleInput;
        const inputType = isMemoryText ? logicMemoryTextType : logicMemoryTitleType;
        const inputRequired = isMemoryText ? logicMemoryTextRequired : logicMemoryTitleRequired;
        const setInputName = isMemoryText ? setLogicInputVariableName : setLogicMemoryTitleInput;
        const setInputType = isMemoryText ? setLogicMemoryTextType : setLogicMemoryTitleType;
        const setInputRequired = isMemoryText ? setLogicMemoryTextRequired : setLogicMemoryTitleRequired;
        return (
          <div
            key={inputKey}
            className={`aip-control-long-turn-logic-input-row${activeLogicInput === inputKey ? " is-active" : ""}`}
            onClick={() => setActiveLogicInput(inputKey)}
          >
            <Button
              className="aip-control-long-turn-logic-input-handle"
              icon="drag-handle-vertical"
              minimal
              aria-label={i18n.t("aipControl.longTurnMemory.reorderInput", { input: inputName || inputKey })}
              disabled={visibleLogicInputOrder.length < 2}
              onClick={() => moveLogicInput(inputKey)}
            />
            <label>
              <span>{i18n.t("aipControl.longTurnMemory.variableName")}</span>
              <InputGroup
                className={isMemoryText && logicMemoryTitleInputAdded ? "aip-control-long-turn-logic-input-warning" : undefined}
                rightElement={isMemoryText && logicMemoryTitleInputAdded ? <Icon icon="warning-sign" /> : undefined}
                value={inputName}
                onFocus={() => setActiveLogicInput(inputKey)}
                onChange={(event) => setInputName(event.currentTarget.value)}
              />
            </label>
            <label>
              <span>{i18n.t("aipControl.longTurnMemory.type")}</span>
              <HTMLSelect
                fill
                value={inputType}
                onFocus={() => setActiveLogicInput(inputKey)}
                onChange={(event) => setInputType(event.currentTarget.value as (typeof AGENT_MEMORY_LOGIC_INPUT_TYPES)[number])}
              >
                {AGENT_MEMORY_LOGIC_INPUT_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
              </HTMLSelect>
            </label>
            <label>
              <span>{i18n.t("aipControl.longTurnMemory.required")}</span>
              <HTMLSelect
                fill
                value={inputRequired}
                onFocus={() => setActiveLogicInput(inputKey)}
                onChange={(event) => setInputRequired(event.currentTarget.value as (typeof AGENT_MEMORY_LOGIC_REQUIRED_OPTIONS)[number])}
              >
                {AGENT_MEMORY_LOGIC_REQUIRED_OPTIONS.map((option) => (
                  <option key={option} value={option}>{i18n.t(`aipControl.longTurnMemory.${option === "Required" ? "required" : "optional"}`)}</option>
                ))}
              </HTMLSelect>
            </label>
            <Button
              icon="cross"
              minimal
              aria-label={i18n.t("aipControl.longTurnMemory.removeInput")}
              disabled={isMemoryText}
              onClick={isMemoryText ? undefined : onRemoveMemoryTitleInput}
            />
          </div>
        );
      })}
      <Button icon="add" small onClick={onAddMemoryTitleInput}>{i18n.t("aipControl.longTurnMemory.add")}</Button>
    </Card>
  );
}
