import { Button, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useMemo, useRef } from "react";
import { useProductContextActions, useProductContextCrumb } from "../../components/layout/ProductContextActions";
import { useI18n } from "../../i18n/context";
import type { FileExplorerRecord, PlatformRuntimeResponse, SectionId, Selection } from "../../shared/types";
import { RuntimePanel } from "./ModelStudioPanels";
import { ExperimentsTable, ModelsTable, SummaryMetric } from "./ModelStudioTables";
import { useModelStudioController } from "./controllers/useModelStudioController";
import { tabLabel } from "./shared/modelStudioFormat";
import type { ModelStudioTab } from "./shared/modelStudioTypes";
import "./ModelStudio.css";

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
  trainingDatasetAvailable,
  workspaceTitle,
  onCreateTrainingJob,
  onOpenPipeline,
  onTabChange
}: {
  runtimeConfigured: boolean;
  trainingRuntimeReady: boolean;
  saving: boolean;
  tab: ModelStudioTab;
  trainingDatasetAvailable: boolean;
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
            {tabLabel(item, i18n)}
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
        <Button
          disabled={!trainingDatasetAvailable || !trainingRuntimeReady}
          icon="plus"
          intent="primary"
          loading={saving}
          text={i18n.t("modelStudio.action.newTraining")}
          onClick={() => handlersRef.current.onCreateTrainingJob()}
        />
      </div>
    </div>
  ), [i18n, onTabChange, runtimeConfigured, saving, tab, trainingDatasetAvailable, trainingRuntimeReady]);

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
  const {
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
    trainingDataset,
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
        trainingDatasetAvailable={Boolean(trainingDataset)}
        workspaceTitle={workspaceTitle}
        onCreateTrainingJob={createTrainingJob}
        onOpenPipeline={() => onNavigate("pipeline")}
        onTabChange={setTab}
      />

      {error ? (
        <div className="model-studio__notice">
          <Icon icon="warning-sign" />
          <span>{error}</span>
        </div>
      ) : null}

      {!hasModelDetail ? (
        <section className="model-studio__summary" aria-label={i18n.t("modelStudio.summary.aria")}>
          <SummaryMetric label={i18n.t("modelStudio.summary.models")} value={workspace?.summary.models ?? 0} />
          <SummaryMetric label={i18n.t("modelStudio.summary.published")} value={workspace?.summary.publishedModels ?? 0} />
          <SummaryMetric label={i18n.t("modelStudio.summary.trainingJobs")} value={workspace?.summary.trainingJobs ?? 0} />
          <SummaryMetric label={i18n.t("modelStudio.summary.activeJobs")} value={workspace?.summary.runningJobs ?? 0} />
        </section>
      ) : null}

      <section className="model-studio__body">
        {tab === "experiments" ? (
          <ExperimentsTable jobs={filteredJobs} selectedJobId={selectedTrainingJobId} onSelect={onSelect} />
        ) : null}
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
    </main>
  );
}
