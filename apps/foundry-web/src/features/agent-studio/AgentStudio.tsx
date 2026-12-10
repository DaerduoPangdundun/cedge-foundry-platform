import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import "../../styles/vendor/blueprint-deferred-forms.scss";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentRunRecord,
  PlatformAgentRunResponse,
  PlatformAgentTestRunResponse
} from "#shared/agents";
import type { PlatformApplicationSummary } from "#shared/applications";
import { useI18n } from "../../i18n/context";
import type {
  AipControlSettingsResponse,
  FileExplorerRecord,
  LogicFunctionDefinition,
  OntologyActionTypeCreateRequest,
  PlatformAuthSessionResponse,
  Selection
} from "../../shared/types";
import { useAgentApplicationVariables } from "./hooks/useAgentApplicationVariables";
import { useAgentDraftLifecycleActions } from "./hooks/useAgentDraftLifecycleActions";
import { useAgentDraftPersistenceActions } from "./hooks/useAgentDraftPersistenceActions";
import { useAgentDraftFields } from "./hooks/useAgentDraftFields";
import { useAgentDraftAutosave } from "./hooks/useAgentDraftAutosave";
import { useAgentLibrary } from "./hooks/useAgentLibrary";
import { useAgentRunInspector } from "./hooks/useAgentRunInspector";
import { useAgentRunActions } from "./hooks/useAgentRunActions";
import { useAgentDebugApplicationState } from "./hooks/useAgentDebugApplicationState";
import { useAgentPublishActions } from "./hooks/useAgentPublishActions";
import { useAgentPublishedFunctionBridge } from "./hooks/useAgentPublishedFunctionBridge";
import { useAgentStudioRegistries } from "./hooks/useAgentStudioRegistries";
import { useAgentRuntimeBinding } from "./hooks/useAgentRuntimeBinding";
import { useAgentStudioHomeActions } from "./hooks/useAgentStudioHomeActions";
import { useAgentRunTranscript } from "./hooks/useAgentRunTranscript";
import { useAgentKnowledgeSessions } from "./hooks/useAgentKnowledgeSessions";
import { useAgentStudioVoiceMode } from "./hooks/useAgentStudioVoiceMode";
import { useAgentToolConfiguration } from "./hooks/useAgentToolConfiguration";
import {
  agentDiagnosticFocusTimelineLabels,
  agentRouteProgressSelection,
  useAgentRouteDiagnostics
} from "./hooks/useAgentRouteDiagnostics";
import { useAgentOperatorDiagnostics } from "./hooks/useAgentOperatorDiagnostics";
import { agentActorDisplayNames, objectSetIdsFromVariables } from "./lib/utils";
import { agentTypes } from "./model/constants";
import { runtimeAgentBindingFromDraft } from "./model/resourceBinding";
import type { AgentTypeId, EditorPanelId, RuntimeObjectTypeOption, StudioMode, StudioStepId } from "./model/types";
import {
  AGENT_AUTOSAVE_DELAY_MS,
  agentToolBindingsFromState,
  persistedAgentStateSnapshot,
  type AgentPublishSuccessState,
  type PersistedAgentEditorState
} from "./model/agentStudioModel";
import {
  buildAgentStudioDiagnosticFocus,
  type AgentStudioDiagnosticFocus,
  type AgentStudioDiagnosticProgressActionRunnerAuditPacket
} from "../../shared/agent-studio-diagnostic-focus";
import { executeAgentProgressRunnerHandoff } from "./services/agentStudioProgressRunner";
import "../../styles/agent-studio.css";

const LazyAgentStudioEditor = lazy(() =>
  import("./editor/AgentStudioEditor").then((module) => ({
    default: module.AgentStudioEditor
  }))
);
const LazyAgentStudioHome = lazy(() =>
  import("./home/AgentStudioHome").then((module) => ({
    default: module.AgentStudioHome
  }))
);
const LazyAgentStudioWizard = lazy(() =>
  import("./wizard/AgentStudioWizard").then((module) => ({
    default: module.AgentStudioWizard
  }))
);

