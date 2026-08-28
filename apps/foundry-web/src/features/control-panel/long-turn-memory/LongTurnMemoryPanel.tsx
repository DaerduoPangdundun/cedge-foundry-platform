import { lazy, Suspense, useEffect, useMemo } from "react";
import { useI18n } from "../../../i18n/context";
import { loadNotepadKnowledgeSources } from "../../notepad/model/notepadKnowledgeSources";
import { runAgentWorkflow, runPublishedAgentTestWorkflow } from "./longTurnMemoryAgentRunWorkflow";
import { LongTurnMemoryPageChrome } from "./LongTurnMemoryPageChrome";
import { LongTurnMemoryRuntimeHomeSurface } from "./LongTurnMemoryRuntimeHomeSurface";
import {
  TUTORIAL_FOLLOWUP_SEARCH,
  TUTORIAL_SAMPLE_DATASET_ID,
  TUTORIAL_SAMPLE_SEARCH,
  TUTORIAL_SAMPLE_TEXT,
  TUTORIAL_SAMPLE_TITLE,
  useLongTurnMemoryRuntime
} from "./longTurnMemoryRuntime";
import {
  AGENT_ONTOLOGY_CONTEXT_OPTIONS
} from "./longTurnMemoryAgentDemoModel";
import {
  AGENT_MEMORY_ACTION_NAV_ITEMS
} from "./longTurnMemoryAgentMemoryActionModel";
import {
  buildAgentKnowledgePickerOptions,
  buildAgentLaunchItems,
  buildConfiguredSourceDatasetOptions,
  buildKnowledgeSourceSelectOptions,
  buildSelectedAgentToolCards,
  buildVisibleAgentActionTypeOptions,
  filterAgentKnowledgePickerOptions,
  filterAgentOntologyContextOptions,
  selectAgentOntologyContextOption
} from "./longTurnMemoryAgentDerivedState";
import {
  buildAgentAnswerText,
  buildRecommendationSources,
  buildSessionItems,
  buildWorkspaceAnswerText
} from "./longTurnMemoryWorkspaceDerivedState";
import { useLongTurnMemoryAgentDemoState } from "./useLongTurnMemoryAgentDemoState";
import { useLongTurnMemoryAgentStudioWorkflow } from "./useLongTurnMemoryAgentStudioWorkflow";
import { useLongTurnMemoryAgentWorkflow } from "./useLongTurnMemoryAgentWorkflow";
import { useLongTurnMemoryLogicDemoState } from "./useLongTurnMemoryLogicDemoState";
import { useLongTurnMemoryLogicWorkspaceController } from "./useLongTurnMemoryLogicWorkspaceController";
import "./LongTurnMemory.css";

const LazyLongTurnMemoryAgentStudioSurface = lazy(() =>
  import("./LongTurnMemoryAgentStudioSurface").then((module) => ({ default: module.LongTurnMemoryAgentStudioSurface }))
);
const LazyLongTurnMemoryDialogLayer = lazy(() =>
  import("./LongTurnMemoryDialogLayer").then((module) => ({ default: module.LongTurnMemoryDialogLayer }))
);

