import type { useLongTurnMemoryLogicDemoState } from "./useLongTurnMemoryLogicDemoState";

type LogicDemoControls = ReturnType<typeof useLongTurnMemoryLogicDemoState>;
type SetTimeoutFn = (handler: () => void, timeoutMs: number) => unknown;

type LogicWorkflowOptions = Pick<
  LogicDemoControls,
  | "setActiveLogicInput"
  | "setLogicActionReloadToastOpen"
  | "setLogicActionSaveConfirmOpen"
  | "setLogicActionSaving"
  | "setLogicActionWizardOpen"
  | "setLogicActionWizardStep"
  | "setLogicAssistantAppliedFixes"
  | "setLogicBlockCategory"
  | "setLogicBlockPickerOpen"
  | "setLogicBlockSearch"
  | "setLogicBoundOntologyId"
  | "setLogicDebuggerVisible"
  | "setLogicDiagnosticsPanel"
  | "setLogicEditorOpen"
  | "setLogicExecutionMode"
  | "setLogicExpressionMenuOpen"
  | "setLogicFileDialogOpen"
  | "setLogicFileSavedAt"
  | "setLogicFunctionApiName"
  | "setLogicFunctionDisplayName"
  | "setLogicFunctionDocumentation"
  | "setLogicFunctionInputMenuOpen"
  | "setLogicFunctionInputRef"
  | "setLogicInputOrder"
  | "setLogicInputVariableName"
  | "setLogicInsertedBlock"
  | "setLogicInsertedBlockExpression"
  | "setLogicInsertedBlockItemCount"
  | "setLogicMemoryTextRequired"
  | "setLogicMemoryTextType"
  | "setLogicMemoryTitleInput"
  | "setLogicMemoryTitleInputAdded"
  | "setLogicMemoryTitleRequired"
  | "setLogicMemoryTitleType"
  | "setLogicPreviewApplyOntologyEdits"
  | "setLogicPreviewMemoryText"
  | "setLogicPreviewMemoryTitle"
  | "setLogicPreviewOutputValue"
  | "setLogicPreviewRuns"
  | "setLogicPreviewSaveInputs"
  | "setLogicPreviewSettingsOpen"
  | "setLogicPublishDialogOpen"
  | "setLogicPublishedAt"
  | "setLogicSavedTestCaseCount"
  | "setLogicSelectedFunctionBlock"
  | "setLogicSideTool"
  | "setLogicWorkspaceOpen"
  | "setOntologyReviewOpen"
  | "setOntologySavedAt"
> & {
  now?: () => string;
  setTimeoutFn?: SetTimeoutFn;
};

export function useLongTurnMemoryLogicWorkflow({
  now = () => new Date().toISOString(),
  setTimeoutFn = (handler, timeoutMs) => window.setTimeout(handler, timeoutMs),
  setActiveLogicInput,
  setLogicActionReloadToastOpen,
  setLogicActionSaveConfirmOpen,
  setLogicActionSaving,
  setLogicActionWizardOpen,
  setLogicActionWizardStep,
  setLogicAssistantAppliedFixes,
  setLogicBlockCategory,
  setLogicBlockPickerOpen,
  setLogicBlockSearch,
  setLogicBoundOntologyId,
  setLogicDebuggerVisible,
  setLogicDiagnosticsPanel,
  setLogicEditorOpen,
  setLogicExecutionMode,
  setLogicExpressionMenuOpen,
  setLogicFileDialogOpen,
  setLogicFileSavedAt,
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
  setLogicPreviewMemoryText,
  setLogicPreviewMemoryTitle,
  setLogicPreviewOutputValue,
  setLogicPreviewRuns,
  setLogicPreviewSaveInputs,
  setLogicPreviewSettingsOpen,
  setLogicPublishDialogOpen,
  setLogicPublishedAt,
  setLogicSavedTestCaseCount,
  setLogicSelectedFunctionBlock,
  setLogicSideTool,
  setLogicWorkspaceOpen,
  setOntologyReviewOpen,
  setOntologySavedAt
}: LogicWorkflowOptions) {
  const saveLogicOntologyEdits = () => {
    setOntologySavedAt(now());
    setOntologyReviewOpen(false);
    setLogicSideTool("config");
  };

  const saveLogicFileDialog = () => {
    setLogicWorkspaceOpen(true);
    setLogicFileSavedAt(now());
    setLogicEditorOpen(true);
    setLogicInputVariableName("memoryText");
    setLogicMemoryTitleInput("memoryTitle");
    setLogicMemoryTitleInputAdded(false);
    setLogicMemoryTextType("String");
    setLogicMemoryTitleType("String");
    setLogicMemoryTextRequired("Required");
    setLogicMemoryTitleRequired("Required");
    setLogicInputOrder(["memoryText", "memoryTitle"]);
    setActiveLogicInput("memoryText");
    setLogicPreviewMemoryText("");
    setLogicPreviewMemoryTitle("");
    setLogicPreviewRuns([]);
    setLogicPreviewOutputValue("");
    setLogicPreviewSettingsOpen(false);
    setLogicPreviewSaveInputs(true);
    setLogicPreviewApplyOntologyEdits(false);
    setLogicBoundOntologyId("ontologize-public");
    setLogicFunctionDisplayName("Embed and Create Memory");
    setLogicFunctionApiName("embedAndCreateMemory");
    setLogicFunctionDocumentation("");
    setLogicExecutionMode("user");
    setLogicPublishedAt(null);
    setLogicPublishDialogOpen(false);
    setLogicDiagnosticsPanel(null);
    setLogicDebuggerVisible(false);
    setLogicSavedTestCaseCount(0);
    setLogicSideTool("preview");
    setLogicAssistantAppliedFixes({ memoryText: false, memoryTitle: false });
    setLogicBlockPickerOpen(false);
    setLogicBlockSearch("create");
    setLogicBlockCategory("all");
    setLogicInsertedBlock(null);
    setLogicSelectedFunctionBlock(null);
    setLogicFunctionInputMenuOpen(false);
    setLogicFunctionInputRef("");
    setLogicInsertedBlockExpression("memoryText");
    setLogicInsertedBlockItemCount(1);
    setLogicExpressionMenuOpen(false);
    setLogicFileDialogOpen(false);
  };

  const publishLogicFunction = () => {
    setLogicPublishedAt(now());
    setLogicPublishDialogOpen(true);
    setLogicSideTool("usage");
  };

  const openLogicActionWizard = () => {
    setLogicActionWizardStep("metadata");
    setLogicActionWizardOpen(true);
    setLogicPublishDialogOpen(false);
  };

  const completeLogicActionWizard = () => {
    setLogicActionWizardOpen(false);
    setLogicActionSaveConfirmOpen(true);
  };

  const confirmLogicActionSave = () => {
    setLogicActionSaving(true);
    setTimeoutFn(() => {
      setOntologySavedAt(now());
      setLogicActionSaving(false);
      setLogicActionSaveConfirmOpen(false);
      setLogicWorkspaceOpen(false);
      setLogicActionReloadToastOpen(true);
    }, 650);
  };

  return {
    completeLogicActionWizard,
    confirmLogicActionSave,
    openLogicActionWizard,
    publishLogicFunction,
    saveLogicFileDialog,
    saveLogicOntologyEdits
  };
}
