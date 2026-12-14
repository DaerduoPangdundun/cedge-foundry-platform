import { Button, Spinner } from "@blueprintjs/core";
import { WorkflowLineageLoading } from "../../features/workflow-lineage/loading/WorkflowLineageLoading";
import { lazy, Suspense, type ReactNode } from "react";
import type { I18nApi, MessageKey } from "../../i18n";
import type {
  AipControlSettingsResponse,
  ActionDetailTab,
  FileExplorerRecord,
  FoundryConfigDraftAction,
  FoundryConfigDraftRecord,
  FoundryData,
  FunctionDetailTab,
  LinkDetailTab,
  LogicFunctionDefinition,
  MarketplaceInstallation,
  ObjectDetailTab,
  ObjectType,
  OntologyActionTypeCreateRequest,
  SaveObjectTypeConfig,
  OntologyManagerView,
  PlatformAuthSessionResponse,
  SectionId,
  Selection,
  ThemeMode
} from "../../shared/types";
import type { OntologyAuxiliaryResourceDraft } from "../../shared/ontology-auxiliary-resource-model";
import type { OntologyHealthState } from "../../shared/use-ontology-health";
import type { OntologyWorkingCatalogState } from "../../shared/use-ontology-working-catalog";
import type { OntologyBlueprintDraft } from "../../shared/ontology-blueprint-model";
import type { OntologyWorkingState } from "#shared/ontology";
import { sectionDefinition, sectionRequiresProject } from "../../shared/section-registry";
import { EmptyState } from "../../components/common";
import type { OntologyResourceRouteProblem } from "../AppModel";
import { hasRuntimeService } from "../../shared/runtime-capabilities";
import {
  replaceWorkflowLineageResourceEntryRoute
} from "../../features/workflow-lineage/persistence/WorkflowLineageDraftSession";

const OverviewSection = lazy(() => import("../../features/overview/Overview").then((module) => ({ default: module.Overview })));
const FilesSection = lazy(() => import("../../features/files/FilesExplorer").then((module) => ({ default: module.FilesExplorer })));
const DatasetPreviewSection = lazy(() => import("../../features/dataset-preview/app/DatasetPreviewApp").then((module) => ({ default: module.DatasetPreview })));
const ResourceManagementSection = lazy(() =>
  import("../../features/resource-management/ResourceManagement").then((module) => ({ default: module.ResourceManagement }))
);
const ControlPanelSection = lazy(() => import("../../features/control-panel/ControlPanel").then((module) => ({ default: module.ControlPanel })));
const AipLogicSection = lazy(() => import("../../features/aip-logic/AipLogic").then((module) => ({ default: module.AipLogic })));
const AgentStudioSection = lazy(() => import("../../features/agent-studio/AgentStudio").then((module) => ({ default: module.AgentStudio })));
const NotepadSection = lazy(() => import("../../features/notepad/Notepad").then((module) => ({ default: module.Notepad })));
const MarketplaceSection = lazy(() => import("../../features/marketplace/Marketplace").then((module) => ({ default: module.Marketplace })));
const DataConnectionSection = lazy(() =>
  import("../../features/data-connection/app/DataConnectionApp").then((module) => ({ default: module.DataConnectionApp }))
);
const PipelineSection = lazy(() => import("../../features/pipeline/PipelineBuilder").then((module) => ({ default: module.PipelineBuilder })));
const ModelStudioSection = lazy(() => import("../../features/model-studio/ModelStudio").then((module) => ({ default: module.ModelStudio })));
let sqlStudioModulePromise: ReturnType<typeof importSqlStudioModule> | null = null;
function importSqlStudioModule() {
  return import("../../features/sql-studio/SqlStudio");
}
function loadSqlStudioModule() {
  sqlStudioModulePromise ??= importSqlStudioModule();
  return sqlStudioModulePromise;
}
const SqlStudioSection = lazy(() => loadSqlStudioModule().then((module) => ({ default: module.SqlStudio })));
const WorkflowLineageSection = lazy(() =>
  import("../../features/workflow-lineage/WorkflowLineage").then((module) => ({ default: module.WorkflowLineage }))
);
const VertexSection = lazy(() => import("../../features/vertex/VertexApp").then((module) => ({ default: module.VertexApp })));
const MachinerySection = lazy(() => import("../../features/machinery/MachineryApp").then((module) => ({ default: module.MachineryApp })));
const AnalysisSection = lazy(() => import("../../features/analysis/AnalysisView").then((module) => ({ default: module.AnalysisView })));
const WorkshopSection = lazy(() => import("../../features/workshop/Workshop").then((module) => ({ default: module.Workshop })));
const CadSection = lazy(() => import("../../features/cad-platform/CadWorkspace").then((module) => ({ default: module.CadWorkspace })));
const ElectricalDesignSection = lazy(() => import("../../features/electrical-design/ElectricalDesignWorkspace").then((module) => ({ default: module.ElectricalDesignWorkspace })));
const MapSection = lazy(() => import("../../features/map").then((module) => ({ default: module.MapWorkspace })));
const ObjectExplorerSection = lazy(() =>
  import("../../features/object-explorer/ObjectExplorerApp").then((module) => ({ default: module.ObjectExplorerApp }))
);
const OntologySection = lazy(() => import("../../features/ontology/app/Ontology").then((module) => ({ default: module.Ontology })));
const CodeSection = lazy(() => import("../../features/code-repositories/CodeRepositories").then((module) => ({ default: module.CodeRepositories })));
const DeveloperConsoleSection = lazy(() =>
  import("../../features/developer-console/DeveloperConsole").then((module) => ({ default: module.DeveloperConsole }))
);
const SourcesSection = lazy(() => import("../../features/sources/Sources").then((module) => ({ default: module.Sources })));
const GovernanceSection = lazy(() => import("../../features/governance/Governance").then((module) => ({ default: module.Governance })));

