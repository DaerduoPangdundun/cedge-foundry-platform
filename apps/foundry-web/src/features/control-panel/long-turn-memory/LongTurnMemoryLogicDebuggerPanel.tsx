import { Button, Icon, Intent, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import { LogicOntologyEditPreviewCard } from "./longTurnMemoryDemoComponents";
import {
  logicBlockDisplayName,
  type LogicActionBindingKey,
  type LogicBlockOption
} from "./longTurnMemoryLogicDemoModel";

export function LongTurnMemoryLogicDebuggerPanel({
  createAgentMemorySelected,
  logicActionBindings,
  logicOutputBlock,
  logicPreviewJsonOutput,
  logicPreviewMemoryText,
  logicPreviewMemoryTitle,
  logicPreviewOutput,
  onClose,
  onReviewChanges,
  onSaveToOntology,
  ontologySavedAt
}: {
  createAgentMemorySelected: boolean;
  logicActionBindings: Record<LogicActionBindingKey, string>;
  logicOutputBlock: LogicBlockOption | null;
  logicPreviewJsonOutput: string;
  logicPreviewMemoryText: string;
  logicPreviewMemoryTitle: string;
  logicPreviewOutput: string;
  onClose: () => void;
  onReviewChanges: () => void;
  onSaveToOntology: () => void;
  ontologySavedAt: string | null;
}) {
  const i18n = useI18n();

  return (
    <aside className="aip-control-long-turn-logic-debugger-panel">
      <header>
        <div>
          <strong>{i18n.t("aipControl.longTurnMemory.debugger")}</strong>
          <Button icon="chevron-up" minimal small aria-label={i18n.t("aipControl.longTurnMemory.collapseDebugger")} />
          <Button icon="cross" minimal small aria-label={i18n.t("common.close")} onClick={onClose} />
          <Tag minimal>1</Tag>
          <Button icon="filter" minimal small aria-label={i18n.t("aipControl.longTurnMemory.filterRuns")} />
        </div>
        <p>{i18n.t("aipControl.longTurnMemory.debuggerHint")}</p>
      </header>
      <section>
        <article className="aip-control-long-turn-logic-debugger-row">
          <span>{i18n.t("aipControl.longTurnMemory.logicTraceExecutionStarted")}</span>
          <Icon icon="duplicate" />
        </article>
        <article className="aip-control-long-turn-logic-debugger-row is-active">
          <Icon icon={logicOutputBlock?.icon || "array"} />
          <strong>{logicOutputBlock ? logicBlockDisplayName(logicOutputBlock, i18n) : i18n.t("aipControl.longTurnMemory.output")}</strong>
          <Icon icon="tick" />
          <Icon icon="caret-down" />
        </article>
        <article className="aip-control-long-turn-logic-debugger-output">
          <Tag icon="tick-circle" intent={Intent.SUCCESS}>{i18n.t("aipControl.longTurnMemory.successfullyRan")}</Tag>
          {createAgentMemorySelected ? (
            <LogicOntologyEditPreviewCard
              bindings={logicActionBindings}
              memoryText={logicPreviewMemoryText}
              memoryTitle={logicPreviewMemoryTitle}
              onReviewChanges={onReviewChanges}
              onSaveToOntology={onSaveToOntology}
              savedAt={ontologySavedAt}
            />
          ) : (
            <pre>{logicPreviewJsonOutput || logicPreviewOutput}</pre>
          )}
          <small>{i18n.t("aipControl.longTurnMemory.logicPreviewDuration")}</small>
        </article>
      </section>
    </aside>
  );
}
