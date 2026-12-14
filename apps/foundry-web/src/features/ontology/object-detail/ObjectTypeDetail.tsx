import type { ActionType, AipControlSettingsResponse, DataSource, LinkType, ObjectDetailTab, ObjectType, OntologyActionTypeCreateRequest, OntologyRegistryResponse, OntologySourceMapping, PlatformRuntimeResponse, QueryPattern, SaveObjectTypeConfig, SectionId, Selection } from "../../../shared/types";
import { ontologyObjectTypeReference, ontologyResourceBinding, ontologyScopedResourceKey, type OntologyDiscoverPreferences, type OntologyWorkingState } from "#shared/ontology";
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
import { projectBindingFromUnknown } from "../../../shared/project-binding-model";
import "./ObjectTypeDetail.css";
import { useObjectTypeDetailState } from "./useObjectTypeDetailState";
import { OntologyResourceIconDialog } from "../resource-icon/OntologyResourceIconDialog";
import { defaultObjectTypeIconColor } from "../create-object-type/CreateObjectTypeModel";
import {
  actionInlineEditEligibility,
  type ActionTypeDefinition
} from "#shared/actions";
import { objectTypeDetailCapabilities, objectTypeSecurityContext } from "./ObjectTypeDetailCapabilities";
import {
  ontologyObjectTypeExplorerPath,
  ontologyObjectTypePermalink
} from "./ObjectTypeDetailNavigation";
import {
  loadOntologyDiscoverPreferences,
  rememberOntologyDiscoverObject,
  setOntologyDiscoverFavorite
} from "../overview/OntologyDiscoverClient";
import { useObjectUsageTelemetry } from "./useObjectUsageTelemetry";

