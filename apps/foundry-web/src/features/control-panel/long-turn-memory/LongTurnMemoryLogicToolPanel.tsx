import type { Dispatch, SetStateAction } from "react";
import type {
  LogicActionBindingKey,
  LogicBlockOption,
  LogicExecutionMode,
  LogicInputKey,
  LogicPreviewRun,
  LogicSideTool
} from "./longTurnMemoryLogicDemoModel";
import { LongTurnMemoryLogicAssistantTool } from "./LongTurnMemoryLogicAssistantTool";
import { LongTurnMemoryLogicConfigTool } from "./LongTurnMemoryLogicConfigTool";
import { LongTurnMemoryLogicPreviewTool, type RequiredOption } from "./LongTurnMemoryLogicPreviewTool";
import { LongTurnMemoryLogicUsageTool } from "./LongTurnMemoryLogicUsageTool";

type LongTurnMemoryLogicToolPanelProps = {
  activeLogicInput: LogicInputKey;
  applyLogicAssistantFix: (inputKey: LogicInputKey) => void;
  createAgentMemorySelected: boolean;
  latestLogicPreviewRun: LogicPreviewRun | undefined;
  logicActionBindings: Record<LogicActionBindingKey, string>;
  logicAssistantAppliedFixes: Record<LogicInputKey, boolean>;
  logicBoundOntologyId: string;
  logicExecutionMode: LogicExecutionMode;
  logicFileName: string;
  logicFunctionApiName: string;
  logicFunctionDisplayName: string;
  logicFunctionDocumentation: string;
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
  logicPublishedAt: string | null;
  logicPublishedTimeLabel: string;
  logicPublishDialogOpen: boolean;
  logicSavedTestCaseCount: number;
  logicSideTool: LogicSideTool;
  ontologySavedAt: string | null;
  openLogicActionWizard: () => void;
  runLogicPreview: () => void | Promise<void>;
  saveLogicOntologyEdits: () => void;
  setActiveLogicInput: Dispatch<SetStateAction<LogicInputKey>>;
  setEnterpriseSearchOpen: Dispatch<SetStateAction<boolean>>;
  setLogicBoundOntologyId: Dispatch<SetStateAction<string>>;
  setLogicExecutionMode: Dispatch<SetStateAction<LogicExecutionMode>>;
  setLogicFunctionApiName: Dispatch<SetStateAction<string>>;
  setLogicFunctionDisplayName: Dispatch<SetStateAction<string>>;
  setLogicFunctionDocumentation: Dispatch<SetStateAction<string>>;
  setLogicPreviewApplyOntologyEdits: Dispatch<SetStateAction<boolean>>;
  setLogicPreviewMemoryText: Dispatch<SetStateAction<string>>;
  setLogicPreviewMemoryTitle: Dispatch<SetStateAction<string>>;
  setLogicPreviewSaveInputs: Dispatch<SetStateAction<boolean>>;
  setLogicPreviewSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setLogicSavedTestCaseCount: Dispatch<SetStateAction<number>>;
  setLogicPublishDialogOpen: Dispatch<SetStateAction<boolean>>;
  setOntologyReviewOpen: Dispatch<SetStateAction<boolean>>;
  visibleLogicInputOrder: LogicInputKey[];
};

function logicToolPanelClassName(logicSideTool: LogicSideTool): string {
  if (logicSideTool === "assistant") return "aip-control-long-turn-logic-assistant";
  if (logicSideTool === "config") return "aip-control-long-turn-logic-config";
  if (logicSideTool === "usage") return "aip-control-long-turn-logic-usage";
  return "aip-control-long-turn-logic-preview";
}

