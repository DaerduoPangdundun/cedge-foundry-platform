import { Button, Card, FormGroup, Icon, InputGroup, Intent, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import {
  logicBlockDisplayName,
  logicActionBindingLabelKey
} from "./longTurnMemoryLogicDemoModel";
import type {
  LogicActionBindingKey,
  LogicActionBindingOption,
  LogicBlockOption,
  LogicInputKey
} from "./longTurnMemoryLogicDemoModel";

function logicActionBindingLabel(key: LogicActionBindingKey, i18n: ReturnType<typeof useI18n>): string {
  return i18n.t(logicActionBindingLabelKey(key));
}

export function LongTurnMemoryLogicInsertedBlockCard({
  actionBindingOptionsByKey,
  logicActionBindingMenu,
  logicActionBindings,
  logicExpressionMenuOpen,
  logicInputVariableName,
  logicInsertedBlock,
  logicInsertedBlockExpression,
  logicInsertedBlockItemCount,
  logicMemoryTitleInput,
  logicSelectedFunctionBlock,
  selectLogicExpression,
  setLogicActionBindingMenu,
  setLogicExpressionMenuOpen,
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
  logicInputVariableName: string;
  logicInsertedBlock: LogicBlockOption;
  logicInsertedBlockExpression: string;
  logicInsertedBlockItemCount: number;
  logicMemoryTitleInput: string;
  logicSelectedFunctionBlock: LogicBlockOption | null;
  selectLogicExpression: (inputKey: LogicInputKey) => void;
  setLogicActionBindingMenu: Dispatch<SetStateAction<LogicActionBindingKey | null>>;
  setLogicExpressionMenuOpen: Dispatch<SetStateAction<boolean>>;
  setLogicInsertedBlock: Dispatch<SetStateAction<LogicBlockOption | null>>;
  setLogicInsertedBlockExpression: Dispatch<SetStateAction<string>>;
  setLogicInsertedBlockItemCount: Dispatch<SetStateAction<number>>;
  setLogicPreviewOutputValue: Dispatch<SetStateAction<string>>;
  setLogicSelectedFunctionBlock: Dispatch<SetStateAction<LogicBlockOption | null>>;
  updateLogicActionBinding: (key: LogicActionBindingKey, value: string) => void;
  visibleLogicInputOrder: LogicInputKey[];
}) {
  const i18n = useI18n();

  return (
    <Card className="aip-control-long-turn-logic-inserted-block">
      <header>
        <div>
          <Button aria-label={i18n.t("aipControl.longTurnMemory.reorderBlock")} icon="drag-handle-vertical" minimal />
          <Icon icon={logicInsertedBlock.icon} />
          <strong>{logicBlockDisplayName(logicInsertedBlock, i18n)}</strong>
          <Tag minimal>1.0.0</Tag>
        </div>
        <div>
          <Tag minimal intent={logicSelectedFunctionBlock ? Intent.WARNING : undefined}>
            {logicSelectedFunctionBlock
              ? i18n.t("aipControl.longTurnMemory.logicBlockUnused")
              : i18n.t("aipControl.longTurnMemory.output")}
          </Tag>
          <Button icon="play" minimal small aria-label={i18n.t("aipControl.longTurnMemory.previewRun")} />
          <Button icon="eye-off" minimal small aria-label={i18n.t("aipControl.longTurnMemory.hide")} />
          <Button
            icon="trash"
            minimal
            small
            aria-label={i18n.t("aipControl.longTurnMemory.removeBlock")}
            onClick={() => {
              setLogicInsertedBlock(null);
              setLogicSelectedFunctionBlock(null);
              setLogicPreviewOutputValue("");
            }}
          />
        </div>
      </header>
      <section>
        {logicInsertedBlock.id === "create-agent-memory" ? (
          <>
            {(["memoryText", "embedding", "memoryTitle"] as const).map((bindingKey) => (
              <FormGroup
                key={bindingKey}
                label={`${logicActionBindingLabel(bindingKey, i18n)} *`}
                labelFor={`agent-memory-create-block-${bindingKey}`}
              >
                <div className="aip-control-long-turn-logic-action-binding">
                  <InputGroup
                    id={`agent-memory-create-block-${bindingKey}`}
                    leftIcon={bindingKey === "embedding" ? "array" : "variable"}
                    value={logicActionBindings[bindingKey]}
                    placeholder={i18n.t("aipControl.longTurnMemory.logicBlockExpressionPlaceholder")}
                    onFocus={() => setLogicActionBindingMenu(bindingKey)}
                    onChange={(event) => updateLogicActionBinding(bindingKey, event.currentTarget.value)}
                  />
                  <Button
                    icon="caret-down"
                    minimal
                    small
                    onClick={() => setLogicActionBindingMenu((current) => current === bindingKey ? null : bindingKey)}
                  />
                  {logicActionBindingMenu === bindingKey ? (
                    <Card className="aip-control-long-turn-logic-action-binding-menu">
                      <header>
                        <Icon icon="search" />
                        <span>{i18n.t("aipControl.longTurnMemory.logicExpressionSearch")}</span>
                      </header>
                      {actionBindingOptionsByKey[bindingKey].map((option) => (
                        <Button
                          key={option.id}
                          className={logicActionBindings[bindingKey] === option.value ? "is-active" : undefined}
                          icon={option.icon}
                          minimal
                          onClick={() => updateLogicActionBinding(bindingKey, option.value)}
                        >
                          {option.label}
                        </Button>
                      ))}
                    </Card>
                  ) : null}
                </div>
              </FormGroup>
            ))}
            <section className="aip-control-long-turn-logic-action-payload">
              <strong>{i18n.t("aipControl.longTurnMemory.logicActionPayload")}</strong>
              <dl>
                {(["memoryText", "embedding", "memoryTitle"] as const).map((bindingKey) => (
                  <div key={bindingKey}>
                    <dt>{logicActionBindingLabel(bindingKey, i18n)}</dt>
                    <dd>{logicActionBindings[bindingKey] || i18n.t("aipControl.longTurnMemory.noValueSet")}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </>
        ) : (
          <FormGroup
            label={`${i18n.t("aipControl.longTurnMemory.logicBlockExpressions")} *`}
            labelFor="agent-memory-logic-block-expression"
            helperText={i18n.t("aipControl.longTurnMemory.logicBlockExpressionsHint")}
          >
            <div className="aip-control-long-turn-logic-expression-picker">
              <InputGroup
                id="agent-memory-logic-block-expression"
                leftIcon="variable"
                rightElement={<Button icon="caret-down" minimal onClick={() => setLogicExpressionMenuOpen((open) => !open)} />}
                value={logicInsertedBlockExpression}
                placeholder={i18n.t("aipControl.longTurnMemory.logicBlockExpressionPlaceholder")}
                onFocus={() => setLogicExpressionMenuOpen(true)}
                onChange={(event) => setLogicInsertedBlockExpression(event.currentTarget.value)}
              />
              {logicExpressionMenuOpen ? (
                <Card className="aip-control-long-turn-logic-expression-menu">
                  <header>
                    <Icon icon="search" />
                    <span>{i18n.t("aipControl.longTurnMemory.logicExpressionSearch")}</span>
                  </header>
                  <Button minimal onClick={() => {
                    setLogicInsertedBlockExpression("");
                    setLogicExpressionMenuOpen(false);
                  }}>
                    <Icon icon="variable" />
                    <span>{i18n.t("aipControl.longTurnMemory.logicExpressionManualValue")}</span>
                    <Tag minimal>{i18n.t("aipControl.longTurnMemory.enterValue")}</Tag>
                  </Button>
                  <div>
                    <span><Icon icon="function" />{i18n.t("aipControl.longTurnMemory.logicBlockExpressions")}</span>
                    <Tag minimal>{visibleLogicInputOrder.length}</Tag>
                  </div>
                  {visibleLogicInputOrder.map((inputKey) => {
                    const label = inputKey === "memoryText" ? logicInputVariableName || "memoryText" : logicMemoryTitleInput || "memoryTitle";
                    return (
                      <Button
                        key={inputKey}
                        className={logicInsertedBlockExpression === label ? "is-active" : undefined}
                        icon="annotation"
                        minimal
                        onClick={() => selectLogicExpression(inputKey)}
                      >
                        {label}
                      </Button>
                    );
                  })}
                </Card>
              ) : null}
            </div>
          </FormGroup>
        )}
        <Button icon="add" small onClick={() => setLogicInsertedBlockItemCount((count) => count + 1)}>
          {logicInsertedBlock.id === "create-agent-memory"
            ? i18n.t("aipControl.longTurnMemory.addMapping")
            : i18n.t("aipControl.longTurnMemory.addItem")}
          {logicInsertedBlockItemCount > 1 ? ` (${logicInsertedBlockItemCount})` : ""}
        </Button>
      </section>
    </Card>
  );
}
