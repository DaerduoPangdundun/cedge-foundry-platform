import { Button, Icon, InputGroup, Spinner, Tag } from "@blueprintjs/core";
import type { AnalysisWorkspaceResponse } from "#shared/analysis";
import { useCallback, useMemo, useRef, useState, type ChangeEvent } from "react";
import { EmptyState } from "../../../components/common";
import { useProductContextActions } from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import { statusIntent } from "../../../shared/utils";
import type { FileExplorerRecord, SectionId, Selection } from "../../../shared/types";
import { contourDatasetName } from "../ContourAnalysisModel";
import { formatContourDate, metadataString } from "../AnalysisViewModel";
import {
  CONTOUR_SAMPLE_DATASET_FILE_NAME,
  CONTOUR_SAMPLE_DATASET_RESOURCE_ID,
  CONTOUR_SAMPLE_DATASET_TABLE,
  CONTOUR_TUTORIAL_UPLOAD_FILE_NAMES,
  contourSampleDatasetResource,
  downloadContourSampleDataset
} from "../ContourSampleData";
import { useContourAnalysisHomeController } from "../hooks/useContourAnalysisHomeController";

function contourProjectDisplayPath(projectContext: FileExplorerRecord | null, fallbackProjectName: string, productName: string): string {
  return [
    projectContext?.portfolio,
    projectContext?.name ?? fallbackProjectName,
    productName
  ].map((segment) => segment?.trim()).filter((segment): segment is string => Boolean(segment)).join(" / ");
}

