import { Button, Card, FormGroup, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import {
  logicBlockDisplayName,
  logicBlockTechnicalName,
  type LogicBlockOption,
  type LogicInputKey
} from "./longTurnMemoryLogicDemoModel";

export function LongTurnMemoryLogicFunctionBlockCard({
  logicFunctionInputMenuOpen,
  logicFunctionInputRef,
  logicInputVariableName,
  logicInsertedBlock,
  logicMemoryTitleInput,
  logicSelectedFunctionBlock,
  setLogicFunctionInputMenuOpen,
  setLogicFunctionInputRef,
  setLogicPreviewOutputValue,
  setLogicSelectedFunctionBlock,
  visibleLogicInputOrder
}: {
  logicFunctionInputMenuOpen: boolean;
  logicFunctionInputRef: string;
  logicInputVariableName: string;
  logicInsertedBlock: LogicBlockOption | null;
  logicMemoryTitleInput: string;
  logicSelectedFunctionBlock: LogicBlockOption;
  setLogicFunctionInputMenuOpen: Dispatch<SetStateAction<boolean>>;
  setLogicFunctionInputRef: Dispatch<SetStateAction<string>>;
  setLogicPreviewOutputValue: Dispatch<SetStateAction<string>>;
  setLogicSelectedFunctionBlock: Dispatch<SetStateAction<LogicBlockOption | null>>;
  visibleLogicInputOrder: LogicInputKey[];
}) {
  const i18n = useI18n();

  return (
    <Card className="aip-control-long-turn-logic-function-block">
      <header>
        <div>
          <Button aria-label={i18n.t("aipControl.longTurnMemory.reorderBlock")} icon="drag-handle-vertical" minimal />
          <Icon icon={logicSelectedFunctionBlock.icon} />
          <strong>{logicBlockDisplayName(logicSelectedFunctionBlock, i18n)}</strong>
          <Tag minimal>{i18n.t("aipControl.longTurnMemory.logicBlockEmbeddingSignature")}</Tag>
        </div>
        <div>
          <Button icon="lab-test" minimal small aria-label={i18n.t("aipControl.longTurnMemory.previewRun")} />
          <Button icon="exchange" minimal small aria-label={i18n.t("aipControl.longTurnMemory.logicBlockSwap")} />
          <Button icon="play" minimal small aria-label={i18n.t("aipControl.longTurnMemory.previewRun")} />
          <Button icon="eye-off" minimal small aria-label={i18n.t("aipControl.longTurnMemory.hide")} />
          <Button
            icon="trash"
            minimal
            small
            aria-label={i18n.t("aipControl.longTurnMemory.removeBlock")}
            onClick={() => setLogicSelectedFunctionBlock(null)}
          />
          <Tag minimal>{i18n.t("aipControl.longTurnMemory.output")}</Tag>
        </div>
      </header>
      <section>
        <div>
          <strong>{logicBlockDisplayName(logicSelectedFunctionBlock, i18n)}</strong>
          <Tag minimal>1.133.0</Tag>
        </div>
        <FormGroup label="inputs *" labelFor="agent-memory-embedding-inputs">
          <InputGroup
            id="agent-memory-embedding-inputs"
            leftIcon="function"
            rightElement={<Button icon="caret-down" minimal onClick={() => setLogicFunctionInputMenuOpen((open) => !open)} />}
            value={logicFunctionInputRef}
            placeholder={i18n.t("aipControl.longTurnMemory.logicBlockExpressionPlaceholder")}
            readOnly
            onClick={() => setLogicFunctionInputMenuOpen(true)}
          />
          {logicFunctionInputMenuOpen ? (
            <Card className="aip-control-long-turn-logic-function-input-menu">
              <header>
                <Icon icon="search" />
                <span>{i18n.t("aipControl.longTurnMemory.logicExpressionSearch")}</span>
              </header>
              <Button minimal onClick={() => {
                setLogicFunctionInputRef("");
                setLogicFunctionInputMenuOpen(false);
              }}>
                <Icon icon="function" />
                <span>{i18n.t("aipControl.longTurnMemory.logicExpressionManualValue")}</span>
                <Tag minimal>{i18n.t("aipControl.longTurnMemory.enterValue")}</Tag>
              </Button>
              {logicInsertedBlock ? (
                <Button minimal className="is-active" onClick={() => {
                  setLogicFunctionInputRef(logicBlockTechnicalName(logicInsertedBlock));
                  setLogicFunctionInputMenuOpen(false);
                  setLogicPreviewOutputValue(i18n.t("aipControl.longTurnMemory.logicExpressionSelectedOutput", {
                    block: logicBlockDisplayName(logicSelectedFunctionBlock, i18n),
                    expression: logicBlockDisplayName(logicInsertedBlock, i18n)
                  }));
                }}>
                  <Icon icon={logicInsertedBlock.icon} />
                  <span>{logicBlockDisplayName(logicInsertedBlock, i18n)}</span>
                </Button>
              ) : null}
              <div>
                <span>{i18n.t("aipControl.longTurnMemory.logicBlockIncompatibleVariables")}</span>
              </div>
              {visibleLogicInputOrder.map((inputKey) => {
                const label = inputKey === "memoryText" ? logicInputVariableName || "memoryText" : logicMemoryTitleInput || "memoryTitle";
                return (
                  <Button key={inputKey} disabled icon="annotation" minimal>
                    {label}
                  </Button>
                );
              })}
            </Card>
          ) : null}
        </FormGroup>
        <FormGroup label="params" labelFor="agent-memory-embedding-params">
          <InputGroup
            id="agent-memory-embedding-params"
            leftIcon="function"
            rightElement={<Button icon="caret-down" minimal />}
            placeholder={i18n.t("aipControl.longTurnMemory.logicBlockExpressionPlaceholder")}
            readOnly
          />
        </FormGroup>
      </section>
    </Card>
  );
}
