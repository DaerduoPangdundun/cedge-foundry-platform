import { Button, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useMemo, useRef, useState } from "react";
import { useProductContextActions, useProductContextCrumb } from "../../components/layout/ProductContextActions";
import { useI18n } from "../../i18n/context";
import type { FileExplorerRecord, PlatformRuntimeResponse, SectionId, Selection } from "../../shared/types";
import { RuntimePanel } from "./ModelStudioPanels";
import { ModelsTable } from "./ModelStudioTables";
import { useModelStudioController } from "./controllers/useModelStudioController";
import { tabLabel } from "./shared/modelStudioFormat";
import type { ModelStudioTab } from "./shared/modelStudioTypes";
import "./ModelStudio.css";
import { TrainingHome } from "./TrainingHome";
import { TrainingConfigurationDialog, type TrainingConfiguration } from "./TrainingConfigurationDialog";

interface ModelStudioProps {
  projectContext: FileExplorerRecord | null;
  projectContextInitialized: boolean;
  query: string;
  runtime: PlatformRuntimeResponse | null;
  selection: Selection;
  onNavigate: (section: SectionId) => void;
  onSelect: (selection: Selection) => void;
}

function ModelStudioContextSlots({
  runtimeConfigured,
  trainingRuntimeReady,
  saving,
  tab,
  workspaceTitle,
  onCreateTrainingJob,
  onOpenPipeline,
  onTabChange
}: {
  runtimeConfigured: boolean;
  trainingRuntimeReady: boolean;
  saving: boolean;
  tab: ModelStudioTab;
  workspaceTitle: string;
  onCreateTrainingJob: () => void;
  onOpenPipeline: () => void;
  onTabChange: (tab: ModelStudioTab) => void;
}) {
  const i18n = useI18n();
  const handlersRef = useRef({
    onCreateTrainingJob,
    onOpenPipeline
  });
  handlersRef.current = {
    onCreateTrainingJob,
    onOpenPipeline
  };
  const crumb = useMemo(() => (
    <div className="model-studio__title model-studio__context-title">
      <strong>{i18n.t("modelStudio.title")}</strong>
      <span>{workspaceTitle}</span>
    </div>
  ), [i18n, workspaceTitle]);
  const actions = useMemo(() => (
    <div className="model-studio__topbar-actions">
      <nav className="model-studio__topbar-tabs" aria-label={i18n.t("modelStudio.tabs.aria")}>
        {(["experiments", "models", "runtime"] as const).map((item) => (
          <button
            aria-current={tab === item ? "page" : undefined}
            className={tab === item ? "active" : ""}
            key={item}
            onClick={() => onTabChange(item)}
            type="button"
          >
            {item === "experiments" ? i18n.t("modelStudio.training.home") : tabLabel(item, i18n)}
          </button>
        ))}
      </nav>
      <div className="model-studio__actions">
        <Tag minimal intent={trainingRuntimeReady ? "success" : "warning"}>
          {trainingRuntimeReady
            ? i18n.t("modelStudio.runtime.trainingReady")
            : runtimeConfigured
              ? i18n.t("modelStudio.runtime.acceptanceScaffold")
              : i18n.t("modelStudio.runtime.notConfigured")}
        </Tag>
        <Button icon="flow-linear" text={i18n.t("modelStudio.action.pipelineBuilder")} onClick={() => handlersRef.current.onOpenPipeline()} />
        {tab !== "experiments" && <Button
          disabled={saving}
          icon="plus"
          intent="primary"
          loading={saving}
          text={i18n.t("modelStudio.action.newTraining")}
          onClick={() => handlersRef.current.onCreateTrainingJob()}
        />}
      </div>
    </div>
  ), [i18n, onTabChange, runtimeConfigured, saving, tab, trainingRuntimeReady]);

  useProductContextCrumb(crumb);
  useProductContextActions(actions);

  return null;
}

export function ModelStudio({
  projectContext,
  projectContextInitialized,
  query,
  runtime,
  selection,
  onNavigate,
  onSelect
}: ModelStudioProps) {
  const i18n = useI18n();
  const [configurationOpen, setConfigurationOpen] = useState(false);
  const [reviewConfiguration, setReviewConfiguration] = useState(false);
  const [draft, setDraft] = useState<{ projectId: string; configuration: TrainingConfiguration } | null>(null);
  const configuration = draft?.projectId === projectContext?.id ? draft?.configuration : undefined;
  const openConfiguration = () => { setReviewConfiguration(false); setConfigurationOpen(true); };
  const {
    refresh,
    createTrainingJob,
    error,
    filteredJobs,
    filteredModels,
    hasModelDetail,
    loading,
    openTrainingJob,
    publishDeploymentFunction,
    promoteModelVersion,
    promotingVersionId,
    saving,
    selectedTrainingJobId,
    startDirectDeployment,
    setTab,
    tab,
    workspace,
    workspaceTitle
  } = useModelStudioController({
    i18n,
    projectContext,
    projectContextInitialized,
    query,
    runtime,
    selection,
    onSelect
  });

  if (loading) {
    return (
      <div className="model-studio model-studio--loading">
        <Spinner />
      </div>
    );
  }

  return (
    <main className={hasModelDetail && !error ? "model-studio model-studio--resource" : "model-studio"}>
      <ModelStudioContextSlots
        runtimeConfigured={workspace?.runtime.status === "configured"}
        trainingRuntimeReady={workspace?.runtime.trainingExecutionSupported === true}
        saving={saving}
        tab={tab}
        workspaceTitle={workspaceTitle}
        onCreateTrainingJob={openConfiguration}
        onOpenPipeline={() => onNavigate("pipeline")}
        onTabChange={setTab}
      />

      {error ? (
        <div className="model-studio__notice">
          <Icon icon="warning-sign" />
          <span>{error}</span>
        </div>
      ) : null}

      <section className={tab === "experiments" ? "model-studio__body model-studio__body--training" : "model-studio__body"}>
        {tab === "experiments" ? (
          <TrainingHome workspace={workspace} jobs={filteredJobs} selectedId={selectedTrainingJobId} onSelect={onSelect} configuration={configuration} onStart={() => { setReviewConfiguration(true); setConfigurationOpen(true); }} onConfigure={openConfiguration} onRefresh={refresh} onModels={() => setTab("models")} onRuntime={() => setTab("runtime")} />
        ) : null}
        {tab === "models" && hasModelDetail && <Button minimal icon="arrow-left" onClick={() => onSelect(null)}>{i18n.t("modelStudio.tab.models")}</Button>}
        {tab === "models" ? (
          <ModelsTable
            models={filteredModels}
            projectContext={projectContext}
            selection={selection}
            trainingJobs={workspace?.trainingJobs ?? []}
            onNavigate={onNavigate}
            onOpenTrainingJob={openTrainingJob}
            onPromoteVersion={promoteModelVersion}
            onPublishDeploymentFunction={publishDeploymentFunction}
            onStartDirectDeployment={startDirectDeployment}
            promotingVersionId={promotingVersionId}
            onSelect={onSelect}
          />
        ) : null}
        {tab === "runtime" ? (
          <RuntimePanel workspace={workspace} />
        ) : null}
      </section>
      {configurationOpen && projectContext?.id && <TrainingConfigurationDialog key={projectContext.id} projectId={projectContext.id} initial={configuration} reviewOnly={reviewConfiguration} onSaveDraft={configuration => setDraft({ projectId: projectContext.id, configuration })} ready={workspace?.runtime.trainingExecutionSupported === true} saving={saving} onClose={() => setConfigurationOpen(false)} onSubmit={createTrainingJob} />}
    </main>
  );
}