export function ControlPanelLongTurnMemory({
  onOpenAgentStudio,
  projectId
}: {
  onOpenAgentStudio?: () => void;
  projectId: string | null;
}) {
  const i18n = useI18n();
  const {
    activeDataset,
    composerText,
    createJob,
    datasetId,
    datasetOptions,
    documentText,
    documentTitle,
    drainJobs,
    embed,
    error,
    index,
    jobs,
    latestJob,
    loading,
    maxChunksPerRun,
    metrics,
    refresh,
    replayJob,
    runComposerSearch,
    runSearch,
    scope,
    scopeReady,
    searchQuery,
    searchResponse,
    selectedDatasetId,
    setComposerText,
    setDatasetId,
    setDocumentText,
    setDocumentTitle,
    setEmbed,
    setError,
    setMaxChunksPerRun,
    setScope,
    setSearchQuery,
    setSearchResponse,
    setSelectedDatasetId,
    setSourcesExpanded,
    setWorking,
    sourcesExpanded,
    working,
    workspaceCitations,
    workspaceResult
  } = useLongTurnMemoryRuntime({
    loadFailed: i18n.t("aipControl.longTurnMemory.loadFailed"),
    searchFailed: i18n.t("aipControl.longTurnMemory.searchFailed"),
    jobCreateFailed: i18n.t("aipControl.longTurnMemory.jobCreateFailed"),
    drainFailed: i18n.t("aipControl.longTurnMemory.drainFailed"),
    replayFailed: i18n.t("aipControl.longTurnMemory.replayFailed")
  }, projectId);
  const {
    agentActionPickerOpen,
    agentActionPickerQuery,
    agentAnswerCopied,
    agentAnswerUseful,
    agentBuilderSection,
    agentDraftSavedAt,
    agentInputVariables,
    agentInstructionText,
    agentInstructionToolMenuOpen,
    agentKnowledgePickerDatasetId,
    agentKnowledgePickerOpen,
    agentKnowledgePickerQuery,
    agentKnowledgeSources,
    agentOntologyContexts,
    agentOntologyPickerOpen,
    agentOntologyPickerQuery,
    agentPublishedAt,
    agentQueryRun,
    agentRetrievalContextMenuOpen,
    agentRetrievalContexts,
    agentSelectedOntologyContextId,
    agentSelectedTools,
    agentStudioLaunchToastOpen,
    agentStudioMode,
    agentTemperature,
    agentTestPrompt,
    agentTestRun,
    agentTestRunning,
    agentTestRuns,
    agentToolMenuOpen,
    agentVersion,
    configuredAgentId,
    configuredMemoryDatasetId,
    draftAgentDescription,
    draftAgentName,
    notepadKnowledgeSources,
    publishedAgentSummary,
    setAgentActionPickerOpen,
    setAgentActionPickerQuery,
    setAgentAnswerCopied,
    setAgentAnswerUseful,
    setAgentBuilderSection,
    setAgentDraftSavedAt,
    setAgentInputVariables,
    setAgentInstructionText,
    setAgentInstructionToolMenuOpen,
    setAgentKnowledgePickerDatasetId,
    setAgentKnowledgePickerOpen,
    setAgentKnowledgePickerQuery,
    setAgentKnowledgeSources,
    setAgentOntologyContexts,
    setAgentOntologyPickerOpen,
    setAgentOntologyPickerQuery,
    setAgentPublishedAt,
    setAgentQueryRun,
    setAgentRetrievalContextMenuOpen,
    setAgentRetrievalContexts,
    setAgentSelectedOntologyContextId,
    setAgentSelectedTools,
    setAgentStudioLaunchToastOpen,
    setAgentStudioMode,
    setAgentTemperature,
    setAgentTestPrompt,
    setAgentTestRun,
    setAgentTestRunning,
    setAgentTestRuns,
    setAgentToolMenuOpen,
    setAgentVersion,
    setConfiguredAgentId,
    setConfiguredMemoryDatasetId,
    setDraftAgentDescription,
    setDraftAgentName,
    setNotepadKnowledgeSources,
    setPublishedAgentSummary
  } = useLongTurnMemoryAgentDemoState();
  const logicDemoControls = useLongTurnMemoryLogicDemoState();
  const {
    actionPreviewMode,
    enterpriseSearchFilter,
    enterpriseSearchOpen,
    enterpriseSearchQuery,
    functionCodeTab,
    logicActionReloadToastOpen,
    logicActionSaveConfirmOpen,
    logicActionSaving,
    logicActionTypeDescription,
    logicActionTypeName,
    logicActionWizardOpen,
    logicActionWizardStep,
    logicFileDialogOpen,
    logicFileName,
    logicFunctionDisplayName,
    logicPublishDialogOpen,
    logicPublishedAt,
    ontologyReviewOpen,
    ontologyReviewTab,
    ontologySavedAt,
    setActionPreviewMode,
    setEnterpriseSearchFilter,
    setEnterpriseSearchOpen,
    setEnterpriseSearchQuery,
    setFunctionCodeTab,
    setLogicActionReloadToastOpen,
    setLogicActionSaveConfirmOpen,
    setLogicActionTypeDescription,
    setLogicActionTypeName,
    setLogicActionWizardOpen,
    setLogicActionWizardStep,
    setLogicFileDialogOpen,
    setLogicFileName,
    setLogicPublishDialogOpen,
    setLogicPublishedAt,
    setLogicSideTool,
    setLogicWorkspaceOpen,
    setOntologyReviewOpen,
    setOntologyReviewTab
  } = logicDemoControls;

  const workspacePrompt = searchQuery.trim() || TUTORIAL_SAMPLE_SEARCH;
  const workspaceMemoryText = workspaceResult?.text || documentText.trim() || TUTORIAL_SAMPLE_TEXT;
  const memoryConfirmation = workspaceResult
    ? i18n.t("aipControl.longTurnMemory.answerWithRetrievedMemory")
    : i18n.t("aipControl.longTurnMemory.answerPreparedFrameMemory");
  const toolStatus = working ? i18n.t("aipControl.longTurnMemory.toolRunning") : latestJob?.status === "completed" || workspaceResult ? i18n.t("aipControl.longTurnMemory.toolCompleted") : i18n.t("aipControl.longTurnMemory.toolReady");
  const defaultAgentInstructionText = i18n.t("aipControl.longTurnMemory.defaultAgentInstructions");
  const {
    completeLogicActionWizard,
    confirmLogicActionSave,
    logicActionTypeApiName,
    logicActionTypeTitle,
    logicPublishedTimeLabel,
    logicWorkspaceSurfaceProps,
    openLogicActionWizard,
    saveLogicFileDialog,
    saveLogicOntologyEdits
  } = useLongTurnMemoryLogicWorkspaceController({
    i18n,
    logicDemoControls
  });
  const selectedAgentToolCards = buildSelectedAgentToolCards({
    agentSelectedTools,
    i18n,
    logicActionTypeTitle
  });
  const visibleAgentActionTypeOptions = buildVisibleAgentActionTypeOptions({
    agentActionPickerQuery,
    i18n,
    logicActionTypeApiName,
    logicActionTypeDescription,
    logicActionTypeTitle
  });
  const visibleAgentOntologyContextOptions = filterAgentOntologyContextOptions(AGENT_ONTOLOGY_CONTEXT_OPTIONS, agentOntologyPickerQuery);
  const selectedAgentOntologyContextOption = selectAgentOntologyContextOption({
    selectedContextId: agentSelectedOntologyContextId,
    visibleOptions: visibleAgentOntologyContextOptions
  });
  const recommendationSources = buildRecommendationSources({
    datasetId,
    documentTitle,
    selectedDatasetId,
    workspaceCitations
  });
  const agentQuerySources = agentQueryRun?.sources.slice(0, 4) ?? [];
  const agentQuerySourceCount = agentQuerySources.length;
  const workspaceAnswerText = buildWorkspaceAnswerText(i18n, recommendationSources);
  const agentAnswerText = buildAgentAnswerText({
    agentQueryRunDatasetId: agentQueryRun?.datasetId,
    agentQuerySources,
    i18n,
    recommendationSources
  });
  const copyAgentAnswer = () => {
    setAgentAnswerCopied(true);
    void navigator.clipboard?.writeText(agentAnswerText).catch(() => undefined);
  };
  const agentLaunchItems = useMemo(() => buildAgentLaunchItems({
    datasets: index?.datasets,
    generatedAt: index?.generatedAt,
    i18n,
    jobs
  }), [i18n, index?.datasets, index?.generatedAt, jobs]);
  const configuredAgent = configuredAgentId ? agentLaunchItems.find((agent) => agent.id === configuredAgentId) : undefined;
  const configuredDatasetId = configuredMemoryDatasetId || configuredAgent?.datasetId || selectedDatasetId || datasetId || TUTORIAL_SAMPLE_DATASET_ID;
  const configuredSourceDatasetOptions = buildConfiguredSourceDatasetOptions(configuredDatasetId, datasetOptions);
  const knowledgeSourceSelectOptions = buildKnowledgeSourceSelectOptions({
    agentKnowledgeSources,
    configuredSourceDatasetOptions,
    notepadKnowledgeSources
  });
  const agentKnowledgePickerOptions = buildAgentKnowledgePickerOptions({
    configuredDatasetId,
    configuredSourceDatasetOptions,
    i18n,
    notepadKnowledgeSources
  });
  const visibleAgentKnowledgePickerOptions = filterAgentKnowledgePickerOptions(agentKnowledgePickerOptions, agentKnowledgePickerQuery);
  const enabledKnowledgeSources = agentKnowledgeSources.filter((source) => source.enabled && source.datasetId.trim());
  const requiredAgentVariables = agentInputVariables.filter((variable) => variable.required);
  const {
    applyAgentConfiguration,
    createAipAgent,
    launchAgent,
    openAgentConfiguration,
    openAgentMemoryObjectFromSearch,
    openAipAgentStudioFromSearch,
    openObjectExplorerFromSearch,
    publishAgentConfiguration,
    publishAgentStudioVersion,
    saveAgentStudioDraft,
    selectMemoryContext,
    startNewConversation
  } = useLongTurnMemoryAgentStudioWorkflow({
    agentInstructionText,
    agentLaunchItems,
    agentTestPrompt,
    composerText,
    configuredAgent,
    configuredDatasetId,
    datasetId,
    defaultAgentInstructionText,
    draftAgentName,
    enabledKnowledgeSourceCount: enabledKnowledgeSources.length,
    i18n,
    onOpenAgentStudio,
    publishedAgentDatasetId: publishedAgentSummary?.datasetId,
    requiredAgentVariableCount: requiredAgentVariables.length,
    searchQuery,
    selectedDatasetId,
    setAgentDraftSavedAt,
    setAgentInstructionText,
    setAgentPublishedAt,
    setAgentStudioLaunchToastOpen,
    setAgentStudioMode,
    setAgentTestRun,
    setAgentVersion,
    setConfiguredAgentId,
    setConfiguredMemoryDatasetId,
    setComposerText,
    setDatasetId,
    setDocumentText,
    setDocumentTitle,
    setEnterpriseSearchFilter,
    setEnterpriseSearchOpen,
    setEnterpriseSearchQuery,
    setPublishedAgentSummary,
    setSearchQuery,
    setSearchResponse,
    setSelectedDatasetId,
    setSourcesExpanded
  });
  const {
    addAgentInputVariable,
    addAgentKnowledgeSource,
    addAgentRetrievalContext,
    applyAgentInputVariables,
    applyAgentKnowledgeSources,
    confirmAgentActionToolSelection,
    confirmAgentOntologyContext,
    insertAgentInstructionTool,
    openAgentKnowledgePicker,
    saveAgentKnowledgeSource,
    selectAgentBuilderTool,
    updateAgentInputVariable,
    updateAgentInstructionDraft,
    updateAgentKnowledgeSource
  } = useLongTurnMemoryAgentWorkflow({
    agentInputVariables,
    agentInstructionText,
    agentKnowledgePickerDatasetId,
    agentKnowledgePickerOptions,
    agentKnowledgeSources,
    composerText,
    configuredDatasetId,
    defaultAgentInstructionText,
    i18n,
    selectedAgentOntologyContextOption,
    setAgentActionPickerOpen,
    setAgentActionPickerQuery,
    setAgentBuilderSection,
    setAgentInputVariables,
    setAgentInstructionText,
    setAgentInstructionToolMenuOpen,
    setAgentKnowledgePickerDatasetId,
    setAgentKnowledgePickerOpen,
    setAgentKnowledgeSources,
    setAgentOntologyContexts,
    setAgentOntologyPickerOpen,
    setAgentOntologyPickerQuery,
    setAgentRetrievalContextMenuOpen,
    setAgentRetrievalContexts,
    setAgentSelectedOntologyContextId,
    setAgentSelectedTools,
    setAgentToolMenuOpen,
    setComposerText,
    setConfiguredMemoryDatasetId,
    setDatasetId,
    setSearchQuery,
    setSelectedDatasetId,
    setSourcesExpanded
  });
  const sessionItems = useMemo(() => buildSessionItems({
    datasets: index?.datasets,
    i18n,
    jobs
  }), [i18n, index?.datasets, jobs]);
  const workspaceSectionProps = {
    activeDataset,
    attachContext,
    composerText,
    documentTitle,
    index,
    memoryConfirmation,
    metrics,
    recommendationSources,
    runComposerSearch,
    scopeReady,
    selectedDatasetId,
    selectMemoryContext,
    sessionItems,
    setComposerText,
    setSourcesExpanded,
    sourcesExpanded,
    startNewConversation,
    toolStatus,
    useTutorialSample,
    working,
    workspaceAnswerText,
    workspaceCitations,
    workspaceMemoryText,
    workspacePrompt,
    workspaceResultTitle: workspaceResult?.title
  };
  const agentSetupSectionProps = {
    addAgentInputVariable,
    addAgentKnowledgeSource,
    agentInputVariables,
    agentInstructionText,
    agentKnowledgeSources,
    agentLaunchItems,
    applyAgentConfiguration,
    applyAgentInputVariables,
    applyAgentKnowledgeSources,
    configuredAgent,
    configuredDatasetId,
    datasetOptions,
    defaultAgentInstructionText,
    enabledKnowledgeSources,
    knowledgeSourceSelectOptions,
    launchAgent,
    notepadKnowledgeSources,
    openAgentConfiguration,
    publishAgentConfiguration,
    requiredAgentVariables,
    runAgent,
    scopeReady,
    selectedDatasetId,
    setAgentInstructionText,
    setConfiguredAgentId,
    setConfiguredMemoryDatasetId,
    updateAgentInputVariable,
    updateAgentKnowledgeSource,
    working
  };
  const agentPublishedSectionProps = {
    actionPreviewMode,
    agentTestPrompt,
    agentTestRun,
    functionCodeTab,
    logicActionTypeApiName,
    logicActionTypeDescription,
    logicActionTypeTitle,
    ontologySavedAt,
    publishedAgentSummary,
    runPublishedAgentTest,
    setActionPreviewMode,
    setAgentTestPrompt,
    setFunctionCodeTab,
    setLogicWorkspaceOpen,
    setOntologyReviewOpen
  };
  const runtimeDataSectionProps = {
    createJob,
    datasetId,
    datasetOptions,
    documentText,
    documentTitle,
    drainJobs,
    embed,
    index,
    jobs,
    latestJob,
    loading,
    maxChunksPerRun,
    metrics,
    replayJob,
    runSearch,
    scopeReady,
    searchQuery,
    searchResponse,
    selectedDatasetId,
    setDatasetId,
    setDocumentText,
    setDocumentTitle,
    setEmbed,
    setMaxChunksPerRun,
    setSearchQuery,
    setSelectedDatasetId,
    useTutorialSample,
    working
  };
  const logicPublishDialogProps = {
    fileName: logicFileName,
    functionDisplayName: logicFunctionDisplayName,
    onClose: () => setLogicPublishDialogOpen(false),
    onCreateAction: openLogicActionWizard,
    onCreateAutomation: () => setEnterpriseSearchOpen(true),
    onGenerateEvals: () => setLogicSideTool("evals"),
    open: logicPublishDialogOpen,
    publishedTimeLabel: logicPublishedTimeLabel
  };
  const logicActionWizardDialogProps = {
    actionTypeDescription: logicActionTypeDescription,
    actionTypeName: logicActionTypeName,
    actionTypeTitle: logicActionTypeTitle,
    onActionTypeDescriptionChange: setLogicActionTypeDescription,
    onActionTypeNameChange: setLogicActionTypeName,
    onClose: () => setLogicActionWizardOpen(false),
    onComplete: completeLogicActionWizard,
    onStepChange: setLogicActionWizardStep,
    open: logicActionWizardOpen,
    step: logicActionWizardStep
  };
  const logicActionSaveConfirmDialogProps = {
    onClose: () => setLogicActionSaveConfirmOpen(false),
    onConfirm: confirmLogicActionSave,
    open: logicActionSaveConfirmOpen,
    saving: logicActionSaving
  };
  const agentPickerDialogsProps = {
    actionPickerOpen: agentActionPickerOpen,
    actionPickerQuery: agentActionPickerQuery,
    knowledgePickerDatasetId: agentKnowledgePickerDatasetId,
    knowledgePickerOpen: agentKnowledgePickerOpen,
    knowledgePickerOptions: agentKnowledgePickerOptions,
    knowledgePickerQuery: agentKnowledgePickerQuery,
    onActionPickerClose: () => setAgentActionPickerOpen(false),
    onActionPickerQueryChange: setAgentActionPickerQuery,
    onConfirmActionToolSelection: confirmAgentActionToolSelection,
    onConfirmOntologyContext: confirmAgentOntologyContext,
    onKnowledgePickerClose: () => setAgentKnowledgePickerOpen(false),
    onKnowledgePickerDatasetChange: setAgentKnowledgePickerDatasetId,
    onKnowledgePickerQueryChange: setAgentKnowledgePickerQuery,
    onOntologyPickerClose: () => setAgentOntologyPickerOpen(false),
    onOntologyPickerQueryChange: setAgentOntologyPickerQuery,
    onOntologySelectionChange: setAgentSelectedOntologyContextId,
    onSaveKnowledgeSource: saveAgentKnowledgeSource,
    ontologyPickerOpen: agentOntologyPickerOpen,
    ontologyPickerQuery: agentOntologyPickerQuery,
    ontologySelectedContextId: agentSelectedOntologyContextId,
    selectedOntologyContext: selectedAgentOntologyContextOption,
    visibleActionTypeOptions: visibleAgentActionTypeOptions,
    visibleKnowledgePickerOptions: visibleAgentKnowledgePickerOptions,
    visibleOntologyContextOptions: visibleAgentOntologyContextOptions
  };
  const logicFileDialogProps = {
    fileName: logicFileName,
    onClose: () => setLogicFileDialogOpen(false),
    onFileNameChange: setLogicFileName,
    onSave: saveLogicFileDialog,
    open: logicFileDialogOpen
  };
  const enterpriseSearchDialogProps = {
    filter: enterpriseSearchFilter,
    onClose: () => setEnterpriseSearchOpen(false),
    onFilterChange: setEnterpriseSearchFilter,
    onOpenAgentMemoryObject: openAgentMemoryObjectFromSearch,
    onOpenAgentStudio: openAipAgentStudioFromSearch,
    onOpenObjectExplorer: openObjectExplorerFromSearch,
    onQueryChange: setEnterpriseSearchQuery,
    onSearchSelect: (item: string) => {
      setSearchQuery(item);
      setEnterpriseSearchQuery(item);
      setEnterpriseSearchOpen(false);
    },
    open: enterpriseSearchOpen,
    query: enterpriseSearchQuery
  };
  const ontologyReviewDialogProps = {
    onClose: () => setOntologyReviewOpen(false),
    onSave: saveLogicOntologyEdits,
    open: ontologyReviewOpen,
    reviewTab: ontologyReviewTab,
    setReviewTab: setOntologyReviewTab
  };
  const dialogLayerOpen = Boolean(
    logicPublishDialogOpen
    || logicActionWizardOpen
    || logicActionSaveConfirmOpen
    || agentActionPickerOpen
    || agentKnowledgePickerOpen
    || agentOntologyPickerOpen
    || logicFileDialogOpen
    || enterpriseSearchOpen
    || ontologyReviewOpen
  );

  useEffect(() => {
    if (!scope.projectId) {
      setNotepadKnowledgeSources([]);
      return;
    }
    const controller = new AbortController();
    loadNotepadKnowledgeSources(scope.projectId, controller.signal)
      .then((sources) => {
        if (controller.signal.aborted) return;
        setNotepadKnowledgeSources(sources);
      })
      .catch(() => {
        if (!controller.signal.aborted) setNotepadKnowledgeSources([]);
      });
    return () => {
      controller.abort();
    };
  }, [scope.projectId]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setEnterpriseSearchOpen(true);
      }
      if (event.key === "Escape") {
        setEnterpriseSearchOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function runPublishedAgentTest() {
    await runPublishedAgentTestWorkflow({
      agentTestPrompt,
      configuredDatasetId,
      datasetId,
      i18n,
      maxChunksPerRun,
      publishedAgentDatasetId: publishedAgentSummary?.datasetId,
      scope,
      scopeReady,
      selectedDatasetId,
      services: { refresh },
      setAgentAnswerCopied,
      setAgentAnswerUseful,
      setAgentQueryRun,
      setAgentTestRun,
      setAgentTestRunning,
      setAgentTestRuns,
      setComposerText,
      setError,
      setSearchQuery,
      setSearchResponse,
      setSelectedDatasetId,
      setSourcesExpanded,
      setWorking
    });
  }

  async function runAgent(datasetId: string) {
    await runAgentWorkflow({
      datasetId,
      i18n,
      scope,
      scopeReady,
      setAgentQueryRun,
      setComposerText,
      setError,
      setSearchQuery,
      setSearchResponse,
      setSelectedDatasetId,
      setSourcesExpanded,
      setWorking
    });
  }

  function attachContext(result = workspaceResult) {
    if (!result) {
      useTutorialSample();
      return;
    }
    const snippet = [
      `Retrieved memory: ${result.title}`,
      result.text
    ].join("\n");
    setDocumentTitle(result.documentTitle || result.title);
    setDatasetId(result.datasetId);
    setDocumentText((current) => current.trim() ? `${current.trim()}\n\n${snippet}` : snippet);
    setSelectedDatasetId(result.datasetId);
  }

  function useTutorialSample() {
    setDatasetId(TUTORIAL_SAMPLE_DATASET_ID);
    setDocumentTitle(TUTORIAL_SAMPLE_TITLE);
    setDocumentText(TUTORIAL_SAMPLE_TEXT);
    setSearchQuery(TUTORIAL_SAMPLE_SEARCH);
    setComposerText(TUTORIAL_FOLLOWUP_SEARCH);
    setSelectedDatasetId(TUTORIAL_SAMPLE_DATASET_ID);
    setSourcesExpanded(false);
    setEmbed(true);
    setMaxChunksPerRun(10);
  }

  return (
    <>
      <LongTurnMemoryPageChrome
        agentStudioLaunchToastOpen={agentStudioLaunchToastOpen}
        loading={loading}
        logicActionReloadToastOpen={logicActionReloadToastOpen}
        logicActionSaving={logicActionSaving}
        logicPublishedAt={logicPublishedAt}
        onCloseAgentStudioToast={() => setAgentStudioLaunchToastOpen(false)}
        onCloseLogicActionReloadToast={() => setLogicActionReloadToastOpen(false)}
        onCloseLogicPublishedToast={() => setLogicPublishedAt(null)}
        onDrainOne={() => void drainJobs(1)}
        onGenerateEvals={() => setLogicSideTool("evals")}
        onOpenEnterpriseSearch={() => setEnterpriseSearchOpen(true)}
        onRefresh={refresh}
        onShowLogicUsage={() => setLogicSideTool("usage")}
        showHeader={agentStudioMode === "memory"}
        scopeReady={scopeReady}
        working={working}
      />

      {agentStudioMode !== "memory" ? <Suspense fallback={<div aria-busy="true" className="aip-control-long-turn-loading" role="status" />}><LazyLongTurnMemoryAgentStudioSurface
        addAgentInputVariable={addAgentInputVariable}
        addAgentRetrievalContext={addAgentRetrievalContext}
        agentAnswerCopied={agentAnswerCopied}
        agentAnswerUseful={agentAnswerUseful}
        agentBuilderSection={agentBuilderSection}
        agentDraftSavedAt={agentDraftSavedAt}
        agentInputVariables={agentInputVariables}
        agentInstructionText={agentInstructionText}
        agentInstructionToolMenuOpen={agentInstructionToolMenuOpen}
        agentOntologyContexts={agentOntologyContexts}
        agentPublishedAt={agentPublishedAt}
        agentQueryRun={agentQueryRun}
        agentQuerySourceCount={agentQuerySourceCount}
        agentQuerySources={agentQuerySources}
        agentRetrievalContextMenuOpen={agentRetrievalContextMenuOpen}
        agentRetrievalContexts={agentRetrievalContexts}
        agentStudioMode={agentStudioMode}
        agentTemperature={agentTemperature}
        agentTestPrompt={agentTestPrompt}
        agentTestRun={agentTestRun}
        agentTestRunning={agentTestRunning}
        agentTestRuns={agentTestRuns}
        agentToolMenuOpen={agentToolMenuOpen}
        agentVersion={agentVersion}
        configuredDatasetId={configuredDatasetId}
        copyAgentAnswer={copyAgentAnswer}
        createAipAgent={createAipAgent}
        defaultAgentInstructionText={defaultAgentInstructionText}
        draftAgentDescription={draftAgentDescription}
        draftAgentName={draftAgentName}
        enabledKnowledgeSources={enabledKnowledgeSources}
        insertAgentInstructionTool={insertAgentInstructionTool}
        logicActionTypeApiName={logicActionTypeApiName}
        logicActionTypeTitle={logicActionTypeTitle}
        openAgentKnowledgePicker={openAgentKnowledgePicker}
        publishedAgentSummary={publishedAgentSummary}
        publishAgentStudioVersion={publishAgentStudioVersion}
        recommendationSources={recommendationSources}
        requiredAgentVariables={requiredAgentVariables}
        runPublishedAgentTest={runPublishedAgentTest}
        saveAgentStudioDraft={saveAgentStudioDraft}
        selectAgentBuilderTool={selectAgentBuilderTool}
        selectedAgentToolCards={selectedAgentToolCards}
        setAgentAnswerUseful={setAgentAnswerUseful}
        setAgentBuilderSection={setAgentBuilderSection}
        setAgentInstructionToolMenuOpen={setAgentInstructionToolMenuOpen}
        setAgentRetrievalContextMenuOpen={setAgentRetrievalContextMenuOpen}
        setAgentStudioMode={setAgentStudioMode}
        setAgentTemperature={setAgentTemperature}
        setAgentTestPrompt={setAgentTestPrompt}
        setAgentTestRun={setAgentTestRun}
        setAgentTestRunning={setAgentTestRunning}
        setAgentToolMenuOpen={setAgentToolMenuOpen}
        setDraftAgentDescription={setDraftAgentDescription}
        setDraftAgentName={setDraftAgentName}
        updateAgentInputVariable={updateAgentInputVariable}
        updateAgentInstructionDraft={updateAgentInstructionDraft}
      /></Suspense> : null}
      <LongTurnMemoryRuntimeHomeSurface
        agentPublishedSectionProps={agentPublishedSectionProps}
        agentSetupSectionProps={agentSetupSectionProps}
        agentStudioMode={agentStudioMode}
        error={error}
        index={index}
        logicWorkspaceSurfaceProps={logicWorkspaceSurfaceProps}
        metrics={metrics}
        runtimeDataSectionProps={runtimeDataSectionProps}
        scope={scope}
        setScope={setScope}
        workspaceSectionProps={workspaceSectionProps}
      />
      {dialogLayerOpen ? <Suspense fallback={null}><LazyLongTurnMemoryDialogLayer
        agentPickerDialogsProps={agentPickerDialogsProps}
        enterpriseSearchDialogProps={enterpriseSearchDialogProps}
        logicActionSaveConfirmDialogProps={logicActionSaveConfirmDialogProps}
        logicActionWizardDialogProps={logicActionWizardDialogProps}
        logicFileDialogProps={logicFileDialogProps}
        logicPublishDialogProps={logicPublishDialogProps}
        ontologyReviewDialogProps={ontologyReviewDialogProps}
      /></Suspense> : null}
    </>
  );
}