export function LongTurnMemoryLogicToolPanel({
  activeLogicInput,
  applyLogicAssistantFix,
  createAgentMemorySelected,
  latestLogicPreviewRun,
  logicActionBindings,
  logicAssistantAppliedFixes,
  logicBoundOntologyId,
  logicExecutionMode,
  logicFileName,
  logicFunctionApiName,
  logicFunctionDisplayName,
  logicFunctionDocumentation,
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
  logicPublishedAt,
  logicPublishedTimeLabel,
  logicPublishDialogOpen,
  logicSavedTestCaseCount,
  logicSideTool,
  ontologySavedAt,
  openLogicActionWizard,
  runLogicPreview,
  saveLogicOntologyEdits,
  setActiveLogicInput,
  setEnterpriseSearchOpen,
  setLogicBoundOntologyId,
  setLogicExecutionMode,
  setLogicFunctionApiName,
  setLogicFunctionDisplayName,
  setLogicFunctionDocumentation,
  setLogicPreviewApplyOntologyEdits,
  setLogicPreviewMemoryText,
  setLogicPreviewMemoryTitle,
  setLogicPreviewSaveInputs,
  setLogicPreviewSettingsOpen,
  setLogicSavedTestCaseCount,
  setLogicPublishDialogOpen,
  setOntologyReviewOpen,
  visibleLogicInputOrder
}: LongTurnMemoryLogicToolPanelProps) {
  return (
    <aside className={logicToolPanelClassName(logicSideTool)}>
      {logicSideTool === "assistant" ? (
        <LongTurnMemoryLogicAssistantTool
          activeLogicInput={activeLogicInput}
          applyLogicAssistantFix={applyLogicAssistantFix}
          logicAssistantAppliedFixes={logicAssistantAppliedFixes}
          logicInputVariableName={logicInputVariableName}
          logicMemoryTitleInput={logicMemoryTitleInput}
          visibleLogicInputOrder={visibleLogicInputOrder}
        />
      ) : logicSideTool === "config" ? (
        <LongTurnMemoryLogicConfigTool
          logicBoundOntologyId={logicBoundOntologyId}
          logicExecutionMode={logicExecutionMode}
          logicFunctionApiName={logicFunctionApiName}
          logicFunctionDisplayName={logicFunctionDisplayName}
          logicFunctionDocumentation={logicFunctionDocumentation}
          setLogicBoundOntologyId={setLogicBoundOntologyId}
          setLogicExecutionMode={setLogicExecutionMode}
          setLogicFunctionApiName={setLogicFunctionApiName}
          setLogicFunctionDisplayName={setLogicFunctionDisplayName}
          setLogicFunctionDocumentation={setLogicFunctionDocumentation}
        />
      ) : logicSideTool === "usage" ? (
        <LongTurnMemoryLogicUsageTool
          logicFileName={logicFileName}
          logicFunctionDisplayName={logicFunctionDisplayName}
          logicPublishedAt={logicPublishedAt}
          logicPublishedTimeLabel={logicPublishedTimeLabel}
          logicPublishDialogOpen={logicPublishDialogOpen}
          openLogicActionWizard={openLogicActionWizard}
          setEnterpriseSearchOpen={setEnterpriseSearchOpen}
          setLogicPublishDialogOpen={setLogicPublishDialogOpen}
        />
      ) : (
        <LongTurnMemoryLogicPreviewTool
          activeLogicInput={activeLogicInput}
          createAgentMemorySelected={createAgentMemorySelected}
          latestLogicPreviewRun={latestLogicPreviewRun}
          logicActionBindings={logicActionBindings}
          logicInputVariableName={logicInputVariableName}
          logicMemoryTextRequired={logicMemoryTextRequired}
          logicMemoryTitleInput={logicMemoryTitleInput}
          logicMemoryTitleRequired={logicMemoryTitleRequired}
          logicOutputBlock={logicOutputBlock}
          logicPreviewApplyOntologyEdits={logicPreviewApplyOntologyEdits}
          logicPreviewCanRun={logicPreviewCanRun}
          logicPreviewError={logicPreviewError}
          logicPreviewJsonOutput={logicPreviewJsonOutput}
          logicPreviewMemoryText={logicPreviewMemoryText}
          logicPreviewMemoryTitle={logicPreviewMemoryTitle}
          logicPreviewOutput={logicPreviewOutput}
          logicPreviewOutputValue={logicPreviewOutputValue}
          logicPreviewRunning={logicPreviewRunning}
          logicPreviewRuns={logicPreviewRuns}
          logicPreviewSaveInputs={logicPreviewSaveInputs}
          logicPreviewSettingsOpen={logicPreviewSettingsOpen}
          logicSavedTestCaseCount={logicSavedTestCaseCount}
          ontologySavedAt={ontologySavedAt}
          runLogicPreview={runLogicPreview}
          saveLogicOntologyEdits={saveLogicOntologyEdits}
          setActiveLogicInput={setActiveLogicInput}
          setLogicPreviewApplyOntologyEdits={setLogicPreviewApplyOntologyEdits}
          setLogicPreviewMemoryText={setLogicPreviewMemoryText}
          setLogicPreviewMemoryTitle={setLogicPreviewMemoryTitle}
          setLogicPreviewSaveInputs={setLogicPreviewSaveInputs}
          setLogicPreviewSettingsOpen={setLogicPreviewSettingsOpen}
          setLogicSavedTestCaseCount={setLogicSavedTestCaseCount}
          setOntologyReviewOpen={setOntologyReviewOpen}
          visibleLogicInputOrder={visibleLogicInputOrder}
        />
      )}
    </aside>
  );
}
