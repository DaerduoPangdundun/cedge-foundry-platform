import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type {
  ModelStudioDirectDeploymentRecord,
  ModelStudioModelRecord,
  ModelStudioModelVersionRecord,
  ModelStudioPublishedFunctionReference,
  ModelStudioTrainingJobRecord
} from "#shared";
import { useI18n } from "../../i18n/context";
import type { FileExplorerRecord, SectionId, Selection } from "../../shared/types";
import { CreatePipelineDialog } from "./ModelStudioFilePicker";
import { CreatedFromPanel, PythonCodeViewer, SchemaPanel } from "./ModelStudioPanels";
import {
  modelApiSchemaCode,
  modelDisplayLabel,
  modelVersionDisplayLabel,
  modelVersionOptionDetail,
  modelVersionShortLabel,
  relativeTime
} from "./shared/modelStudioFormat";
import { useModelDetailController } from "./controllers/useModelDetailController";

export function ModelDetail({
  model,
  projectContext,
  version,
  trainingJob,
  trainingJobs,
  onNavigate,
  onOpenTrainingJob,
  onPublishDeploymentFunction,
  onPromoteVersion,
  onStartDirectDeployment,
  promotingVersionId,
  onSelect
}: {
  model: ModelStudioModelRecord;
  projectContext: FileExplorerRecord | null;
  version: ModelStudioModelVersionRecord;
  trainingJob: ModelStudioTrainingJobRecord | undefined;
  trainingJobs: ModelStudioTrainingJobRecord[];
  onNavigate: (section: SectionId) => void;
  onOpenTrainingJob: (job: ModelStudioTrainingJobRecord) => void;
  onPublishDeploymentFunction: (
    model: ModelStudioModelRecord,
    deploymentId: string,
    functionName: string,
    apiName: string
  ) => Promise<ModelStudioPublishedFunctionReference>;
  onPromoteVersion: (model: ModelStudioModelRecord, version: ModelStudioModelVersionRecord) => Promise<void>;
  onStartDirectDeployment: (
    model: ModelStudioModelRecord,
    version: ModelStudioModelVersionRecord
  ) => Promise<ModelStudioDirectDeploymentRecord>;
  promotingVersionId: string | null;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const {
    activeTrainingJob,
    activeVersion,
    copyPythonTransformCode,
    createPipelineFromModel,
    detailTab,
    hasMultipleVersions,
    latestVersionId,
    liveDeployment,
    liveError,
    liveSaving,
    pipelineCreateError,
    pipelineCreating,
    pipelineDatasetOptions,
    pipelineLocationLabel,
    pipelineModalOpen,
    pipelineName,
    publishLiveFunction,
    promoteVersion,
    promotingVersion,
    promotionResult,
    pythonCopyStatus,
    pythonTransformCode,
    runTab,
    setDetailTab,
    setFunctionApiName,
    setFunctionName,
    setPipelineModalOpen,
    setPipelineName,
    setRunTab,
    setSelectedVersionId,
    setUseMode,
    setVersionMenuOpen,
    setViewAsCode,
    showRunPanel,
    startLiveDeployment,
    functionApiName,
    functionName,
    useMode,
    versionMenuOpen,
    versionPromotable,
    viewAsCode
  } = useModelDetailController({
    i18n,
    model,
    onNavigate,
    onPublishDeploymentFunction,
    onPromoteVersion,
    onStartDirectDeployment,
    onSelect,
    projectContext,
    promotingVersionId,
    trainingJob,
    trainingJobs,
    version
  });

  return (
    <div className="model-studio-detail">
      <aside className="model-studio-detail__sidebar">
        <div className="model-studio-detail__model-title">
          <Icon icon="cube" />
          <strong>{model.name}</strong>
        </div>
        <div className="model-studio-detail__switcher" role="tablist">
          <button
            aria-selected={detailTab === "about"}
            className={detailTab === "about" ? "active" : ""}
            onClick={() => setDetailTab("about")}
            role="tab"
            type="button"
          >
            {i18n.t("modelStudio.detail.about")}
          </button>
          <button
            aria-selected={detailTab === "schedules"}
            className={detailTab === "schedules" ? "active" : ""}
            onClick={() => setDetailTab("schedules")}
            role="tab"
            type="button"
          >
            {i18n.t("modelStudio.detail.schedules")}
          </button>
        </div>
        {detailTab === "about" ? (
          <div className="model-studio-detail__tab-panel" role="tabpanel">
            <div className="model-studio-detail__description">{i18n.t("modelStudio.detail.addDescription")}</div>
            <dl className="model-studio-detail__facts">
              <div>
                <dt>{i18n.t("modelStudio.detail.created")}</dt>
                <dd>{relativeTime(model.createdAt, i18n)}</dd>
              </div>
              <div>
                <dt>{i18n.t("modelStudio.detail.updated")}</dt>
                <dd>{relativeTime(model.updatedAt, i18n)} <Icon icon="endorsed" /></dd>
              </div>
              <div>
                <dt>{i18n.t("modelStudio.detail.model")}</dt>
                <dd title={model.modelId}>{modelDisplayLabel(model)}</dd>
              </div>
              <div>
                <dt>{i18n.t("modelStudio.detail.version")}</dt>
                <dd title={activeVersion.versionId}>{modelVersionDisplayLabel(activeVersion, i18n)}</dd>
              </div>
              <div>
                <dt>{i18n.t("modelStudio.detail.experiment")}</dt>
                <dd>{i18n.t("modelStudio.detail.defaultExperiment")}</dd>
              </div>
            </dl>
            <div className="model-studio-detail__selectors">
              <div className="model-studio-detail__select model-studio-detail__select--branch model-studio-detail__select--static">
                <Icon icon="git-branch" />
                <span>{i18n.t("modelStudio.detail.defaultBranch")}</span>
              </div>
              <div className="model-studio-detail__version-picker">
                {hasMultipleVersions ? (
                  <>
                    <button
                      aria-expanded={versionMenuOpen}
                      aria-haspopup="listbox"
                      className="model-studio-detail__select model-studio-detail__select--version"
                      onClick={() => setVersionMenuOpen((open) => !open)}
                      type="button"
                    >
                      <span>
                        <strong>{modelVersionShortLabel(activeVersion)}</strong>
                        <small>{modelVersionOptionDetail(activeVersion, i18n)}</small>
                      </span>
                      {activeVersion.versionId === latestVersionId ? <Tag minimal intent="success">{i18n.t("modelStudio.detail.latest")}</Tag> : <span />}
                      <Icon icon="caret-down" />
                    </button>
                    {versionMenuOpen ? (
                      <div aria-label={i18n.t("modelStudio.detail.version")} className="model-studio-detail__version-menu" role="listbox">
                        {model.versions.map((candidateVersion) => {
                          const selected = candidateVersion.versionId === activeVersion.versionId;
                          return (
                            <button
                              aria-selected={selected}
                              className={selected ? "model-studio-detail__version-option active" : "model-studio-detail__version-option"}
                              key={candidateVersion.versionId}
                              onClick={() => {
                                setSelectedVersionId(candidateVersion.versionId);
                                setVersionMenuOpen(false);
                              }}
                              role="option"
                              type="button"
                            >
                              <span>
                                <strong>{modelVersionShortLabel(candidateVersion)}</strong>
                                <small>{modelVersionOptionDetail(candidateVersion, i18n)}</small>
                              </span>
                              {candidateVersion.versionId === latestVersionId ? <Tag minimal intent="success">{i18n.t("modelStudio.detail.latest")}</Tag> : null}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="model-studio-detail__select model-studio-detail__select--version model-studio-detail__select--static">
                    <span>
                      <strong>{modelVersionShortLabel(activeVersion)}</strong>
                      <small>{modelVersionOptionDetail(activeVersion, i18n)}</small>
                    </span>
                    <Tag minimal intent="success">{i18n.t("modelStudio.detail.latest")}</Tag>
                  </div>
                )}
              </div>
            </div>
            <div className="model-studio-detail__promote-row">
              <Button
                className="model-studio-detail__promote-button"
                disabled={!versionPromotable}
                fill
                loading={promotingVersion}
                onClick={promoteVersion}
                text={i18n.t(versionPromotable ? "modelStudio.action.promoteVersion" : "modelStudio.action.currentVersion")}
              />
            </div>
            {promotionResult ? (
              <div
                className={`model-studio-detail__promotion model-studio-detail__promotion--${promotionResult}`}
                role={promotionResult === "error" ? "alert" : "status"}
              >
                <Icon icon={promotionResult === "error" ? "warning-sign" : "tick-circle"} />
                <span>{i18n.t(promotionResult === "error" ? "modelStudio.error.promoteVersionFailed" : "modelStudio.detail.promoteSuccess")}</span>
              </div>
            ) : null}
            <ModelSidebarSection title={i18n.t("modelStudio.sidebar.modelingObjectives")} detail={i18n.t("modelStudio.sidebar.notSubmitted")} action />
            <ModelSidebarSection title={i18n.t("modelStudio.sidebar.function")} detail={i18n.t("modelStudio.sidebar.noFunctionVersion")} action />
            <ModelSidebarSection title={i18n.t("modelStudio.sidebar.codeWorkspaces")} detail={i18n.t("modelStudio.sidebar.noRecentUsage")} />
            <div className="model-studio-detail__section">
              <strong>{i18n.t("modelStudio.title")}</strong>
              <button
                className="model-studio-detail__source"
                disabled={!activeTrainingJob}
                onClick={() => activeTrainingJob ? onOpenTrainingJob(activeTrainingJob) : undefined}
                type="button"
              >
                <Icon icon="learning" />
                <span>{activeTrainingJob?.name ?? i18n.t("modelStudio.sample.trainingName")}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="model-studio-detail__tab-panel" role="tabpanel">
            <div className="model-studio-detail__schedule-empty">
              <Icon icon="calendar" />
              <strong>{i18n.t("modelStudio.detail.noSchedules")}</strong>
              <span>{i18n.t("modelStudio.detail.noSchedulesDescription")}</span>
            </div>
          </div>
        )}
      </aside>

      <div className="model-studio-detail__main">
        <section className="model-studio-panel">
          <h2>{i18n.t("modelStudio.use.title")}</h2>
          <div className="model-studio-use-cards">
            <button className={useMode === "batch" ? "model-studio-use-card active" : "model-studio-use-card"} onClick={() => setUseMode("batch")} type="button">
              <Icon icon="panel-table" />
              <span>
                <strong>{i18n.t("modelStudio.use.batchTitle")} <Icon icon="info-sign" /> {useMode ? null : <Tag minimal intent="success">{i18n.t("modelStudio.badge.new")}</Tag>}</strong>
                <small>{i18n.t("modelStudio.use.batchDescription")}</small>
              </span>
            </button>
            <button className={useMode === "live" ? "model-studio-use-card active" : "model-studio-use-card"} onClick={() => setUseMode("live")} type="button">
              <Icon icon="pulse" />
              <span>
                <strong>{i18n.t("modelStudio.use.liveTitle")} <Icon icon="info-sign" /></strong>
                <small>{i18n.t("modelStudio.use.liveDescription")}</small>
              </span>
            </button>
          </div>
          {showRunPanel ? (
            <div className="model-studio-run-panel">
              <div className="model-studio-run-panel__tabs">
                <button className={runTab === "pipeline" ? "active" : ""} onClick={() => setRunTab("pipeline")} type="button">{i18n.t("modelStudio.runTab.pipeline")}</button>
                <button className={runTab === "python" ? "active" : ""} onClick={() => setRunTab("python")} type="button">{i18n.t("modelStudio.runTab.python")}</button>
              </div>
              {runTab === "pipeline" ? (
                <div className="model-studio-run-panel__empty">
                  <Icon icon="diagram-tree" />
                  <strong>{i18n.t("modelStudio.pipeline.runTitle")}</strong>
                  <span>
                    {i18n.t("modelStudio.pipeline.runDescription")}
                    {" "}
                    <a>{i18n.t("modelStudio.action.learnMore")}</a>
                  </span>
                  <Button rightIcon="arrow-top-right" text={i18n.t("modelStudio.action.createPipeline")} onClick={() => setPipelineModalOpen(true)} />
                </div>
              ) : (
                <div className="model-studio-code-panel">
                  <header>
                    <strong>{i18n.t("modelStudio.python.configureTransform")} <Icon icon="info-sign" /></strong>
                    <span className="model-studio-code-panel__actions">
                      {pythonCopyStatus ? (
                        <span
                          className={`model-studio-copy-status model-studio-copy-status--${pythonCopyStatus}`}
                          role={pythonCopyStatus === "error" ? "alert" : "status"}
                        >
                          {i18n.t(pythonCopyStatus === "error" ? "modelStudio.copy.failed" : "modelStudio.copy.copied")}
                        </span>
                      ) : null}
                      <Button
                        aria-label={i18n.t("modelStudio.python.copyCode")}
                        icon={pythonCopyStatus === "success" ? "tick" : "clipboard"}
                        minimal
                        onClick={copyPythonTransformCode}
                        small
                      />
                    </span>
                  </header>
                  <PythonCodeViewer code={pythonTransformCode} />
                </div>
              )}
            </div>
          ) : null}
          {useMode === "live" ? (
            <div className="model-studio-run-panel model-studio-live-panel">
              <div className="model-studio-run-panel__empty">
                <Icon icon={liveDeployment ? "tick-circle" : "cloud-upload"} />
                <strong>{liveDeployment
                  ? i18n.t("modelStudio.live.runningTitle")
                  : i18n.t("modelStudio.live.startTitle")}</strong>
                <span>
                  {liveDeployment
                    ? i18n.t("modelStudio.live.versionBound", { version: liveDeployment.modelVersionId })
                    : i18n.t("modelStudio.live.description")}
                </span>
                {!liveDeployment ? (
                  <Button
                    intent="primary"
                    loading={liveSaving}
                    onClick={startLiveDeployment}
                    text={i18n.t("modelStudio.live.startDeployment")}
                  />
                ) : liveDeployment.function ? (
                  <div>
                    <Tag intent="success">{i18n.t("modelStudio.sidebar.function")} {liveDeployment.function.apiName} · v{liveDeployment.function.version}</Tag>
                  </div>
                ) : (
                  <div className="model-studio-live-panel__publish">
                    <InputGroup
                      aria-label={i18n.t("modelStudio.live.functionName")}
                      onChange={(event) => setFunctionName(event.currentTarget.value)}
                      placeholder={i18n.t("modelStudio.live.functionName")}
                      value={functionName}
                    />
                    <InputGroup
                      aria-label={i18n.t("modelStudio.live.functionApiName")}
                      onChange={(event) => setFunctionApiName(event.currentTarget.value)}
                      placeholder={i18n.t("modelStudio.live.apiName")}
                      value={functionApiName}
                    />
                    <Button
                      intent="primary"
                      loading={liveSaving}
                      onClick={publishLiveFunction}
                      text={i18n.t("modelStudio.live.publishFunction")}
                    />
                  </div>
                )}
                {liveError ? <span className="model-studio-live-panel__error" role="alert">{liveError}</span> : null}
              </div>
            </div>
          ) : null}
        </section>

        <section className="model-studio-panel">
          <div className="model-studio-panel__heading">
            <h2>{i18n.t("modelStudio.api.title")} <Icon icon="info-sign" /></h2>
            <label className="model-studio-code-toggle">
              <input checked={viewAsCode} onChange={(event) => setViewAsCode(event.currentTarget.checked)} type="checkbox" />
              <span className="model-studio-code-toggle__track" />
              <span className="model-studio-code-toggle__label">{i18n.t("modelStudio.api.viewAsCode")}</span>
              <Icon icon={viewAsCode ? "chevron-up" : "chevron-down"} />
            </label>
          </div>
          {viewAsCode ? (
            <div className="model-studio-api-code">
              <PythonCodeViewer
                ariaLabel={i18n.t("modelStudio.api.codeAria")}
                className="model-studio-code-panel__editor--api"
                code={modelApiSchemaCode(activeVersion)}
              />
            </div>
          ) : (
            <div className="model-studio-api-grid">
              <SchemaPanel title={i18n.t("modelStudio.api.inputs", { count: 1 })} datasetName="input_df" fields={activeVersion.inputSchema} />
              <SchemaPanel title={i18n.t("modelStudio.api.outputs", { count: 1 })} datasetName="output_df" fields={activeVersion.outputSchema} />
            </div>
          )}
        </section>
        <CreatedFromPanel projectId={projectContext?.id} trainingJob={activeTrainingJob} onViewBuild={onOpenTrainingJob} />
        <section className="model-studio-panel model-studio-panel--collapsed">
          <div className="model-studio-panel__heading">
            <h2>{i18n.t("modelStudio.versionNotes")}</h2>
            <Icon icon="chevron-up" />
          </div>
        </section>
      </div>
      {pipelineModalOpen ? (
        <CreatePipelineDialog
          datasetOptions={pipelineDatasetOptions}
          error={pipelineCreateError}
          locationLabel={pipelineLocationLabel}
          pipelineName={pipelineName}
          saving={pipelineCreating}
          onCancel={() => {
            if (!pipelineCreating) setPipelineModalOpen(false);
          }}
          onChange={setPipelineName}
          onSave={createPipelineFromModel}
        />
      ) : null}
    </div>
  );
}

function ModelSidebarSection({ title, detail, action = false }: { title: string; detail: string; action?: boolean }) {
  return (
    <div className="model-studio-detail__section">
      <div className="model-studio-detail__section-heading">
        <strong>{title}</strong>
        {action ? <Icon icon="plus" /> : null}
      </div>
      <span>{detail}</span>
    </div>
  );
}
