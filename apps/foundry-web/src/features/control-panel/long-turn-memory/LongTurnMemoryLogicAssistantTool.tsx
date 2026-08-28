import { Button, Icon, InputGroup, Intent, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { LogicInputKey } from "./longTurnMemoryLogicDemoModel";

export function LongTurnMemoryLogicAssistantTool({
  activeLogicInput,
  applyLogicAssistantFix,
  logicAssistantAppliedFixes,
  logicInputVariableName,
  logicMemoryTitleInput,
  visibleLogicInputOrder
}: {
  activeLogicInput: LogicInputKey;
  applyLogicAssistantFix: (inputKey: LogicInputKey) => void;
  logicAssistantAppliedFixes: Record<LogicInputKey, boolean>;
  logicInputVariableName: string;
  logicMemoryTitleInput: string;
  visibleLogicInputOrder: LogicInputKey[];
}) {
  const i18n = useI18n();

  return (
    <>
<header>
  <div>
    <strong><Icon icon="chat" />{i18n.t("aipControl.longTurnMemory.logicAssistant")}</strong>
    <Tag minimal>{i18n.t("aipControl.longTurnMemory.logicAssistantContext")}</Tag>
  </div>
  <p>{i18n.t("aipControl.longTurnMemory.logicAssistantHint")}</p>
</header>
<section className="aip-control-long-turn-logic-assistant-thread">
  <article>
    <Icon icon="predictive-analysis" />
    <div>
      <strong>{i18n.t("aipControl.longTurnMemory.logicAssistantPromptTitle")}</strong>
      <p>{i18n.t("aipControl.longTurnMemory.logicAssistantPrompt")}</p>
    </div>
  </article>
  <article>
    <Icon icon="lightbulb" />
    <div>
      <strong>{i18n.t("aipControl.longTurnMemory.logicAssistantRecommendationTitle")}</strong>
      <p>{i18n.t("aipControl.longTurnMemory.logicAssistantRecommendation")}</p>
    </div>
  </article>
</section>
<section className="aip-control-long-turn-logic-assistant-actions">
  <strong>{i18n.t("aipControl.longTurnMemory.logicAssistantSuggestedActions")}</strong>
  {visibleLogicInputOrder.map((inputKey) => {
    const isMemoryText = inputKey === "memoryText";
    const label = isMemoryText ? logicInputVariableName || "memoryText" : logicMemoryTitleInput || "memoryTitle";
    const fixed = logicAssistantAppliedFixes[inputKey];
    return (
      <Button
        key={inputKey}
        className={activeLogicInput === inputKey ? "is-active" : undefined}
        disabled={fixed}
        minimal
        onClick={() => applyLogicAssistantFix(inputKey)}
      >
        <Icon icon={fixed ? "tick-circle" : "wrench"} />
        <span>
          <strong>{label}</strong>
          <small>{i18n.t(fixed ? "aipControl.longTurnMemory.logicAssistantApplied" : "aipControl.longTurnMemory.logicAssistantApplyInput")}</small>
        </span>
      </Button>
    );
  })}
</section>
<div className="aip-control-long-turn-logic-assistant-composer">
  <InputGroup
    leftIcon="chat"
    value={i18n.t("aipControl.longTurnMemory.logicAssistantComposerValue")}
    readOnly
  />
  <Button
    icon="arrow-right"
    intent={Intent.PRIMARY}
    onClick={() => {
      visibleLogicInputOrder.forEach((inputKey) => applyLogicAssistantFix(inputKey));
    }}
  >
    {i18n.t("aipControl.longTurnMemory.logicAssistantApplyAll")}
  </Button>
</div>
    </>
  );
}
