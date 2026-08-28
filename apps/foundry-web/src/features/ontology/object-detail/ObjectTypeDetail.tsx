import type { ActionType, AipControlSettingsResponse, DataSource, LinkType, ObjectDetailTab, ObjectType, OntologyActionTypeCreateRequest, OntologyRegistryResponse, OntologySourceMapping, PlatformRuntimeResponse, QueryPattern, SectionId, Selection } from "../../../shared/types";
import type { OntologyDiscoverPreferences, OntologyWorkingState } from "#shared/ontology";
import type { OntologyAuxiliaryResourceDraft } from "../../../shared/ontology-auxiliary-resource-model";
import { useEffect, useState } from "react";
import { ObjectActionsTab } from "./ObjectActionsTab";
import { ObjectConfigTab } from "./ObjectConfigTab";
import { ObjectDataTab } from "./ObjectDataTab";
import { ObjectDetailHeader } from "./ObjectDetailHeader";
import { ObjectLinksTab } from "./ObjectLinksTab";
import { ObjectOverviewTab } from "./ObjectOverviewTab";
import { ObjectPropertiesTab } from "./ObjectPropertiesTab";
import { ObjectSecurityTab } from "./ObjectSecurityTab";
import { ObjectSecurityPolicyTesterDialog } from "./ObjectSecurityPolicyTesterDialog";
import { ObjectSecurityPolicyEditorDialog } from "./ObjectSecurityPolicyEditorDialog";
import { ObjectUsageTab } from "./ObjectUsageTab";
import { ObjectViewsTab } from "./ObjectViewsTab";
import { ObjectInterfacesTab } from "./ObjectInterfacesTab";
import { ObjectHistoryTab } from "./ObjectHistoryTab";
import { ProjectOntologyResourceAccessManager } from "../../files/project/ProjectOntologyResourceAccessManager";
import "./ObjectTypeDetail.css";
import { useObjectTypeDetailState } from "./useObjectTypeDetailState";
import { OntologyResourceIconDialog } from "../resource-icon/OntologyResourceIconDialog";
import { apiPost } from "../../../shared/api";
import {
  actionInlineEditEligibility,
  type ActionTypeDefinition
} from "#shared/actions";
import { objectTypeDetailCapabilities } from "./ObjectTypeDetailCapabilities";
import {
  ontologyObjectTypeExplorerPath,
  ontologyObjectTypePermalink
} from "./ObjectTypeDetailNavigation";
import {
  loadOntologyDiscoverPreferences,
  saveOntologyDiscoverPreferences
} from "../overview/OntologyDiscoverClient";
import { useObjectUsageTelemetry } from "./useObjectUsageTelemetry";