export function ContourAnalysisHome({
  analysisWorkspace,
  linkCount,
  objectCount,
  projectContext,
  onNavigate,
  onOpenObjectExplorer,
  onSelect
}: {
  analysisWorkspace: AnalysisWorkspaceResponse | null;
  linkCount: number;
  objectCount: number;
  projectContext: FileExplorerRecord | null;
  onNavigate: (section: SectionId) => void;
  onOpenObjectExplorer: () => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const [homeMode, setHomeMode] = useState<"home" | "project-files" | "new-analysis">("home");
  const [projectCreateMenuOpen, setProjectCreateMenuOpen] = useState(false);
  const [draftProjectFolderName, setDraftProjectFolderName] = useState<string | null>(null);
  const [createdProjectFolderName, setCreatedProjectFolderName] = useState<string | null>(null);
  const [sampleDatasetReady, setSampleDatasetReady] = useState(false);
  const [sampleDatasetFileNames, setSampleDatasetFileNames] = useState<string[]>([CONTOUR_SAMPLE_DATASET_FILE_NAME]);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [uploadFileNames, setUploadFileNames] = useState<string[]>([]);
  const [selectedProjectFileId, setSelectedProjectFileId] = useState<string | null>(null);
  const [projectActionsOpen, setProjectActionsOpen] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const {
    closeDatasetPicker,
    confirmDatasetSelection,
    datasetPickerOpen,
    datasets,
    loading,
    notice,
    refreshResources,
    savedAnalyses,
    selectedDataset,
    setSelectedDatasetId,
    startAnalysis,
    startSavedAnalysis
  } = useContourAnalysisHomeController({
    i18n,
    projectContext,
    onNavigate,
    onSelect
  });
  const openNewAnalysisList = useCallback(() => setHomeMode("new-analysis"), []);
  const openHome = useCallback(() => setHomeMode("home"), []);
  const toggleProjectActions = () => {
    if (!sampleDataset || selectedProjectFileId !== sampleDataset.resourceId) return;
    setProjectActionsOpen((open) => !open);
  };
  const openProjectUploadDialog = () => {
    setProjectCreateMenuOpen(false);
    setProjectActionsOpen(false);
    setHomeMode("project-files");
    setUploadDialogOpen(true);
  };
  const closeProjectUploadDialog = () => {
    setUploadDialogOpen(false);
    setUploadFileNames([]);
  };
  const handleUploadFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const names = Array.from(event.currentTarget.files ?? [])
      .map((file) => file.name)
      .filter(Boolean);
    if (names.length) setUploadFileNames(names);
  };
  const stageTutorialUploadFiles = () => {
    setUploadFileNames([...CONTOUR_TUTORIAL_UPLOAD_FILE_NAMES]);
  };
  const commitProjectUpload = () => {
    setSampleDatasetFileNames(uploadFileNames.length ? uploadFileNames : [CONTOUR_SAMPLE_DATASET_FILE_NAME]);
    setSampleDatasetReady(true);
    setSelectedProjectFileId(CONTOUR_SAMPLE_DATASET_RESOURCE_ID);
    setUploadDialogOpen(false);
    setUploadFileNames([]);
  };
  const downloadSampleData = () => {
    downloadContourSampleDataset();
    setSampleDatasetFileNames([CONTOUR_SAMPLE_DATASET_FILE_NAME]);
    setSampleDatasetReady(true);
  };
  const sampleDataset = sampleDatasetReady
    ? contourSampleDatasetResource(projectContext?.id, projectContext?.name ?? undefined, sampleDatasetFileNames)
    : null;
  const startSampleAnalysis = () => {
    const resource = contourSampleDatasetResource(projectContext?.id, projectContext?.name ?? undefined, sampleDatasetFileNames);
    setProjectActionsOpen(false);
    onSelect({
      type: "contourAnalysisDataset",
      id: resource.resourceId,
      payload: {
        resource,
        previewTable: CONTOUR_SAMPLE_DATASET_TABLE,
        requestedAt: new Date().toISOString(),
        source: "contour-sample-data"
      }
    });
    onNavigate("analysis");
  };
  const selectSampleProjectFile = () => {
    setSelectedProjectFileId(CONTOUR_SAMPLE_DATASET_RESOURCE_ID);
    setProjectActionsOpen(false);
  };
  const createDraftProjectFolder = () => {
    setDraftProjectFolderName(i18n.t("contourHome.projectCreate.defaultFolderName"));
    setProjectCreateMenuOpen(false);
  };
  const commitDraftProjectFolder = () => {
    const name = draftProjectFolderName?.trim();
    if (!name) {
      setDraftProjectFolderName(null);
      return;
    }
    setCreatedProjectFolderName(name);
    setDraftProjectFolderName(null);
  };
  const cancelDraftProjectFolder = () => {
    setDraftProjectFolderName(null);
  };
  const contourProjectName = projectContext?.name ?? "[Gena] Contour Analysis Project";
  const contourProjectPath = contourProjectDisplayPath(projectContext, contourProjectName, i18n.t("analysis.title"));
  const contourProjectFolders = [
    { key: "equipmentReliability", label: i18n.t("contourHome.projectFolder.equipmentReliability") },
    { key: "productionQuality", label: i18n.t("contourHome.projectFolder.productionQuality") },
    { key: "ontologyDrafts", label: i18n.t("contourHome.projectFolder.ontologyDrafts") },
    { key: "raw", label: i18n.t("contourHome.projectFolder.raw") },
    { key: "agentEvidence", label: i18n.t("contourHome.projectFolder.agentEvidence") },
    { key: "aipOutputs", label: i18n.t("contourHome.projectFolder.aipOutputs") },
    { key: "operationalReview", label: i18n.t("contourHome.projectFolder.operationalReview") }
  ] as const;
  const sideNavLabel = i18n.t("contourAnalysis.sideNav");
  const boardsLabel = i18n.t("contourAnalysis.boards");
  const homeLabel = i18n.t("contourHome.home");
  const newAnalysisLabel = i18n.t("contourHome.newAnalysis");
  const refreshLabel = i18n.t("common.refresh");
  const layoutLabel = i18n.t("contourAnalysis.layout");
  const downloadSampleDataLabel = i18n.t("contourHome.downloadSampleData");
  const importDataLabel = i18n.t("contourHome.importData");
  const objectExplorerLabel = i18n.t("analysis.tab.objects");
  const projectCreateCategories = [
    i18n.t("common.all"),
    i18n.t("contourHome.projectCreate.category.analyticsOperations"),
    i18n.t("contourHome.projectCreate.category.applicationDevelopment"),
    i18n.t("contourHome.projectCreate.category.dataIntegration"),
    i18n.t("contourHome.projectCreate.category.models"),
    i18n.t("contourHome.projectCreate.category.ontology"),
    i18n.t("contourHome.projectCreate.category.securityGovernance"),
    i18n.t("contourHome.projectCreate.category.support")
  ];
  const contextHandlersRef = useRef<Record<string, () => void>>({
    downloadSampleData: () => undefined,
    openFiles: () => undefined,
    openHome: () => undefined,
    openNewAnalysisList: () => undefined,
    openObjectExplorer: () => undefined,
    refreshResources: () => undefined
  });
  contextHandlersRef.current.downloadSampleData = downloadSampleData;
  contextHandlersRef.current.openFiles = () => onNavigate("files");
  contextHandlersRef.current.openHome = openHome;
  contextHandlersRef.current.openNewAnalysisList = openNewAnalysisList;
  contextHandlersRef.current.openObjectExplorer = onOpenObjectExplorer;
  contextHandlersRef.current.refreshResources = refreshResources;
  const contextActions = useMemo(() => (
    <div className="contour-home-context-actions" aria-label={layoutLabel}>
      <Button aria-label={sideNavLabel} icon="menu" minimal small />
      <Button aria-label={boardsLabel} icon="layout-grid" minimal small />
      <button className="contour-analysis-dataset-tab active contour-home-context-tab" onClick={() => contextHandlersRef.current.openHome()} type="button">
        <span>{homeLabel}</span>
        <Icon icon="caret-down" size={10} />
      </button>
      <button className="contour-analysis-new-path contour-home-context-new" onClick={() => contextHandlersRef.current.openNewAnalysisList()} type="button">
        <Icon icon="plus" size={13} />
        <span>{newAnalysisLabel}</span>
      </button>
      <Button className="contour-home-context-command" icon="import" minimal onClick={() => contextHandlersRef.current.openFiles()} small>
        {importDataLabel}
      </Button>
      <Button className="contour-home-context-command" icon="download" minimal onClick={() => contextHandlersRef.current.downloadSampleData()} small>
        {downloadSampleDataLabel}
      </Button>
      <Button className="contour-home-context-command" icon="cube" minimal onClick={() => contextHandlersRef.current.openObjectExplorer()} small>
        {objectExplorerLabel}
      </Button>
      <Button aria-label={refreshLabel} disabled={loading} icon="refresh" loading={loading} minimal onClick={() => contextHandlersRef.current.refreshResources()} small />
      <Button aria-label={layoutLabel} icon="panel-stats" minimal small />
    </div>
  ), [
    boardsLabel,
    downloadSampleDataLabel,
    homeLabel,
    importDataLabel,
    layoutLabel,
    loading,
    newAnalysisLabel,
    objectExplorerLabel,
    refreshLabel,
    sideNavLabel
  ]);
  useProductContextActions(contextActions);

  return (
    <section className="analysis-app contour-home-app">
      <main className="contour-home-main">
        {homeMode === "new-analysis" ? (
          <section className="contour-new-analysis-page">
            <header className="contour-new-analysis-header">
              <div>
                <button className="contour-new-analysis-back" onClick={openHome} type="button">
                  <Icon icon="chevron-left" size={12} />
                  <span>{i18n.t("section.analysis.label")}</span>
                </button>
                <h1>{newAnalysisLabel}</h1>
              </div>
              <Button icon="import" intent="success" onClick={() => onNavigate("files")} small>
                {importDataLabel}
              </Button>
            </header>
            <section className="contour-new-analysis-panel">
              <div className="contour-new-analysis-tabs" role="tablist" aria-label={i18n.t("contourHome.analysisSources")}>
                <button className="active" type="button">{i18n.t("contourHome.uploadedDatasets")}</button>
                <button type="button">{i18n.t("contourHome.recentAnalyses")}</button>
                <button type="button">{i18n.t("contourHome.templates")}</button>
              </div>
              {notice ? <Tag minimal intent="warning">{notice}</Tag> : null}
              {loading ? (
                <div className="contour-home-loading">
                  <Spinner size={28} />
                  <span>{i18n.t("contourHome.loadingDatasets")}</span>
                </div>
              ) : datasets.length ? (
                <div className="contour-new-analysis-table" role="table" aria-label={i18n.t("contourHome.newAnalysisDatasets")}>
                  <div className="contour-new-analysis-row contour-new-analysis-row--head" role="row">
                    <span>{i18n.t("contourHome.name")}</span>
                    <span>{i18n.t("contourHome.type")}</span>
                    <span>{i18n.t("contourHome.createdBy")}</span>
                    <span>{i18n.t("contourHome.modified")}</span>
                  </div>
                  {datasets.map((resource, index) => (
                    <button
                      className="contour-new-analysis-row"
                      key={resource.resourceId}
                      onClick={() => startAnalysis(resource)}
                      role="row"
                      type="button"
                    >
                      <span>
                        <Icon icon="panel-table" />
                        <strong>{contourDatasetName(resource)}</strong>
                      </span>
                      <span>{i18n.t("contourHome.table")}</span>
                      <span>{index === 0 ? "Gena" : i18n.t("contourHome.contourDemoOwner")}</span>
                      <span>{formatContourDate(resource.updatedAt, i18n.locale)}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <EmptyState title={i18n.t("contourHome.noDatasetsTitle")} description={i18n.t("contourHome.noDatasetsDescription")} />
              )}
            </section>
          </section>
        ) : (
          <>
            {homeMode === "project-files" ? (
              <section className="contour-project-files-page">
                <header className="contour-project-files-header">
                  <div>
                    <button className="contour-new-analysis-back" onClick={openHome} type="button">
                      <Icon icon="chevron-left" size={12} />
                      <span>{contourProjectName}</span>
                    </button>
                    <h1>{contourProjectName}</h1>
                  </div>
                  <div className="contour-project-files-actions">
                    <button
                      className="contour-project-files-action"
                      disabled={!sampleDataset || selectedProjectFileId !== sampleDataset.resourceId}
                      onClick={toggleProjectActions}
                      type="button"
                    >
                      {i18n.t("files.actions")} <Icon icon="caret-down" size={10} />
                    </button>
                    {projectActionsOpen && sampleDataset ? (
                      <div className="contour-project-actions-menu">
                        <button onClick={startSampleAnalysis} type="button">
                          <Icon icon="timeline-line-chart" />
                          <span>{i18n.t("contourHome.actionOpenInContour")}</span>
                        </button>
                        <button onClick={startSampleAnalysis} type="button">
                          <Icon icon="panel-table" />
                          <span>{i18n.t("contourHome.actionPreviewDataset")}</span>
                        </button>
                        <button onClick={() => setProjectActionsOpen(false)} type="button">
                          <Icon icon="edit" />
                          <span>{i18n.t("contourHome.actionRename")}</span>
                        </button>
                      </div>
                    ) : null}
                    <div className="contour-project-files-create-wrap">
                      <Button
                        icon="plus"
                        intent="success"
                        onClick={() => setProjectCreateMenuOpen((open) => !open)}
                        small
                      >
                        {i18n.t("common.new")}
                      </Button>
                      {projectCreateMenuOpen ? (
                        <div className="contour-project-create-menu">
                          <InputGroup leftIcon="search" placeholder={i18n.t("datasetPreview.searchActions")} readOnly value="" />
                          <div className="contour-project-create-menu__body">
                            <nav aria-label={i18n.t("contourHome.projectCreate.categoriesAria")}>
                              {projectCreateCategories.map((category, index) => (
                                <button className={index === 0 ? "active" : undefined} key={category} type="button">{category}</button>
                              ))}
                            </nav>
                            <div className="contour-project-create-menu__items">
                              <button onClick={createDraftProjectFolder} type="button">
                                <Icon icon="folder-close" />
                                <span>
                                  <strong>{i18n.t("contourHome.projectCreate.folder")}</strong>
                                </span>
                              </button>
                              <button type="button">
                                <Icon icon="link" />
                                <span>
                                  <strong>{i18n.t("contourHome.projectCreate.webLink")}</strong>
                                  <small>{i18n.t("contourHome.projectCreate.webLinkDescription")}</small>
                                </span>
                              </button>
                              <button onClick={openProjectUploadDialog} type="button">
                                <Icon icon="upload" />
                                <span>
                                  <strong>{i18n.t("contourHome.projectCreate.uploadFiles")}</strong>
                                  <small>{i18n.t("contourHome.projectCreate.uploadFilesDescription")}</small>
                                </span>
                              </button>
                              <button onClick={() => onNavigate("agentStudio")} type="button">
                                <Icon icon="cube" />
                                <span>
                                  <strong>{i18n.t("section.agentStudio.label")}</strong>
                                  <small>{i18n.t("contourHome.projectCreate.agentDescription")}</small>
                                </span>
                              </button>
                              <button onClick={() => onNavigate("aipLogic")} type="button">
                                <Icon icon="timeline-line-chart" />
                                <span>
                                  <strong>{i18n.t("section.aipLogic.label")}</strong>
                                  <small>{i18n.t("contourHome.projectCreate.logicDescription")}</small>
                                </span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </header>
                <div className={`contour-project-files-layout${sampleDataset && selectedProjectFileId === sampleDataset.resourceId ? " has-details" : ""}`}>
                  <aside className="contour-project-files-sidebar">
                    <button type="button"><Icon icon="document" /> {i18n.t("files.coverPage")} <Tag minimal>1</Tag></button>
                    <button className="active" type="button"><Icon icon="folder-open" /> {i18n.t("primary.files")}</button>
                    <button type="button"><Icon icon="saved" /> {i18n.t("files.autosaved")}</button>
                    <button type="button"><Icon icon="endorsed" /> {i18n.t("files.projectCatalog")}</button>
                    <button type="button"><Icon icon="asterisk" /> {i18n.t("files.references")} <Icon icon="info-sign" /></button>
                    <button className="sub" type="button">{i18n.t("files.fileReferences")}</button>
                    <button className="sub" type="button">{i18n.t("files.externalReferences")}</button>
                    <button type="button"><Icon icon="trash" /> {i18n.t("files.trash")}</button>
                    <button className="access" type="button"><Icon icon="layout-hierarchy" /> {i18n.t("files.accessGraph")} <Tag intent="success" minimal>{i18n.t("common.new")}</Tag></button>
                  </aside>
                  <section className="contour-project-files-panel">
                    <h2>{i18n.t("primary.files")}</h2>
                    <div className="contour-project-files-table" role="table" aria-label={i18n.t("contourHome.projectFiles")}>
                      <div className="contour-project-files-row contour-project-files-row--head" role="row">
                        <span>{i18n.t("contourHome.name")}</span>
                        <span>{i18n.t("files.lastUpdated")}</span>
                        <span>{i18n.t("files.tags")}</span>
                      </div>
                      {draftProjectFolderName ? (
                        <label className="contour-project-files-row is-selected" role="row">
                          <span>
                            <Icon icon="folder-close" />
                            <input
                              aria-label={i18n.t("contourHome.projectCreate.newFolderName")}
                              value={draftProjectFolderName}
                              autoFocus
                              onBlur={commitDraftProjectFolder}
                              onChange={(event) => setDraftProjectFolderName(event.currentTarget.value)}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") commitDraftProjectFolder();
                                if (event.key === "Escape") cancelDraftProjectFolder();
                              }}
                            />
                          </span>
                          <span>{formatContourDate(new Date().toISOString(), i18n.locale)}</span>
                          <span />
                        </label>
                      ) : null}
                      {createdProjectFolderName ? (
                        <button className="contour-project-files-row is-created" onClick={openNewAnalysisList} role="row" type="button">
                          <span>
                            <Icon icon="folder-close" />
                            <strong>{createdProjectFolderName}</strong>
                            <Icon icon="star-empty" />
                          </span>
                          <span>{formatContourDate("2025-09-08T16:17:43.000Z", i18n.locale)}</span>
                          <span />
                        </button>
                      ) : null}
                      {sampleDataset ? (
                        <button
                          className={`contour-project-files-row is-created${selectedProjectFileId === sampleDataset.resourceId ? " is-selected-file" : ""}`}
                          onClick={selectSampleProjectFile}
                          onDoubleClick={startSampleAnalysis}
                          role="row"
                          type="button"
                        >
                          <span>
                            <Icon icon="panel-table" />
                            <strong>{CONTOUR_SAMPLE_DATASET_FILE_NAME}</strong>
                            <Icon icon="star-empty" />
                          </span>
                          <span>{formatContourDate(sampleDataset.updatedAt, i18n.locale)}</span>
                          <span>{i18n.t("contourHome.sampleReady")}</span>
                        </button>
                      ) : null}
                      {contourProjectFolders.map((folder, index) => (
                        <button className="contour-project-files-row is-muted" key={folder.key} onClick={openNewAnalysisList} role="row" type="button">
                          <span>
                            <Icon icon="folder-close" />
                            <strong>{folder.label}</strong>
                          </span>
                          <span>{formatContourDate(index < 3 ? "2025-08-27T15:10:53.000Z" : "2025-08-28T13:16:03.000Z", i18n.locale)}</span>
                          <span />
                        </button>
                      ))}
                      {datasets.map((resource, index) => (
                        <button
                          className="contour-project-files-row"
                          key={resource.resourceId}
                          onClick={() => startAnalysis(resource)}
                          role="row"
                          type="button"
                        >
                          <span>
                            <Icon icon="panel-table" />
                            <strong>{contourDatasetName(resource)}</strong>
                          </span>
                          <span>{formatContourDate(resource.updatedAt, i18n.locale)}</span>
                          <span>{index === 0 ? i18n.t("contourHome.uploadedData") : i18n.t("analysis.title")}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                  {sampleDataset && selectedProjectFileId === sampleDataset.resourceId ? (
                    <aside className="contour-project-file-details" aria-label={i18n.t("contourHome.fileDetailsTitle")}>
                      <header>
                        <Icon icon="panel-table" size={22} />
                        <div>
                          <h2>{CONTOUR_SAMPLE_DATASET_FILE_NAME}</h2>
                          <span>{i18n.t("contourHome.fileDetailsSubtitle")}</span>
                        </div>
                      </header>
                      <dl>
                        <dt>{i18n.t("contourHome.fileDetailsType")}</dt>
                        <dd>{i18n.t("contourHome.fileDetailsDatasetType")}</dd>
                        <dt>{i18n.t("contourHome.fileDetailsFiles")}</dt>
                        <dd>{i18n.number(sampleDataset.fileCount ?? sampleDataset.fileNames?.length ?? 1)}</dd>
                        <dt>{i18n.t("datasetPreview.updated")}</dt>
                        <dd>{formatContourDate(sampleDataset.updatedAt, i18n.locale)}</dd>
                        <dt>{i18n.t("contourHome.fileDetailsProject")}</dt>
                        <dd>{contourProjectName}</dd>
                      </dl>
                      <div className="contour-project-file-details__files">
                        <strong>{i18n.t("contourHome.uploadQueue")}</strong>
                        {sampleDatasetFileNames.map((fileName) => (
                          <span key={fileName}>
                            <Icon icon={fileName.toLowerCase().endsWith(".xlsx") ? "th" : "panel-table"} />
                            {fileName}
                          </span>
                        ))}
                      </div>
                      <footer>
                        <Button fill icon="timeline-line-chart" intent="primary" onClick={startSampleAnalysis} small>
                          {i18n.t("contourHome.actionOpenInContour")}
                        </Button>
                      </footer>
                    </aside>
                  ) : null}
                </div>
              </section>
            ) : (
              <>
                <section className="contour-home-hero" aria-labelledby="contour-home-title">
                  <div className="contour-home-hero__copy">
                    <span>{i18n.t("analysis.title")}</span>
                    <h1 id="contour-home-title">{i18n.t("contourHome.title")}</h1>
                    <p>{i18n.t("contourHome.subtitle")}</p>
                  </div>
                  <div className="contour-home-project-context">
                    <span>{i18n.t("contourHome.currentProject")}</span>
                    <strong>{projectContext ? contourProjectName : i18n.t("contourHome.noProject")}</strong>
                    <small>{contourProjectPath}</small>
                  </div>
                </section>
                <section className="contour-home-content">
                  <div className="contour-home-datasets">
                    <div className="contour-home-section-heading">
                      <div>
                        <h2>{i18n.t("contourHome.projectAnalysis")}</h2>
                        <span>{contourProjectPath}</span>
                      </div>
                      <Button icon="plus" minimal small onClick={openNewAnalysisList}>{i18n.t("contourHome.newAnalysis")}</Button>
                    </div>
                    {notice ? <Tag minimal intent="warning">{notice}</Tag> : null}
                    {loading ? (
                      <div className="contour-home-loading">
                        <Spinner size={28} />
                        <span>{i18n.t("contourHome.loadingDatasets")}</span>
                      </div>
                    ) : datasets.length ? (
                      <div className="contour-home-dataset-list">
                        {datasets.map((resource) => (
                          <button className="contour-home-dataset-card" key={resource.resourceId} onClick={() => startAnalysis(resource)} type="button">
                            <Icon icon="panel-table" />
                            <span>
                              <strong>{contourDatasetName(resource)}</strong>
                              <small>{contourProjectPath}</small>
                            </span>
                            <span className="contour-home-dataset-meta">
                              <Tag minimal intent={statusIntent(resource.status)}>{i18n.status(resource.status)}</Tag>
                              <small>{i18n.t("contourHome.datasetFiles", { count: i18n.number(resource.fileCount ?? resource.files?.length ?? 1) })}</small>
                              <small>{formatContourDate(resource.updatedAt, i18n.locale)}</small>
                            </span>
                            <Icon icon="arrow-right" />
                          </button>
                        ))}
                      </div>
                    ) : (
                      <EmptyState title={i18n.t("contourHome.noDatasetsTitle")} description={i18n.t("contourHome.noDatasetsDescription")} />
                    )}
                  </div>

                  <aside className="contour-home-side">
                <section className="contour-home-recent contour-home-guide">
                  <div className="contour-home-section-heading">
                    <div>
                      <h2>{i18n.t("contourHome.uploadGuideTitle")}</h2>
                      <span>{i18n.t("contourHome.uploadGuideSubtitle")}</span>
                    </div>
                  </div>
                  <ol className="contour-home-guide-steps">
                    <li>
                      <span>1</span>
                      <p>{i18n.t("contourHome.uploadGuideDownload")}</p>
                    </li>
                    <li>
                      <span>2</span>
                      <p>{i18n.t("contourHome.uploadGuideUpload")}</p>
                    </li>
                    <li>
                      <span>3</span>
                      <p>{i18n.t("contourHome.uploadGuideCreate")}</p>
                    </li>
                  </ol>
                  <div className="contour-home-guide-actions">
                    <Button icon="download" onClick={downloadSampleData} small>
                      {i18n.t("contourHome.downloadSampleData")}
                    </Button>
                    <Button icon="upload" intent="primary" onClick={openProjectUploadDialog} small>
                      {i18n.t("contourHome.uploadInFiles")}
                    </Button>
                  </div>
                  {sampleDataset ? (
                    <button className="contour-home-guide-sample" onClick={startSampleAnalysis} type="button">
                      <Icon icon="panel-table" />
                      <span>
                        <strong>{CONTOUR_SAMPLE_DATASET_FILE_NAME}</strong>
                        <small>{i18n.t("contourHome.sampleReadyDescription")}</small>
                      </span>
                      <Tag intent="success" minimal>{i18n.t("contourHome.sampleReady")}</Tag>
                    </button>
                  ) : null}
                </section>
                <section className="contour-home-recent">
                  <div className="contour-home-section-heading">
                    <div>
                      <h2>{i18n.t("contourHome.suggested")}</h2>
                      <span>{i18n.t("contourHome.analysisPaths")}</span>
                    </div>
                  </div>
                  <div className="contour-home-suggested-grid">
                    <ContourHomeMetric icon="panel-table" label={i18n.t("contourHome.datasets")} value={datasets.length} />
                    <ContourHomeMetric icon="cube" label={i18n.t("contourHome.objectTypes")} value={objectCount} />
                    <ContourHomeMetric icon="layout-hierarchy" label={i18n.t("contourHome.links")} value={linkCount} />
                    <ContourHomeMetric icon="database" label={i18n.t("contourHome.objectSets")} value={analysisWorkspace?.summary.savedObjectSets ?? 0} />
                  </div>
                </section>
                <section className="contour-home-recent">
                  <div className="contour-home-section-heading">
                    <div>
                      <h2>{i18n.t("contourHome.recentAnalyses")}</h2>
                      <span>{i18n.t("contourHome.analysisPaths")}</span>
                    </div>
                  </div>
                  {savedAnalyses.length ? (
                    <div className="contour-home-analysis-list">
                      {savedAnalyses.map((analysisResource) => (
                        <button
                          className="contour-home-analysis-card"
                          key={analysisResource.resourceId}
                          onClick={() => startSavedAnalysis(analysisResource)}
                          type="button"
                        >
                          <Icon icon="timeline-line-chart" />
                          <span>
                            <strong>{analysisResource.name}</strong>
                            <small>{i18n.t("contourHome.recentDataset", {
                              name: metadataString(analysisResource.metadata, "sourceDatasetName") ?? i18n.t("common.notAvailable")
                            })}</small>
                          </span>
                          <small>{formatContourDate(analysisResource.updatedAt, i18n.locale)}</small>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="contour-home-empty-card">
                      <Icon icon="timeline-line-chart" />
                      <strong>{i18n.t("contourHome.noRecentAnalyses")}</strong>
                      <Button icon="plus" small onClick={openNewAnalysisList}>{i18n.t("contourHome.newAnalysis")}</Button>
                    </div>
                  )}
                </section>
              </aside>
            </section>
              </>
            )}
          </>
        )}
      </main>

      {datasetPickerOpen ? (
        <div
          className="contour-dataset-picker-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDatasetPicker();
          }}
          role="presentation"
        >
          <section aria-modal="true" className="contour-dataset-picker" role="dialog">
            <header>
              <div>
                <h2>{i18n.t("contourAnalysis.selectDatasetTitle")}</h2>
                <span>{projectContext?.name ?? i18n.t("contourHome.noProject")}</span>
              </div>
              <Button aria-label={i18n.t("common.close")} icon="cross" minimal small onClick={closeDatasetPicker} />
            </header>
            <div className="contour-dataset-picker__body">
              <aside>
                <InputGroup
                  leftIcon="search"
                  placeholder={i18n.t("contourAnalysis.selectDataset")}
                  readOnly
                  value=""
                />
                <div className="contour-dataset-picker__list">
                  {datasets.map((resource) => (
                    <button
                      className={selectedDataset?.resourceId === resource.resourceId ? "active" : undefined}
                      key={resource.resourceId}
                      onClick={() => setSelectedDatasetId(resource.resourceId)}
                      type="button"
                    >
                      <Icon icon="panel-table" />
                      <span>
                        <strong>{contourDatasetName(resource)}</strong>
                        <small>{resource.name}</small>
                      </span>
                      <Tag minimal intent={statusIntent(resource.status)}>{i18n.status(resource.status)}</Tag>
                    </button>
                  ))}
                </div>
              </aside>
              <main>
                {selectedDataset ? (
                  <div className="contour-dataset-picker__preview">
                    <Icon icon="timeline-line-chart" size={24} />
                    <h3>{contourDatasetName(selectedDataset)}</h3>
                    <dl>
                      <dt>{i18n.t("contourAnalysis.tableSize")}</dt>
                      <dd>{i18n.t("contourHome.datasetFiles", { count: i18n.number(selectedDataset.fileCount ?? selectedDataset.files?.length ?? 1) })}</dd>
                      <dt>{i18n.t("contourAnalysis.filePath")}</dt>
                      <dd>{selectedDataset.metadata?.parentFolderPath as string ?? selectedDataset.projectId}</dd>
                      <dt>{i18n.t("datasetPreview.updated")}</dt>
                      <dd>{formatContourDate(selectedDataset.updatedAt, i18n.locale)}</dd>
                    </dl>
                  </div>
                ) : (
                  <EmptyState title={i18n.t("contourHome.noDatasetsTitle")} description={i18n.t("contourHome.noDatasetsDescription")} />
                )}
              </main>
            </div>
            <footer>
              <Button onClick={closeDatasetPicker}>{i18n.t("common.cancel")}</Button>
              <Button disabled={!selectedDataset} intent="primary" onClick={confirmDatasetSelection}>
                {i18n.t("contourAnalysis.selectDatasetAction")}
              </Button>
            </footer>
          </section>
        </div>
      ) : null}
      {uploadDialogOpen ? (
        <div
          className="contour-dataset-picker-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeProjectUploadDialog();
          }}
          role="presentation"
        >
          <section aria-modal="true" className="contour-upload-dialog" role="dialog" aria-label={i18n.t("contourHome.uploadDialogTitle")}>
            <header>
              <div>
                <h2>{i18n.t("contourHome.uploadDialogTitle")}</h2>
                <span>{contourProjectName}</span>
              </div>
              <Button aria-label={i18n.t("common.close")} icon="cross" minimal small onClick={closeProjectUploadDialog} />
            </header>
            <div className="contour-upload-dialog__body">
              <button className="contour-upload-dialog__dropzone" onClick={() => uploadInputRef.current?.click()} type="button">
                <Icon icon="upload" size={24} />
                <strong>{i18n.t("contourHome.chooseUploadFiles")}</strong>
                <small>{i18n.t("contourHome.chooseUploadFilesDescription")}</small>
              </button>
              <input
                ref={uploadInputRef}
                accept=".csv,.tsv,.xlsx,.xls"
                multiple
                onChange={handleUploadFileChange}
                type="file"
              />
              <div className="contour-upload-dialog__queue">
                <div className="contour-upload-dialog__queue-head">
                  <strong>{i18n.t("contourHome.uploadQueue")}</strong>
                  <Button icon="add" minimal onClick={stageTutorialUploadFiles} small>
                    {i18n.t("contourHome.useSampleSelection")}
                  </Button>
                </div>
                {uploadFileNames.length ? (
                  <ul>
                    {uploadFileNames.map((fileName) => (
                      <li key={fileName}>
                        <Icon icon={fileName.toLowerCase().endsWith(".xlsx") ? "th" : "panel-table"} />
                        <span>{fileName}</span>
                        <Tag intent="success" minimal>{i18n.t("contourHome.sampleReady")}</Tag>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>{i18n.t("contourHome.noUploadFilesSelected")}</p>
                )}
              </div>
            </div>
            <footer>
              <Button onClick={closeProjectUploadDialog}>{i18n.t("common.cancel")}</Button>
              <Button disabled={!uploadFileNames.length} intent="primary" onClick={commitProjectUpload}>
                {i18n.t("contourHome.uploadSelectedFiles")}
              </Button>
            </footer>
          </section>
        </div>
      ) : null}
    </section>
  );
}

export function ContourAnalysisCreating() {
  const i18n = useI18n();
  return (
    <section className="contour-analysis-creating-screen" aria-busy="true" aria-label={i18n.t("contourAnalysis.analysisCreating")}>
      <div className="contour-analysis-creating-strip">{i18n.t("pipeline.notionalStrip")}</div>
      <div className="contour-analysis-creating-status" role="status">
        <Spinner size={48} />
        <span>{i18n.t("contourAnalysis.analysisCreating")}</span>
      </div>
    </section>
  );
}

function ContourHomeMetric({ icon, label, value }: { icon: string; label: string; value: number }) {
  const i18n = useI18n();
  return (
    <div className="contour-home-metric">
      <Icon icon={icon as never} />
      <span>{label}</span>
      <strong>{i18n.number(value)}</strong>
    </div>
  );
}
