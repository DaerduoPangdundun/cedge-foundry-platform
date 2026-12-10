import { Alignment, Button, ButtonGroup, Card, HTMLSelect, Icon, InputGroup, Menu, MenuItem, Navbar, NavbarDivider, NavbarGroup, Popover, Spinner, Tag } from "@blueprintjs/core";
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import type { OntologyHealthState } from "../../../shared/use-ontology-health";
import type { OntologyWorkingCatalogState } from "../../../shared/use-ontology-working-catalog";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import { EmptyState, Panel } from "../../../components/common";
import { useI18n } from "../../../i18n/context";
import { ontologyLinkReturnTargetForRoute } from "../../../shared/ontology-route";
import { projectBindingFromUnknown } from "../../../shared/project-binding-model";
import type {
  ActionDetailTab,
  ActionType,
  AipControlSettingsResponse,
  FileExplorerRecord,
  FoundryConfigWorkspaceResponse,
  FunctionDetailTab,
  LinkDetailTab,
  LinkType,
  LogicFunctionDefinition,
  ObjectDetailTab,
  ObjectType,
  OntologyActionTypeCreateRequest,
  OntologyCatalogHealthIssue,
  OntologyCatalogResponse,
  OntologyCodeRepository,
  OntologyGroup,
  OntologyInterface,
  OntologyManagerView,
  OntologyRegistryResponse,
  OntologyResourceCategory,
  OntologySourceMapping,
  PlatformRuntimeResponse,
  SaveObjectTypeConfig,
  PlatformAuthSessionResponse,
  SectionId,
  Selection,
  SharedProperty,
  ValueType
} from "../../../shared/types";
import { matchesQuery, statusIntent } from "../../../shared/utils";
import type { OntologyAuxiliaryUsageRow } from "../../../shared/ontology-usage-model";
import { ontologyScopedResourceKey, resolveOntologyLinkObjectType, type OntologyWorkingState } from "#shared/ontology";
import { ontologyCatalogObjectDefinitions, ontologyDefinitionCandidates, ontologyPropertyDefinitionCandidates } from "../../../shared/ontology-definition-selection";
import { OntologyHealthPanel, OntologySourceMappingsPanel } from "../catalog/OntologyCatalogGovernancePanels";
import { ontologyHealthIssueResourceSelection } from "../catalog/OntologyHealthModel";
import { actionPreflightTargetFromSelection } from "../action-detail/actionPreflightClient";
import type { PlatformApplicationsResponse } from "#shared/applications";
import { ActionTypeRegistryPanel } from "../action-registry/ActionTypeRegistryPanel";
import {
  ontologyAuxiliaryResourceDeleteDraftFromResource,
  ontologyAuxiliaryResourceProjectBinding,
  ontologyAuxiliaryResourceCreateKindFromSelection,
  ontologyAuxiliaryResourceKindFromCategory
} from "../auxiliary-resource-editor/OntologyAuxiliaryResourceModel";
import type { OntologyAuxiliaryResourceDraft, OntologyAuxiliaryResourceEditorKind, OntologyLinkEditorJoinMethod } from "../../../shared/ontology-auxiliary-resource-model";
import {
  actionTypeCreateBackdropSelection,
  actionTypeDraftNameFromRequest
} from "../create-action-type/CreateActionTypeModel";
import { actionTypeCreateRequestFromSelection } from "../../../shared/ontology-action-type-model";
import type { OntologyBlueprintDraft } from "../../../shared/ontology-blueprint-model";
import {
  isOntologyResourceCategory,
  ontologyResourceCategoryForSelection,
  selectedActionTypeForSelection,
  selectedFunctionForSelection,
  selectedLinkForSelection,
  selectedObjectTypeForSelection
} from "../../../shared/selection-model";
import { buildFunctionCatalogRowModel } from "../../../shared/ontology-function-model";
import {
  buildOntologyAuxiliaryUsageModel,
  buildOntologyCatalogRowModel,
  buildOntologyViewState,
  contextualAuxiliaryCreateObjectTypeId,
  filterOntologyObjectTypes,
  ontologyAuxiliaryResourceIsEditable,
  pendingOntologyCatalogResources
} from "./OntologyModel";
import {
  categoryTitle,
  ontologyCodeRepositoryEntries,
  ontologyGroupEntries,
  ontologyInterfaceEntries,
  ontologyLinkEntries,
  ontologyPropertyEntries,
  ontologyResourceCategoryFromAuxiliaryKind,
  ontologySharedPropertyEntries,
  ontologyValueTypeEntries,
  selectedOntologyCatalogEntry,
  type OntologyCatalogEntry
} from "./OntologyCatalogModel";
import { OntologyAuxiliaryResourceDetail } from "./OntologyAuxiliaryResourceDetail";
import { useProductContextMenu } from "../../../components/layout/ProductContextActions";
import { ontologyProjectCapabilities } from "../../../shared/ontology-authorization-model";

const ActionTypeDetail = lazy(() => import("../action-detail/ActionTypeDetail").then((module) => ({ default: module.ActionTypeDetail })));
const OntologyAuxiliaryResourceEditor = lazy(() => import("../auxiliary-resource-editor/OntologyAuxiliaryResourceEditor").then((module) => ({ default: module.OntologyAuxiliaryResourceEditor })));
const ActionTypeDraftWorkspace = lazy(() => import("../create-action-type/ActionTypeDraftWorkspace").then((module) => ({ default: module.ActionTypeDraftWorkspace })));
const CreateActionTypeDialog = lazy(() => import("../create-action-type/CreateActionTypeDialog").then((module) => ({ default: module.CreateActionTypeDialog })));
const OntologyFunctionDetail = lazy(() => import("../function-detail/OntologyFunctionDetail").then((module) => ({ default: module.OntologyFunctionDetail })));
const LinkTypeDetail = lazy(() => import("../link-detail/LinkTypeDetail").then((module) => ({ default: module.LinkTypeDetail })));
const ObjectTypeDetail = lazy(() => import("../object-detail/ObjectTypeDetail").then((module) => ({ default: module.ObjectTypeDetail })));
const OntologyBlueprintImportDialog = lazy(() => import("../import-blueprint/OntologyBlueprintImportDialog").then((module) => ({ default: module.OntologyBlueprintImportDialog })));
const OntologyInterfacesWorkspace = lazy(() => import("../interface-manager/OntologyInterfacesWorkspace").then((module) => ({ default: module.OntologyInterfacesWorkspace })));
const OntologyDiscover = lazy(() => import("../overview/OntologyOverview").then((module) => ({ default: module.OntologyDiscover })));
const OntologyHistory = lazy(() => import("../overview/OntologyOverview").then((module) => ({ default: module.OntologyHistory })));
const OntologyUnsavedChanges = lazy(() => import("../overview/OntologyOverview").then((module) => ({ default: module.OntologyUnsavedChanges })));
const OntologyCleanup = lazy(() => import("../cleanup/OntologyCleanup").then((module) => ({ default: module.OntologyCleanup })));
const OntologyAdvancedSettings = lazy(() => import("../configuration/OntologyAdvancedSettings").then((module) => ({ default: module.OntologyAdvancedSettings })));

function OntologyAsyncBoundary({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="ontology-route-loading"><Spinner size={24} /></div>}>
      {children}
    </Suspense>
  );
}