export function ObjectTypeDetail({
  canEdit,
  canManageDefinitionAccess = false,
  canManageObjectSecurity,
  objectType,
  projectId,
  aipControl,
  links,
  actionTypes,
  dataSources,
  sourceMappings,
  queryPatterns,
  registry,
  workingStates,
  runtime,
  saving,
  activeTab,
  onTabChange,
  onDelete,
  onCreateActionType,
  onSaveConfig,
  onSaveInterfaceDraft,
  onOpenReviewDraft,
  onSelect,
  onNavigate
}: {
  canEdit: boolean;
  canManageDefinitionAccess?: boolean;
  canManageObjectSecurity: boolean;
  objectType: ObjectType;
  projectId: string | null;
  aipControl: AipControlSettingsResponse | null;
  links: LinkType[];
  actionTypes: ActionType[];
  dataSources: DataSource[];
  sourceMappings: OntologySourceMapping[];
  queryPatterns: QueryPattern[];
  registry: OntologyRegistryResponse;
  workingStates: OntologyWorkingState[];
  runtime: PlatformRuntimeResponse | null;
  saving: boolean;
  activeTab: ObjectDetailTab;
  onTabChange: (tab: ObjectDetailTab) => void;
  onDelete: (objectType: ObjectType) => void;
  onCreateActionType: (request: OntologyActionTypeCreateRequest) => void;
  onSaveConfig: (objectType: ObjectType) => Promise<void>;
  onSaveInterfaceDraft: (draft: OntologyAuxiliaryResourceDraft) => Promise<void>;
  onOpenReviewDraft: (draftId: string) => void;
  onSelect: (selection: Selection) => void;
  onNavigate: (section: SectionId) => void;
}) {
  const [iconDialogOpen, setIconDialogOpen] = useState(false);
  const [securityTesterOpen, setSecurityTesterOpen] = useState(false);
  const [securityEditorOpen, setSecurityEditorOpen] = useState(false);
  const [propertyCreateRequested, setPropertyCreateRequested] = useState(false);
  const [discoverPreferences, setDiscoverPreferences] = useState<OntologyDiscoverPreferences | null>(null);
  const [favoriteSaving, setFavoriteSaving] = useState(false);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);
  const capabilities = objectTypeDetailCapabilities(objectType);
  const objectUsage = useObjectUsageTelemetry({ objectTypeId: objectType.id, projectId });
  const configurationLocked = capabilities.configurationLocked || !canEdit;
  const favorite = discoverPreferences?.favoriteObjectTypeIds.includes(objectType.id) ?? false;
  const managerPermalink = typeof window === "undefined"
    ? ""
    : ontologyObjectTypePermalink(window.location.href, objectType.id, projectId);
  const openCreatePropertyDialog = () => {
    if (!canEdit) return;
    setPropertyCreateRequested(true);
    onTabChange("properties");
  };
  const createAction = () => {
    if (!canEdit) return;
    onCreateActionType({
      kind: "actionType",
      source: "createMenu",
      initialObjectTypeId: objectType.id
    });
  };
  const createLinkType = () => {
    if (!canEdit) return;
    onSelect({
      type: "ontologyCreateRequest",
      id: "linkType",
      payload: {
        kind: "linkType",
        source: "objectOverview",
        initialObjectTypeId: objectType.id
      }
    });
  };
  const inlineEditActions = actionTypes.flatMap((action) => {
    const eligibility = actionInlineEditEligibility({
      ...action,
      parameters: action.parameters ?? []
    } as ActionTypeDefinition);
    return eligibility.eligible && eligibility.objectTypeId === objectType.id
      ? [{
          id: action.id,
          title: action.title || action.name || action.id,
          editablePropertyIds: eligibility.editablePropertyIds
        }]
      : [];
  });
  useEffect(() => {
    if (!projectId) return;
    void apiPost(
      `/api/ontology/discover/recent?projectId=${encodeURIComponent(projectId)}`,
      { projectId, objectTypeId: objectType.id }
    ).catch(() => undefined);
  }, [objectType.id, projectId]);
  useEffect(() => {
    if (!canEdit) {
      setIconDialogOpen(false);
      setPropertyCreateRequested(false);
    }
    if (!canManageObjectSecurity) {
      setSecurityEditorOpen(false);
      setSecurityTesterOpen(false);
    }
  }, [canEdit, canManageObjectSecurity]);
  useEffect(() => {
    let cancelled = false;
    setDiscoverPreferences(null);
    setFavoriteError(null);
    if (!projectId) return;
    void loadOntologyDiscoverPreferences(projectId)
      .then((response) => {
        if (!cancelled) setDiscoverPreferences(response.preferences);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setFavoriteError(error instanceof Error ? error.message : "Discover preferences are unavailable");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [objectType.id, projectId]);

  async function toggleFavorite() {
    if (!discoverPreferences || favoriteSaving) return;
    const next: OntologyDiscoverPreferences = {
      ...discoverPreferences,
      favoriteObjectTypeIds: favorite
        ? discoverPreferences.favoriteObjectTypeIds.filter((id) => id !== objectType.id)
        : [...discoverPreferences.favoriteObjectTypeIds, objectType.id]
    };
    setFavoriteSaving(true);
    setFavoriteError(null);
    try {
      const response = await saveOntologyDiscoverPreferences(next);
      setDiscoverPreferences(response.preferences);
    } catch (error) {
      setFavoriteError(error instanceof Error ? error.message : "Failed to save favorite");
    } finally {
      setFavoriteSaving(false);
    }
  }

  function openInObjectExplorer() {
    if (!capabilities.canOpenObjectExplorer || typeof window === "undefined") return;
    const path = ontologyObjectTypeExplorerPath(
      window.location.href,
      objectType.id,
      projectId
    );
    window.history.replaceState(window.history.state, "", path);
    onNavigate("objectExplorer");
  }
  const {
    actionRows,
    approvalActionCount,
    backingDatasources,
    configChanged,
    configForm,
    configSaveDisabled,
    configuredProperties,
    displayName,
    editableObjectType,
    generatedActionCount,
    i18n,
    mappedColumnCount,
    properties,
    propertyEditorOpen,
    relatedLinks,
    relatedPatterns,
    requiredPropertyCount,
    objectCountLabel,
    selectedProperty,
    sourceColumns,
    validationItems,
    validationStatus,
    closePropertyEditor,
    copyConditionalFormatting,
    createProperty,
    deleteProperty,
    automapProperties,
    mapPropertyToSourceField,
    openPropertyEditor,
    resetConfigForm,
    saveConfigDraft,
    selectProperty,
    updateProperty,
    updateConfigForm
  } = useObjectTypeDetailState({
    objectType,
    links,
    actionTypes,
    dataSources,
    sourceMappings,
    queryPatterns,
    registryValidation: registry.configuration.validation,
    activeTab,
    configurationLocked,
    onTabChange,
    onSaveConfig
  });

  return (
    <section className={activeTab === "properties" ? "object-detail-main property-mode" : "object-detail-main"}>
      {activeTab !== "properties" && activeTab !== "data" ? (
        <ObjectDetailHeader
          apiName={objectType.id}
          changed={configChanged}
          displayName={displayName}
          icon={objectType.icon}
          iconColor={objectType.iconColor}
          i18n={i18n}
          objectCountLabel={objectCountLabel}
          saving={saving}
          deleteDisabled={!canEdit || capabilities.deleteMode === "unavailable"}
          deleteLabel={i18n.t(capabilities.deleteLabelKey)}
          favorite={favorite}
          favoriteDisabled={!projectId || !discoverPreferences}
          favoriteError={favoriteError}
          favoriteSaving={favoriteSaving}
          managerPermalink={managerPermalink}
          objectExplorerDisabled={!capabilities.canOpenObjectExplorer}
          saveDisabled={configSaveDisabled}
          saveDisabledReason={configurationLocked
            ? i18n.t("detail.inReviewConfigLocked")
            : undefined}
          validationStatus={validationStatus}
          onDelete={() => onDelete(objectType)}
          onEditIcon={() => { if (canEdit) setIconDialogOpen(true); }}
          onOpenObjectExplorer={openInObjectExplorer}
          onReset={resetConfigForm}
          onSave={saveConfigDraft}
          onShowValidation={() => onTabChange("config")}
          onToggleFavorite={() => void toggleFavorite()}
        />
      ) : null}

      {activeTab === "config" ? (
        <ObjectConfigTab
          changed={configChanged}
          form={configForm}
          i18n={i18n}
          links={relatedLinks}
          properties={configuredProperties}
          saving={saving}
          locked={configurationLocked}
          lockedReason={configurationLocked
            ? i18n.t("detail.inReviewConfigLocked")
            : undefined}
          saveDisabled={configSaveDisabled}
          validationItems={validationItems}
          validationStatus={validationStatus}
          onChange={updateConfigForm}
          onReset={resetConfigForm}
          onSave={saveConfigDraft}
        />
      ) : null}

      {activeTab === "overview" ? (
        <ObjectOverviewTab
          canEdit={canEdit}
          actionRows={actionRows}
          approvalActionCount={approvalActionCount}
          backingDatasources={backingDatasources}
          configuredProperties={configuredProperties}
          displayName={displayName}
          generatedActionCount={generatedActionCount}
          i18n={i18n}
          objectType={editableObjectType}
          relatedLinks={relatedLinks}
          relatedPatterns={relatedPatterns}
          requiredPropertyCount={requiredPropertyCount}
          saving={saving}
          telemetry={objectUsage.telemetry}
          telemetryError={objectUsage.error}
          telemetryLoading={objectUsage.loading}
          validationStatus={validationStatus}
          onCreateAction={createAction}
          onCreateLinkType={createLinkType}
          onCreateProperty={openCreatePropertyDialog}
          onOpenProperty={(propertyId) => {
            selectProperty(propertyId);
            openPropertyEditor();
            onTabChange("properties");
          }}
          onOpenUsage={() => onTabChange("usage")}
          onSelect={onSelect}
        />
      ) : null}

      {activeTab === "properties" ? (
        <ObjectPropertiesTab
          changed={configChanged}
          configForm={configForm}
          configuredPropertyCount={configuredProperties.length}
          aipControl={aipControl}
          displayName={displayName}
          editorOpen={propertyEditorOpen}
          i18n={i18n}
          mappedColumnCount={mappedColumnCount}
          inlineEditActions={inlineEditActions}
          properties={properties}
          sharedProperties={registry.sharedProperties ?? []}
          objectCountLabel={objectCountLabel}
          saveDisabled={configSaveDisabled}
          saving={saving}
          selectedProperty={selectedProperty}
          sourceColumns={sourceColumns}
          valueTypes={registry.valueTypes ?? []}
          createDialogRequested={propertyCreateRequested}
          onCloseEditor={closePropertyEditor}
          onConfigChange={updateConfigForm}
          onCopyConditionalFormatting={copyConditionalFormatting}
          onCreateProperty={createProperty}
          onCreateDialogRequestHandled={() => setPropertyCreateRequested(false)}
          onDeleteProperty={deleteProperty}
          onAutomapProperties={automapProperties}
          onMapProperty={mapPropertyToSourceField}
          onOpenEditor={openPropertyEditor}
          onReset={resetConfigForm}
          onSave={saveConfigDraft}
          onSelectProperty={selectProperty}
          onUpdateProperty={updateProperty}
        />
      ) : null}

      {activeTab === "objectViews" ? (
        <ObjectViewsTab
          form={configForm}
          i18n={i18n}
          properties={configuredProperties}
          saving={saving}
          onChange={updateConfigForm}
        />
      ) : null}

      {activeTab === "actions" ? (
        <ObjectActionsTab
          canEdit={canEdit}
          actionRows={actionRows}
          approvalActionCount={approvalActionCount}
          generatedActionCount={generatedActionCount}
          i18n={i18n}
          saving={saving}
          onCreateAction={createAction}
          onSelect={onSelect}
        />
      ) : null}

      {activeTab === "links" ? (
        <ObjectLinksTab
          i18n={i18n}
          objectType={editableObjectType}
          relatedLinks={relatedLinks}
          onSelect={onSelect}
        />
      ) : null}

      {activeTab === "interfaces" ? (
        <ObjectInterfacesTab
          actionTypes={actionTypes}
          objectType={editableObjectType}
          projectBinding={projectId ? { projectId } : undefined}
          registry={registry}
          saving={saving}
          onSaveDraft={onSaveInterfaceDraft}
        />
      ) : null}

      {activeTab === "data" ? (
        <ObjectDataTab
          backingDatasources={backingDatasources}
          dataSources={dataSources}
          displayName={displayName}
          editsAllowed={canEdit && editableObjectType.sourceBlueprint?.manualEditsAllowed !== false}
          i18n={i18n}
          objectIndex={registry.objectIndex}
          objectType={editableObjectType}
          projectId={projectId}
          onSaveConfig={onSaveConfig}
          properties={configuredProperties}
          saving={saving}
          sourceMappings={sourceMappings}
        />
      ) : null}

      {activeTab === "usage" ? (
        <ObjectUsageTab
          actionRows={actionRows}
          i18n={i18n}
          objectType={editableObjectType}
          projectId={projectId}
          relatedLinks={relatedLinks}
          relatedPatterns={relatedPatterns}
          telemetry={objectUsage.telemetry}
          telemetryError={objectUsage.error}
          telemetryLoading={objectUsage.loading}
          onSelect={onSelect}
        />
      ) : null}

      {activeTab === "security" ? (
        <ObjectSecurityTab
          definitionAccess={canManageDefinitionAccess && projectId ? (
              <ProjectOntologyResourceAccessManager
                projectId={projectId}
                resourceId={objectType.id}
                resourceKind="object_type"
                resourceLabel={displayName}
              />
          ) : undefined}
          i18n={i18n}
          objectType={editableObjectType}
          onEditPolicies={!configurationLocked && canManageObjectSecurity ? () => setSecurityEditorOpen(true) : undefined}
          onTestPolicies={canManageObjectSecurity ? () => setSecurityTesterOpen(true) : undefined}
        />
      ) : null}

      {activeTab === "history" ? (
        <ObjectHistoryTab
          canEdit={canEdit}
          objectType={editableObjectType}
          projectId={projectId}
          workingStates={workingStates}
          onOpenReviewDraft={onOpenReviewDraft}
        />
      ) : null}

      <ObjectSecurityPolicyEditorDialog
        busy={saving}
        i18n={i18n}
        isOpen={canManageObjectSecurity && securityEditorOpen}
        objectType={editableObjectType}
        onClose={() => setSecurityEditorOpen(false)}
        onSave={(security) => {
          setSecurityEditorOpen(false);
          onSaveConfig({ ...editableObjectType, security });
        }}
      />

      <ObjectSecurityPolicyTesterDialog
        i18n={i18n}
        isOpen={canManageObjectSecurity && securityTesterOpen}
        objectTypeId={editableObjectType.id}
        projectId={projectId ?? undefined}
        onClose={() => setSecurityTesterOpen(false)}
      />

      <OntologyResourceIconDialog
        defaultIcon="cube"
        defaultIconColor="#2d72d2"
        icon={objectType.icon}
        iconColor={objectType.iconColor}
        isOpen={canEdit && iconDialogOpen}
        onClose={() => setIconDialogOpen(false)}
        onSave={(icon, iconColor) => onSaveConfig({ ...editableObjectType, icon, iconColor })}
      />
    </section>
  );
}
