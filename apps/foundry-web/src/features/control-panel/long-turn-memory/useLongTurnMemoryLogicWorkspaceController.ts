import type { useI18n } from "../../../i18n/context";
import { buildLongTurnMemoryLogicWorkspaceModel } from "./longTurnMemoryLogicWorkspaceModel";
import { buildLongTurnMemoryLogicWorkspaceSurfaceProps } from "./longTurnMemoryLogicWorkspaceSurfaceProps";
import { runLogicPreviewWorkflow } from "./longTurnMemoryLogicPreviewWorkflow";
import { useLongTurnMemoryLogicBlockWorkflow } from "./useLongTurnMemoryLogicBlockWorkflow";
import type { useLongTurnMemoryLogicDemoState } from "./useLongTurnMemoryLogicDemoState";
import { useLongTurnMemoryLogicWorkflow } from "./useLongTurnMemoryLogicWorkflow";

type LongTurnMemoryI18n = ReturnType<typeof useI18n>;
type LogicDemoControls = ReturnType<typeof useLongTurnMemoryLogicDemoState>;

export function useLongTurnMemoryLogicWorkspaceController({
  i18n,
  logicDemoControls
}: {
  i18n: LongTurnMemoryI18n;
  logicDemoControls: LogicDemoControls;
}) {
  const {
    activeLogicInput,
    logicActionBindingMenu,
    logicActionBindings,
    logicActionTypeName,
    logicAssistantAppliedFixes,
    logicBlockCategory,
    logicBlockPickerOpen,
    logicBlockPreviewOption,
    logicBlockSearch,
    logicBoundOntologyId,
    logicDebuggerVisible,
    logicDiagnosticsPanel,
    logicEditorOpen,
    logicExecutionMode,
    logicExpressionMenuOpen,
    logicFileName,
    logicFileSavedAt,
    logicFunctionApiName,
    logicFunctionDisplayName,
    logicFunctionDocumentation,
    logicFunctionInputMenuOpen,
    logicFunctionInputRef,
    logicInputOrder,
    logicInputVariableName,
    logicInsertedBlock,
    logicInsertedBlockExpression,
    logicInsertedBlockItemCount,
    logicMemoryTextRequired,
    logicMemoryTextType,
    logicMemoryTitleInput,
    logicMemoryTitleInputAdded,
    logicMemoryTitleRequired,
    logicMemoryTitleType,
    logicPreviewApplyOntologyEdits,
    logicPreviewError,
    logicPreviewMemoryText,
    logicPreviewMemoryTitle,
    logicPreviewOutputValue,
    logicPreviewRunning,
    logicPreviewRuns,
    logicPreviewSaveInputs,
    logicPreviewSettingsOpen,
    logicPublishDialogOpen,
    logicPublishedAt,
    logicSavedTestCaseCount,
    logicSelectedFunctionBlock,
    logicSideTool,
    logicWorkspaceOpen,
    ontologySavedAt,
    setActiveLogicInput,
    setEnterpriseSearchOpen,
    setLogicActionBindingMenu,
    setLogicActionBindings,
    setLogicAssistantAppliedFixes,
    setLogicBlockCategory,
    setLogicBlockPickerOpen,
    setLogicBlockPreviewOption,
    setLogicBlockSearch,
    setLogicBoundOntologyId,
    setLogicDebuggerVisible,
    setLogicDiagnosticsPanel,
    setLogicEditorOpen,
    setLogicExecutionMode,
    setLogicExpressionMenuOpen,
    setLogicFileDialogOpen,
    setLogicFunctionApiName,
    setLogicFunctionDisplayName,
    setLogicFunctionDocumentation,
    setLogicFunctionInputMenuOpen,
    setLogicFunctionInputRef,
    setLogicInputOrder,
    setLogicInputVariableName,
    setLogicInsertedBlock,
    setLogicInsertedBlockExpression,
    setLogicInsertedBlockItemCount,
    setLogicMemoryTextRequired,
    setLogicMemoryTextType,
    setLogicMemoryTitleInput,
    setLogicMemoryTitleInputAdded,
    setLogicMemoryTitleRequired,
    setLogicMemoryTitleType,
    setLogicPreviewApplyOntologyEdits,
    setLogicPreviewError,
    setLogicPreviewMemoryText,
    setLogicPreviewMemoryTitle,
    setLogicPreviewOutputValue,
    setLogicPreviewRunning,
    setLogicPreviewRuns,
    setLogicPreviewSaveInputs,
    setLogicPreviewSettingsOpen,
    setLogicPublishDialogOpen,
    setLogicPublishedAt,
    setLogicSavedTestCaseCount,
    setLogicSelectedFunctionBlock,
    setLogicSideTool,
    setOntologyReviewOpen
  } = logicDemoControls;

  const logicWorkspaceModel = buildLongTurnMemoryLogicWorkspaceModel({
    i18n,
    logicActionTypeName,
    logicAssistantAppliedFixes,
    logicBlockCategory,
    logicBlockPreviewOption,
    logicBlockSearch,
    logicDebuggerVisible,
    logicInputOrder,
    logicInputVariableName,
    logicInsertedBlock,
    logicMemoryTitleInput,
    logicMemoryTitleInputAdded,
    logicMemoryTitleRequired,
    logicPreviewMemoryText,
    logicPreviewMemoryTitle,
    logicPreviewOutputValue,
    logicPreviewRuns,
    logicPublishedAt,
    logicSelectedFunctionBlock
  });
  const {
    actionBindingOptionsByKey,
    createAgentMemorySelected,
    embeddingOutputReference,
    groupedLogicBlockOptions,
    latestLogicPreviewRun,
    logicActionTypeApiName,
    logicActionTypeTitle,
    logicBlockDetailOption,
    logicDebuggerOpen,
    logicInputProblems,
    logicOutputBlock,
    logicPreviewCanRun,
    logicPreviewIssueCount,
    logicPreviewJsonOutput,
    logicPreviewOutput,
    logicPublishedTimeLabel,
    visibleLogicInputOrder
  } = logicWorkspaceModel;
  const logicWorkflow = useLongTurnMemoryLogicWorkflow(logicDemoControls);
  const {
    completeLogicActionWizard,
    confirmLogicActionSave,
    openLogicActionWizard,
    saveLogicFileDialog,
    saveLogicOntologyEdits
  } = logicWorkflow;
  const logicBlockWorkflow = useLongTurnMemoryLogicBlockWorkflow({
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
  });
  const runLogicPreview = async () => {
    await runLogicPreviewWorkflow({
      createAgentMemorySelected,
      logicActionBindings,
      logicPreviewMemoryText,
      logicPreviewMemoryTitle,
      logicPreviewSaveInputs,
      setLogicDebuggerVisible,
      setLogicDiagnosticsPanel,
      setLogicPreviewError,
      setLogicPreviewOutputValue,
      setLogicPreviewRunning,
      setLogicPreviewRuns,
      visibleLogicInputOrder
    });
  };
  const logicWorkspaceSurfaceProps = buildLongTurnMemoryLogicWorkspaceSurfaceProps({
    logicBlockWorkflow,
    logicDemoControls,
    logicWorkflow,
    logicWorkspaceModel,
    runLogicPreview
  });

  return {
    completeLogicActionWizard,
    confirmLogicActionSave,
    logicActionTypeApiName,
    logicActionTypeTitle,
    logicPublishedTimeLabel,
    logicWorkspaceSurfaceProps,
    openLogicActionWizard,
    saveLogicFileDialog,
    saveLogicOntologyEdits
  };
}