export function AgentStudio({
  aipControl,
  authSession,
  projectContext,
  selection,
  onBackHome,
  onCreateActionType,
  onLogicFunctionPublished,
  onOpenOntologyFunction,
  onNavigate,
  onSelect
}: {
  aipControl?: AipControlSettingsResponse | null;
  authSession: PlatformAuthSessionResponse | null;
  projectContext: FileExplorerRecord | null;
  selection: Selection;
  onBackHome: () => void;
  onCreateActionType: (request: OntologyActionTypeCreateRequest) => void;
  onLogicFunctionPublished: (definition: LogicFunctionDefinition) => void;
  onOpenOntologyFunction: (definition: LogicFunctionDefinition) => void;
  onNavigate: (section: "marketplace") => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const projectRequiredMessage = i18n.t("agentStudio.projectRequired");
  const currentProject = projectContext;
  const currentProjectId = currentProject?.id ?? null;
  const currentProjectName = currentProject?.name ?? projectRequiredMessage;
  const [studioMode, setStudioMode] = useState<StudioMode>("home");
  const [activeStep, setActiveStep] = useState<StudioStepId>("agentType");
  const [selectedAgentType, setSelectedAgentType] = useState<AgentTypeId>("standard");
  const [editorPanel, setEditorPanel] = useState<EditorPanelId>("configuration");
  const [activeAgent, setActiveAgent] = useState<PlatformAgentDraftRecord | null>(null);
  const [diagnosticFocus, setDiagnosticFocus] = useState<AgentStudioDiagnosticFocus | null>(null);
  const [agentNotice, setAgentNotice] = useState<string | null>(null);
  const {
    activeAgentModel,
    agentDescription,
    agentExecutionMode,
    agentOutputContract,
    agentGovernance,
    agentModelOptions,
    agentSpeechModel,
    agentSpeechModelOptions,
    agentName,
    agentPublishSettings,
    instructions,
    temperature,
    applyAgentDraftFields,
    resetAgentDraftFields,
    setAgentDescription,
    setAgentExecutionMode,
    setAgentOutputContract,
    setAgentGovernance,
    setAgentModel,
    setAgentSpeechModel,
    setAgentName,
    setAgentPublishSettings,
    setInstructions,
    setTemperature
  } = useAgentDraftFields({
    activeAgent,
    aipControl,
    currentProjectId
  });
  const {
    currentRuntimeAgentBinding,
    liveRuntimeAgentBinding,
    openAgentRequestRef,
    openAgentRequestStillCurrent,
    requestScopeStillCurrent,
    runRequestRef,
    runtimeAgentBinding,
    selectedRuntimeAgentBinding,
    setRuntimeAgentBinding
  } = useAgentRuntimeBinding({
    activeAgent,
    currentProjectId,
    projectContext,
    selection
  });
  const {
    agentRowsForView,
    hasMoreAgents,
    loadingAgents,
    loadingMoreAgents,
    publishedApps,
    loadAgents,
    loadMoreAgents,
    loadPublishedApps,
    resetAgentLibrary,
    invalidateAgentLibrary,
    updateAgentDraftRow
  } = useAgentLibrary({
    currentProjectId,
    projectRequiredMessage,
    registryUnavailableMessage: i18n.t("agentStudio.registryUnavailable"),
    requestScopeStillCurrent,
    setAgentNotice
  });
  const {
    objectTypeOptions,
    logicFunctionOptions,
    actionTypeOptions,
    loadingLogicFunctions,
    loadingActionTypes,
    toolboxes,
    toolboxTools,
    activeToolboxId,
    setActiveToolboxId,
    loadingToolboxId,
    loadObjectTypes,
    loadLogicFunctions,
    loadActionTypes,
    loadToolboxTools
  } = useAgentStudioRegistries({
    currentProjectId,
    enabled: studioMode === "editor",
    locale: i18n.locale,
    runtimeOntologyLabel: i18n.t("agentStudio.runtimeOntology"),
    toolsLoadFailedMessage: i18n.t("agentStudio.toolsLoadFailed"),
    setAgentNotice
  });
  const {
    agentVariables,
    applicationVariableMenuOpen,
    activeApplicationVariable,
    activeApplicationVariableId,
    objectTypePickerOpen,
    setObjectTypePickerOpen,
    savingObjectSet,
    applyAgentVariables,
    resetApplicationVariables,
    openApplicationVariable,
    toggleApplicationVariableMenu,
    updateActiveVariable,
    deleteActiveVariable,
    bindObjectTypeToActiveVariable,
    selectApplicationVariable,
    closeApplicationVariable
  } = useAgentApplicationVariables({
    currentProjectId,
    getCurrentBinding: currentRuntimeAgentBinding,
    projectRequiredMessage,
    setAgentNotice
  });
  const {
    agentToolNames,
    queryObjectsToolConfig,
    queryConnectionRecordsToolConfig,
    callFunctionToolConfig,
    applyActionToolConfig,
    updateApplicationVariableToolConfig,
    commandsToolConfig,
    applyToolBindings,
    resetToolConfiguration,
    updateQueryObjectsToolConfig,
    updateQueryConnectionRecordsToolConfig,
    updateCallFunctionToolConfig,
    updateApplyActionToolConfig,
    updateApplicationVariableToolConfigPatch,
    updateCommandsToolConfig,
    toggleAgentTool
  } = useAgentToolConfiguration({
    actionTypeOptions,
    agentVariables,
    currentProjectId,
    logicFunctionOptions,
    objectTypeOptions,
    onLoadActionTypes: () => void loadActionTypes(),
    onLoadLogicFunctions: () => void loadLogicFunctions()
  });
  const [publishSuccess, setPublishSuccess] = useState<AgentPublishSuccessState | null>(null);
  const [toolPickerOpen, setToolPickerOpen] = useState(false);
  const [previewInput, setPreviewInput] = useState("");
  const [savingAgent, setSavingAgent] = useState(false);
  const [testingAgent, setTestingAgent] = useState(false);
  const [lastTestRun, setLastTestRun] = useState<PlatformAgentTestRunResponse | PlatformAgentRunResponse | null>(null);
  const { loadingOperatorDiagnostics, loadOperatorDiagnostics, operatorDiagnostics, operatorDiagnosticsError } =
    useAgentOperatorDiagnostics({
      activeAgent,
      currentProjectId,
      currentRuntimeAgentBinding,
      i18n,
      lastTestRunId: lastTestRun?.runId,
      liveRuntimeResourceId: liveRuntimeAgentBinding?.resourceId,
      requestScopeStillCurrent,
      studioMode
    });
  const {
    activeConversationId,
    conversations,
    pendingRun,
    runTranscriptTurns,
    beginRunTranscript,
    conversationRunIds,
    createConversation,
    deleteConversation,
    persistedConversationIds,
    finishRunTranscript,
    failRunTranscript,
    hydrateRunHistory,
    recordRunProgress,
    resetRunTranscript,
    selectConversation
  } = useAgentRunTranscript();
  const agentKnowledgeSessions = useAgentKnowledgeSessions({
    activeAgent,
    activeConversationId
  });
  const {
    runHistory,
    loadingRunHistory,
    runHistoryError,
    submittingRunFeedback,
    selectedToolResult,
    selectedToolResultId,
    loadingToolResultId,
    toolResultError,
    loadAgentRunHistory,
    deleteAgentConversation,
    openToolResult,
    closeToolResult,
    clearRunSelection,
    resetRunInspector,
    submitRunFeedback
  } = useAgentRunInspector({
    getCurrentBinding: currentRuntimeAgentBinding,
    requestScopeStillCurrent,
    projectRequiredMessage,
    runHistoryLoadFailedMessage: i18n.t("agentStudio.runHistoryLoadFailed"),
    toolResultLoadFailedMessage: i18n.t("agentStudio.toolResultLoadFailed"),
    feedbackSavedMessage: i18n.t("agentStudio.feedbackSaved"),
    feedbackFailedMessage: i18n.t("agentStudio.feedbackFailed"),
    setAgentNotice,
    setLastTestRun
  });
  const selectedAgent = useMemo(
    () => agentTypes.find((agentType) => agentType.id === selectedAgentType) ?? agentTypes[0],
    [selectedAgentType]
  );
  const selectedAgentTitle = i18n.t(selectedAgent.titleKey);
  const actorDisplayNames = useMemo(
    () => agentActorDisplayNames(authSession, projectContext),
    [authSession, projectContext]
  );
  const agentToolBindings = useMemo(
    () =>
      agentToolBindingsFromState(
        agentToolNames,
        queryObjectsToolConfig,
        queryConnectionRecordsToolConfig,
        callFunctionToolConfig,
        applyActionToolConfig,
        updateApplicationVariableToolConfig,
        commandsToolConfig,
        agentVariables,
        agentExecutionMode,
        activeAgent?.toolBindings ?? []
      ),
    [
      agentToolNames,
      queryObjectsToolConfig,
      queryConnectionRecordsToolConfig,
      callFunctionToolConfig,
      applyActionToolConfig,
      updateApplicationVariableToolConfig,
      commandsToolConfig,
      agentExecutionMode,
      agentVariables,
      activeAgent?.toolBindings
    ]
  );
  const persistedEditorState = useMemo<PersistedAgentEditorState>(
    () => ({
      name: agentName,
      description: agentDescription,
      model: activeAgentModel,
      speechModel: agentSpeechModel,
      temperature,
      executionMode: agentExecutionMode,
      outputContract: agentOutputContract,
      instructions,
      toolNames: agentToolNames,
      toolBindings: agentToolBindings,
      objectSetIds: objectSetIdsFromVariables(agentVariables),
      variables: agentVariables,
      governance: agentGovernance,
      publishSettings: agentPublishSettings
    }),
    [
      activeAgentModel,
      agentSpeechModel,
      agentDescription,
      agentExecutionMode,
      agentOutputContract,
      agentGovernance,
      agentName,
      agentPublishSettings,
      agentToolBindings,
      agentToolNames,
      agentVariables,
      instructions,
      temperature
    ]
  );
  const persistedEditorSnapshot = useMemo(
    () => persistedAgentStateSnapshot(persistedEditorState),
    [persistedEditorState]
  );
  const debugApplicationState = useAgentDebugApplicationState({
    agentId: activeAgent?.agentId ?? null,
    variables: agentVariables
  });
  const {
    autosaveState,
    autosaveError,
    persistedEditorStateRef,
    beginManualSave,
    isAutosaveBaseline,
    isAutosaveSequenceCurrent,
    markAutosaveBaseline,
    resetAutosave,
    setAutosaveError,
    setAutosaveState
  } = useAgentDraftAutosave({
    activeAgent,
    binding: liveRuntimeAgentBinding?.projectId === currentProjectId ? liveRuntimeAgentBinding : null,
    delayMs: AGENT_AUTOSAVE_DELAY_MS,
    persistedEditorSnapshot,
    persistedEditorState,
    studioMode,
    onAutosave: (agentId, state, sequence, binding) => {
      void autosaveActiveAgent(agentId, state, sequence, binding);
    }
  });
  const { applyAgentDraft, resetEditorDraft } = useAgentDraftLifecycleActions({
    currentProjectId,
    projectRequiredMessage,
    openAgentRequestRef,
    applyAgentDraftFields,
    applyAgentVariables,
    applyToolBindings,
    finishRunTranscript,
    hydrateRunHistory,
    loadAgentRunHistory,
    markAutosaveBaseline,
    resetAgentDraftFields,
    resetApplicationVariables,
    resetAutosave,
    resetRunTranscript,
    resetRunInspector,
    resetToolConfiguration,
    setActiveAgent,
    setAgentNotice,
    setEditorPanel,
    setLastTestRun,
    setObjectTypePickerOpen,
    setPreviewInput,
    setPublishSuccess,
    setRuntimeAgentBinding,
    setSelectedAgentType,
    setStudioMode
  });
  const { autosaveActiveAgent, flushActiveAgentDraft, saveActiveAgent } = useAgentDraftPersistenceActions({
    activeAgent,
    currentProject,
    currentProjectId,
    draftSavedMessage: i18n.t("agentStudio.draftSaved"),
    draftSavedWithValidationMessage: (count) => i18n.t("agentStudio.draftSavedWithValidation", { count }),
    persistedEditorSnapshot,
    persistedEditorState,
    persistedEditorStateRef,
    projectRequiredMessage,
    saveFailedMessage: i18n.t("agentStudio.saveFailed"),
    selectedAgentType,
    studioMode,
    applyAgentDraft,
    beginManualSave,
    isAutosaveBaseline,
    isAutosaveSequenceCurrent,
    loadAgents,
    markAutosaveBaseline,
    requestScopeStillCurrent,
    setActiveAgent,
    setAgentNotice,
    setAutosaveError,
    setAutosaveState,
    setSavingAgent,
    updateAgentDraftRow
  });

  const { finishCreate, openExistingAgent, startNewAgent } = useAgentStudioHomeActions({
    currentProject,
    currentProjectId,
    persistedEditorState,
    projectRequiredMessage,
    saveFailedMessage: i18n.t("agentStudio.saveFailed"),
    draftCreatedMessage: i18n.t("agentStudio.draftCreated"),
    loadDraftFailedMessage: i18n.t("agentStudio.loadDraftFailed"),
    selectedAgentType,
    applyAgentDraft,
    loadAgents,
    loadPublishedApps,
    openAgentRequestRef,
    openAgentRequestStillCurrent,
    resetEditorDraft,
    onSelect,
    selectPublishedApplication,
    setActiveStep,
    setAgentNotice,
    setRuntimeAgentBinding,
    setStudioMode
  });

  useAgentRouteDiagnostics({
    applyAgentDraft,
    currentProjectId,
    i18n,
    onSelect,
    openAgentRequestRef,
    openAgentRequestStillCurrent,
    selection,
    setAgentNotice,
    setDiagnosticFocus,
    setEditorPanel
  });

  useEffect(() => {
    const activeBinding = runtimeAgentBindingFromDraft(activeAgent) ?? runtimeAgentBinding;
    const editorBindingIsCurrent = studioMode === "editor" && Boolean(activeBinding);
    if (editorBindingIsCurrent) {
      return;
    }
    beginManualSave();
    openAgentRequestRef.current += 1;
    resetEditorDraft();
    setDiagnosticFocus(null);
    invalidateAgentLibrary();
    runRequestRef.current += 1;
    setRuntimeAgentBinding(selectedRuntimeAgentBinding);
    setStudioMode("home");
    if (!currentProjectId) {
      resetAgentLibrary();
      setAgentNotice(projectRequiredMessage);
      return;
    }
    void loadAgents();
    void loadPublishedApps();
  }, [currentProjectId, selectedRuntimeAgentBinding?.resourceId]);

  function selectPublishedApplication(app: PlatformApplicationSummary) {
    onSelect({
      type: "platformApplication",
      id: app.applicationId,
      payload: app
    });
  }

  function toggleToolPicker() {
    setToolPickerOpen((open) => {
      const nextOpen = !open;
      if (nextOpen && activeToolboxId) void loadToolboxTools(activeToolboxId);
      return nextOpen;
    });
  }

  const {
    createActionTypeFromPublishedFunction,
    logicFunctionDefinitionFromPublishedFunction,
    openPublishedFunctionInOntology
  } = useAgentPublishedFunctionBridge({
    activeAgent,
    agentDescription,
    agentName,
    agentVariables,
    applyActionToolConfig,
    queryObjectsToolConfig,
    onCreateActionType,
    onOpenOntologyFunction,
    setPublishSuccess
  });
  const { publishActiveAgent } = useAgentPublishActions({
    persistedEditorState,
    projectRequiredMessage,
    publishedMessage: i18n.t("agentStudio.published"),
    publishedWithFunctionMessage: i18n.t("agentStudio.publishedWithFunction"),
    publishFailedMessage: i18n.t("agentStudio.publishFailed"),
    applyAgentDraft,
    loadAgents,
    loadLogicFunctions,
    loadPublishedApps,
    onLogicFunctionPublished,
    saveActiveAgent,
    selectPublishedApplication,
    setAgentNotice,
    setPublishSuccess,
    setSavingAgent,
    logicFunctionDefinitionFromPublishedFunction
  });
  const {
    cancelAgentRun,
    supervision,
    runAgentTest,
    selectRunHistory: selectRunHistoryAction
  } = useAgentRunActions({
    activeAgent,
    activeConversationId,
    activeKnowledgeSessionId: agentKnowledgeSessions.activeSessionId,
    supervisionEnabled: authSession?.authenticated === true,
    supervisionIdentity: JSON.stringify([authSession?.user?.userId, authSession?.principal?.id, authSession?.session?.sessionId, authSession?.session?.organizationId, authSession?.session?.spaceId]),
    debugVariables: debugApplicationState.runVariables,
    agentName,
    persistedEditorSnapshot,
    previewInput,
    runTranscriptTurns,
    projectRequiredMessage,
    testFailedMessage: i18n.t("agentStudio.testFailed"),
    isAutosaveBaseline,
    beginRunTranscript,
    clearRunSelection,
    failRunTranscript,
    finishRunTranscript,
    recordRunProgress,
    loadAgentRunHistory,
    onRunVariableUpdates: debugApplicationState.applyRunVariableUpdates,
    requestScopeStillCurrent,
    runRequestRef,
    saveActiveAgent,
    setAgentNotice,
    setLastTestRun,
    setPreviewInput,
    setTestingAgent
  });
  const { enterVoiceMode, exitVoiceMode, voiceCapturePhase, voiceModeState } = useAgentStudioVoiceMode({
    activeAgent,
    activeAgentModel,
    agentSpeechModel,
    persistedEditorSnapshot,
    projectRequiredMessage,
    cancelAgentRun,
    currentRuntimeAgentBinding,
    isAutosaveBaseline,
    runAgentTest,
    saveActiveAgent,
    setAgentNotice
  });

  function selectRunHistory(run: PlatformAgentRunRecord) {
    selectRunHistoryAction({
      binding: currentRuntimeAgentBinding(),
      run,
      onSelect
    });
  }

  async function runDiagnosticProgressRunner(
    auditPacket: AgentStudioDiagnosticProgressActionRunnerAuditPacket
  ): Promise<void> {
    const agent = activeAgent;
    const binding = currentRuntimeAgentBinding(agent);
    const jobId = auditPacket.executionPacket.jobId;
    if (!agent || !binding || !jobId) {
      setAgentNotice(i18n.t("agentStudio.diagnosticProgressRunnerUnavailable"));
      return;
    }
    const result = await executeAgentProgressRunnerHandoff({
      agentId: agent.agentId,
      auditPacket,
      binding,
      jobId
    });
    if (result.status === "invalid_audit") {
      setAgentNotice(
        i18n.t("agentStudio.diagnosticProgressRunnerInvalidAudit", {
          reasons: result.reasons.join(", ")
        })
      );
      return;
    }
    const selection = await agentRouteProgressSelection(
      agent.agentId,
      jobId,
      binding,
      undefined,
      auditPacket.executionPacket,
      result.resultPacket
    );
    setDiagnosticFocus(
      buildAgentStudioDiagnosticFocus({
        id: jobId,
        mode: "progress",
        labels: agentDiagnosticFocusTimelineLabels(i18n),
        formatNumber: i18n.number,
        payload: selection.payload,
        source: "operator",
        title: i18n.t("agentStudio.diagnosticFocusProgressTitle", {
          id: jobId
        }),
        meta: `${agent.agentId} / ${binding.resourceId}`
      })
    );
    onSelect(selection);
    void loadOperatorDiagnostics();
  }

  if (studioMode === "home") {
    return (
      <Suspense fallback={<AgentStudioSurfaceLoading />}>
        <LazyAgentStudioHome
          agentNotice={agentNotice}
          agentRowsForView={agentRowsForView}
          hasMoreAgents={hasMoreAgents}
          loadingAgents={loadingAgents}
          loadingMoreAgents={loadingMoreAgents}
          actorDisplayNames={actorDisplayNames}
          onBackHome={onBackHome}
          onOpenExistingAgent={(row) => void openExistingAgent(row)}
          onAgentChanged={() => void loadAgents()}
          onLoadMoreAgents={() => void loadMoreAgents()}
          onOpenReferenceProduct={(productId) => {
            const url = new URL(window.location.href);
            url.searchParams.set("marketplaceProductId", productId);
            url.searchParams.delete("marketplaceAction");
            window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
            onNavigate("marketplace");
          }}
          onStartNewAgent={startNewAgent}
          projectContext={projectContext}
        />
      </Suspense>
    );
  }

  if (studioMode === "editor") {
    return (
      <Suspense fallback={<AgentStudioSurfaceLoading />}>
        <LazyAgentStudioEditor
          activeAgent={activeAgent}
          activeAgentModel={activeAgentModel}
          aipControl={aipControl}
          activeApplicationVariable={activeApplicationVariable}
          activeApplicationVariableId={activeApplicationVariableId}
          activeConversationId={activeConversationId}
          autosaveError={autosaveError}
          autosaveState={autosaveState}
          agentDescription={agentDescription}
          agentExecutionMode={agentExecutionMode}
          agentOutputContract={agentOutputContract}
          agentName={agentName}
          agentNotice={agentNotice}
          actorDisplayNames={actorDisplayNames}
          agentGovernance={agentGovernance}
          agentModelOptions={agentModelOptions}
          agentSpeechModel={agentSpeechModel}
          agentSpeechModelOptions={agentSpeechModelOptions}
          agentPublishSettings={agentPublishSettings}
          agentToolNames={agentToolNames}
          agentVariables={agentVariables}
          debugVariableSources={debugApplicationState.debugVariableSources}
          debugVariableValues={debugApplicationState.debugVariableValues}
          activeToolboxId={activeToolboxId}
          actionTypeOptions={actionTypeOptions}
          applicationVariableMenuOpen={applicationVariableMenuOpen}
          applyActionToolConfig={applyActionToolConfig}
          callFunctionToolConfig={callFunctionToolConfig}
          commandsToolConfig={commandsToolConfig}
          conversations={conversations}
          currentProjectId={currentProjectId}
          diagnosticFocus={diagnosticFocus}
          editorPanel={editorPanel}
          instructions={instructions}
          knowledgeSession={agentKnowledgeSessions.active}
          knowledgeSessionBusy={agentKnowledgeSessions.busy}
          knowledgeSessionError={agentKnowledgeSessions.error}
          lastTestRun={lastTestRun}
          pendingRun={pendingRun}
          runTranscriptTurns={runTranscriptTurns}
          loadingActionTypes={loadingActionTypes}
          loadingLogicFunctions={loadingLogicFunctions}
          loadingRunHistory={loadingRunHistory}
          loadingToolboxId={loadingToolboxId}
          loadingOperatorDiagnostics={loadingOperatorDiagnostics}
          logicFunctionOptions={logicFunctionOptions}
          objectTypeOptions={objectTypeOptions}
          objectTypePickerOpen={objectTypePickerOpen}
          operatorDiagnostics={operatorDiagnostics}
          operatorDiagnosticsError={operatorDiagnosticsError}
          previewInput={previewInput}
          publishSuccess={publishSuccess}
          queryObjectsToolConfig={queryObjectsToolConfig}
          queryConnectionRecordsToolConfig={queryConnectionRecordsToolConfig}
          savingAgent={savingAgent}
          savingObjectSet={savingObjectSet}
          runHistory={runHistory}
          runHistoryError={runHistoryError}
          selectedAgentTitle={selectedAgentTitle}
          selectedToolResult={selectedToolResult}
          selectedToolResultId={selectedToolResultId}
          submittingRunFeedback={submittingRunFeedback}
          temperature={temperature}
          testingAgent={testingAgent}
          toolPickerOpen={toolPickerOpen}
          toolResultError={toolResultError}
          toolboxes={toolboxes}
          toolboxTools={toolboxTools}
          voiceModeState={voiceModeState}
          voiceCapturePhase={voiceCapturePhase}
          updateApplicationVariableToolConfig={updateApplicationVariableToolConfig}
          loadingToolResultId={loadingToolResultId}
          onBackHome={() => {
            void agentKnowledgeSessions.closeAllSessions();
            setStudioMode("home");
          }}
          onBindObjectType={(objectType) => void bindObjectTypeToActiveVariable(objectType)}
          onCloseApplicationVariable={closeApplicationVariable}
          onDismissAgentNotice={() => setAgentNotice(null)}
          onClosePublishSuccess={() => setPublishSuccess(null)}
          onCloseToolResult={closeToolResult}
          onCreateActionTypeFromPublishedFunction={createActionTypeFromPublishedFunction}
          onCreateConversation={() => {
            cancelAgentRun();
            void agentKnowledgeSessions.closeConversationSession(activeConversationId).catch(() => undefined);
            createConversation();
            setLastTestRun(null);
            setPreviewInput("");
            clearRunSelection();
          }}
          onDeleteActiveVariable={deleteActiveVariable}
          onDebugVariableChange={debugApplicationState.updateDebugVariable}
          onResetDebugVariable={debugApplicationState.resetDebugVariable}
          onResetDebugVariables={debugApplicationState.resetDebugVariables}
          onDeleteConversation={async (conversationId) => {
            if (conversationId === activeConversationId) cancelAgentRun();
            const hasPersistedRuns = conversationRunIds(conversationId).length > 0;
            if (hasPersistedRuns && activeAgent) {
              const persistedIds = persistedConversationIds(conversationId);
              for (const persistedId of persistedIds.length ? persistedIds : [conversationId]) {
                const deleted = await deleteAgentConversation(activeAgent, persistedId);
                if (!deleted) return false;
              }
            }
            await agentKnowledgeSessions.closeConversationSession(conversationId);
            deleteConversation(conversationId);
            setLastTestRun(null);
            setPreviewInput("");
            clearRunSelection();
            return true;
          }}
          onEditorPanelChange={setEditorPanel}
          onExecuteProgressRunner={runDiagnosticProgressRunner}
          onAgentDescriptionChange={setAgentDescription}
          onAgentExecutionModeChange={setAgentExecutionMode}
          onAgentOutputContractChange={setAgentOutputContract}
          onAgentGovernanceChange={(patch) => setAgentGovernance((current) => ({ ...current, ...patch }))}
          onAgentModelChange={setAgentModel}
          onAgentSpeechModelChange={setAgentSpeechModel}
          onAgentNameChange={setAgentName}
          onAgentPublishSettingsChange={setAgentPublishSettings}
          onInstructionsChange={setInstructions}
          onClearKnowledgeSession={agentKnowledgeSessions.clearActive}
          onUploadKnowledgeFiles={agentKnowledgeSessions.uploadFiles}
          onObjectTypePickerToggle={() => setObjectTypePickerOpen((open) => !open)}
          onOpenApplicationVariable={openApplicationVariable}
          onOpenPublishedFunctionInOntology={openPublishedFunctionInOntology}
          onPreviewInputChange={setPreviewInput}
          onApplyActionToolConfigChange={updateApplyActionToolConfig}
          onCallFunctionToolConfigChange={updateCallFunctionToolConfig}
          onCommandsToolConfigChange={updateCommandsToolConfig}
          onQueryObjectsToolConfigChange={updateQueryObjectsToolConfig}
          onQueryConnectionRecordsToolConfigChange={updateQueryConnectionRecordsToolConfig}
          onRefreshActionTypes={() => void loadActionTypes()}
          onRefreshLogicFunctions={() => void loadLogicFunctions()}
          onRefreshOperatorDiagnostics={() => void loadOperatorDiagnostics()}
          onPublishActiveAgent={() => void publishActiveAgent()}
          onRefreshObjectTypes={() => void loadObjectTypes()}
          onRunAgentTest={(options) => runAgentTest(options)}
          supervision={supervision}
          supervisionEnabled={authSession?.authenticated === true}
          supervisionIdentity={JSON.stringify([authSession?.user?.userId,authSession?.principal?.id,authSession?.session?.sessionId,authSession?.session?.organizationId,authSession?.session?.spaceId])}
          onSaveActiveAgent={() => void saveActiveAgent()}
          onFlushActiveAgentDraft={flushActiveAgentDraft}
          onSelectApplicationVariable={selectApplicationVariable}
          onSelectConversation={(conversationId) => {
            if (conversationId === activeConversationId) return;
            cancelAgentRun();
            void agentKnowledgeSessions.closeConversationSession(activeConversationId).catch(() => undefined);
            selectConversation(conversationId);
            setLastTestRun(null);
            setPreviewInput("");
            clearRunSelection();
          }}
          onSelectRunHistory={selectRunHistory}
          onSubmitRunFeedback={(rating) => void submitRunFeedback(activeAgent, lastTestRun, rating)}
          onOpenToolResult={(resultId) => void openToolResult(resultId)}
          onTemperatureChange={setTemperature}
          onToggleAgentTool={toggleAgentTool}
          onToggleApplicationVariableMenu={toggleApplicationVariableMenu}
          onToggleToolPicker={toggleToolPicker}
          onUpdateApplicationVariableToolConfigChange={updateApplicationVariableToolConfigPatch}
          onUpdateActiveVariable={updateActiveVariable}
          onEnterVoiceMode={() => void enterVoiceMode()}
          onExitVoiceMode={exitVoiceMode}
        />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<AgentStudioSurfaceLoading />}>
      <LazyAgentStudioWizard
        activeStep={activeStep}
        agentDescription={agentDescription}
        agentName={agentName}
        projectName={currentProjectName}
        selectedAgentType={selectedAgentType}
        onAgentDescriptionChange={setAgentDescription}
        onAgentNameChange={setAgentName}
        onBackHome={() => setStudioMode("home")}
        onFinishCreate={() => void finishCreate()}
        onSelectAgentType={setSelectedAgentType}
        onStepChange={setActiveStep}
      />
    </Suspense>
  );
}

function AgentStudioSurfaceLoading() {
  return <div aria-busy="true" className="agent-studio-loading" role="status" />;
}
