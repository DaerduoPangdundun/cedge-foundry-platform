import { useCallback, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import type {
  ActionPreviewMode,
  FunctionCodeTab,
  OntologyReviewTab
} from "./longTurnMemoryAgentMemoryActionModel";
import type {
  EnterpriseSearchFilter
} from "./longTurnMemoryEnterpriseSearchModel";
import type {
  LogicActionBindingKey,
  LogicActionWizardStep,
  LogicBlockCategory,
  LogicBlockOption,
  LogicDiagnosticsPanel,
  LogicExecutionMode,
  LogicInputKey,
  LogicPreviewRun,
  LogicSideTool
} from "./longTurnMemoryLogicDemoModel";

type LogicInputScalarType = "String" | "Boolean" | "Double" | "Integer" | "Timestamp";
type LogicInputRequiredOption = "Required" | "Optional";

type LogicDemoState = {
  actionPreviewMode: ActionPreviewMode;
  activeLogicInput: LogicInputKey;
  enterpriseSearchFilter: EnterpriseSearchFilter;
  enterpriseSearchOpen: boolean;
  enterpriseSearchQuery: string;
  functionCodeTab: FunctionCodeTab;
  logicActionBindingMenu: LogicActionBindingKey | null;
  logicActionBindings: Record<LogicActionBindingKey, string>;
  logicActionReloadToastOpen: boolean;
  logicActionSaveConfirmOpen: boolean;
  logicActionSaving: boolean;
  logicActionTypeDescription: string;
  logicActionTypeName: string;
  logicActionWizardOpen: boolean;
  logicActionWizardStep: LogicActionWizardStep;
  logicAssistantAppliedFixes: Record<LogicInputKey, boolean>;
  logicBlockCategory: LogicBlockCategory;
  logicBlockPickerOpen: boolean;
  logicBlockPreviewOption: LogicBlockOption | null;
  logicBlockSearch: string;
  logicBoundOntologyId: string;
  logicDebuggerVisible: boolean;
  logicDiagnosticsPanel: LogicDiagnosticsPanel;
  logicEditorOpen: boolean;
  logicExecutionMode: LogicExecutionMode;
  logicExpressionMenuOpen: boolean;
  logicFileDialogOpen: boolean;
  logicFileName: string;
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
  logicPreviewError: string | null;
  logicPreviewMemoryText: string;
  logicPreviewMemoryTitle: string;
  logicPreviewOutputValue: string;
  logicPreviewRunning: boolean;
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
  ontologyReviewTab: OntologyReviewTab;
  ontologySavedAt: string | null;
};

function createInitialLogicDemoState(i18n: ReturnType<typeof useI18n>): LogicDemoState {
  return {
    actionPreviewMode: "form",
    activeLogicInput: "memoryText",
    enterpriseSearchFilter: "apps",
    enterpriseSearchOpen: false,
    enterpriseSearchQuery: "",
    functionCodeTab: "typescript-v1",
    logicActionBindingMenu: null,
    logicActionBindings: {
      memoryText: "memoryText",
      embedding: "",
      memoryTitle: "memoryTitle"
    },
    logicActionReloadToastOpen: false,
    logicActionSaveConfirmOpen: false,
    logicActionSaving: false,
    logicActionTypeDescription: "",
    logicActionTypeName: i18n.t("aipControl.longTurnMemory.createAndEmbedAgentMemory"),
    logicActionWizardOpen: false,
    logicActionWizardStep: "metadata",
    logicAssistantAppliedFixes: {
      memoryText: false,
      memoryTitle: false
    },
    logicBlockCategory: "all",
    logicBlockPickerOpen: false,
    logicBlockPreviewOption: null,
    logicBlockSearch: "create",
    logicBoundOntologyId: "ontologize-public",
    logicDebuggerVisible: false,
    logicDiagnosticsPanel: null,
    logicEditorOpen: false,
    logicExecutionMode: "user",
    logicExpressionMenuOpen: false,
    logicFileDialogOpen: false,
    logicFileName: i18n.t("aipControl.longTurnMemory.logicFileEmbedAndCreateMemory"),
    logicFileSavedAt: null,
    logicFunctionApiName: "embedAndCreateMemory",
    logicFunctionDisplayName: i18n.t("aipControl.longTurnMemory.logicFileEmbedAndCreateMemory"),
    logicFunctionDocumentation: "",
    logicFunctionInputMenuOpen: false,
    logicFunctionInputRef: "",
    logicInputOrder: ["memoryText", "memoryTitle"],
    logicInputVariableName: "memoryText",
    logicInsertedBlock: null,
    logicInsertedBlockExpression: "memoryText",
    logicInsertedBlockItemCount: 1,
    logicMemoryTextRequired: "Required",
    logicMemoryTextType: "String",
    logicMemoryTitleInput: "memoryTitle",
    logicMemoryTitleInputAdded: false,
    logicMemoryTitleRequired: "Required",
    logicMemoryTitleType: "String",
    logicPreviewApplyOntologyEdits: false,
    logicPreviewError: null,
    logicPreviewMemoryText: "",
    logicPreviewMemoryTitle: "",
    logicPreviewOutputValue: "",
    logicPreviewRunning: false,
    logicPreviewRuns: [],
    logicPreviewSaveInputs: true,
    logicPreviewSettingsOpen: false,
    logicPublishDialogOpen: false,
    logicPublishedAt: null,
    logicSavedTestCaseCount: 0,
    logicSelectedFunctionBlock: null,
    logicSideTool: "preview",
    logicWorkspaceOpen: false,
    ontologyReviewOpen: false,
    ontologyReviewTab: "all",
    ontologySavedAt: null
  };
}

type LogicDemoSetterKey = {
  [Key in keyof LogicDemoState as `set${Capitalize<Key & string>}`]: Dispatch<SetStateAction<LogicDemoState[Key]>>;
};

function applyStateAction<T>(current: T, action: SetStateAction<T>): T {
  return typeof action === "function" ? (action as (previous: T) => T)(current) : action;
}

export function useLongTurnMemoryLogicDemoState(): LogicDemoState & LogicDemoSetterKey {
  const i18n = useI18n();
  const [state, setState] = useState(() => createInitialLogicDemoState(i18n));

  const setLogicDemoField = useCallback(<Key extends keyof LogicDemoState>(
    key: Key,
    action: SetStateAction<LogicDemoState[Key]>
  ) => {
    setState((current) => ({
      ...current,
      [key]: applyStateAction(current[key], action)
    }));
  }, []);

  const setters = useMemo<LogicDemoSetterKey>(() => ({
    setActionPreviewMode: (action) => setLogicDemoField("actionPreviewMode", action),
    setActiveLogicInput: (action) => setLogicDemoField("activeLogicInput", action),
    setEnterpriseSearchFilter: (action) => setLogicDemoField("enterpriseSearchFilter", action),
    setEnterpriseSearchOpen: (action) => setLogicDemoField("enterpriseSearchOpen", action),
    setEnterpriseSearchQuery: (action) => setLogicDemoField("enterpriseSearchQuery", action),
    setFunctionCodeTab: (action) => setLogicDemoField("functionCodeTab", action),
    setLogicActionBindingMenu: (action) => setLogicDemoField("logicActionBindingMenu", action),
    setLogicActionBindings: (action) => setLogicDemoField("logicActionBindings", action),
    setLogicActionReloadToastOpen: (action) => setLogicDemoField("logicActionReloadToastOpen", action),
    setLogicActionSaveConfirmOpen: (action) => setLogicDemoField("logicActionSaveConfirmOpen", action),
    setLogicActionSaving: (action) => setLogicDemoField("logicActionSaving", action),
    setLogicActionTypeDescription: (action) => setLogicDemoField("logicActionTypeDescription", action),
    setLogicActionTypeName: (action) => setLogicDemoField("logicActionTypeName", action),
    setLogicActionWizardOpen: (action) => setLogicDemoField("logicActionWizardOpen", action),
    setLogicActionWizardStep: (action) => setLogicDemoField("logicActionWizardStep", action),
    setLogicAssistantAppliedFixes: (action) => setLogicDemoField("logicAssistantAppliedFixes", action),
    setLogicBlockCategory: (action) => setLogicDemoField("logicBlockCategory", action),
    setLogicBlockPickerOpen: (action) => setLogicDemoField("logicBlockPickerOpen", action),
    setLogicBlockPreviewOption: (action) => setLogicDemoField("logicBlockPreviewOption", action),
    setLogicBlockSearch: (action) => setLogicDemoField("logicBlockSearch", action),
    setLogicBoundOntologyId: (action) => setLogicDemoField("logicBoundOntologyId", action),
    setLogicDebuggerVisible: (action) => setLogicDemoField("logicDebuggerVisible", action),
    setLogicDiagnosticsPanel: (action) => setLogicDemoField("logicDiagnosticsPanel", action),
    setLogicEditorOpen: (action) => setLogicDemoField("logicEditorOpen", action),
    setLogicExecutionMode: (action) => setLogicDemoField("logicExecutionMode", action),
    setLogicExpressionMenuOpen: (action) => setLogicDemoField("logicExpressionMenuOpen", action),
    setLogicFileDialogOpen: (action) => setLogicDemoField("logicFileDialogOpen", action),
    setLogicFileName: (action) => setLogicDemoField("logicFileName", action),
    setLogicFileSavedAt: (action) => setLogicDemoField("logicFileSavedAt", action),
    setLogicFunctionApiName: (action) => setLogicDemoField("logicFunctionApiName", action),
    setLogicFunctionDisplayName: (action) => setLogicDemoField("logicFunctionDisplayName", action),
    setLogicFunctionDocumentation: (action) => setLogicDemoField("logicFunctionDocumentation", action),
    setLogicFunctionInputMenuOpen: (action) => setLogicDemoField("logicFunctionInputMenuOpen", action),
    setLogicFunctionInputRef: (action) => setLogicDemoField("logicFunctionInputRef", action),
    setLogicInputOrder: (action) => setLogicDemoField("logicInputOrder", action),
    setLogicInputVariableName: (action) => setLogicDemoField("logicInputVariableName", action),
    setLogicInsertedBlock: (action) => setLogicDemoField("logicInsertedBlock", action),
    setLogicInsertedBlockExpression: (action) => setLogicDemoField("logicInsertedBlockExpression", action),
    setLogicInsertedBlockItemCount: (action) => setLogicDemoField("logicInsertedBlockItemCount", action),
    setLogicMemoryTextRequired: (action) => setLogicDemoField("logicMemoryTextRequired", action),
    setLogicMemoryTextType: (action) => setLogicDemoField("logicMemoryTextType", action),
    setLogicMemoryTitleInput: (action) => setLogicDemoField("logicMemoryTitleInput", action),
    setLogicMemoryTitleInputAdded: (action) => setLogicDemoField("logicMemoryTitleInputAdded", action),
    setLogicMemoryTitleRequired: (action) => setLogicDemoField("logicMemoryTitleRequired", action),
    setLogicMemoryTitleType: (action) => setLogicDemoField("logicMemoryTitleType", action),
    setLogicPreviewApplyOntologyEdits: (action) => setLogicDemoField("logicPreviewApplyOntologyEdits", action),
    setLogicPreviewError: (action) => setLogicDemoField("logicPreviewError", action),
    setLogicPreviewMemoryText: (action) => setLogicDemoField("logicPreviewMemoryText", action),
    setLogicPreviewMemoryTitle: (action) => setLogicDemoField("logicPreviewMemoryTitle", action),
    setLogicPreviewOutputValue: (action) => setLogicDemoField("logicPreviewOutputValue", action),
    setLogicPreviewRunning: (action) => setLogicDemoField("logicPreviewRunning", action),
    setLogicPreviewRuns: (action) => setLogicDemoField("logicPreviewRuns", action),
    setLogicPreviewSaveInputs: (action) => setLogicDemoField("logicPreviewSaveInputs", action),
    setLogicPreviewSettingsOpen: (action) => setLogicDemoField("logicPreviewSettingsOpen", action),
    setLogicPublishDialogOpen: (action) => setLogicDemoField("logicPublishDialogOpen", action),
    setLogicPublishedAt: (action) => setLogicDemoField("logicPublishedAt", action),
    setLogicSavedTestCaseCount: (action) => setLogicDemoField("logicSavedTestCaseCount", action),
    setLogicSelectedFunctionBlock: (action) => setLogicDemoField("logicSelectedFunctionBlock", action),
    setLogicSideTool: (action) => setLogicDemoField("logicSideTool", action),
    setLogicWorkspaceOpen: (action) => setLogicDemoField("logicWorkspaceOpen", action),
    setOntologyReviewOpen: (action) => setLogicDemoField("ontologyReviewOpen", action),
    setOntologyReviewTab: (action) => setLogicDemoField("ontologyReviewTab", action),
    setOntologySavedAt: (action) => setLogicDemoField("ontologySavedAt", action)
  }), [setLogicDemoField]);

  return {
    ...state,
    ...setters
  };
}
