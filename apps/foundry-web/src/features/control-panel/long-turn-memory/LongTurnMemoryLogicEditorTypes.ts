import type { Dispatch, SetStateAction } from "react";
import type { LogicInputProblem } from "./longTurnMemoryLogicDerivedState";
import type {
  LogicActionBindingKey,
  LogicActionBindingOption,
  LogicBlockCategory,
  LogicBlockOption,
  LogicDiagnosticsPanel,
  LogicExecutionMode,
  LogicInputKey,
  LogicPreviewRun,
  LogicSideTool
} from "./longTurnMemoryLogicDemoModel";

type LogicInputScalarType = "String" | "Boolean" | "Double" | "Integer" | "Timestamp";

export type LongTurnMemoryLogicEditorSurfaceProps = {
  actionBindingOptionsByKey: Record<LogicActionBindingKey, LogicActionBindingOption[]>;
  activeLogicInput: LogicInputKey;
  applyLogicAssistantFix: (inputKey: LogicInputKey) => void;
  createAgentMemorySelected: boolean;
  groupedLogicBlockOptions: Array<{ section: string; sectionKey?: LogicBlockOption["sectionKey"]; options: LogicBlockOption[] }>;
  insertLogicBlock: (option: LogicBlockOption) => void;
  latestLogicPreviewRun: LogicPreviewRun | undefined;
  logicActionBindingMenu: LogicActionBindingKey | null;
  logicActionBindings: Record<LogicActionBindingKey, string>;
  logicAssistantAppliedFixes: Record<LogicInputKey, boolean>;
  logicBlockCategory: LogicBlockCategory;
  logicBlockDetailOption: LogicBlockOption | null;
  logicBlockPickerOpen: boolean;
  logicBlockSearch: string;
  logicBoundOntologyId: string;
  logicDebuggerOpen: boolean;
  logicDiagnosticsPanel: LogicDiagnosticsPanel;
  logicExecutionMode: LogicExecutionMode;
  logicExpressionMenuOpen: boolean;
  logicFileName: string;
  logicFunctionApiName: string;
  logicFunctionDisplayName: string;
  logicFunctionDocumentation: string;
  logicFunctionInputMenuOpen: boolean;
  logicFunctionInputRef: string;
  logicInputProblems: LogicInputProblem[];
  logicInputVariableName: string;
  logicInsertedBlock: LogicBlockOption | null;
  logicInsertedBlockExpression: string;
  logicInsertedBlockItemCount: number;
  logicMemoryTextRequired: "Required" | "Optional";
  logicMemoryTextType: LogicInputScalarType;
  logicMemoryTitleInput: string;
  logicMemoryTitleInputAdded: boolean;
  logicMemoryTitleRequired: "Required" | "Optional";
  logicMemoryTitleType: LogicInputScalarType;
  logicOutputBlock: LogicBlockOption | null;
  logicPreviewApplyOntologyEdits: boolean;
  logicPreviewCanRun: boolean;
  logicPreviewError: string | null;
  logicPreviewIssueCount: number;
  logicPreviewJsonOutput: string;
  logicPreviewMemoryText: string;
  logicPreviewMemoryTitle: string;
  logicPreviewOutput: string;
  logicPreviewOutputValue: string;
  logicPreviewRunning: boolean;
  logicPreviewRuns: LogicPreviewRun[];
  logicPreviewSaveInputs: boolean;
  logicPreviewSettingsOpen: boolean;
  logicPublishDialogOpen: boolean;
  logicPublishedAt: string | null;
  logicPublishedTimeLabel: string;
  logicSavedTestCaseCount: number;
  logicSelectedFunctionBlock: LogicBlockOption | null;
  logicSideTool: LogicSideTool;
  moveLogicInput: (input: LogicInputKey) => void;
  ontologySavedAt: string | null;
  openLogicActionWizard: () => void;
  publishLogicFunction: () => void;
  runLogicPreview: () => void | Promise<void>;
  saveLogicOntologyEdits: () => void;
  selectLogicExpression: (inputKey: LogicInputKey) => void;
  setActiveLogicInput: Dispatch<SetStateAction<LogicInputKey>>;
  setEnterpriseSearchOpen: Dispatch<SetStateAction<boolean>>;
  setLogicActionBindingMenu: Dispatch<SetStateAction<LogicActionBindingKey | null>>;
  setLogicAssistantAppliedFixes: Dispatch<SetStateAction<Record<LogicInputKey, boolean>>>;
  setLogicBlockCategory: Dispatch<SetStateAction<LogicBlockCategory>>;
  setLogicBlockPickerOpen: Dispatch<SetStateAction<boolean>>;
  setLogicBlockPreviewOption: Dispatch<SetStateAction<LogicBlockOption | null>>;
  setLogicBlockSearch: Dispatch<SetStateAction<string>>;
  setLogicBoundOntologyId: Dispatch<SetStateAction<string>>;
  setLogicDebuggerVisible: Dispatch<SetStateAction<boolean>>;
  setLogicDiagnosticsPanel: Dispatch<SetStateAction<LogicDiagnosticsPanel>>;
  setLogicExecutionMode: Dispatch<SetStateAction<LogicExecutionMode>>;
  setLogicExpressionMenuOpen: Dispatch<SetStateAction<boolean>>;
  setLogicFunctionApiName: Dispatch<SetStateAction<string>>;
  setLogicFunctionDisplayName: Dispatch<SetStateAction<string>>;
  setLogicFunctionDocumentation: Dispatch<SetStateAction<string>>;
  setLogicFunctionInputMenuOpen: Dispatch<SetStateAction<boolean>>;
  setLogicFunctionInputRef: Dispatch<SetStateAction<string>>;
  setLogicInputVariableName: Dispatch<SetStateAction<string>>;
  setLogicInsertedBlock: Dispatch<SetStateAction<LogicBlockOption | null>>;
  setLogicInsertedBlockExpression: Dispatch<SetStateAction<string>>;
  setLogicInsertedBlockItemCount: Dispatch<SetStateAction<number>>;
  setLogicMemoryTextRequired: Dispatch<SetStateAction<"Required" | "Optional">>;
  setLogicMemoryTextType: Dispatch<SetStateAction<LogicInputScalarType>>;
  setLogicMemoryTitleInput: Dispatch<SetStateAction<string>>;
  setLogicMemoryTitleInputAdded: Dispatch<SetStateAction<boolean>>;
  setLogicMemoryTitleRequired: Dispatch<SetStateAction<"Required" | "Optional">>;
  setLogicMemoryTitleType: Dispatch<SetStateAction<LogicInputScalarType>>;
  setLogicPreviewApplyOntologyEdits: Dispatch<SetStateAction<boolean>>;
  setLogicPreviewMemoryText: Dispatch<SetStateAction<string>>;
  setLogicPreviewMemoryTitle: Dispatch<SetStateAction<string>>;
  setLogicPreviewOutputValue: Dispatch<SetStateAction<string>>;
  setLogicPreviewSaveInputs: Dispatch<SetStateAction<boolean>>;
  setLogicPreviewSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setLogicPublishDialogOpen: Dispatch<SetStateAction<boolean>>;
  setLogicSavedTestCaseCount: Dispatch<SetStateAction<number>>;
  setLogicSelectedFunctionBlock: Dispatch<SetStateAction<LogicBlockOption | null>>;
  setLogicSideTool: Dispatch<SetStateAction<LogicSideTool>>;
  setOntologyReviewOpen: Dispatch<SetStateAction<boolean>>;
  updateLogicActionBinding: (key: LogicActionBindingKey, value: string) => void;
  visibleLogicInputOrder: LogicInputKey[];
};
