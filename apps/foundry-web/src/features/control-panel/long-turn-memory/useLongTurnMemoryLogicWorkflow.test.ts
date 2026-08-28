import type { Dispatch, SetStateAction } from "react";
import { describe, expect, it } from "vitest";
import type {
  LogicActionWizardStep,
  LogicBlockCategory,
  LogicBlockOption,
  LogicDiagnosticsPanel,
  LogicExecutionMode,
  LogicInputKey,
  LogicPreviewRun,
  LogicSideTool
} from "./longTurnMemoryDemoModel";
import { useLongTurnMemoryLogicWorkflow } from "./useLongTurnMemoryLogicWorkflow";

type LogicInputScalarType = "String" | "Boolean" | "Double" | "Integer" | "Timestamp";
type LogicInputRequiredOption = "Required" | "Optional";

type LogicWorkflowState = {
  activeLogicInput: LogicInputKey;
  logicActionReloadToastOpen: boolean;
  logicActionSaveConfirmOpen: boolean;
  logicActionSaving: boolean;
  logicActionWizardOpen: boolean;
  logicActionWizardStep: LogicActionWizardStep;
  logicAssistantAppliedFixes: Record<LogicInputKey, boolean>;
  logicBlockCategory: LogicBlockCategory;
  logicBlockPickerOpen: boolean;
  logicBlockSearch: string;
  logicBoundOntologyId: string;
  logicDebuggerVisible: boolean;
  logicDiagnosticsPanel: LogicDiagnosticsPanel;
  logicEditorOpen: boolean;
  logicExecutionMode: LogicExecutionMode;
  logicExpressionMenuOpen: boolean;
  logicFileDialogOpen: boolean;
  logicFileSavedAt: string | null;
  logicFunctionApiName: string;
  logicFunctionDisplayName: string;
  logicFunctionDocumentation: string;
  logicFunctionInputMenuOpen: boolean;
  logicFunctionInputRef: string;
  logicInputOrder: LogicInputKey[];
  logicInputVariableName: string;
  logicInsertedBlock: LogicBlockOption | null;
  logicInsertedBlockExpression: string;
  logicInsertedBlockItemCount: number;
  logicMemoryTextRequired: LogicInputRequiredOption;
  logicMemoryTextType: LogicInputScalarType;
  logicMemoryTitleInput: string;
  logicMemoryTitleInputAdded: boolean;
  logicMemoryTitleRequired: LogicInputRequiredOption;
  logicMemoryTitleType: LogicInputScalarType;
  logicPreviewApplyOntologyEdits: boolean;
  logicPreviewMemoryText: string;
  logicPreviewMemoryTitle: string;
  logicPreviewOutputValue: string;
  logicPreviewRuns: LogicPreviewRun[];
  logicPreviewSaveInputs: boolean;
  logicPreviewSettingsOpen: boolean;
  logicPublishDialogOpen: boolean;
  logicPublishedAt: string | null;
  logicSavedTestCaseCount: number;
  logicSelectedFunctionBlock: LogicBlockOption | null;
  logicSideTool: LogicSideTool;
  logicWorkspaceOpen: boolean;
  ontologyReviewOpen: boolean;
  ontologySavedAt: string | null;
};

function applyAction<T>(current: T, action: SetStateAction<T>): T {
  return typeof action === "function" ? (action as (previous: T) => T)(current) : action;
}

