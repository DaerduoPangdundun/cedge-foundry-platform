import { Button, Callout, Checkbox, FormGroup, Icon, InputGroup, Intent, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import { compactDateTimeLabel } from "../shared/utils";
import { LogicOntologyEditPreviewCard } from "./longTurnMemoryDemoComponents";
import {
  logicBlockDisplayName,
  type LogicActionBindingKey,
  type LogicBlockOption,
  type LogicInputKey,
  type LogicPreviewRun
} from "./longTurnMemoryLogicDemoModel";

export type RequiredOption = "Required" | "Optional";

export function LongTurnMemoryLogicPreviewTool({
  activeLogicInput,
  createAgentMemorySelected,
  latestLogicPreviewRun,
  logicActionBindings,
  logicInputVariableName,
  logicMemoryTextRequired,
  logicMemoryTitleInput,
  logicMemoryTitleRequired,
  logicOutputBlock,
  logicPreviewApplyOntologyEdits,
  logicPreviewCanRun,
  logicPreviewError,
  logicPreviewJsonOutput,
  logicPreviewMemoryText,
  logicPreviewMemoryTitle,
  logicPreviewOutput,
  logicPreviewOutputValue,
  logicPreviewRunning,
  logicPreviewRuns,
  logicPreviewSaveInputs,
  logicPreviewSettingsOpen,
  logicSavedTestCaseCount,
  ontologySavedAt,
  runLogicPreview,
  saveLogicOntologyEdits,
  setActiveLogicInput,
  setLogicPreviewApplyOntologyEdits,
  setLogicPreviewMemoryText,
  setLogicPreviewMemoryTitle,
  setLogicPreviewSaveInputs,
  setLogicPreviewSettingsOpen,
  setLogicSavedTestCaseCount,
  setOntologyReviewOpen,
  visibleLogicInputOrder
}: {
  activeLogicInput: LogicInputKey;
  createAgentMemorySelected: boolean;
  latestLogicPreviewRun: LogicPreviewRun | undefined;
  logicActionBindings: Record<LogicActionBindingKey, string>;
  logicInputVariableName: string;
  logicMemoryTextRequired: RequiredOption;
  logicMemoryTitleInput: string;
  logicMemoryTitleRequired: RequiredOption;
  logicOutputBlock: LogicBlockOption | null;
  logicPreviewApplyOntologyEdits: boolean;
  logicPreviewCanRun: boolean;
  logicPreviewError: string | null;
  logicPreviewJsonOutput: string;
  logicPreviewMemoryText: string;
  logicPreviewMemoryTitle: string;
  logicPreviewOutput: string;
  logicPreviewOutputValue: string;
  logicPreviewRunning: boolean;
  logicPreviewRuns: LogicPreviewRun[];
  logicPreviewSaveInputs: boolean;
  logicPreviewSettingsOpen: boolean;
  logicSavedTestCaseCount: number;
  ontologySavedAt: string | null;
  runLogicPreview: () => void | Promise<void>;
  saveLogicOntologyEdits: () => void;
  setActiveLogicInput: Dispatch<SetStateAction<LogicInputKey>>;
  setLogicPreviewApplyOntologyEdits: Dispatch<SetStateAction<boolean>>;
  setLogicPreviewMemoryText: Dispatch<SetStateAction<string>>;
  setLogicPreviewMemoryTitle: Dispatch<SetStateAction<string>>;
  setLogicPreviewSaveInputs: Dispatch<SetStateAction<boolean>>;
  setLogicPreviewSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setLogicSavedTestCaseCount: Dispatch<SetStateAction<number>>;
  setOntologyReviewOpen: Dispatch<SetStateAction<boolean>>;
  visibleLogicInputOrder: LogicInputKey[];
}) {
  const i18n = useI18n();

  return (
    <>
<header>
  <div>
    <strong>{i18n.t("aipControl.longTurnMemory.previewRun")}</strong>
    <Button icon="floppy-disk" minimal small aria-label={i18n.t("aipControl.longTurnMemory.savePreviewInputs")} />
    <Button minimal small onClick={() => {
      setLogicPreviewMemoryText("");
      setLogicPreviewMemoryTitle("");
    }}>{i18n.t("aipControl.longTurnMemory.clearAll")}</Button>
  </div>
  <p>{i18n.t("aipControl.longTurnMemory.previewRunHint")}</p>
</header>
<section>
  <strong>{i18n.t("aipControl.longTurnMemory.functionInputs")}</strong>
  {visibleLogicInputOrder.map((inputKey) => {
    const isMemoryText = inputKey === "memoryText";
    const label = isMemoryText ? logicInputVariableName || "memoryText" : logicMemoryTitleInput || "memoryTitle";
    const required = isMemoryText ? logicMemoryTextRequired : logicMemoryTitleRequired;
    return (
      <FormGroup
        key={inputKey}
        className={activeLogicInput === inputKey ? "aip-control-long-turn-logic-preview-input-active" : undefined}
        label={`${label}${required === "Required" ? " *" : ""}`}
        labelFor={isMemoryText ? "agent-memory-preview-input" : "agent-memory-preview-title-input"}
      >
        <InputGroup
          id={isMemoryText ? "agent-memory-preview-input" : "agent-memory-preview-title-input"}
          placeholder={i18n.t("aipControl.longTurnMemory.noValueSet")}
          value={isMemoryText ? logicPreviewMemoryText : logicPreviewMemoryTitle}
          onFocus={() => setActiveLogicInput(inputKey)}
          onChange={(event) => {
            if (isMemoryText) {
              setLogicPreviewMemoryText(event.currentTarget.value);
            } else {
              setLogicPreviewMemoryTitle(event.currentTarget.value);
            }
          }}
        />
      </FormGroup>
    );
  })}
</section>
<section>
  <strong>{i18n.t("aipControl.longTurnMemory.functionOutput")}</strong>
  {latestLogicPreviewRun || logicPreviewOutputValue ? (
    <div className="aip-control-long-turn-logic-preview-result">
      <header>
        <Tag icon="tick-circle" intent={Intent.SUCCESS}>{i18n.t("aipControl.longTurnMemory.successfullyRan")}</Tag>
        {logicOutputBlock ? <Tag minimal icon={logicOutputBlock.icon}>{logicBlockDisplayName(logicOutputBlock, i18n)}</Tag> : null}
        <small>{i18n.t("aipControl.longTurnMemory.logicPreviewDuration")}</small>
      </header>
      {createAgentMemorySelected ? (
        <LogicOntologyEditPreviewCard
          bindings={logicActionBindings}
          memoryText={logicPreviewMemoryText}
          memoryTitle={logicPreviewMemoryTitle}
          onReviewChanges={() => setOntologyReviewOpen(true)}
          onSaveToOntology={saveLogicOntologyEdits}
          savedAt={ontologySavedAt}
        />
      ) : (
        <pre>{logicPreviewJsonOutput || logicPreviewOutput}</pre>
      )}
    </div>
  ) : (
    <div>{logicPreviewOutput}</div>
  )}
</section>
<div className="aip-control-long-turn-logic-preview-actions">
  <Button
    icon="play"
    intent={Intent.PRIMARY}
    fill
    disabled={!logicPreviewCanRun || logicPreviewRunning}
    loading={logicPreviewRunning}
    onClick={() => void runLogicPreview()}
  >
    {i18n.t("aipControl.longTurnMemory.previewRun")}
  </Button>
  <Tag minimal>{i18n.t("aipControl.longTurnMemory.previewShortcutValue")}</Tag>
  <Button
    icon="cog"
    minimal
    aria-label={i18n.t("aipControl.longTurnMemory.previewSettings")}
    active={logicPreviewSettingsOpen}
    onClick={() => setLogicPreviewSettingsOpen((open) => !open)}
  />
</div>
{logicPreviewSettingsOpen ? (
  <section className="aip-control-long-turn-logic-preview-settings">
    <header>
      <strong>{i18n.t("aipControl.longTurnMemory.previewSettings")}</strong>
      <span>{i18n.t("aipControl.longTurnMemory.previewShortcut")}: {i18n.t("aipControl.longTurnMemory.previewShortcutValue")}</span>
    </header>
    <Checkbox
      checked={logicPreviewSaveInputs}
      label={i18n.t("aipControl.longTurnMemory.savePreviewInputsForRun")}
      onChange={(event) => setLogicPreviewSaveInputs(event.currentTarget.checked)}
    />
    <Checkbox
      checked={logicPreviewApplyOntologyEdits}
      label={i18n.t("aipControl.longTurnMemory.applyOntologyEditsInPreview")}
      onChange={(event) => setLogicPreviewApplyOntologyEdits(event.currentTarget.checked)}
    />
  </section>
) : null}
{logicPreviewError ? (
  <Callout intent={Intent.DANGER} icon="error">
    {logicPreviewError}
  </Callout>
) : null}
<Button
  icon="add"
  disabled={!logicPreviewOutputValue && !latestLogicPreviewRun}
  fill
  onClick={() => setLogicSavedTestCaseCount((count) => count + 1)}
>
  {logicSavedTestCaseCount
    ? i18n.t("aipControl.longTurnMemory.addAsTestCaseCount", { count: logicSavedTestCaseCount })
    : i18n.t("aipControl.longTurnMemory.addAsTestCase")}
</Button>
<section className="aip-control-long-turn-logic-recent-runs">
  <strong><Icon icon="history" />{i18n.t("aipControl.longTurnMemory.recentPreviewRuns")}</strong>
  {logicPreviewRuns.length ? (
    <div>
      {logicPreviewRuns.map((run) => (
        <Button key={`${run.completedAt}-${run.memoryTitle}`} minimal onClick={() => {
          setLogicPreviewMemoryText(run.memoryText);
          setLogicPreviewMemoryTitle(run.memoryTitle);
        }}>
          <span>{run.memoryTitle}</span>
          <small>{compactDateTimeLabel(run.completedAt)}</small>
        </Button>
      ))}
    </div>
  ) : (
    <p>{i18n.t("aipControl.longTurnMemory.recentPreviewRunsHint")}</p>
  )}
</section>
    </>
  );
}