export interface SectionRendererContext {
  section: SectionId;
  i18n: I18nApi;
  authSession: PlatformAuthSessionResponse | null;
  data: FoundryData;
  publishedOntology: FoundryData["ontology"];
  query: string;
  projectContext: FileExplorerRecord | null;
  ontologyBranchId: string;
  projectOptions: FileExplorerRecord[];
  projectContextInitialized: boolean;
  selection: Selection;
  theme: ThemeMode;
  objectDetailTab: ObjectDetailTab;
  actionDetailTab: ActionDetailTab;
  functionDetailTab: FunctionDetailTab;
  linkDetailTab: LinkDetailTab;
  ontologyView: OntologyManagerView;
  ontologyResourceProblem: OntologyResourceRouteProblem | null;
  ontologyWorkingStates: OntologyWorkingState[];
  refreshing: boolean;
  runtimeDataError: string | null;
  saving: boolean;
  onAssistOpen: () => void;
  onAssistQuestion: (question: string) => void;
  onNavigate: (section: SectionId) => void;
  onManagerNavigate: (section: SectionId) => void;
  onProjectContextChange: (projectContext: FileExplorerRecord | null) => void;
  onQueryChange: (query: string) => void;
  onSelect: (selection: Selection) => void;
  onBackHome: () => void;
  onInstalled: () => Promise<void> | void;
  onOpenMarketplaceInstallation: (installation: MarketplaceInstallation) => Promise<void> | void;
  onObjectDetailTabChange: (tab: ObjectDetailTab) => void;
  onActionDetailTabChange: (tab: ActionDetailTab) => void;
  onFunctionDetailTabChange: (tab: FunctionDetailTab) => void;
  onLinkDetailTabChange: (tab: LinkDetailTab) => void;
  onOntologyRefresh: () => void;
  ontologyHealth: OntologyHealthState;
  workingOntologyCatalog?: OntologyWorkingCatalogState;
  onSaveObjectConfig: SaveObjectTypeConfig;
  onDeleteObjectType: (objectType: ObjectType) => void;
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
  onSaveAuxiliaryResourceDraft: (draft: OntologyAuxiliaryResourceDraft) => Promise<void>;
  onImportOntologyBlueprint: (draft: OntologyBlueprintDraft, fileName: string) => Promise<void>;
  onOpenOntologyReviewDraft: (draftId: string) => void;
  onOpenLineageProposal: (draftId: string) => void;
  onOntologyViewChange: (view: OntologyManagerView) => void;
  onCreateActionTypeFromLogic: (request: OntologyActionTypeCreateRequest) => void;
  onLogicFunctionPublished: (definition: LogicFunctionDefinition) => void;
  onDraftAction: (draft: FoundryConfigDraftRecord, action: FoundryConfigDraftAction) => void;
  onFoundryConfigChanged: () => Promise<void>;
  onDataConnectionChanged: () => void;
  onAipControlChanged: (response: AipControlSettingsResponse) => void;
  onAipControlRequested: () => void;
}