function createWorkflow() {
  const sampleBlock: LogicBlockOption = {
    category: "function",
    icon: "function",
    id: "embed-text",
    section: "Functions",
    title: "Embed Text"
  };
  const state: LogicWorkflowState = {
    activeLogicInput: "memoryTitle",
    logicActionReloadToastOpen: false,
    logicActionSaveConfirmOpen: true,
    logicActionSaving: false,
    logicActionWizardOpen: false,
    logicActionWizardStep: "submission",
    logicAssistantAppliedFixes: { memoryText: true, memoryTitle: true },
    logicBlockCategory: "function",
    logicBlockPickerOpen: true,
    logicBlockSearch: "embed",
    logicBoundOntologyId: "custom-ontology",
    logicDebuggerVisible: true,
    logicDiagnosticsPanel: "trace",
    logicEditorOpen: false,
    logicExecutionMode: "project",
    logicExpressionMenuOpen: true,
    logicFileDialogOpen: true,
    logicFileSavedAt: null,
    logicFunctionApiName: "oldFunction",
    logicFunctionDisplayName: "Old Function",
    logicFunctionDocumentation: "Old docs",
    logicFunctionInputMenuOpen: true,
    logicFunctionInputRef: "oldInput",
    logicInputOrder: ["memoryTitle", "memoryText"],
    logicInputVariableName: "body",
    logicInsertedBlock: sampleBlock,
    logicInsertedBlockExpression: "oldExpression",
    logicInsertedBlockItemCount: 8,
    logicMemoryTextRequired: "Optional",
    logicMemoryTextType: "Boolean",
    logicMemoryTitleInput: "heading",
    logicMemoryTitleInputAdded: true,
    logicMemoryTitleRequired: "Optional",
    logicMemoryTitleType: "Timestamp",
    logicPreviewApplyOntologyEdits: true,
    logicPreviewMemoryText: "preview text",
    logicPreviewMemoryTitle: "preview title",
    logicPreviewOutputValue: "output",
    logicPreviewRuns: [{
      completedAt: "2026-06-18T00:00:00.000Z",
      memoryText: "preview text",
      memoryTitle: "preview title",
      output: "output"
    }],
    logicPreviewSaveInputs: false,
    logicPreviewSettingsOpen: true,
    logicPublishDialogOpen: true,
    logicPublishedAt: "2026-06-17T00:00:00.000Z",
    logicSavedTestCaseCount: 4,
    logicSelectedFunctionBlock: sampleBlock,
    logicSideTool: "assistant",
    logicWorkspaceOpen: false,
    ontologyReviewOpen: true,
    ontologySavedAt: null
  };
  const timestamps = [
    "2026-06-18T01:00:00.000Z",
    "2026-06-18T01:00:01.000Z",
    "2026-06-18T01:00:02.000Z"
  ];
  const scheduled: Array<{ handler: () => void; timeoutMs: number }> = [];
  const set = <Key extends keyof LogicWorkflowState>(key: Key): Dispatch<SetStateAction<LogicWorkflowState[Key]>> => (
    action
  ) => {
    state[key] = applyAction(state[key], action);
  };

  const workflow = useLongTurnMemoryLogicWorkflow({
    now: () => timestamps.shift() ?? "2026-06-18T01:00:03.000Z",
    setTimeoutFn: (handler, timeoutMs) => {
      scheduled.push({ handler, timeoutMs });
      return 1;
    },
    setActiveLogicInput: set("activeLogicInput"),
    setLogicActionReloadToastOpen: set("logicActionReloadToastOpen"),
    setLogicActionSaveConfirmOpen: set("logicActionSaveConfirmOpen"),
    setLogicActionSaving: set("logicActionSaving"),
    setLogicActionWizardOpen: set("logicActionWizardOpen"),
    setLogicActionWizardStep: set("logicActionWizardStep"),
    setLogicAssistantAppliedFixes: set("logicAssistantAppliedFixes"),
    setLogicBlockCategory: set("logicBlockCategory"),
    setLogicBlockPickerOpen: set("logicBlockPickerOpen"),
    setLogicBlockSearch: set("logicBlockSearch"),
    setLogicBoundOntologyId: set("logicBoundOntologyId"),
    setLogicDebuggerVisible: set("logicDebuggerVisible"),
    setLogicDiagnosticsPanel: set("logicDiagnosticsPanel"),
    setLogicEditorOpen: set("logicEditorOpen"),
    setLogicExecutionMode: set("logicExecutionMode"),
    setLogicExpressionMenuOpen: set("logicExpressionMenuOpen"),
    setLogicFileDialogOpen: set("logicFileDialogOpen"),
    setLogicFileSavedAt: set("logicFileSavedAt"),
    setLogicFunctionApiName: set("logicFunctionApiName"),
    setLogicFunctionDisplayName: set("logicFunctionDisplayName"),
    setLogicFunctionDocumentation: set("logicFunctionDocumentation"),
    setLogicFunctionInputMenuOpen: set("logicFunctionInputMenuOpen"),
    setLogicFunctionInputRef: set("logicFunctionInputRef"),
    setLogicInputOrder: set("logicInputOrder"),
    setLogicInputVariableName: set("logicInputVariableName"),
    setLogicInsertedBlock: set("logicInsertedBlock"),
    setLogicInsertedBlockExpression: set("logicInsertedBlockExpression"),
    setLogicInsertedBlockItemCount: set("logicInsertedBlockItemCount"),
    setLogicMemoryTextRequired: set("logicMemoryTextRequired"),
    setLogicMemoryTextType: set("logicMemoryTextType"),
    setLogicMemoryTitleInput: set("logicMemoryTitleInput"),
    setLogicMemoryTitleInputAdded: set("logicMemoryTitleInputAdded"),
    setLogicMemoryTitleRequired: set("logicMemoryTitleRequired"),
    setLogicMemoryTitleType: set("logicMemoryTitleType"),
    setLogicPreviewApplyOntologyEdits: set("logicPreviewApplyOntologyEdits"),
    setLogicPreviewMemoryText: set("logicPreviewMemoryText"),
    setLogicPreviewMemoryTitle: set("logicPreviewMemoryTitle"),
    setLogicPreviewOutputValue: set("logicPreviewOutputValue"),
    setLogicPreviewRuns: set("logicPreviewRuns"),
    setLogicPreviewSaveInputs: set("logicPreviewSaveInputs"),
    setLogicPreviewSettingsOpen: set("logicPreviewSettingsOpen"),
    setLogicPublishDialogOpen: set("logicPublishDialogOpen"),
    setLogicPublishedAt: set("logicPublishedAt"),
    setLogicSavedTestCaseCount: set("logicSavedTestCaseCount"),
    setLogicSelectedFunctionBlock: set("logicSelectedFunctionBlock"),
    setLogicSideTool: set("logicSideTool"),
    setLogicWorkspaceOpen: set("logicWorkspaceOpen"),
    setOntologyReviewOpen: set("ontologyReviewOpen"),
    setOntologySavedAt: set("ontologySavedAt")
  });

  return { scheduled, state, workflow };
}

