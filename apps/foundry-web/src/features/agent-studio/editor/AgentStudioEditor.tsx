import { Button, Icon } from "@blueprintjs/core";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { RegisteredToolDescriptor, ToolResultRecord, ToolboxDescriptor, ToolboxId } from "#shared";
import type {
  PlatformAgentApplicationVariable,
  PlatformAgentDraftRecord,
  PlatformAgentExecutionMode,
  PlatformAgentGovernanceSettings,
  PlatformAgentOutputContract,
  PlatformAgentPublishedFunctionSummary,
  PlatformAgentPublishSettings,
  PlatformAgentRunFeedbackRating,
  PlatformAgentRunRecord,
  PlatformAgentRunResponse,
  PlatformAgentTestRunResponse
} from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import type { AipControlSettingsResponse } from "../../../shared/types";
import { RobotAvatar } from "../components/RobotAvatar";
import type {
  AgentAutosaveState,
  ActionTypeToolOption,
  AgentConversationSummary,
  AgentRunTranscriptDraft,
  AgentRunTranscriptTurn,
  ApplyActionToolConfig,
  ApplicationVariableKind,
  CallFunctionToolConfig,
  CommandsToolConfig,
  EditorPanelId,
  LogicFunctionToolOption,
  QueryObjectsToolConfig,
  QueryConnectionRecordsToolConfig,
  RuntimeObjectTypeOption,
  UpdateApplicationVariableToolConfig
} from "../model/types";
import type { PersistedAgentEditorState } from "../model/agentStudioModel";
import { runtimeAgentBindingFromDraft } from "../model/resourceBinding";
import { documentationTestPrompt as buildDocumentationTestPrompt } from "../model/agentKnowledgeSources";
import type { AgentStudioOperatorDiagnostics } from "../model/agentRuntimeDiagnostics";
import type { AgentKnowledgeSessionState } from "../hooks/useAgentKnowledgeSessions";
import type { AgentDebugVariableSource } from "../hooks/useAgentDebugApplicationState";
import type {
  AgentStudioDiagnosticFocus,
  AgentStudioDiagnosticProgressActionRunnerAuditPacket
} from "../../../shared/agent-studio-diagnostic-focus";
import { ApplicationVariablePanel } from "./ApplicationVariablePanel";
import { AgentDebugApplicationStatePanel } from "./AgentDebugApplicationStatePanel";
import { AgentDetailsPanel } from "./AgentDetailsPanel";
import { AgentEditorTopbar } from "./AgentEditorTopbar";
import { EditorConfigurationPanel } from "./EditorConfigurationPanel";
import { EditorOverviewPanel } from "./EditorOverviewPanel";
import { ConversationHistoryPanel } from "./ConversationHistoryPanel";
import {
  AgentPublishSettingsDialog,
  AgentPublishSuccessDialog,
  type AgentPublishSuccessState
} from "./AgentPublishDialogs";
import { AgentRunPanel } from "./AgentRunPanel";
import { AgentToolSurfaceBar } from "./AgentToolSurfaceBar";
import {currentCadDrawing,currentCadDrawingResultIds} from "../model/currentCadDrawing";
import { AgentAudioComposer, type AgentComposerRunOptions } from "./AgentAudioComposer";
import {AgentSupervisionWorkspace} from "./AgentSupervisionWorkspace";
import type {AgentSupervisionController} from "../hooks/useAgentSupervision";

const LazyAgentEvaluationPanel = lazy(() =>
  import("./AgentEvaluationPanel").then((module) => ({
    default: module.AgentEvaluationPanel
  }))
);
const LazyAgentMonitoringPanel = lazy(() =>
  import("./AgentMonitoringPanel").then((module) => ({
    default: module.AgentMonitoringPanel
  }))
);
const LazyAgentSessionLogsPanel = lazy(() =>
  import("./AgentSessionLogsPanel").then((module) => ({
    default: module.AgentSessionLogsPanel
  }))
);
const LazyAgentUsagePanel = lazy(() =>
  import("./AgentUsagePanel").then((module) => ({
    default: module.AgentUsagePanel
  }))
);

const LEFT_PANEL_DEFAULT_WIDTH = 410;
const LEFT_PANEL_MIN_WIDTH = 300;
const LEFT_PANEL_MAX_WIDTH = 620;
const LEFT_PANEL_RESIZE_STEP = 24;
const LEFT_PANEL_WIDTH_STORAGE_KEY = "agentStudio.leftPanelWidth";

function runHasToolResult(
  run: PlatformAgentTestRunResponse | PlatformAgentRunResponse | PlatformAgentRunRecord | undefined,
  resultId: string | null
): boolean {
  if (!run || !resultId) return false;
  return run.toolCalls.some((call) => call.resultRef?.resultId === resultId);
}

function clampLeftPanelWidth(value: number): number {
  return Math.min(LEFT_PANEL_MAX_WIDTH, Math.max(LEFT_PANEL_MIN_WIDTH, Math.round(value)));
}

function storedLeftPanelWidth(): number {
  if (typeof window === "undefined") return LEFT_PANEL_DEFAULT_WIDTH;
  const stored = Number(window.localStorage.getItem(LEFT_PANEL_WIDTH_STORAGE_KEY));
  return Number.isFinite(stored) ? clampLeftPanelWidth(stored) : LEFT_PANEL_DEFAULT_WIDTH;
}