type SectionRenderer = (context: SectionRendererContext) => ReactNode;

const DATA_CONNECTION_SOURCE_TABS: Array<{ id: string; labelKey: MessageKey }> = [
  { id: "overview", labelKey: "dataConnection.sourceTab.overview" },
  { id: "connectionSettings", labelKey: "dataConnection.settings" },
  { id: "editSyncs", labelKey: "dataConnection.sourceTab.editSyncs" },
  { id: "virtualTables", labelKey: "dataConnection.sourceTab.virtualTables" },
  { id: "exploreSource", labelKey: "dataConnection.sourceTab.exploreSource" },
  { id: "logs", labelKey: "dataConnection.sourceTab.logs" }
];

export function DataConnectionSectionLoadingFallback({
  i18n,
  projectName,
  sourceId,
  sourceTab
}: {
  i18n: I18nApi;
  projectName?: string;
  sourceId: string;
  sourceTab: string;
}) {
  const sourceTabLabel = DATA_CONNECTION_SOURCE_TABS.find((tab) => tab.id === sourceTab)?.labelKey;
  return (
    <main
      aria-busy="true"
      aria-label={`${i18n.t("dataConnection.loadingSourceRoute")} ${sourceId}`}
      className="workspace-section-loading"
      role="status"
    >
      <div className="workspace-section-loading__content">
        <Spinner />
        <strong>{i18n.t("dataConnection.loadingSourceRoute")}</strong>
        <span>{sourceId}</span>
        {sourceTabLabel ? <span>{i18n.t(sourceTabLabel)}</span> : null}
        {projectName ? <span>{projectName}</span> : null}
      </div>
    </main>
  );
}

function registeredSectionLoadingFallback(context: SectionRendererContext): ReactNode {
  if (context.section === "workflowLineage") {
    return <WorkflowLineageLoading label={`${context.i18n.t("common.loading")} ${context.i18n.t("workflowLineage.title")}`} />;
  }
  if (context.section === "dataConnection" && typeof window !== "undefined") {
    const url = new URL(window.location.href);
    const sourceId = url.searchParams.get("sourceId")?.trim();
    if (sourceId) {
      return (
        <DataConnectionSectionLoadingFallback
          i18n={context.i18n}
          projectName={context.projectContext?.name}
          sourceId={sourceId}
          sourceTab={url.searchParams.get("sourceTab")?.trim() || "overview"}
        />
      );
    }
  }
  return <RegisteredSectionLoadingFallback i18n={context.i18n} section={context.section} />;
}

export function RegisteredSectionLoadingFallback({ i18n, section }: { i18n: I18nApi; section: SectionId }) {
  const label = i18n.t(sectionDefinition(section).labelKey);
  return (
    <div aria-busy="true" aria-label={`${i18n.t("common.loading")} ${label}`} className="workspace-section-loading" role="status">
      <div className="workspace-section-loading__content">
        <Spinner />
        <strong>{label}</strong>
        <span>{i18n.t("common.loading")}</span>
      </div>
    </div>
  );
}

function openOntologyFunction(context: SectionRendererContext, definition: LogicFunctionDefinition) {
  context.onLogicFunctionPublished(definition);
  context.onOntologyViewChange("resources");
  context.onSelect({ type: "function", id: definition.id, payload: definition });
  context.onNavigate("ontology");
}