export function Ontology({
  authSession = null,
  data,
  publishedOntology,
  catalog,
  aipControl,
  actionTypes,
  actionTypesGeneratedAt,
  applicationRegistry,
  actionDetailTab,
  functionDetailTab,
  linkDetailTab,
  foundryConfig,
  logicFunctions,
  objectDetailTab,
  ontologyBranchId,
  workingStates,
  projectContext,
  projectOptions,
  query,
  runtime,
  saving,
  refreshing,
  selection,
  spaceId,
  view,
  onObjectDetailTabChange,
  onActionDetailTabChange,
  onFunctionDetailTabChange,
  onLinkDetailTabChange,
  onRefresh,
  healthState,
  workingOntologyCatalog,
  onDeleteObjectType,
  onCreateActionType,
  onCreateActionTypeDraft,
  onSaveAuxiliaryResourceDraft,
  onImportOntologyBlueprint,
  onRefreshDrafts,
  onOpenReviewDraft,
  onOpenWorkflowLineage,
  onSaveObjectConfig,
  onSelect,
  onNavigate,
  onViewChange
}: {
  authSession?: PlatformAuthSessionResponse | null;
  data: OntologyRegistryResponse | null;
  publishedOntology?: OntologyRegistryResponse | null;
  catalog: OntologyCatalogResponse | null;
  aipControl: AipControlSettingsResponse | null;
  actionTypes: ActionType[];
  actionTypesGeneratedAt?: string;
  applicationRegistry: PlatformApplicationsResponse | null;
  actionDetailTab: ActionDetailTab;
  functionDetailTab: FunctionDetailTab;
  linkDetailTab: LinkDetailTab;
  foundryConfig: FoundryConfigWorkspaceResponse | null;
  logicFunctions: LogicFunctionDefinition[];
  objectDetailTab: ObjectDetailTab;
  ontologyBranchId: string;
  workingStates: OntologyWorkingState[];
  projectContext: FileExplorerRecord | null;
  projectOptions: FileExplorerRecord[];
  query: string;
  runtime: PlatformRuntimeResponse | null;
  saving: boolean;
  refreshing: boolean;
  selection: Selection;
  spaceId: string;
  view: OntologyManagerView;
  onObjectDetailTabChange: (tab: ObjectDetailTab) => void;
  onActionDetailTabChange: (tab: ActionDetailTab) => void;
  onFunctionDetailTabChange: (tab: FunctionDetailTab) => void;
  onLinkDetailTabChange: (tab: LinkDetailTab) => void;
  onRefresh: () => void;
  healthState: OntologyHealthState;
  workingOntologyCatalog?: OntologyWorkingCatalogState;
  onDeleteObjectType: (objectType: ObjectType) => void;
  onCreateActionType: (request: OntologyActionTypeCreateRequest) => void;
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
  onSaveAuxiliaryResourceDraft: (draft: OntologyAuxiliaryResourceDraft) => Promise<void>;
  onImportOntologyBlueprint: (draft: OntologyBlueprintDraft, fileName: string) => Promise<void>;
  onRefreshDrafts: () => Promise<void>;
  onOpenReviewDraft: (draftId: string) => void;
  onOpenWorkflowLineage?: (resourceId: string) => void;
  onSaveObjectConfig: SaveObjectTypeConfig;
  onSelect: (selection: Selection) => void;
  onNavigate: (section: SectionId) => void;
  onViewChange: (view: OntologyManagerView) => void;
}) {
  const i18n = useI18n();
  const authorization = ontologyProjectCapabilities(authSession, projectContext);
  const actionTypeCreateRequest = actionTypeCreateRequestFromSelection(selection);
  const actionTypeCreateBackdrop = actionTypeCreateBackdropSelection(selection, [
    ...(catalog?.draftObjectTypes ?? []),
    ...(catalog?.canonicalObjectTypes ?? [])
  ]);
  const auxiliaryCreateObjectTypeId = contextualAuxiliaryCreateObjectTypeId(selection);
  const auxiliaryCreateBinding = auxiliaryCreateObjectTypeId ? projectBindingFromUnknown(selection?.payload) : undefined;
  const auxiliaryCreateBackdropObject = auxiliaryCreateObjectTypeId
    ? selectedObjectTypeForSelection([
        ...(catalog?.draftObjectTypes ?? []),
        ...(data?.objectTypes ?? catalog?.canonicalObjectTypes ?? [])
      ], { type: "objectType", id: auxiliaryCreateObjectTypeId, payload: auxiliaryCreateBinding })
    : null;
  const auxiliaryCreateBackdrop: Selection = auxiliaryCreateBackdropObject
    ? { type: "objectType", id: auxiliaryCreateBackdropObject.id, payload: auxiliaryCreateBackdropObject }
    : null;
  const viewSelection = actionTypeCreateBackdrop ?? auxiliaryCreateBackdrop ?? selection;
  const { allLinks, allObjectTypes, draftObjectTypes, healthIssues, objectTypes, selectedObjectType, sourceMappings, visibleLinks } = buildOntologyViewState({
    catalog,
    registryObjectTypes: data?.objectTypes,
    query,
    selection: viewSelection
  });
  const selectedActionType = selectedActionTypeForSelection(actionTypes, selection);
  const actionPreflightTarget = actionPreflightTargetFromSelection(selection);
  const selectedFunction = selectedFunctionForSelection(logicFunctions, selection);
  const workflowLineageResourceId = selection && ["objectType", "actionType", "function"].includes(selection.type)
    ? selection.id.trim()
    : "";
  const workflowLineageMenu = useMemo(() => workflowLineageResourceId && onOpenWorkflowLineage ? (
    <div className="ontology-context-menu">
      <Popover
        content={(
          <Menu>
            <MenuItem
              icon="layout-hierarchy"
              label="Ctrl+I"
              onClick={() => onOpenWorkflowLineage?.(workflowLineageResourceId)}
              text={i18n.t("workshop.menu.openInWorkflowLineage")}
            />
          </Menu>
        )}
        placement="bottom-start"
      >
        <Button minimal rightIcon="caret-down" small text={i18n.t("table.operations")} />
      </Popover>
    </div>
  ) : null, [i18n, onOpenWorkflowLineage, workflowLineageResourceId]);
  useProductContextMenu(workflowLineageMenu);
  const selectedLinkType = selectedLinkForSelection(allLinks, selection);
  const focusedSourceMappingId = selection?.type === "sourceMapping" ? selection.id : null;
  const selectedResourceCategory = ontologyResourceCategoryForSelection(selection);
  const preferredResourceCategory = selection?.type === "ontologyResourcePriority" && isOntologyResourceCategory(selection.id) ? selection.id : null;
  const { pendingOntologyDrafts, pendingObjectTypeIds, pendingLinkTypeIds } = pendingOntologyCatalogResources(foundryConfig?.drafts);
  const selectedAuxiliaryEntry = data ? selectedOntologyCatalogEntry({ data, i18n, links: allLinks, projectId: projectContext?.id, selection }) : null;
  const selectedAuxiliaryKind = selectedAuxiliaryEntry ? ontologyAuxiliaryResourceKindFromCategory(selectedAuxiliaryEntry.category) : null;
  const selectedAuxiliaryEditable = selectedAuxiliaryEntry
    ? ontologyAuxiliaryResourceIsEditable({
        category: selectedAuxiliaryEntry.category,
        payload: selectedAuxiliaryEntry.payload
      })
    : false;
  const createAuxiliaryResourceKind = ontologyAuxiliaryResourceCreateKindFromSelection(selection);
  const interfaceCreateOpen = createAuxiliaryResourceKind === "interface";
  const [auxiliaryEdit, setAuxiliaryEdit] = useState<{ entry: OntologyCatalogEntry; linkJoinMethod?: OntologyLinkEditorJoinMethod } | null>(null);
  const editingAuxiliaryEntry = auxiliaryEdit?.entry;
  const [blueprintImportOpen, setBlueprintImportOpen] = useState(false);
  const editingAuxiliaryKind = editingAuxiliaryEntry ? ontologyAuxiliaryResourceKindFromCategory(editingAuxiliaryEntry.category) : null;
  const auxiliaryEditorKind =
    (editingAuxiliaryKind === "interface" ? null : editingAuxiliaryKind) ?? (createAuxiliaryResourceKind === "interface" ? null : createAuxiliaryResourceKind);
  const auxiliaryEditorResource = editingAuxiliaryEntry?.payload ?? null;
  const auxiliaryEditorOpen = Boolean(auxiliaryEditorKind);
  const projectBinding = projectContext?.id
    ? {
        projectId: projectContext.id,
        ...(projectContext.name ? { resourceName: projectContext.name } : {})
      }
    : undefined;
  const auxiliaryEditorProjectBinding = ontologyAuxiliaryResourceProjectBinding(
    !editingAuxiliaryEntry && projectBinding && auxiliaryCreateBinding?.projectId === projectBinding.projectId
      ? { ...projectBinding, ...auxiliaryCreateBinding,
        ...(auxiliaryCreateBinding.resourceId ? { resourceName: auxiliaryCreateBinding.resourceName ?? auxiliaryCreateBinding.resourceId } : {}) }
      : projectBinding,
    auxiliaryEditorResource as LinkType | SharedProperty | OntologyGroup | OntologyInterface | ValueType | OntologyCodeRepository | null
  );
  const actionTypeCreateKey = actionTypeCreateRequest
    ? [
      selection?.id ?? "new-action",
      actionTypeCreateRequest.source ?? "unknown",
      actionTypeCreateRequest.publishedFunction?.functionId ?? "",
      actionTypeCreateRequest.title ?? ""
    ].join(":")
    : "";
  const defaultActionTypeName = actionTypeDraftNameFromRequest(actionTypeCreateRequest, i18n.t("actionTypeWizard.newActionName"));
  const [actionTypeDraftName, setActionTypeDraftName] = useState<{
    key: string;
    value: string;
  }>({ key: "", value: "" });
  useEffect(() => {
    if (!actionTypeCreateRequest) {
      setActionTypeDraftName({ key: "", value: "" });
      return;
    }
    setActionTypeDraftName((current) => (current.key === actionTypeCreateKey ? current : { key: actionTypeCreateKey, value: defaultActionTypeName }));
  }, [actionTypeCreateKey, actionTypeCreateRequest, defaultActionTypeName]);
  const currentActionTypeName = actionTypeDraftName.key === actionTypeCreateKey ? actionTypeDraftName.value : defaultActionTypeName;
  const actionTypeCreateDialog = actionTypeCreateRequest && authorization.edit ? (
    <OntologyAsyncBoundary>
      <CreateActionTypeDialog
        actionName={currentActionTypeName}
        interfaces={data?.interfaces ?? []}
        links={data?.links ?? []}
        objectTypes={objectTypes}
        projectId={projectContext?.id ?? null}
        request={actionTypeCreateRequest}
        onActionNameChange={(value) => setActionTypeDraftName({ key: actionTypeCreateKey, value })}
        onClose={() => onSelect(actionTypeCreateBackdrop)}
        onSubmit={onCreateActionTypeDraft}
      />
    </OntologyAsyncBoundary>
  ) : null;
  const auxiliaryResourceEditor =
    authorization.edit && data && auxiliaryEditorKind ? (
    <OntologyAsyncBoundary><OntologyAuxiliaryResourceEditor
      branchId={ontologyBranchId}
      initialObjectTypeId={auxiliaryCreateObjectTypeId ?? undefined}
      initialLinkJoinMethod={auxiliaryEdit?.linkJoinMethod}
      kind={auxiliaryEditorKind}
      open={auxiliaryEditorOpen}
      projectBinding={auxiliaryEditorProjectBinding}
      projectOptions={auxiliaryEditorKind === "linkType" && ontologyBranchId !== "main"
        ? projectOptions?.filter((project) => project.id === projectContext?.id) : projectOptions}
      registry={{ ...data, objectTypes: allObjectTypes }}
      resource={auxiliaryEditorResource as LinkType | SharedProperty | OntologyGroup | OntologyInterface | ValueType | OntologyCodeRepository | null}
      saving={saving}
        spaceId={spaceId}
      onClose={() => {
        setAuxiliaryEdit(null);
        if (createAuxiliaryResourceKind) {
          if (auxiliaryCreateBackdrop) {
            onSelect(auxiliaryCreateBackdrop);
            return;
          }
          const category = ontologyResourceCategoryFromAuxiliaryKind(auxiliaryEditorKind);
          onSelect({
            type: "ontologyResourceCategory",
            id: category,
            payload: { category }
          });
        }
      }}
      onSubmit={async (draft) => {
        await onSaveAuxiliaryResourceDraft(draft);
        setAuxiliaryEdit(null);
      }}
    /></OntologyAsyncBoundary>
  ) : null;

  if (view === "configuration") {
    return (
      <OntologyAsyncBoundary><OntologyAdvancedSettings authSession={authSession}
        branchId={ontologyBranchId}
        canEdit={authorization.edit}
        drafts={pendingOntologyDrafts}
        links={allLinks}
        projectId={projectContext?.id ?? null}
        onOpenLink={(link) => {
          onSelect({ type: "link", id: link.id, payload: link });
          onViewChange("resources");
        }}
        onOpenReviewDraft={onOpenReviewDraft}
        onRefresh={onRefresh}
      /></OntologyAsyncBoundary>
    );
  }

  if (!data) {
    if (refreshing) return <div className="ontology-route-loading"><Spinner size={24} /></div>;
    return (
      <EmptyState
        action={<Button icon="refresh" intent="primary" onClick={onRefresh}>{i18n.t("ontology.retryLoad")}</Button>}
        description={workingOntologyCatalog?.error ?? i18n.t("ontology.unavailableDescription")}
        icon="offline"
        title={i18n.t("ontology.unavailable")}
      />
    );
  }

  function openUsageTarget(row: OntologyAuxiliaryUsageRow) {
    const destination = row.target;
    if (!destination || !data) return;
    const resources = {
      objectType: data.objectTypes,
      link: allLinks,
      ontologyInterface: data.interfaces,
      ontologySharedProperty: data.sharedProperties,
      ontologyValueType: data.valueTypes,
      ontologyCodeRepository: data.ontologyCodeRepositories
    };
    const matches = resources[destination.type]?.filter((item) => item.id === destination.id) ?? [];
    const scoped = destination.type === "objectType" || destination.type === "link";
    const candidates = scoped ? ontologyDefinitionCandidates(matches, destination.binding ?? { projectId: projectContext?.id }) : matches;
    if (scoped && candidates.length > 1) {
      const category = destination.type === "link" ? "linkTypes" : "objectTypes";
      onSelect({ type: "ontologyResourceCategory", id: category, payload: { category } });
      return;
    }
    const resource = candidates[0];
    if (!resource) return;
    if (destination.type === "objectType") onObjectDetailTabChange("overview");
    onSelect({ type: destination.type, id: resource.id, payload: resource });
  }

  if (actionTypeCreateRequest && !actionTypeCreateBackdrop) {
    return (
      <>
        <OntologyAsyncBoundary>
          <ActionTypeDraftWorkspace actionName={currentActionTypeName} request={actionTypeCreateRequest} onBack={() => onSelect(null)} />
          {actionTypeCreateDialog}
          {auxiliaryResourceEditor}
        </OntologyAsyncBoundary>
      </>
    );
  }

  if (view === "discover") {
    return (
      <>
        <OntologyAsyncBoundary><OntologyDiscover
          key={projectContext?.id}
          actionTypes={actionTypes}
          foundryConfig={foundryConfig}
          generatedAt={data.generatedAt}
          groups={data.groups ?? []}
          links={visibleLinks}
          logicFunctions={logicFunctions}
          objectTypes={[...draftObjectTypes, ...objectTypes]}
          registryObjectTypes={data.objectTypes.filter(objectType => matchesQuery(query, objectType))}
          publishedObjectTypes={publishedOntology?.objectTypes ?? []}
          projectId={projectContext?.id ?? null}
          refreshing={refreshing}
          onConfigure={() => {
            onSelect(null);
            onViewChange("resources");
          }}
          onRefresh={onRefresh}
          onSelectAction={(actionType) => {
            onSelect({
              type: "actionType",
              id: actionType.id,
              payload: actionType
            });
            onViewChange("resources");
          }}
          onSelectFunction={(definition) => {
            onSelect({
              type: "function",
              id: definition.id,
              payload: definition
            });
            onViewChange("resources");
          }}
          onSelectGroup={(group) => {
            onSelect({ type: "ontologyGroup", id: group.id, payload: group });
            onViewChange("resources");
          }}
          onSelectLink={(link) => {
            onSelect({ type: "link", id: link.id, payload: link });
            onViewChange("resources");
          }}
          onViewAll={(category) => {
            onSelect({
              type: "ontologyResourcePriority",
              id: category,
              payload: { category }
            });
            onViewChange("resources");
          }}
          onSelect={(objectType) => {
            onSelect({
              type: "objectType",
              id: objectType.id,
              payload: objectType
            });
            onViewChange("resources");
          }}
        /></OntologyAsyncBoundary>
        {actionTypeCreateDialog}
        {auxiliaryResourceEditor}
      </>
    );
  }

  if (view === "history") {
    return (
      <>
        <OntologyAsyncBoundary><OntologyHistory
          key={`${projectContext?.id ?? ""}:${ontologyBranchId}`}
          branchId={ontologyBranchId}
          canEdit={authorization.edit}
          foundryConfig={foundryConfig}
          objectTypes={data.objectTypes ?? []}
          projectId={projectContext?.id ?? null}
          onConfigure={() => {
            onSelect(null);
            onViewChange("resources");
          }}
          onRefreshDrafts={onRefreshDrafts}
          onOpenReviewDraft={onOpenReviewDraft}
          onSelect={onSelect}
        /></OntologyAsyncBoundary>
        {actionTypeCreateDialog}
        {auxiliaryResourceEditor}
      </>
    );
  }

  if (view === "unsavedChanges") {
    return <OntologyAsyncBoundary><OntologyUnsavedChanges foundryConfig={foundryConfig} onOpenReviewDraft={onOpenReviewDraft} /></OntologyAsyncBoundary>;
  }

  if (view === "cleanup" || view === "cleanupFlags") {
    return (
    <OntologyAsyncBoundary><OntologyCleanup
      key={`${projectContext?.id ?? ""}:${ontologyBranchId}`}
      canEdit={authorization.edit}
      objectTypes={catalog?.canonicalObjectTypes ?? data.objectTypes}
      branchId={ontologyBranchId}
      projectId={projectContext?.id ?? null}
      settingsMode={view === "cleanupFlags"}
      onOpenReviewDraft={onOpenReviewDraft}
      onRefresh={onRefresh}
      onViewChange={onViewChange}
    /></OntologyAsyncBoundary>
    );
  }

  if (selectedActionType) {
    return (
      <>
        <OntologyAsyncBoundary><ActionTypeDetail actionType={selectedActionType}
          activeTab={actionDetailTab}
          branchId={ontologyBranchId}
          applicationRegistry={applicationRegistry}
          canEdit={authorization.edit} canManageDefinitionAccess={authorization.manageDefinitionAccess}
          functions={logicFunctions}
          interfaces={data.interfaces ?? []}
          linkTypes={data.links ?? []}
          objectTypes={objectTypes}
          valueTypes={data.valueTypes ?? []}
          projectId={projectContext?.id ?? selectedActionType.projectId ?? null}
          preflightTarget={actionPreflightTarget}
          runtime={runtime}
          onCreateActionTypeDraft={onCreateActionTypeDraft}
          onOpenReviewDraft={onOpenReviewDraft} onRefresh={onRefresh}
          onTabChange={onActionDetailTabChange}
          onSelect={onSelect}
        /></OntologyAsyncBoundary>
        {actionTypeCreateDialog}
        {auxiliaryResourceEditor}
      </>
    );
  }

  if (selectedFunction) {
    return (
      <>
        <OntologyAsyncBoundary><OntologyFunctionDetail
          activeTab={functionDetailTab}
          definition={selectedFunction}
          objectTypes={allObjectTypes}
          projectId={projectContext?.id ?? null}
          onTabChange={onFunctionDetailTabChange}
          onNavigate={onNavigate}
          onOpenObjectType={(objectType) => {
            onObjectDetailTabChange("overview");
            onSelect({
              type: "objectType",
              id: objectType.id,
              payload: objectType
            });
          }}
          onRefresh={onRefresh}
        /></OntologyAsyncBoundary>
        {actionTypeCreateDialog}
        {auxiliaryResourceEditor}
      </>
    );
  }

  if (selectedLinkType) {
    const linkEntry = selectedAuxiliaryEntry;
    const linkCategory = linkEntry?.category ?? "linkTypes";
    const linkKind = linkEntry ? ontologyAuxiliaryResourceKindFromCategory(linkEntry.category) : null;
    const returnTarget = typeof window === "undefined" ? null : ontologyLinkReturnTargetForRoute(window.location.href);
    const returnBinding = returnTarget?.binding;
    const returnProjectId = projectContext?.id;
    const returnCandidates = returnTarget ? ontologyDefinitionCandidates(
      data.objectTypes.filter(item => item.id === returnTarget.objectTypeId), { projectId: returnProjectId, ...returnBinding }
    ) : [];
    const returnObjectType = returnCandidates.length === 1 ? returnCandidates[0]
      : returnTarget && !returnBinding ? resolveOntologyLinkObjectType(data.objectTypes, selectedLinkType, returnTarget.objectTypeId, returnProjectId)
        : undefined;
    return (
      <>
        <OntologyAsyncBoundary><LinkTypeDetail
          activeTab={linkDetailTab}
          backToObjectType={Boolean(returnObjectType)}
          canManageDefinitionAccess={authorization.manageDefinitionAccess}
          dataSources={data.dataSources ?? []}
          governanceRefreshKey={foundryConfig?.generatedAt}
          link={selectedLinkType}
          objectTypes={data.objectTypes ?? []}
          projectId={projectContext?.id ?? null}
          saving={saving}
          workingStates={workingStates}
          usage={buildOntologyAuxiliaryUsageModel({
            category: linkCategory,
            id: selectedLinkType.id,
            i18n,
            payload: selectedLinkType,
            registry: data
          })}
          onBack={() => {
            if (returnTarget && returnObjectType) {
              onObjectDetailTabChange(returnTarget.tab);
              onSelect({ type: "objectType", id: returnObjectType.id, payload: returnObjectType });
              return;
            }
            onSelect({ type: "ontologyResourceCategory", id: linkCategory, payload: { category: linkCategory } });
          }}
          onTabChange={onLinkDetailTabChange}
          onDelete={authorization.edit && linkKind
            ? async () => {
                await onSaveAuxiliaryResourceDraft(ontologyAuxiliaryResourceDeleteDraftFromResource({
                  kind: linkKind,
                  projectBinding,
                  resource: selectedLinkType
                }));
              }
            : undefined}
          onEdit={authorization.edit && linkEntry && linkKind ? (linkJoinMethod) => setAuxiliaryEdit({ entry: linkEntry, linkJoinMethod }) : undefined}
          onOpenObjectType={(objectType) => {
            onObjectDetailTabChange("overview");
            onSelect({
              type: "objectType",
              id: objectType.id,
              payload: objectType
            });
          }}
          onOpenUsageTarget={openUsageTarget}
          onOpenReviewDraft={onOpenReviewDraft}
        /></OntologyAsyncBoundary>
        {actionTypeCreateDialog}
        {auxiliaryResourceEditor}
      </>
    );
  }

  const selectedOntologyInterface = selectedAuxiliaryEntry?.category === "interfaces" ? (selectedAuxiliaryEntry.payload as OntologyInterface) : null;
  if (selectedOntologyInterface || selectedResourceCategory === "interfaces" || interfaceCreateOpen) {
    return (
      <OntologyAsyncBoundary><OntologyInterfacesWorkspace
        canEdit={authorization.edit}
        actionTypes={actionTypes}
        createOpen={interfaceCreateOpen}
        projectBinding={projectBinding}
        projectOptions={projectOptions}
        registry={data}
        saving={saving}
        selected={selectedOntologyInterface}
        onBack={() =>
          onSelect({
            type: "ontologyResourceCategory",
            id: "interfaces",
            payload: { category: "interfaces" }
          })
        }
        onCloseCreate={() =>
          onSelect({
            type: "ontologyResourceCategory",
            id: "interfaces",
            payload: { category: "interfaces" }
          })
        }
        onCreate={() =>
          onSelect({
          type: "ontologyCreateRequest",
          id: "interface",
          payload: { kind: "interface", category: "interfaces" }
          })
        }
        onSaveDraft={onSaveAuxiliaryResourceDraft}
        onSelectObjectType={(objectType) => {
          onObjectDetailTabChange("overview");
          onSelect({
            type: "objectType",
            id: objectType.id,
            payload: objectType
          });
        }}
        onSelect={(ontologyInterface) =>
          onSelect({
            type: "ontologyInterface",
            id: ontologyInterface.id,
            payload: ontologyInterface
          })
        }
      /></OntologyAsyncBoundary>
    );
  }

  if (selectedAuxiliaryEntry) {
    const propertyDefinitions = selectedAuxiliaryEntry.category === "properties"
      ? ontologyPropertyDefinitionCandidates(data.objectTypes, selectedAuxiliaryEntry.id,
        projectBindingFromUnknown(selectedAuxiliaryEntry.payload) ?? { projectId: projectContext?.id })
      : [];
    const selectedPropertyOwner = propertyDefinitions.length === 1 ? propertyDefinitions[0]?.objectType : undefined;
    return (
      <>
        <OntologyAuxiliaryResourceDetail
          entry={selectedAuxiliaryEntry}
          saving={saving}
          usage={
            data
            ? buildOntologyAuxiliaryUsageModel({
                category: selectedAuxiliaryEntry.category,
                id: selectedAuxiliaryEntry.id,
                i18n,
                payload: selectedAuxiliaryEntry.payload,
                registry: data
              })
              : undefined
          }
          onBack={() =>
            onSelect({
              type: "ontologyResourceCategory",
              id: selectedAuxiliaryEntry.category,
              payload: { category: selectedAuxiliaryEntry.category }
            })
          }
          onDelete={
            authorization.edit && selectedAuxiliaryKind && selectedAuxiliaryEditable
            ? async () => {
                  await onSaveAuxiliaryResourceDraft(
                    ontologyAuxiliaryResourceDeleteDraftFromResource({
                  kind: selectedAuxiliaryKind,
                  projectBinding,
                      resource: selectedAuxiliaryEntry.payload as
                        LinkType | SharedProperty | OntologyGroup | OntologyInterface | ValueType | OntologyCodeRepository
                    })
                  );
              }
              : undefined
          }
          onEdit={authorization.edit && selectedAuxiliaryKind && selectedAuxiliaryEditable ? () => setAuxiliaryEdit({ entry: selectedAuxiliaryEntry }) : undefined}
          onOpenOwner={selectedPropertyOwner
            ? () => {
                onObjectDetailTabChange("properties");
                onSelect({
                  type: "objectType",
                  id: selectedPropertyOwner.id,
                  payload: selectedPropertyOwner
                });
              }
            : undefined}
          onOpenUsageTarget={openUsageTarget}
        />
        {actionTypeCreateDialog}
        {auxiliaryResourceEditor}
      </>
    );
  }

  if (!selectedObjectType) {
    return (
      <>
        <OntologyObjectTypeCatalog
          canEdit={authorization.edit}
          actionRegistryLoaded={Boolean(actionTypesGeneratedAt)}
          actionTypes={actionTypes}
          data={data}
          allLinks={allLinks}
          logicFunctions={logicFunctions}
          sourceMappings={sourceMappings}
          onRefreshWorkingCatalog={workingOntologyCatalog?.refresh}
          focusedSourceMappingId={focusedSourceMappingId}
          healthIssues={healthIssues}
          healthState={healthState}
          projectId={projectContext?.id}
          branchId={ontologyBranchId}
          query={query}
          refreshing={refreshing}
          preferredResourceCategory={preferredResourceCategory}
          resourceCategory={selectedResourceCategory}
          onCreateResource={(kind) =>
            onSelect({
            type: "ontologyCreateRequest",
            id: kind,
            payload: {
              kind,
              category: ontologyResourceCategoryFromAuxiliaryKind(kind)
            }
            })
          }
          onSelectAction={(actionType) =>
            onSelect({
              type: "actionType",
              id: actionType.id,
              payload: actionType
            })
          }
          onSelectFunction={(definition) =>
            onSelect({
              type: "function",
              id: definition.id,
              payload: definition
            })
          }
          onSelectResource={(entry) =>
            onSelect({
              type: entry.selectionType,
              id: entry.id,
              payload: entry.payload
            })
          }
          onFocusSourceMapping={(mapping) =>
            onSelect({
              type: "sourceMapping",
              id: mapping.id,
              payload: mapping
            })
          }
          onOpenSourcePromotion={onOpenReviewDraft}
          onSelectHealthResource={(target) => onSelect(target)}
          onSelect={(objectType) =>
            onSelect({
              type: "objectType",
              id: objectType.id,
              payload: objectType
            })
          }
          onRefresh={onRefresh}
          onOpenBlueprintImport={() => setBlueprintImportOpen(true)}
        />
        {authorization.edit && blueprintImportOpen && projectContext?.id ? (
          <OntologyAsyncBoundary><OntologyBlueprintImportDialog
            existingLinkTypes={allLinks}
            existingObjectTypes={catalog?.canonicalObjectTypes ?? []}
            existingSourceMappings={catalog?.sourceMappings ?? []}
            pendingLinkTypeIds={pendingLinkTypeIds}
            pendingObjectTypeIds={pendingObjectTypeIds}
            projectId={projectContext.id}
            saving={saving}
            onClose={() => setBlueprintImportOpen(false)}
            onImport={onImportOntologyBlueprint}
          /></OntologyAsyncBoundary>
        ) : null}
        {actionTypeCreateDialog}
        {auxiliaryResourceEditor}
      </>
    );
  }

  return (
    <>
        <OntologyAsyncBoundary><ObjectTypeDetail
          branchId={ontologyBranchId}
          canEdit={authorization.edit}
          canManageDefinitionAccess={authorization.manageDefinitionAccess}
          canManageObjectSecurity={authorization.manageObjectSecurity}
          objectType={selectedObjectType}
          publishedObjectTypes={publishedOntology?.objectTypes ?? []}
          projectId={projectContext?.id ?? selectedObjectType.projectId ?? null}
        aipControl={aipControl}
        links={data.links ?? []}
        actionTypes={actionTypes}
        dataSources={data.dataSources ?? []}
        sourceMappings={sourceMappings}
        queryPatterns={data.queryPatterns ?? []}
          registry={data}
          workingStates={workingStates}
        runtime={runtime}
        saving={saving}
        activeTab={objectDetailTab}
        onTabChange={onObjectDetailTabChange}
        onDelete={onDeleteObjectType}
        onCreateActionType={onCreateActionType}
        onSaveConfig={onSaveObjectConfig}
        onSaveInterfaceDraft={onSaveAuxiliaryResourceDraft}
        onRefreshDrafts={onRefreshDrafts}
        onOpenReviewDraft={onOpenReviewDraft}
        onSelect={onSelect}
        onNavigate={onNavigate}
      /></OntologyAsyncBoundary>
      {actionTypeCreateDialog}
      {auxiliaryResourceEditor}
    </>
  );
}
function OntologyObjectTypeCatalog({
  canEdit,
  actionRegistryLoaded,
  actionTypes,
  allLinks,
  data,
  logicFunctions,
  sourceMappings,
  onRefreshWorkingCatalog,
  focusedSourceMappingId,
  healthIssues,
  healthState,
  projectId,
  branchId,
  query,
  refreshing,
  preferredResourceCategory,
  resourceCategory,
  onCreateResource,
  onSelectAction,
  onSelectFunction,
  onSelectResource,
  onFocusSourceMapping,
  onOpenSourcePromotion,
  onSelectHealthResource,
  onSelect,
  onRefresh,
  onOpenBlueprintImport
}: {
  canEdit: boolean;
  actionRegistryLoaded: boolean;
  actionTypes: ActionType[];
  allLinks: NonNullable<OntologyRegistryResponse["links"]>;
  data: OntologyRegistryResponse;
  logicFunctions: LogicFunctionDefinition[];
  sourceMappings: OntologySourceMapping[];
  onRefreshWorkingCatalog?: () => void;
  focusedSourceMappingId: string | null;
  healthIssues: OntologyCatalogHealthIssue[];
  healthState: OntologyHealthState;
  projectId?: string;
  branchId: string;
  query: string;
  refreshing: boolean;
  preferredResourceCategory: OntologyResourceCategory | null;
  resourceCategory: OntologyResourceCategory | null;
  onCreateResource: (kind: OntologyAuxiliaryResourceEditorKind) => void;
  onSelectAction: (actionType: ActionType) => void;
  onSelectFunction: (definition: LogicFunctionDefinition) => void;
  onSelectResource: (entry: OntologyCatalogEntry) => void;
  onFocusSourceMapping: (mapping: OntologySourceMapping) => void;
  onOpenSourcePromotion: (workingStateId: string) => void;
  onSelectHealthResource: (selection: NonNullable<Selection>) => void;
  onSelect: (objectType: ObjectType) => void;
  onRefresh: () => void;
  onOpenBlueprintImport: () => void;
}) {
  const i18n = useI18n();
  const [catalogSearchOpen, setCatalogSearchOpen] = useState(false);
  const [catalogSearchQuery, setCatalogSearchQuery] = useState("");
  const [objectStatusFilter, setObjectStatusFilter] = useState<"all" | "ready" | "planned" | "draft" | "in_review">("all");
  const [objectBackingFilter, setObjectBackingFilter] = useState<"all" | "backed" | "multi" | "unbacked">("all");
  const [objectIndexFilter, setObjectIndexFilter] = useState<"all" | "ready" | "indexing" | "stale" | "unavailable">("all");
  useEffect(() => {
    setCatalogSearchOpen(false);
    setCatalogSearchQuery("");
  }, [resourceCategory]);
  const effectiveCatalogQuery = [query.trim(), catalogSearchQuery.trim()].filter(Boolean).join(" ");
  const isSearching = Boolean(effectiveCatalogQuery);
  const { objectTypes, definitionsById } = useMemo(() => {
    const definitions = ontologyCatalogObjectDefinitions(data.objectTypes, projectId);
    const byId = new Map<string, ObjectType[]>();
    for (const definition of definitions) {
      const siblings = byId.get(definition.id);
      if (siblings) siblings.push(definition);
      else byId.set(definition.id, [definition]);
    }
    return { objectTypes: definitions, definitionsById: byId };
  }, [data.objectTypes, projectId]);
  const visibleObjectTypes = filterOntologyObjectTypes(
    objectTypes.filter((objectType) => matchesQuery(effectiveCatalogQuery, objectType)),
    { backing: objectBackingFilter, index: objectIndexFilter, status: objectStatusFilter }
  );
  const visibleSourceMappings = sourceMappings.filter((mapping) =>
    mapping.id === focusedSourceMappingId || matchesQuery(effectiveCatalogQuery, mapping));
  const propertyEntries = ontologyPropertyEntries(objectTypes, i18n).filter((entry) => matchesQuery(effectiveCatalogQuery, entry));
  const linkEntries = ontologyLinkEntries(allLinks, i18n).filter((entry) => matchesQuery(effectiveCatalogQuery, entry));
  const sharedPropertyEntries = ontologySharedPropertyEntries(data.sharedProperties ?? [], i18n).filter((entry) => matchesQuery(effectiveCatalogQuery, entry));
  const groupEntries = ontologyGroupEntries(data.groups ?? [], i18n).filter((entry) => matchesQuery(effectiveCatalogQuery, entry));
  const interfaceEntries = ontologyInterfaceEntries(data.interfaces ?? [], i18n).filter((entry) => matchesQuery(effectiveCatalogQuery, entry));
  const valueTypeEntries = ontologyValueTypeEntries(data.valueTypes ?? [], i18n).filter((entry) => matchesQuery(effectiveCatalogQuery, entry));
  const ontologyCodeEntries = ontologyCodeRepositoryEntries(data.ontologyCodeRepositories ?? [], i18n).filter((entry) =>
    matchesQuery(effectiveCatalogQuery, entry)
  );
  const visibleFunctions = logicFunctions.filter((definition) => matchesQuery(effectiveCatalogQuery, definition));
  const showCategory = (category: OntologyResourceCategory, count: number) =>
    resourceCategory === category || (resourceCategory === null && count > 0);
  const showObjects = showCategory("objectTypes", visibleObjectTypes.length);
  const showSourceMappings = resourceCategory === "sourceMappings";
  const showHealth = resourceCategory === "health";
  const findHealthResource = (issue: OntologyCatalogHealthIssue) => ontologyHealthIssueResourceSelection({
    actionTypes,
    functions: logicFunctions,
    interfaces: data.interfaces ?? [],
    issue,
    links: allLinks,
    objectTypes: data.objectTypes
  });
  const showProperties = showCategory("properties", propertyEntries.length);
  const showLinks = showCategory("linkTypes", linkEntries.length);
  const showSharedProperties = showCategory("sharedProperties", sharedPropertyEntries.length);
  const showActions = showCategory("actionTypes", actionTypes.length);
  const showGroups = showCategory("groups", groupEntries.length);
  const showInterfaces = showCategory("interfaces", interfaceEntries.length);
  const showFunctions = showCategory("functions", visibleFunctions.length);
  const showValueTypes = showCategory("valueTypes", valueTypeEntries.length);
  const showOntologyCode = showCategory("ontologyCode", ontologyCodeEntries.length);
  const isObjectFiltered = isSearching || objectStatusFilter !== "all" || objectBackingFilter !== "all" || objectIndexFilter !== "all";
  const objectRows = visibleObjectTypes.map((objectType) => ({
    objectType,
    row: buildOntologyCatalogRowModel({ i18n, links: allLinks, objectType, objectTypes: definitionsById.get(objectType.id), projectId })
  }));
  const readyObjectCount = objectRows.filter(({ row }) => row.status === "ready").length;
  const backingSourceCount = new Set(visibleObjectTypes.flatMap(({ dataSources }) => dataSources ?? [])).size;
  const linkTypeCount = new Set(objectRows.flatMap(({ row }) => row.relatedLinkKeys)).size;
  const catalogHeaderActions = (
    <div className="ontology-discover__actions">
      {!resourceCategory || resourceCategory === "objectTypes" ? (
        <div className="ontology-object-catalog__filters">
          <div className="ontology-object-catalog__filter">
            <span aria-hidden="true">{i18n.t("table.status")}</span>
            <HTMLSelect
              aria-label={i18n.t("table.status")}
              fill
              value={objectStatusFilter}
              onChange={(event) => setObjectStatusFilter(event.currentTarget.value as typeof objectStatusFilter)}
            >
              <option value="all">{i18n.t("common.all")}</option>
              {(["ready", "planned", "draft", "in_review"] as const).map((status) => <option key={status} value={status}>{i18n.status(status)}</option>)}
            </HTMLSelect>
          </div>
          <div className="ontology-object-catalog__filter">
            <span aria-hidden="true">{i18n.t("detail.backingDatasource")}</span>
            <HTMLSelect
              aria-label={i18n.t("detail.backingDatasource")}
              fill
              value={objectBackingFilter}
              onChange={(event) => setObjectBackingFilter(event.currentTarget.value as typeof objectBackingFilter)}
            >
              <option value="all">{i18n.t("common.all")}</option>
              <option value="backed">{i18n.t("detail.backingDatasource")}</option>
              <option value="multi">{i18n.t("ontology.datasources")}: 2+</option>
              <option value="unbacked">{i18n.t("common.none")}</option>
            </HTMLSelect>
          </div>
          <div className="ontology-object-catalog__filter">
            <span aria-hidden="true">{i18n.t("detail.indexStatus")}</span>
            <HTMLSelect
              aria-label={i18n.t("detail.indexStatus")}
              fill
              value={objectIndexFilter}
              onChange={(event) => setObjectIndexFilter(event.currentTarget.value as typeof objectIndexFilter)}
            >
              <option value="all">{i18n.t("common.all")}</option>
              {(["ready", "indexing", "stale", "unavailable"] as const).map((status) => (
                <option key={status} value={status}>{i18n.t(`ontology.objectIndex.${status}`)}</option>
              ))}
            </HTMLSelect>
          </div>
        </div>
      ) : null}
      {catalogSearchOpen ? (
        <InputGroup
          autoFocus
          aria-label={`${i18n.t("common.search")} ${resourceCategory ? categoryTitle(resourceCategory, i18n) : i18n.t("ontology.title")}`}
          leftIcon="search"
          placeholder={i18n.t("common.search")}
          rightElement={
            catalogSearchQuery ? <Button aria-label={i18n.t("common.clearSearch")} icon="cross" minimal onClick={() => setCatalogSearchQuery("")} /> : undefined
          }
          value={catalogSearchQuery}
          onChange={(event) => setCatalogSearchQuery(event.currentTarget.value)}
        />
      ) : null}
      {canEdit ? <Button small icon="import" text={i18n.t("ontology.import.action")} disabled={!projectId} onClick={onOpenBlueprintImport} /> : null}
      <Button
        active={catalogSearchOpen}
        small
        minimal
        icon="search"
        text={i18n.t("common.search")}
        onClick={() => {
          setCatalogSearchOpen((current) => !current);
          if (catalogSearchOpen) setCatalogSearchQuery("");
        }}
      />
    </div>
  );
  return (
    <div className="ontology-object-catalog">
      {!resourceCategory ? (
      <div className="ontology-discover__toolbar">
        <div className="ontology-discover__heading">
            {query.trim() ? (
              <span className="ontology-discover__meta">
                <small>{query.trim()}</small>
          </span>
            ) : null}
        </div>
        {catalogHeaderActions}
      </div>
      ) : null}
      {showSourceMappings ? (
        <OntologySourceMappingsPanel
          key={JSON.stringify([projectId, branchId])}
          branchId={branchId}
          canEdit={canEdit}
          dataSources={data.dataSources}
          sourceMappings={visibleSourceMappings}
          isSearching={isSearching}
          focusedMappingId={focusedSourceMappingId}
          objectTypes={data.objectTypes}
          projectId={projectId}
          headerActions={catalogHeaderActions}
          onPromotionCreated={workingStateId => {
            if (branchId !== "main") onRefreshWorkingCatalog?.();
            onOpenSourcePromotion(workingStateId);
          }}
        />
      ) : null}
      {showHealth ? (
        <OntologyHealthPanel
          key={JSON.stringify([projectId, branchId])}
          canEdit={canEdit}
          healthIssues={healthIssues}
          healthState={healthState}
          sourceMappings={sourceMappings}
          projectId={projectId}
          query={effectiveCatalogQuery}
          headerActions={resourceCategory === "health" ? catalogHeaderActions : undefined}
          onOpenSourceMapping={onFocusSourceMapping}
          canOpenResource={(issue) => Boolean(findHealthResource(issue))}
          onOpenResource={(issue) => {
            const target = findHealthResource(issue);
            if (target) onSelectHealthResource(target);
          }}
        />
      ) : null}
      {showObjects ? (
        <div
          className="ontology-object-catalog__ordered-section"
          style={{
            order: ontologyCatalogSectionOrder("objectTypes", preferredResourceCategory)
          }}
        >
          <Panel
            className="ontology-object-catalog__summary"
            icon="cube"
            title={
              <span className="ontology-resource-panel-title">
                {i18n.t("managerNav.objectTypes")}
                <Tag minimal>{i18n.number(visibleObjectTypes.length)}</Tag>
              </span>
            }
            headingDescription={i18n.t("catalog.canonicalObjectTypesDescription")}
            headingAccessory={resourceCategory === "objectTypes" ? catalogHeaderActions : undefined}
          >
            <div className="ontology-object-catalog__metrics">
              <div>
                <strong>{i18n.number(readyObjectCount)}</strong>
                <small>{i18n.status("ready")}</small>
              </div>
              <div>
                <strong>{i18n.number(backingSourceCount)}</strong>
                <small>{i18n.t("detail.backingDatasource")}</small>
              </div>
              <div>
                <strong>{i18n.number(linkTypeCount)}</strong>
                <small>{i18n.t("managerNav.linkTypes")}</small>
              </div>
            </div>
          </Panel>
          <div className="ontology-object-catalog__grid">
            {objectRows.map(({ objectType, row }) => {
              return (
                <button className="ontology-object-row" key={ontologyScopedResourceKey(objectType)} onClick={() => onSelect(objectType)} type="button">
                  <span className="ontology-object-row__identity">
                    <span className="ontology-object-row__icon">
                      <Icon icon="cube" />
                    </span>
                  </span>
                  <span className="ontology-object-row__description">
                    <strong>{row.displayName}</strong>
                    <code>{objectType.id}</code>
                    {row.sourceLabel ? <small className="ontology-object-row__source" title={row.sourceLabel}>{row.sourceLabel}</small> : null}
                    <small>{row.description}</small>
                  </span>
                  <Tag minimal intent={statusIntent(row.status)}>
                    {i18n.status(row.status)}
                  </Tag>
                  <span className="ontology-object-row__stats">
                    <small>{row.propertyLabel}</small>
                    <small>{row.linkLabel}</small>
                    <small>{row.sampleLabel}</small>
                  </span>
                </button>
              );
            })}
          </div>
          {!objectRows.length ? (
            <EmptyState
              title={i18n.t(isObjectFiltered ? "ontology.catalog.noSearchResults" : "ontology.noObjects")}
              description={i18n.t(isObjectFiltered ? "ontology.catalog.noSearchResultsDescription" : "ontology.noObjectsDescription")}
            />
          ) : null}
        </div>
      ) : null}
      {showProperties ? (
        <OntologyCatalogEntrySection
          entries={propertyEntries}
          icon="properties"
          isSearching={isSearching}
          title={i18n.t("managerNav.properties")}
          headerActions={resourceCategory === "properties" ? catalogHeaderActions : undefined}
          onSelect={onSelectResource}
        />
      ) : null}
      {showLinks ? (
        <div
          className="ontology-object-catalog__ordered-section"
          style={{
            order: ontologyCatalogSectionOrder("linkTypes", preferredResourceCategory)
          }}
        >
          <OntologyCatalogEntrySection
            entries={linkEntries}
            icon="link"
            isSearching={isSearching}
            title={i18n.t("managerNav.linkTypes")}
            headerActions={resourceCategory === "linkTypes" ? catalogHeaderActions : undefined}
            createLabel={i18n.t("ontology.linkWizard.title")}
            onCreate={canEdit && resourceCategory === "linkTypes" ? () => onCreateResource("linkType") : undefined}
            onSelect={onSelectResource}
          />
        </div>
      ) : null}
      {showSharedProperties ? (
        <OntologyCatalogEntrySection
          entries={sharedPropertyEntries}
          icon="globe-network"
          isSearching={isSearching}
          title={i18n.t("managerNav.sharedProperties")}
          headerActions={resourceCategory === "sharedProperties" ? catalogHeaderActions : undefined}
          createLabel={`${i18n.t("common.new")} ${i18n.t("managerNav.sharedProperties")}`}
          onCreate={canEdit && resourceCategory === "sharedProperties" ? () => onCreateResource("sharedProperty") : undefined}
          onSelect={onSelectResource}
        />
      ) : null}
      {showActions ? (
        <div
          className="ontology-object-catalog__ordered-section"
          style={{
            order: ontologyCatalogSectionOrder("actionTypes", preferredResourceCategory)
          }}
        >
          <ActionTypeRegistryPanel
            actionTypes={actionTypes}
            query={effectiveCatalogQuery}
            headerActions={resourceCategory === "actionTypes" ? catalogHeaderActions : undefined}
            registryLoaded={actionRegistryLoaded}
            refreshing={refreshing}
            onRefresh={onRefresh}
            onSelectAction={onSelectAction}
          />
        </div>
      ) : null}
      {showGroups ? (
        <OntologyCatalogEntrySection
          entries={groupEntries}
          icon="folder-close"
          isSearching={isSearching}
          title={i18n.t("managerNav.groups")}
          headerActions={resourceCategory === "groups" ? catalogHeaderActions : undefined}
          createLabel={`${i18n.t("common.new")} ${i18n.t("managerNav.groups")}`}
          onCreate={canEdit && resourceCategory === "groups" ? () => onCreateResource("group") : undefined}
          onSelect={onSelectResource}
        />
      ) : null}
      {showInterfaces ? (
        <OntologyCatalogEntrySection
          entries={interfaceEntries}
          icon="diagram-tree"
          isSearching={isSearching}
          title={i18n.t("managerNav.interfaces")}
          headerActions={resourceCategory === "interfaces" ? catalogHeaderActions : undefined}
          createLabel={`${i18n.t("common.new")} ${i18n.t("managerNav.interfaces")}`}
          onCreate={canEdit && resourceCategory === "interfaces" ? () => onCreateResource("interface") : undefined}
          onSelect={onSelectResource}
        />
      ) : null}
      {showFunctions ? (
        <div
          className="ontology-object-catalog__ordered-section"
          style={{
            order: ontologyCatalogSectionOrder("functions", preferredResourceCategory)
          }}
        >
          <section className="ontology-object-catalog__functions" aria-label={i18n.t("ontology.functions")}>
            <Panel
              className="ontology-resource-header-bar"
              icon="function"
              title={
                <span className="ontology-resource-panel-title">
                  {i18n.t("ontology.functions")}
                  <Tag minimal>{i18n.number(visibleFunctions.length)}</Tag>
                </span>
              }
              headingAccessory={resourceCategory === "functions" ? catalogHeaderActions : undefined}
            >
              {null}
            </Panel>
            <div className="ontology-object-catalog__grid">
              {visibleFunctions.map((definition) => {
                const row = buildFunctionCatalogRowModel({ definition, i18n });
                return (
                  <button className="ontology-object-row ontology-function-row" key={definition.id} onClick={() => onSelectFunction(definition)} type="button">
                    <Icon icon="function" />
                    <span>
                      <strong>{row.displayName}</strong>
                      <small>{row.description}</small>
                    </span>
                    <span className="ontology-action-row__badges">
                      <Tag minimal intent={statusIntent(row.status)}>
                        {i18n.status(row.status)}
                      </Tag>
                      <Tag className="ontology-function-row__version" minimal title={row.versionLabel}>
                        {row.versionLabel}
                      </Tag>
                    </span>
                    <span className="ontology-object-row__stats">
                      <small>{row.inputLabel}</small>
                      <small>{row.outputLabel}</small>
                      <small>{row.objectLabel}</small>
                      <small>{row.surfaceLabel}</small>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      ) : null}
      {resourceCategory === "functions" && visibleFunctions.length === 0 ? (
        <EmptyState
          title={i18n.t(isSearching ? "ontology.functionSearchNoResults" : "ontology.functions")}
          description={i18n.t(isSearching ? "ontology.functionSearchNoResultsDescription" : "ontology.auxEditor.emptyCategory")}
        />
      ) : null}
      {showValueTypes ? (
        <OntologyCatalogEntrySection
          entries={valueTypeEntries}
          icon="numbered-list"
          isSearching={isSearching}
          title={i18n.t("managerNav.valueTypes")}
          headerActions={resourceCategory === "valueTypes" ? catalogHeaderActions : undefined}
          createLabel={`${i18n.t("common.new")} ${i18n.t("managerNav.valueTypes")}`}
          onCreate={canEdit && resourceCategory === "valueTypes" ? () => onCreateResource("valueType") : undefined}
          onSelect={onSelectResource}
        />
      ) : null}
      {showOntologyCode ? (
        <OntologyCatalogEntrySection
          entries={ontologyCodeEntries}
          icon="code"
          isSearching={isSearching}
          title={i18n.t("createMenu.ontologyCode.title")}
          headerActions={resourceCategory === "ontologyCode" ? catalogHeaderActions : undefined}
          createLabel={`${i18n.t("common.new")} ${i18n.t("createMenu.ontologyCode.title")}`}
          onCreate={canEdit && resourceCategory === "ontologyCode" ? () => onCreateResource("ontologyCode") : undefined}
          onSelect={onSelectResource}
        />
      ) : null}
      {!resourceCategory &&
      !showObjects &&
      !showProperties &&
      !showLinks &&
      !showSharedProperties &&
      !showActions &&
      !showGroups &&
      !showInterfaces &&
      !showFunctions &&
      !showValueTypes &&
      !showOntologyCode ? (
        <EmptyState
          title={i18n.t(isSearching ? "ontology.catalog.noSearchResults" : "ontology.noObjects")}
          description={i18n.t(isSearching ? "ontology.catalog.noSearchResultsDescription" : "ontology.noObjectsDescription")}
        />
      ) : null}
    </div>
  );
}

function ontologyCatalogSectionOrder(category: "objectTypes" | "actionTypes" | "functions" | "linkTypes", preferred: OntologyResourceCategory | null): number {
  if (!preferred) return 10;
  const order = [preferred, "objectTypes", "actionTypes", "functions", "linkTypes"].filter((item, index, values) => values.indexOf(item) === index);
  const index = order.indexOf(category);
  return index < 0 ? 10 : index + 1;
}

function OntologyCatalogEntrySection({
  entries,
  icon,
  isSearching,
  title,
  headerActions,
  createLabel,
  onCreate,
  onSelect
}: {
  entries: OntologyCatalogEntry[];
  icon: string;
  isSearching: boolean;
  title: string;
  headerActions?: ReactNode;
  createLabel?: string;
  onCreate?: () => void;
  onSelect: (entry: OntologyCatalogEntry) => void;
}) {
  const i18n = useI18n();
  return (
    <section className="ontology-object-catalog__resources" aria-label={title}>
      <Panel
        className="ontology-resource-header-bar"
        icon={icon}
        title={
          <span className="ontology-resource-panel-title">
            {title}
            <Tag minimal>{i18n.number(entries.length)}</Tag>
          </span>
        }
        headingAccessory={
          onCreate ? (
            <span className="ontology-resource-header-actions">
              {headerActions}
              <Button icon="plus" intent="primary" small text={createLabel ?? i18n.t("common.new")} onClick={onCreate} />
            </span>
          ) : (
            headerActions
          )
        }
      >
        {null}
      </Panel>
      {!entries.length ? (
        <EmptyState
          title={isSearching ? i18n.t("ontology.catalog.noSearchResults") : title}
          description={i18n.t(isSearching ? "ontology.catalog.noSearchResultsDescription" : "ontology.auxEditor.emptyCategory")}
        />
      ) : null}
      <div className="ontology-object-catalog__grid">
        {entries.map((entry) => (
          <button
            className="ontology-object-row ontology-resource-row"
            key={entry.key ?? `${entry.selectionType}:${entry.id}`}
            onClick={() => onSelect(entry)}
            type="button"
          >
            <Icon icon={entry.icon as never} />
            <span>
              <strong>{entry.title}</strong>
              <small>{entry.description}</small>
            </span>
            <Tag minimal intent={statusIntent(entry.status)}>
              {i18n.status(entry.status)}
            </Tag>
            <span className="ontology-object-row__stats">
              {entry.stats.slice(0, 4).map((stat) => (
                <small key={stat}>{stat}</small>
        ))}
          </span>
          </button>
          ))}
        </div>
    </section>
  );
}