describe("useLongTurnMemoryLogicWorkflow", () => {
  it("resets the Logic file dialog into the canonical editor workspace", () => {
    const { state, workflow } = createWorkflow();

    workflow.saveLogicFileDialog();

    expect(state).toMatchObject({
      activeLogicInput: "memoryText",
      logicAssistantAppliedFixes: { memoryText: false, memoryTitle: false },
      logicBlockCategory: "all",
      logicBlockPickerOpen: false,
      logicBlockSearch: "create",
      logicBoundOntologyId: "ontologize-public",
      logicDebuggerVisible: false,
      logicDiagnosticsPanel: null,
      logicEditorOpen: true,
      logicExecutionMode: "user",
      logicExpressionMenuOpen: false,
      logicFileDialogOpen: false,
      logicFileSavedAt: "2026-06-18T01:00:00.000Z",
      logicFunctionApiName: "embedAndCreateMemory",
      logicFunctionDisplayName: "Embed and Create Memory",
      logicFunctionDocumentation: "",
      logicInputOrder: ["memoryText", "memoryTitle"],
      logicInputVariableName: "memoryText",
      logicInsertedBlock: null,
      logicMemoryTextRequired: "Required",
      logicMemoryTextType: "String",
      logicMemoryTitleInput: "memoryTitle",
      logicMemoryTitleInputAdded: false,
      logicMemoryTitleRequired: "Required",
      logicMemoryTitleType: "String",
      logicPreviewApplyOntologyEdits: false,
      logicPreviewMemoryText: "",
      logicPreviewMemoryTitle: "",
      logicPreviewOutputValue: "",
      logicPreviewSaveInputs: true,
      logicPreviewSettingsOpen: false,
      logicPublishDialogOpen: false,
      logicPublishedAt: null,
      logicSavedTestCaseCount: 0,
      logicSelectedFunctionBlock: null,
      logicSideTool: "preview",
      logicWorkspaceOpen: true
    });
    expect(state.logicPreviewRuns).toEqual([]);
  });

  it("routes ontology save, publish, and wizard transitions through fixed state updates", () => {
    const { state, workflow } = createWorkflow();

    workflow.saveLogicOntologyEdits();
    expect(state.ontologySavedAt).toBe("2026-06-18T01:00:00.000Z");
    expect(state.ontologyReviewOpen).toBe(false);
    expect(state.logicSideTool).toBe("config");

    workflow.publishLogicFunction();
    expect(state.logicPublishedAt).toBe("2026-06-18T01:00:01.000Z");
    expect(state.logicPublishDialogOpen).toBe(true);
    expect(state.logicSideTool).toBe("usage");

    workflow.openLogicActionWizard();
    expect(state.logicActionWizardStep).toBe("metadata");
    expect(state.logicActionWizardOpen).toBe(true);
    expect(state.logicPublishDialogOpen).toBe(false);

    workflow.completeLogicActionWizard();
    expect(state.logicActionWizardOpen).toBe(false);
    expect(state.logicActionSaveConfirmOpen).toBe(true);
  });

  it("keeps the action save delay explicit and testable", () => {
    const { scheduled, state, workflow } = createWorkflow();

    workflow.confirmLogicActionSave();

    expect(state.logicActionSaving).toBe(true);
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0].timeoutMs).toBe(650);

    scheduled[0].handler();

    expect(state.ontologySavedAt).toBe("2026-06-18T01:00:00.000Z");
    expect(state.logicActionSaving).toBe(false);
    expect(state.logicActionSaveConfirmOpen).toBe(false);
    expect(state.logicWorkspaceOpen).toBe(false);
    expect(state.logicActionReloadToastOpen).toBe(true);
  });
});