export const sectionRenderers: Record<SectionId, SectionRenderer> = {
  overview: (context) => (
    <OverviewSection
      authSession={context.authSession}
      data={context.data}
      projectContext={context.projectContext}
      query={context.query}
      onAssistOpen={context.onAssistOpen}
      onNavigate={context.onNavigate}
      onSelect={context.onSelect}
    />
  ),
  files: (context) => (
    <FilesSection
      data={context.data}
      projectContext={context.projectContext}
      query={context.query}
      onNavigate={context.onManagerNavigate}
      onProjectContextChange={context.onProjectContextChange}
      onSelect={context.onSelect}
    />
  ),
  datasetPreview: (context) => (
    <DatasetPreviewSection
      projectContext={context.projectContext}
      selection={context.selection}
      onNavigate={context.onManagerNavigate}
      onSelect={context.onSelect}
    />
  ),
  resourceManagement: (context) => (
    <ResourceManagementSection
      data={context.data}
      query={context.query}
      onNavigate={context.onNavigate}
      onQueryChange={context.onQueryChange}
      onSelect={context.onSelect}
    />
  ),
  controlPanel: (context) => (
    <ControlPanelSection
      aipControl={context.data.aipControl}
      authSession={context.authSession}
      projectContext={context.projectContext}
      onChanged={context.onAipControlChanged}
      onAipControlRequested={context.onAipControlRequested}
      onNavigate={context.onNavigate}
    />
  ),
  aipLogic: (context) => (
    <AipLogicSection
      actions={context.data.actions}
      aipControl={context.data.aipControl}
      authSession={context.authSession}
      error={context.runtimeDataError?.startsWith("Logic registry") ? context.runtimeDataError : null}
      logic={context.data.logic}
      loading={Boolean(!context.data.logic && !context.runtimeDataError && (
        context.refreshing || (
          context.projectContextInitialized &&
          Boolean(context.projectContext) &&
          hasRuntimeService(context.data.runtime, "logic")
        )
      ))}
      ontology={context.data.ontology}
      projectContext={context.projectContext}
      query={context.query}
      selection={context.selection}
      onOpenAipControl={() => context.onNavigate("controlPanel")}
      onOpenWorkflowLineage={(resourceId) => {
        replaceWorkflowLineageResourceEntryRoute(resourceId, "aipLogic");
        context.onManagerNavigate("workflowLineage");
      }}
      onCreateActionType={context.onCreateActionTypeFromLogic}
      onSelect={context.onSelect}
    />
  ),
  agentStudio: (context) => (
    <AgentStudioSection
      aipControl={context.data.aipControl}
      authSession={context.authSession}
      projectContext={context.projectContext}
      selection={context.selection}
      onBackHome={context.onBackHome}
      onCreateActionType={context.onCreateActionTypeFromLogic}
      onOpenOntologyFunction={(definition) => openOntologyFunction(context, definition)}
      onLogicFunctionPublished={context.onLogicFunctionPublished}
      onNavigate={context.onNavigate}
      onSelect={context.onSelect}
    />
  ),
  notepad: (context) => (
    <NotepadSection
      authSession={context.authSession}
      projectContext={context.projectContext}
      selection={context.selection}
      onNavigate={context.onManagerNavigate}
    />
  ),
  marketplace: (context) => (
    <MarketplaceSection
      authSession={context.authSession}
      projectContext={context.projectContext}
      query={context.query}
      runtime={context.data.runtime}
      onInstalled={context.onInstalled}
      onOpenInstallation={context.onOpenMarketplaceInstallation}
      onSelect={context.onSelect}
    />
  ),
  dataConnection: (context) => (
    <DataConnectionSection
      dataConnection={context.data.dataConnection}
      registryError={context.runtimeDataError?.startsWith("Data Connection registry") ? context.runtimeDataError : null}
      projectContext={context.projectContext}
      query={context.query}
      runtime={context.data.runtime}
      onDataConnectionChanged={context.onDataConnectionChanged}
      onNavigate={context.onManagerNavigate}
      onSelect={context.onSelect}
    />
  ),
  pipeline: (context) => (
    <PipelineSection
      authSession={context.authSession}
      dataConnection={context.data.dataConnection}
      projectContext={context.projectContext}
      query={context.query}
      runtime={context.data.runtime}
      selection={context.selection}
      onNavigate={context.onManagerNavigate}
      onAssistQuestion={context.onAssistQuestion}
      onOpenWorkflowLineage={(objectTypeId) => {
        replaceWorkflowLineageResourceEntryRoute(objectTypeId, "pipelineBuilder");
        context.onManagerNavigate("workflowLineage");
      }}
      onSelect={context.onSelect}
    />
  ),
  modelStudio: (context) => (
    <ModelStudioSection
      projectContext={context.projectContext}
      projectContextInitialized={context.projectContextInitialized}
      query={context.query}
      runtime={context.data.runtime}
      selection={context.selection}
      onNavigate={context.onManagerNavigate}
      onSelect={context.onSelect}
    />
  ),
  sqlStudio: (context) => (
    <SqlStudioSection
      aipControl={context.data.aipControl}
      projectContext={context.projectContext}
      theme={context.theme}
      onNavigate={context.onManagerNavigate}
      onProjectContextChange={context.onProjectContextChange}
      onSelect={context.onSelect}
    />
  ),
  workflowLineage: (context) => (
    <WorkflowLineageSection
      authSession={context.authSession}
      data={context.data}
      projectContext={context.projectContext}
      query={context.query}
      selection={context.selection}
      onNavigate={context.onManagerNavigate}
      onOpenOntologyProposal={context.onOpenLineageProposal}
      onSelect={context.onSelect}
    />
  ),
  vertex: (context) => (
    <VertexSection
      ontology={context.data.ontology}
      projectContext={context.projectContext}
      selection={context.selection}
    />
  ),
  machinery: (context) => (
    <MachinerySection
      projectContext={context.projectContext}
      selection={context.selection}
      onNavigate={context.onManagerNavigate}
      onSelect={context.onSelect}
    />
  ),
  analysis: (context) => (
    <AnalysisSection
      dataConnection={context.data.dataConnection}
      design={context.data.design}
      ontology={context.data.ontology}
      projectContext={context.projectContext}
      query={context.query}
      selection={context.selection}
      onNavigate={context.onManagerNavigate}
      onSelect={context.onSelect}
    />
  ),
  workshop: (context) => (
    <WorkshopSection
      projectContext={context.projectContext}
      query={context.query}
      selection={context.selection}
      onSelect={context.onSelect}
    />
  ),
  electrical: (context) => (
    <ElectricalDesignSection
      projectContext={context.projectContext}
      selection={context.selection}
      onNavigate={context.onManagerNavigate}
      onSelect={context.onSelect}
    />
  ),
  cad: (context) => (
    <CadSection
      projectContext={context.projectContext}
      selection={context.selection}
      onNavigate={context.onManagerNavigate}
      onSelect={context.onSelect}
    />
  ),
  map: (context) => (
    <MapSection
      applicationRegistry={context.data.applicationRegistry}
      preferredProjectId={context.projectContext?.id}
      selection={context.selection}
    />
  ),
  objectExplorer: (context) => (
    <ObjectExplorerSection
      ontology={context.publishedOntology}
      projectContext={context.projectContext}
      routeSearch={typeof window === "undefined" ? "" : window.location.search}
    />
  ),
  ontology: (context) => (
    <OntologySection
      authSession={context.authSession}
      data={context.data.ontology}
      publishedOntology={context.publishedOntology}
      catalog={context.data.ontologyCatalog}
      aipControl={context.data.aipControl}
      actionTypes={context.data.actions?.actionTypes ?? []}
      actionTypesGeneratedAt={context.data.actions?.generatedAt}
      applicationRegistry={context.data.applicationRegistry}
      actionDetailTab={context.actionDetailTab}
      functionDetailTab={context.functionDetailTab}
      linkDetailTab={context.linkDetailTab}
      foundryConfig={context.data.foundryConfig}
      logicFunctions={context.data.logic?.functions ?? []}
      objectDetailTab={context.objectDetailTab}
      projectContext={context.projectContext}
      ontologyBranchId={context.ontologyBranchId}
      workingStates={context.ontologyWorkingStates}
      projectOptions={context.projectOptions}
      query={context.query}
      runtime={context.data.runtime}
      refreshing={context.refreshing || context.workingOntologyCatalog?.status === "loading"}
      saving={context.saving}
      selection={context.selection}
      spaceId={context.authSession?.user?.defaultSpaceId ?? context.authSession?.session?.spaceId ?? ""}
      view={context.ontologyView}
      onObjectDetailTabChange={context.onObjectDetailTabChange}
      onActionDetailTabChange={context.onActionDetailTabChange}
      onFunctionDetailTabChange={context.onFunctionDetailTabChange}
      onLinkDetailTabChange={context.onLinkDetailTabChange}
      onRefresh={context.onOntologyRefresh}
      healthState={context.ontologyHealth}
      workingOntologyCatalog={context.workingOntologyCatalog}
      onSaveObjectConfig={context.onSaveObjectConfig}
      onDeleteObjectType={context.onDeleteObjectType}
      onCreateActionType={context.onCreateActionTypeFromLogic}
      onCreateActionTypeDraft={context.onCreateActionTypeDraft}
      onSaveAuxiliaryResourceDraft={context.onSaveAuxiliaryResourceDraft}
      onImportOntologyBlueprint={context.onImportOntologyBlueprint}
      onRefreshDrafts={context.onFoundryConfigChanged}
      onOpenReviewDraft={context.onOpenOntologyReviewDraft}
      onOpenWorkflowLineage={(resourceId) => {
        replaceWorkflowLineageResourceEntryRoute(resourceId, "ontologyManager");
        context.onManagerNavigate("workflowLineage");
      }}
      onSelect={context.onSelect}
      onNavigate={context.onManagerNavigate}
      onViewChange={context.onOntologyViewChange}
    />
  ),
  code: (context) => (
    <CodeSection
      authSession={context.authSession}
      projectContext={context.projectContext}
      query={context.query}
      runtime={context.data.runtime}
      selection={context.selection}
      theme={context.theme}
      onNavigate={context.onManagerNavigate}
      onOpenWorkflowLineage={(resourceId) => {
        replaceWorkflowLineageResourceEntryRoute(resourceId, "codeRepository");
        context.onManagerNavigate("workflowLineage");
      }}
      onSelect={context.onSelect}
    />
  ),
  developerConsole: (context) => (
    <DeveloperConsoleSection
      authSession={context.authSession}
      projectContext={context.projectContext}
    />
  ),
  sources: (context) => (
    <SourcesSection
      data={context.data.ontology}
      dataConnection={context.data.dataConnection}
      query={context.query}
      runtime={context.data.runtime}
      onSelect={context.onSelect}
    />
  ),
  governance: (context) => (
    <GovernanceSection
      data={context.data.design}
      foundryConfig={context.data.foundryConfig}
      query={context.query}
      saving={context.saving}
      onDraftAction={context.onDraftAction}
      onFoundryConfigChanged={context.onFoundryConfigChanged}
      onSelect={context.onSelect}
    />
  )
};