export function ObjectTypeDetail({
  branchId,
  canEdit,
  canManageDefinitionAccess = false,
  canManageObjectSecurity,
  objectType,
  publishedObjectTypes,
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
  onRefreshDrafts,
  onOpenReviewDraft,
  onSelect,
  onNavigate
}: {
  branchId: string;
  canEdit: boolean;
  canManageDefinitionAccess?: boolean;
  canManageObjectSecurity: boolean;
  objectType: ObjectType;
  publishedObjectTypes: readonly ObjectType[];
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
  onSaveConfig: SaveObjectTypeConfig;
  onSaveInterfaceDraft: (draft: OntologyAuxiliaryResourceDraft) => Promise<void>;
  onRefreshDrafts: () => Promise<void>;
  onOpenReviewDraft: (draftId: string) => void;
  onSelect: (selection: Selection) => void;
  onNavigate: (section: SectionId) => void;
}) {
  const [iconDialogOpen, setIconDialogOpen] = useState(false);
  const [securityDialog, setSecurityDialog] = useState<{ mode: "edit" | "test"; scope: string } | null>(null);
  const [propertyCreateRequested, setPropertyCreateRequested] = useState(false);
  const [discoverPreferences, setDiscoverPreferences] = useState<OntologyDiscoverPreferences | null>(null);
  const [favoriteSaving, setFavoriteSaving] = useState(false);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);
  const capabilities = objectTypeDetailCapabilities(objectType, publishedObjectTypes);
  const discoverReference = ontologyObjectTypeReference(objectType);
  const objectUsage = useObjectUsageTelemetry({ objectType: discoverReference, projectId, branchId });
  const configurationLocked = capabilities.configurationLocked || !canEdit;
  const configurationLockReasonKey = capabilities.configurationLocked ? "detail.inReviewConfigLocked" : undefined;
  const definitionBinding = objectType.projectBinding ?? projectBindingFromUnknown(objectType);
  const objectScopeKey = JSON.stringify([
    projectId, branchId, definitionBinding?.projectId, definitionBinding?.resourceId, definitionBinding?.resourceType, objectType.id
  ]);
  const securityContext = objectTypeSecurityContext(objectType, projectId, registry.objectTypes);
  const securityScope = JSON.stringify([securityContext?.projectId, securityContext?.resourceId, securityContext?.resourceType, branchId, objectType.id]);
  const canEditObjectSecurity = Boolean(securityContext && !configurationLocked && canManageObjectSecurity);
  const canTestObjectSecurity = Boolean(securityContext?.canTestPublishedPolicies && canManageObjectSecurity);
  const activeSecurityDialog = securityDialog?.scope === securityScope ? securityDialog.mode : null;
  const discoverKey = ontologyScopedResourceKey(discoverReference);
  const preferencesInProject = discoverPreferences?.projectId === projectId ? discoverPreferences : null;
  const favorite = preferencesInProject?.favoriteObjectTypes?.some(ref => ontologyScopedResourceKey(ref) === discoverKey) ?? false;
  const managerPermalink = typeof window === "undefined"
    ? ""
    : ontologyObjectTypePermalink(window.location.href, objectType.id, projectId, branchId, definitionBinding);
  const openCreatePropertyDialog = () => {
    if (configurationLocked) return;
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
        initialObjectTypeId: objectType.id,
        projectBinding: projectBindingFromUnknown(objectType)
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
    if (!projectId || !capabilities.canOpenObjectExplorer) return;
    void rememberOntologyDiscoverObject(projectId, discoverReference).catch(() => undefined);
  }, [capabilities.canOpenObjectExplorer, discoverKey, projectId]);
  useEffect(() => {
    if (configurationLocked) {
      setIconDialogOpen(false);
      setPropertyCreateRequested(false);
    }
  }, [configurationLocked]);
  useEffect(() => {
    setSecurityDialog((current) => {
      if (current?.scope !== securityScope) return null;
      if (current.mode === "edit" ? canEditObjectSecurity : canTestObjectSecurity) return current;
      return null;
    });
  }, [canEditObjectSecurity, canTestObjectSecurity, securityScope]);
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
  }, [projectId]);

  async function toggleFavorite() {
    if (!projectId || !preferencesInProject || !capabilities.canOpenObjectExplorer || favoriteSaving) return;
    setFavoriteSaving(true);
    setFavoriteError(null);
    try {
      const response = await setOntologyDiscoverFavorite(projectId, discoverReference, !favorite);
      setDiscoverPreferences(current => current?.projectId === response.preferences.projectId ? response.preferences : current);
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
      projectId ?? definitionBinding?.projectId,
      ontologyResourceBinding(objectType)
    );
    window.history.pushState(window.history.state, "", path);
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
    setAppearanceDraft,
    selectProperty,
    updateProperty,
    updateConfigForm
  } = useObjectTypeDetailState({
    objectType,
    objectScopeKey,
    projectId,
    objectTypes: registry.objectTypes,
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
          icon={editableObjectType.icon}
          iconColor={editableObjectType.iconColor}
          i18n={i18n}
          objectCountLabel={objectCountLabel}
          saving={saving}
          deleteDisabled={!canEdit || capabilities.deleteMode === "unavailable"}
          deleteLabel={i18n.t(capabilities.deleteLabelKey)}
          favorite={favorite}
          favoriteDisabled={!preferencesInProject || !capabilities.canOpenObjectExplorer}
          favoriteError={favoriteError}
          favoriteSaving={favoriteSaving}
          managerPermalink={managerPermalink}
          objectExplorerDisabled={!capabilities.canOpenObjectExplorer}
          saveDisabled={configSaveDisabled}
          saveDisabledReason={configurationLockReasonKey
            ? i18n.t(configurationLockReasonKey)
            : undefined}
          validationStatus={validationStatus}
          onDelete={() => onDelete(objectType)}
          onEditIcon={configurationLocked ? undefined : () => setIconDialogOpen(true)}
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
          lockedReason={configurationLockReasonKey
            ? i18n.t(configurationLockReasonKey)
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
          onCreateProperty={configurationLocked ? undefined : openCreatePropertyDialog}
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
          key={objectScopeKey}
          canEdit={!configurationLocked}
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
          canEdit={!configurationLocked}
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
          canEdit={!configurationLocked}
          objectType={editableObjectType}
          projectBinding={projectId ? { projectId } : undefined}
          registry={registry}
          saving={saving}
          onSaveDraft={onSaveInterfaceDraft}
        />
      ) : null}

      {activeTab === "data" ? (
        <ObjectDataTab
          key={objectScopeKey}
          backingDatasources={backingDatasources}
          branchId={branchId}
          canEdit={!configurationLocked}
          dataSources={dataSources}
          displayName={displayName}
          editsAllowed={editableObjectType.sourceBlueprint?.manualEditsAllowed !== false}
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
          definitionAccess={canManageDefinitionAccess && projectId && securityContext?.projectId === projectId ? (
              <ProjectOntologyResourceAccessManager
                projectId={projectId}
                resourceId={objectType.id}
                resourceKind="object_type"
                resourceLabel={displayName}
              />
          ) : undefined}
          i18n={i18n}
          objectType={editableObjectType}
          onEditPolicies={canEditObjectSecurity ? () => setSecurityDialog({ mode: "edit", scope: securityScope }) : undefined}
          onTestPolicies={canTestObjectSecurity ? () => setSecurityDialog({ mode: "test", scope: securityScope }) : undefined}
        />
      ) : null}

      {activeTab === "history" ? (
        <ObjectHistoryTab
          key={`${projectId ?? ""}:${branchId}:${objectType.id}`}
          branchId={branchId}
          canEdit={canEdit}
          objectType={editableObjectType}
          projectId={projectId}
          workingStates={workingStates}
          onRefreshDrafts={onRefreshDrafts}
          onOpenReviewDraft={onOpenReviewDraft}
        />
      ) : null}

      {activeSecurityDialog === "edit" && canEditObjectSecurity && securityContext ? (
        <ObjectSecurityPolicyEditorDialog
          key={securityScope}
          busy={saving}
          i18n={i18n}
          objectType={editableObjectType}
          projectId={securityContext.projectId}
          onClose={() => setSecurityDialog(null)}
          onSave={(security) => onSaveConfig({ ...editableObjectType, security }, { retainLocalOnFailure: false })}
        />
      ) : null}

      {activeSecurityDialog === "test" && canTestObjectSecurity && securityContext ? (
        <ObjectSecurityPolicyTesterDialog
          key={securityScope}
          i18n={i18n}
          objectTypeId={editableObjectType.id}
          projectId={securityContext.projectId}
          resourceId={securityContext.resourceId}
          resourceType={securityContext.resourceType}
          onClose={() => setSecurityDialog(null)}
        />
      ) : null}

      <OntologyResourceIconDialog
        defaultIcon="cube"
        defaultIconColor={defaultObjectTypeIconColor}
        icon={editableObjectType.icon}
        iconColor={editableObjectType.iconColor}
        isOpen={!configurationLocked && iconDialogOpen}
        onClose={() => setIconDialogOpen(false)}
        saveText={configChanged ? i18n.t("common.done") : undefined}
        onSave={async (icon, iconColor) => {
          const previousIcon = objectType.icon?.trim() || "cube";
          const previousColor = objectType.iconColor?.trim() || defaultObjectTypeIconColor;
          const iconChanged = icon !== previousIcon;
          const colorChanged = iconColor.toLowerCase() !== previousColor.toLowerCase();
          const appearance = iconChanged || colorChanged ? {
            ...(iconChanged ? { icon } : {}),
            ...(colorChanged ? { iconColor } : {})
          } : undefined;
          if (configChanged) {
            setAppearanceDraft(appearance);
            return;
          }
          if (!appearance) return;
          const result = await onSaveConfig({ ...objectType, ...appearance }, { retainLocalOnFailure: false });
          if (result.status === "failed") throw new Error(result.message);
          if (result.status === "scopeChanged") throw new Error(i18n.t("workspace.objectConfigSaveFailed"));
        }}
      />
    </section>
  );
}