export function AgentStudioEditor({
  activeAgent,
  activeAgentModel,
  aipControl,
  activeApplicationVariable,
  activeApplicationVariableId,
  activeToolboxId,
  actorDisplayNames,
  autosaveError,
  autosaveState,
  agentDescription,
  agentExecutionMode = "tool_loop",
  agentOutputContract = null,
  activeConversationId,
  conversations,
  agentGovernance,
  agentName,
  agentNotice,
  agentModelOptions,
  agentSpeechModel,
  agentSpeechModelOptions,
  agentPublishSettings,
  agentToolNames,
  agentVariables,
  debugVariableSources,
  debugVariableValues,
  actionTypeOptions,
  applicationVariableMenuOpen,
  applyActionToolConfig,
  callFunctionToolConfig,
  commandsToolConfig,
  currentProjectId,
  editorPanel,
  diagnosticFocus,
  instructions,
  knowledgeSession,
  knowledgeSessionBusy,
  knowledgeSessionError,
  lastTestRun,
  pendingRun,
  runTranscriptTurns,
  loadingActionTypes,
  loadingLogicFunctions,
  loadingOperatorDiagnostics,
  loadingRunHistory,
  loadingToolboxId,
  logicFunctionOptions,
  loadingToolResultId,
  objectTypeOptions,
  objectTypePickerOpen,
  operatorDiagnostics,
  operatorDiagnosticsError,
  previewInput,
  publishSuccess,
  queryObjectsToolConfig,
  queryConnectionRecordsToolConfig,
  savingAgent,
  savingObjectSet,
  runHistory,
  runHistoryError,
  selectedAgentTitle,
  selectedToolResult,
  selectedToolResultId,
  submittingRunFeedback,
  supervision,
  supervisionEnabled = false,
  supervisionIdentity = "",
  temperature,
  testingAgent,
  toolResultError,
  toolPickerOpen,
  toolboxes,
  toolboxTools,
  voiceModeState,
  voiceCapturePhase,
  updateApplicationVariableToolConfig,
  onBackHome,
  onBindObjectType,
  onCloseApplicationVariable,
  onClosePublishSuccess,
  onCloseToolResult,
  onDismissAgentNotice,
  onCreateActionTypeFromPublishedFunction,
  onDeleteActiveVariable,
  onDebugVariableChange,
  onResetDebugVariable,
  onResetDebugVariables,
  onCreateConversation,
  onDeleteConversation,
  onEditorPanelChange,
  onExecuteProgressRunner,
  onAgentDescriptionChange,
  onAgentExecutionModeChange = () => undefined,
  onAgentOutputContractChange = () => undefined,
  onAgentGovernanceChange,
  onAgentModelChange,
  onAgentSpeechModelChange,
  onAgentNameChange,
  onAgentPublishSettingsChange,
  onInstructionsChange,
  onClearKnowledgeSession,
  onUploadKnowledgeFiles,
  onObjectTypePickerToggle,
  onOpenApplicationVariable,
  onOpenPublishedFunctionInOntology,
  onPreviewInputChange,
  onApplyActionToolConfigChange,
  onCallFunctionToolConfigChange,
  onCommandsToolConfigChange,
  onQueryObjectsToolConfigChange,
  onQueryConnectionRecordsToolConfigChange,
  onRefreshActionTypes,
  onRefreshLogicFunctions,
  onRefreshOperatorDiagnostics,
  onPublishActiveAgent,
  onRefreshObjectTypes,
  onRunAgentTest,
  onSaveActiveAgent,
  onFlushActiveAgentDraft,
  onSelectApplicationVariable,
  onSelectConversation,
  onSelectRunHistory,
  onSubmitRunFeedback,
  onOpenToolResult,
  onTemperatureChange,
  onToggleAgentTool,
  onToggleApplicationVariableMenu,
  onToggleToolPicker,
  onUpdateApplicationVariableToolConfigChange,
  onUpdateActiveVariable,
  onEnterVoiceMode,
  onExitVoiceMode
}: {
  supervision?: AgentSupervisionController;
  supervisionEnabled?: boolean;
  supervisionIdentity?: string;
  activeAgent: PlatformAgentDraftRecord | null;
  activeAgentModel: string;
  aipControl?: AipControlSettingsResponse | null;
  activeApplicationVariable: ApplicationVariableKind | null;
  activeApplicationVariableId: string | null;
  activeToolboxId: ToolboxId | null;
  actorDisplayNames: ReadonlyMap<string, string>;
  autosaveError: string | null;
  autosaveState: AgentAutosaveState;
  agentDescription: string;
  agentExecutionMode?: PlatformAgentExecutionMode;
  agentOutputContract?: PlatformAgentOutputContract | null;
  activeConversationId: string;
  conversations: AgentConversationSummary[];
  agentGovernance: PlatformAgentGovernanceSettings;
  agentName: string;
  agentNotice: string | null;
  agentModelOptions: string[];
  agentSpeechModel: string;
  agentSpeechModelOptions: string[];
  agentPublishSettings: PlatformAgentPublishSettings;
  agentToolNames: string[];
  agentVariables: PlatformAgentApplicationVariable[];
  debugVariableSources: Record<string, AgentDebugVariableSource>;
  debugVariableValues: Record<string, string>;
  actionTypeOptions: ActionTypeToolOption[];
  applicationVariableMenuOpen: boolean;
  applyActionToolConfig: ApplyActionToolConfig;
  callFunctionToolConfig: CallFunctionToolConfig;
  commandsToolConfig: CommandsToolConfig;
  currentProjectId: string | null;
  diagnosticFocus?: AgentStudioDiagnosticFocus | null;
  editorPanel: EditorPanelId;
  instructions: string;
  knowledgeSession?: AgentKnowledgeSessionState | null;
  knowledgeSessionBusy?: boolean;
  knowledgeSessionError?: string | null;
  lastTestRun: PlatformAgentTestRunResponse | PlatformAgentRunResponse | null;
  pendingRun: AgentRunTranscriptDraft | null;
  runTranscriptTurns: AgentRunTranscriptTurn[];
  loadingActionTypes: boolean;
  loadingLogicFunctions: boolean;
  loadingOperatorDiagnostics: boolean;
  loadingRunHistory: boolean;
  loadingToolboxId: ToolboxId | null;
  logicFunctionOptions: LogicFunctionToolOption[];
  objectTypeOptions: RuntimeObjectTypeOption[];
  objectTypePickerOpen: boolean;
  operatorDiagnostics: AgentStudioOperatorDiagnostics | null;
  operatorDiagnosticsError: string | null;
  previewInput: string;
  publishSuccess: AgentPublishSuccessState | null;
  queryObjectsToolConfig: QueryObjectsToolConfig;
  queryConnectionRecordsToolConfig: QueryConnectionRecordsToolConfig;
  savingAgent: boolean;
  savingObjectSet: boolean;
  runHistory: PlatformAgentRunRecord[];
  runHistoryError: string | null;
  selectedAgentTitle: string;
  selectedToolResult: ToolResultRecord | null;
  selectedToolResultId: string | null;
  submittingRunFeedback: PlatformAgentRunFeedbackRating | null;
  temperature: number;
  testingAgent: boolean;
  toolResultError: string | null;
  toolPickerOpen: boolean;
  toolboxes: ToolboxDescriptor[];
  toolboxTools: Record<string, RegisteredToolDescriptor[]>;
  voiceModeState: "idle" | "checking" | "ready";
  voiceCapturePhase: "idle" | "listening" | "speaking" | "processing" | "playing";
  updateApplicationVariableToolConfig: UpdateApplicationVariableToolConfig;
  loadingToolResultId: string | null;
  onBackHome: () => void;
  onBindObjectType: (objectType: RuntimeObjectTypeOption) => void;
  onCloseApplicationVariable: () => void;
  onClosePublishSuccess: () => void;
  onCloseToolResult: () => void;
  onDismissAgentNotice: () => void;
  onCreateActionTypeFromPublishedFunction: (publishedFunction: PlatformAgentPublishedFunctionSummary) => void;
  onDeleteActiveVariable: () => void;
  onDebugVariableChange: (variableId: string, value: string) => void;
  onResetDebugVariable: (variableId: string) => void;
  onResetDebugVariables: () => void;
  onCreateConversation: () => void;
  onDeleteConversation: (conversationId: string) => boolean | void | Promise<boolean | void>;
  onEditorPanelChange: (panel: EditorPanelId) => void;
  onAgentDescriptionChange: (description: string) => void;
  onAgentExecutionModeChange?: (mode: PlatformAgentExecutionMode) => void;
  onAgentOutputContractChange?: (contract: PlatformAgentOutputContract | null) => void;
  onAgentGovernanceChange: (patch: Partial<PlatformAgentGovernanceSettings>) => void;
  onAgentModelChange: (model: string) => void;
  onAgentSpeechModelChange: (model: string) => void;
  onAgentNameChange: (name: string) => void;
  onAgentPublishSettingsChange: (settings: PlatformAgentPublishSettings) => void;
  onInstructionsChange: (instructions: string) => void;
  onClearKnowledgeSession?: () => Promise<void> | void;
  onUploadKnowledgeFiles?: (files: File[]) => Promise<void> | void;
  onObjectTypePickerToggle: () => void;
  onOpenApplicationVariable: (kind: ApplicationVariableKind) => void;
  onOpenPublishedFunctionInOntology: (publishedFunction: PlatformAgentPublishedFunctionSummary) => void;
  onExecuteProgressRunner?: (auditPacket: AgentStudioDiagnosticProgressActionRunnerAuditPacket) => Promise<void>;
  onPreviewInputChange: (input: string) => void;
  onApplyActionToolConfigChange: (patch: Partial<ApplyActionToolConfig>) => void;
  onCallFunctionToolConfigChange: (patch: Partial<CallFunctionToolConfig>) => void;
  onCommandsToolConfigChange: (patch: Partial<CommandsToolConfig>) => void;
  onQueryObjectsToolConfigChange: (patch: Partial<QueryObjectsToolConfig>) => void;
  onQueryConnectionRecordsToolConfigChange: (patch: Partial<QueryConnectionRecordsToolConfig>) => void;
  onRefreshActionTypes: () => void;
  onRefreshLogicFunctions: () => void;
  onRefreshOperatorDiagnostics: () => void;
  onPublishActiveAgent: () => void;
  onRefreshObjectTypes: () => void;
  onRunAgentTest: (options?: AgentComposerRunOptions) => Promise<unknown> | void;
  onSaveActiveAgent: () => void;
  onFlushActiveAgentDraft: (instructionsOverride?: string, statePatch?: Partial<PersistedAgentEditorState>) => void;
  onSelectApplicationVariable: (variable: PlatformAgentApplicationVariable) => void;
  onSelectConversation: (conversationId: string) => void;
  onSelectRunHistory: (run: PlatformAgentRunRecord) => void;
  onSubmitRunFeedback: (rating: PlatformAgentRunFeedbackRating) => void;
  onOpenToolResult: (resultId: string) => void;
  onTemperatureChange: (temperature: number) => void;
  onToggleAgentTool: (toolName: string) => void;
  onToggleApplicationVariableMenu: () => void;
  onToggleToolPicker: () => void;
  onUpdateApplicationVariableToolConfigChange: (patch: Partial<UpdateApplicationVariableToolConfig>) => void;
  onUpdateActiveVariable: (patch: Partial<PlatformAgentApplicationVariable>) => void;
  onEnterVoiceMode: () => void;
  onExitVoiceMode: () => void;
}) {
  const i18n = useI18n();
  const activeAgentBinding = useMemo(() => runtimeAgentBindingFromDraft(activeAgent), [activeAgent]);
  const registeredTools = useMemo(() => Object.values(toolboxTools).flat(), [toolboxTools]);
  const selectedVariable =
    agentVariables.find((variable) => variable.variableId === activeApplicationVariableId) ?? null;
  const [leftPanelCollapsed, setLeftPanelCollapsed] = useState(false);
  const [leftPanelWidth, setLeftPanelWidth] = useState(storedLeftPanelWidth);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [publishSettingsOpen, setPublishSettingsOpen] = useState(false);
  const conversationListRef = useRef<HTMLDivElement | null>(null);
  const currentDrawing = useMemo(()=>currentCadDrawing(activeConversationId,knowledgeSession,runTranscriptTurns),[activeConversationId,knowledgeSession,runTranscriptTurns]);
  const currentCadResultIds = useMemo(()=>currentCadDrawingResultIds(runTranscriptTurns,activeConversationId,knowledgeSession),[runTranscriptTurns,activeConversationId,knowledgeSession]);
  const leftPanelResizeRef = useRef<{
    startX: number;
    startWidth: number;
  } | null>(null);
  const shellStyle = {
    "--agent-studio-left-panel-width": `${leftPanelWidth}px`
  } as CSSProperties;
  const documentationTestPrompt = buildDocumentationTestPrompt(agentPublishSettings, {
    datasetDefaultTopic: i18n.t("agentStudio.documentationTestPrompt.datasetDefaultTopic"),
    datasetDefaultTitle: i18n.t("agentStudio.documentationTestPrompt.datasetDefaultTitle"),
    datasetTemplate: i18n.t("agentStudio.documentationTestPrompt.datasetTemplate"),
    notepadDefaultTopic: i18n.t("agentStudio.documentationTestPrompt.notepadDefaultTopic"),
    notepadDefaultTitle: i18n.t("agentStudio.documentationTestPrompt.notepadDefaultTitle"),
    notepadTemplate: i18n.t("agentStudio.documentationTestPrompt.notepadTemplate")
  });
  const conversationPlaceholder =
    agentPublishSettings.conversation?.inputPlaceholder?.trim() || i18n.t("agentStudio.commandPlaceholder");
  const suggestedPrompts = (agentPublishSettings.conversation?.suggestedPrompts ?? [])
    .map((prompt) => prompt.trim())
    .filter(Boolean);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(LEFT_PANEL_WIDTH_STORAGE_KEY, String(leftPanelWidth));
  }, [leftPanelWidth]);

  useEffect(() => {
    function handlePointerMove(event: PointerEvent): void {
      const resize = leftPanelResizeRef.current;
      if (!resize) return;
      setLeftPanelWidth(clampLeftPanelWidth(resize.startWidth + event.clientX - resize.startX));
    }

    function handlePointerUp(): void {
      if (!leftPanelResizeRef.current) return;
      leftPanelResizeRef.current = null;
      document.body.classList.remove("agent-studio-editor--resizing-left-panel");
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      document.body.classList.remove("agent-studio-editor--resizing-left-panel");
    };
  }, []);

  function beginLeftPanelResize(event: ReactPointerEvent<HTMLDivElement>): void {
    if (leftPanelCollapsed) return;
    event.preventDefault();
    leftPanelResizeRef.current = {
      startX: event.clientX,
      startWidth: leftPanelWidth
    };
    document.body.classList.add("agent-studio-editor--resizing-left-panel");
  }

  function handleLeftPanelResizeKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (leftPanelCollapsed) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setLeftPanelWidth((width) => clampLeftPanelWidth(width - LEFT_PANEL_RESIZE_STEP));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setLeftPanelWidth((width) => clampLeftPanelWidth(width + LEFT_PANEL_RESIZE_STEP));
    } else if (event.key === "Home") {
      event.preventDefault();
      setLeftPanelWidth(LEFT_PANEL_MIN_WIDTH);
    } else if (event.key === "End") {
      event.preventDefault();
      setLeftPanelWidth(LEFT_PANEL_MAX_WIDTH);
    }
  }

  const displayedRunTurns = runTranscriptTurns.length
    ? runTranscriptTurns.map((turn) =>
        lastTestRun && turn.run?.runId === lastTestRun.runId
          ? {
              ...turn,
              input: lastTestRun.input || turn.input,
              run: lastTestRun
            }
          : turn
      )
    : lastTestRun || pendingRun
      ? [
          {
            id: lastTestRun?.runId ?? "current-run",
            input: lastTestRun?.input ?? pendingRun?.input ?? "",
            toolNames: pendingRun?.toolNames ?? agentToolNames,
            progressEvents: pendingRun?.progressEvents,
            ...(lastTestRun ? { run: lastTestRun } : {}),
            ...(pendingRun ? { pendingRun } : {})
          }
        ]
      : [];
  const latestRunTurn = displayedRunTurns[displayedRunTurns.length - 1] ?? null;
  const selectedToolResultTurnId = selectedToolResultId
    ? (displayedRunTurns.find((turn) => runHasToolResult(turn.run, selectedToolResultId))?.id ??
      latestRunTurn?.id ??
      null)
    : null;
  const latestTurnScrollKey = latestRunTurn
    ? [latestRunTurn.id, latestRunTurn.run?.runId ?? "", latestRunTurn.pendingRun?.phase ?? ""].join(":")
    : "";

  useEffect(() => {
    const list = conversationListRef.current;
    if (!list) return;
    const frame = window.requestAnimationFrame(() => {
      list.scrollTop = list.scrollHeight;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [displayedRunTurns.length, latestTurnScrollKey]);

  return (
    <section className="agent-studio agent-studio--editor" aria-label={agentName}>
      <AgentEditorTopbar
        activeAgent={activeAgent}
        agentName={agentName}
        autosaveError={autosaveError}
        autosaveState={autosaveState}
        savingAgent={savingAgent}
        testingAgent={testingAgent}
        onAgentNameChange={onAgentNameChange}
        onBackHome={onBackHome}
        onOpenPublishSettings={() => setPublishSettingsOpen(true)}
        onPublishActiveAgent={onPublishActiveAgent}
        onRunAgentTest={onRunAgentTest}
        onSaveActiveAgent={onSaveActiveAgent}
      />

      {agentNotice && !lastTestRun && !pendingRun ? (
        <div className="agent-studio-editor__notice">
          <Icon icon="info-sign" />
          <span>{agentNotice}</span>
          <Button
            aria-label={i18n.t("agentStudio.closeNotice")}
            className="agent-studio-editor__notice-close"
            icon="cross"
            minimal
            small
            type="button"
            onClick={onDismissAgentNotice}
          />
        </div>
      ) : null}

      {publishSettingsOpen ? (
        <AgentPublishSettingsDialog
          activeAgent={activeAgent}
          agentDescription={agentDescription}
          agentName={agentName}
          savingAgent={savingAgent}
          settings={agentPublishSettings}
          onChange={onAgentPublishSettingsChange}
          onClose={() => setPublishSettingsOpen(false)}
          onPublish={() => {
            setPublishSettingsOpen(false);
            onPublishActiveAgent();
          }}
          onSave={() => {
            setPublishSettingsOpen(false);
            onSaveActiveAgent();
          }}
        />
      ) : null}

      {publishSuccess ? (
        <AgentPublishSuccessDialog
          state={publishSuccess}
          onClose={onClosePublishSuccess}
          onCreateAction={
            publishSuccess.publishedFunction
              ? () =>
                  onCreateActionTypeFromPublishedFunction(
                    publishSuccess.publishedFunction as PlatformAgentPublishedFunctionSummary
                  )
              : undefined
          }
          onOpenOntologyResources={
            publishSuccess.publishedFunction
              ? () =>
                  onOpenPublishedFunctionInOntology(
                    publishSuccess.publishedFunction as PlatformAgentPublishedFunctionSummary
                  )
              : undefined
          }
        />
      ) : null}

      <div
        className={[
          "agent-studio-editor__shell",
          editorPanel === "conversations" ? "conversation-panel-active" : "",
          leftPanelCollapsed ? "left-panel-collapsed" : "",
          rightPanelOpen ? "" : "right-panel-collapsed"
        ]
          .filter(Boolean)
          .join(" ")}
        style={shellStyle}
      >
        <aside className="agent-studio-editor__rail" aria-label={i18n.t("agentStudio.agentTools")}>
          <button
            aria-label={i18n.t("agentStudio.overview")}
            className={editorPanel === "overview" ? "active" : ""}
            onClick={() => onEditorPanelChange("overview")}
            type="button"
          >
            <Icon icon="panel-table" />
          </button>
          <button
            aria-label={i18n.t("agentStudio.configuration")}
            className={editorPanel === "configuration" ? "active" : ""}
            onClick={() => onEditorPanelChange("configuration")}
            type="button"
          >
            <Icon icon="control" />
          </button>
          <button
            aria-label={i18n.t("agentStudio.conversations")}
            className={editorPanel === "conversations" ? "active" : ""}
            onClick={() => onEditorPanelChange("conversations")}
            type="button"
          >
            <Icon icon="chat" />
          </button>
          <button
            aria-label={i18n.t("agentStudio.evaluation.title")}
            className={editorPanel === "evaluation" ? "active" : ""}
            onClick={() => onEditorPanelChange("evaluation")}
            type="button"
          >
            <Icon icon="lab-test" />
          </button>
          <button
            aria-label={i18n.t("agentStudio.monitoring.title")}
            className={editorPanel === "monitoring" ? "active" : ""}
            onClick={() => onEditorPanelChange("monitoring")}
            type="button"
          >
            <Icon icon="timeline-events" />
          </button>
          <button
            aria-label={i18n.t("agentStudio.usage.title")}
            className={editorPanel === "usage" ? "active" : ""}
            onClick={() => onEditorPanelChange("usage")}
            type="button"
          >
            <Icon icon="chart" />
          </button>
          <button
            aria-label={i18n.t("agentStudio.sessionLogs.title")}
            className={editorPanel === "sessionLogs" ? "active" : ""}
            onClick={() => onEditorPanelChange("sessionLogs")}
            type="button"
          >
            <Icon icon="history" />
          </button>
        </aside>

        <aside className={`agent-studio-editor__left-panel${leftPanelCollapsed ? " collapsed" : ""}`}>
          {leftPanelCollapsed ? (
            <button
              aria-label={i18n.t("agentStudio.expandConfiguration")}
              className="agent-studio-editor__left-panel-expand"
              onClick={() => setLeftPanelCollapsed(false)}
              type="button"
            >
              <Icon icon="double-chevron-right" />
            </button>
          ) : editorPanel === "sessionLogs" ? (
            <Suspense fallback={<div aria-busy="true" className="agent-studio-panel-loading" role="status" />}>
              <LazyAgentSessionLogsPanel
                runs={runHistory}
                loading={loadingRunHistory}
                error={runHistoryError}
                agentId={activeAgent?.agentId}
                binding={activeAgentBinding}
              />
            </Suspense>
          ) : editorPanel === "monitoring" ? (
            <Suspense fallback={<div aria-busy="true" className="agent-studio-panel-loading" role="status" />}>
              <LazyAgentMonitoringPanel runs={runHistory} loading={loadingRunHistory} error={runHistoryError} />
            </Suspense>
          ) : editorPanel === "usage" ? (
            <Suspense fallback={<div aria-busy="true" className="agent-studio-panel-loading" role="status" />}>
              <LazyAgentUsagePanel
                runs={runHistory}
                diagnostics={operatorDiagnostics}
                runsLoading={loadingRunHistory}
                runsError={runHistoryError}
                diagnosticsLoading={loadingOperatorDiagnostics}
                diagnosticsError={operatorDiagnosticsError}
                onRefreshDiagnostics={onRefreshOperatorDiagnostics}
              />
            </Suspense>
          ) : editorPanel === "evaluation" ? (
            <Suspense fallback={<div aria-busy="true" className="agent-studio-panel-loading" role="status" />}>
              <LazyAgentEvaluationPanel
                projectId={currentProjectId}
                publishedFunction={activeAgent?.publishedFunction}
                onOpenFunction={onOpenPublishedFunctionInOntology}
              />
            </Suspense>
          ) : editorPanel === "overview" ? (
            <EditorOverviewPanel
              activeAgent={activeAgent}
              actorDisplayNames={actorDisplayNames}
              agentDescription={agentDescription}
              agentName={agentName}
              runHistory={runHistory}
              selectedAgentTitle={selectedAgentTitle}
              onAgentDescriptionChange={onAgentDescriptionChange}
              onAgentNameChange={onAgentNameChange}
              onCollapsePanel={() => setLeftPanelCollapsed(true)}
            />
          ) : editorPanel === "conversations" ? (
            <ConversationHistoryPanel
              activeConversationId={activeConversationId}
              conversations={conversations}
              disabled={testingAgent}
              onCollapsePanel={() => setLeftPanelCollapsed(true)}
              onCreateConversation={onCreateConversation}
              onDeleteConversation={onDeleteConversation}
              onSelectConversation={onSelectConversation}
            />
          ) : (
            <EditorConfigurationPanel
              activeAgentModel={activeAgentModel}
              agentBinding={activeAgentBinding}
              aipControl={aipControl}
              activeApplicationVariableId={activeApplicationVariableId}
              activeToolboxId={activeToolboxId}
              agentGovernance={agentGovernance}
              agentExecutionMode={agentExecutionMode}
              agentOutputContract={agentOutputContract}
              agentModelOptions={agentModelOptions}
              agentSpeechModel={agentSpeechModel}
              agentSpeechModelOptions={agentSpeechModelOptions}
              agentPublishSettings={agentPublishSettings}
              agentToolNames={agentToolNames}
              agentVariables={agentVariables}
              actionTypeOptions={actionTypeOptions}
              applicationVariableMenuOpen={applicationVariableMenuOpen}
              applyActionToolConfig={applyActionToolConfig}
              callFunctionToolConfig={callFunctionToolConfig}
              commandsToolConfig={commandsToolConfig}
              currentAgentResourceId={activeAgent?.resourceId ?? null}
              currentAgentResourceType={activeAgent?.resourceType ?? null}
              currentProjectId={currentProjectId}
              instructions={instructions}
              knowledgeSession={knowledgeSession}
              knowledgeSessionBusy={knowledgeSessionBusy}
              knowledgeSessionError={knowledgeSessionError}
              loadingActionTypes={loadingActionTypes}
              loadingLogicFunctions={loadingLogicFunctions}
              loadingToolboxId={loadingToolboxId}
              logicFunctionOptions={logicFunctionOptions}
              objectTypeOptions={objectTypeOptions}
              queryObjectsToolConfig={queryObjectsToolConfig}
              queryConnectionRecordsToolConfig={queryConnectionRecordsToolConfig}
              temperature={temperature}
              toolPickerOpen={toolPickerOpen}
              toolboxes={toolboxes}
              toolboxTools={toolboxTools}
              updateApplicationVariableToolConfig={updateApplicationVariableToolConfig}
              onAgentGovernanceChange={onAgentGovernanceChange}
              onAgentExecutionModeChange={onAgentExecutionModeChange}
              onAgentOutputContractChange={onAgentOutputContractChange}
              onAgentModelChange={onAgentModelChange}
              onAgentSpeechModelChange={onAgentSpeechModelChange}
              onAgentPublishSettingsChange={onAgentPublishSettingsChange}
              onFlushActiveAgentDraft={onFlushActiveAgentDraft}
              onInstructionsChange={onInstructionsChange}
              onClearKnowledgeSession={onClearKnowledgeSession}
              onUploadKnowledgeFiles={onUploadKnowledgeFiles}
              onOpenApplicationVariable={onOpenApplicationVariable}
              onApplyActionToolConfigChange={onApplyActionToolConfigChange}
              onCallFunctionToolConfigChange={onCallFunctionToolConfigChange}
              onCommandsToolConfigChange={onCommandsToolConfigChange}
              onQueryObjectsToolConfigChange={onQueryObjectsToolConfigChange}
              onQueryConnectionRecordsToolConfigChange={onQueryConnectionRecordsToolConfigChange}
              onRefreshActionTypes={onRefreshActionTypes}
              onRefreshLogicFunctions={onRefreshLogicFunctions}
              onRefreshObjectTypes={onRefreshObjectTypes}
              onSelectApplicationVariable={onSelectApplicationVariable}
              onTemperatureChange={onTemperatureChange}
              onToggleAgentTool={onToggleAgentTool}
              onToggleApplicationVariableMenu={onToggleApplicationVariableMenu}
              onToggleToolPicker={onToggleToolPicker}
              onUpdateApplicationVariableToolConfigChange={onUpdateApplicationVariableToolConfigChange}
              onOpenDetailsPanel={() => setRightPanelOpen(true)}
              onCollapsePanel={() => setLeftPanelCollapsed(true)}
            />
          )}
        </aside>
        <div
          aria-hidden={leftPanelCollapsed}
          aria-label={i18n.t("agentStudio.resizeConfiguration")}
          aria-orientation="vertical"
          aria-valuemax={LEFT_PANEL_MAX_WIDTH}
          aria-valuemin={LEFT_PANEL_MIN_WIDTH}
          aria-valuenow={leftPanelWidth}
          className="agent-studio-editor__left-resizer"
          onKeyDown={handleLeftPanelResizeKeyDown}
          onPointerDown={beginLeftPanelResize}
          role="separator"
          tabIndex={leftPanelCollapsed ? -1 : 0}
        />

        <main className="agent-studio-editor__canvas">
          <div className="agent-studio-editor__canvas-tools">
            <Button
              minimal
              small
              icon="refresh"
              aria-label={i18n.t("agentStudio.refresh")}
              onClick={onCreateConversation}
            />
            <div>
              <AgentToolSurfaceBar binding={activeAgentBinding} tools={registeredTools} toolNames={agentToolNames} cadDrawing={currentDrawing} conversationId={activeConversationId} cadResultIds={currentCadResultIds}/>
              <AgentDebugApplicationStatePanel
                sources={debugVariableSources}
                values={debugVariableValues}
                variables={agentVariables}
                onReset={onResetDebugVariables}
                onResetVariable={onResetDebugVariable}
                onValueChange={onDebugVariableChange}
              />
              <Button
                active={rightPanelOpen}
                small
                icon="info-sign"
                aria-label={i18n.t(rightPanelOpen ? "agentStudio.closeDetailsPanel" : "agentStudio.openDetailsPanel")}
                onClick={() => setRightPanelOpen((open) => !open)}
              />
              <Button minimal small icon="code" />
            </div>
          </div>

          <ApplicationVariablePanel
            activeApplicationVariable={activeApplicationVariable}
            objectTypeOptions={objectTypeOptions}
            objectTypePickerOpen={objectTypePickerOpen}
            savingObjectSet={savingObjectSet}
            variable={selectedVariable}
            onBindObjectType={onBindObjectType}
            onClose={onCloseApplicationVariable}
            onDelete={onDeleteActiveVariable}
            onObjectTypePickerToggle={onObjectTypePickerToggle}
            onRefreshObjectTypes={onRefreshObjectTypes}
            onUpdateVariable={onUpdateActiveVariable}
          />

          {voiceModeState !== "idle" ? (
            <div
              aria-live="polite"
              className={`agent-studio-editor__voice-surface agent-studio-editor__voice-surface--${voiceModeState} agent-studio-editor__voice-surface--${voiceCapturePhase}`}
              role="status"
            >
              {voiceModeState === "checking" ? (
                <span className="agent-studio-editor__voice-checking-dot" />
              ) : (
                <span className="agent-studio-editor__voice-orb" />
              )}
              <span className="agent-studio-editor__voice-status">
                {i18n.t(
                  voiceModeState === "checking"
                    ? "agentStudio.voiceModeChecking"
                    : voiceCapturePhase === "speaking"
                      ? "agentStudio.voiceModeSpeaking"
                      : voiceCapturePhase === "playing"
                        ? "agentStudio.voiceModePlaying"
                        : voiceCapturePhase === "processing"
                          ? "agentStudio.voiceModeProcessing"
                          : "agentStudio.voiceModeListening"
                )}
              </span>
            </div>
          ) : displayedRunTurns.length ? (
            <div className="agent-studio-editor__conversation-list" ref={conversationListRef}>
              {displayedRunTurns.map((turn) => {
                const ownsSelectedToolResult = selectedToolResultTurnId === turn.id;
                const isLatestRun = Boolean(lastTestRun && turn.run?.runId === lastTestRun.runId);
                return (
                  <AgentRunPanel
                    imageUrls={turn.imageUrls}
                    agentGovernance={isLatestRun ? agentGovernance : { ...agentGovernance, feedbackEnabled: false }}
                    agentName={agentName}
                    agentToolNames={turn.toolNames.length ? turn.toolNames : agentToolNames}
                    key={turn.id}
                    lastTestRun={turn.run ?? null}
                    loadingToolResultId={ownsSelectedToolResult ? loadingToolResultId : null}
                    pendingRun={turn.pendingRun ?? null}
                    progressEvents={turn.progressEvents ?? null}
                    selectedToolResult={ownsSelectedToolResult ? selectedToolResult : null}
                    selectedToolResultId={ownsSelectedToolResult ? selectedToolResultId : null}
                    submittingRunFeedback={isLatestRun ? submittingRunFeedback : null}
                    toolResultError={ownsSelectedToolResult ? toolResultError : null}
                    onCloseToolResult={onCloseToolResult}
                    onOpenToolResult={onOpenToolResult}
                    onSubmitRunFeedback={onSubmitRunFeedback}
                  />
                );
              })}
            </div>
          ) : (
            <div className="agent-studio-editor__empty-state">
              <RobotAvatar />
              <h2>{agentName}</h2>
            </div>
          )}

          <div className="agent-studio-editor__composer">
            {supervision ? <AgentSupervisionWorkspace agent={activeAgent} controller={supervision} enabled={supervisionEnabled} identity={supervisionIdentity}/> : null}
            {!displayedRunTurns.length &&
            !pendingRun &&
            !previewInput.trim() &&
            suggestedPrompts.length &&
            voiceModeState === "idle" ? (
              <div
                aria-label={i18n.t("agentStudio.suggestedPrompts")}
                className="agent-studio-editor__conversation-starters-preview"
              >
                {suggestedPrompts.map((prompt) => (
                  <Button
                    key={prompt}
                    outlined
                    small
                    text={prompt}
                    type="button"
                    onClick={() => onPreviewInputChange(prompt)}
                  />
                ))}
              </div>
            ) : null}
            {documentationTestPrompt && voiceModeState === "idle" ? (
              <div className="agent-studio-editor__composer-suggestion">
                <Icon icon="document" />
                <span>{i18n.t("agentStudio.documentationTestPromptHint")}</span>
                <Button
                  icon="chat"
                  small
                  text={i18n.t("agentStudio.useDocumentationTestPrompt")}
                  type="button"
                  onClick={() => onPreviewInputChange(documentationTestPrompt)}
                />
              </div>
            ) : null}
            <AgentAudioComposer
              onUploadTemporaryFiles={onUploadKnowledgeFiles}
              onClearTemporaryFiles={onClearKnowledgeSession}
              temporaryFiles={knowledgeSession?.files}
              conversationId={activeConversationId}
              agentId={activeAgent?.agentId}
              placeholder={conversationPlaceholder}
              previewInput={previewInput}
              projectId={currentProjectId}
              testingAgent={testingAgent}
              voiceModeState={voiceModeState}
              onEnterVoiceMode={onEnterVoiceMode}
              onExitVoiceMode={onExitVoiceMode}
              onPreviewInputChange={onPreviewInputChange}
              onRunAgentTest={onRunAgentTest}
            />
            <small>{i18n.t("agentStudio.conversationExpiry")}</small>
          </div>
        </main>

        {rightPanelOpen ? (
          <AgentDetailsPanel
            activeAgentModel={activeAgentModel}
            agentName={agentName}
            agentToolNames={agentToolNames}
            commandsCount={commandsToolConfig.commands.length}
            diagnostics={operatorDiagnostics}
            diagnosticsError={operatorDiagnosticsError}
            diagnosticFocus={diagnosticFocus}
            loadingDiagnostics={loadingOperatorDiagnostics}
            selectedVariable={selectedVariable}
            onClose={() => setRightPanelOpen(false)}
            onExecuteProgressRunner={onExecuteProgressRunner}
            onRefreshDiagnostics={onRefreshOperatorDiagnostics}
          />
        ) : null}
      </div>
    </section>
  );
}