export function renderRegisteredSection(context: SectionRendererContext): ReactNode {
  if (sectionRequiresProject(context.section) && !context.projectContext?.id) {
    if (!context.projectContextInitialized) return registeredSectionLoadingFallback(context);
    return <EmptyState
      icon="folder-open"
      title={context.i18n.t("workspace.projectSelectionRequiredTitle")}
      description={context.i18n.t("workspace.projectSelectionRequiredDescription")}
      action={<Button intent="primary" onClick={() => context.onNavigate("files")}>{context.i18n.t("sqlStudio.selectProject")}</Button>}
    />;
  }
  if (context.section === "ontology" && context.ontologyResourceProblem) {
    const { status, category } = context.ontologyResourceProblem;
    if (status === "loading") return registeredSectionLoadingFallback(context);
    if (status === "loadFailed") {
      return <EmptyState
        icon="offline"
        title={context.i18n.t("ontology.resourceLoadFailed")}
        description={context.workingOntologyCatalog?.error ?? context.i18n.t("ontology.resourceLoadFailedDescription")}
        action={<Button icon="refresh" intent="primary" loading={context.refreshing} onClick={context.onOntologyRefresh}>
          {context.i18n.t("ontology.retryLoad")}
        </Button>}
      />;
    }
    const message = status === "ambiguous"
      ? category === "linkTypes" ? "ontology.linkBindingRequired" : "ontology.definitionBindingRequired"
      : "ontology.resourceUnavailable";
    return <EmptyState
      title={context.i18n.t(message)}
      description={context.i18n.t(`${message}Description`)}
      action={<Button icon="arrow-left" intent="primary" onClick={() => {
        context.onQueryChange("");
        context.onSelect({ type: "ontologyResourceCategory", id: category, payload: { category } });
      }}>
        {context.i18n.t("ontology.backToResourceList")}
      </Button>}
    />;
  }
  return (
    <Suspense fallback={registeredSectionLoadingFallback(context)}>
      {sectionRenderers[context.section](context)}
    </Suspense>
  );
}

const registeredSectionPreloaders: Partial<Record<SectionId, () => Promise<unknown>>> = {
  sqlStudio: loadSqlStudioModule
};

export function preloadRegisteredSection(section: SectionId): Promise<unknown> {
  return registeredSectionPreloaders[section]?.() ?? Promise.resolve();
}
