import type {
  OntologyObjectTypeCreationPreviewRequest,
  OntologyObjectTypeCreationPreviewResponse
} from "#shared/ontology";
import { useEffect, useMemo, useRef, useState } from "react";
import type { I18nApi } from "../../../i18n";
import type {
  ActionSubmitterScope,
  ActionSubmitterPrincipal,
  CreateObjectTypeProperty,
  CreateObjectTypeWizardValue,
  DataSource,
  FileExplorerRecord,
  GeneratedActionKind,
  OntologyGroup,
  OntologySourceMapping
} from "../../../shared/types";
import { formatActionObjectName, pluralizeObjectName as pluralizeName } from "../../../shared/ontology-model";
import type { CreateObjectTypeInitialState } from "../../../shared/create-object-type-model";
import { sourceDescription, sourceDisplayName } from "../../../shared/foundry-model";
import {
  buildCreationPreviewRequest,
  buildBackingDatasetSaveDraftUpdate,
  buildProjectBackingDatasetLocations,
  buildGeneratedActionOptions,
  buildStepIssues,
  buildStepValidity,
  buildSubmitterScopeOptions,
  createObjectTypePropertiesFromSourceFields,
  createValueFromPreview,
  datasourceSchemaForObjectType,
  defaultBackingDatasetLocations,
  defaultBackingDatasetName,
  defaultCreateObjectTypePropertiesForName,
  deriveBackingDatasetSaveUpdate,
  deriveNamePreviewStateUpdate,
  defaultGeneratedActionKinds,
  defaultObjectTypeIconColor,
  maxCreateObjectTypeStepIndex,
  normalizeBackingDatasetSaveUpdateForProject,
  normalizeObjectTypeIconColor,
  projectBackingDatasetBase,
  qualifyProjectBackingDatasetLocation,
  selectSubmitterScopeOption,
  slugifyDatasetName,
  slugifyObjectTypeId,
  slugifyPropertyId,
} from "./CreateObjectTypeModel";
import { useCreateObjectTypeCreationPreviewState } from "./useCreateObjectTypeCreationPreviewState";
import { useCreateObjectTypePropertiesState } from "./useCreateObjectTypePropertiesState";
import { useCreateObjectTypeTitlePickerState } from "./useCreateObjectTypeTitlePickerState";

const defaultCreationPreviewEndpoint = "/api/ontology/object-types/creation-preview";

type UseCreateObjectTypeWizardStateArgs = {
  creationPreviewEndpoint?: string;
  dataSources: DataSource[];
  groups: OntologyGroup[];
  projectOptions: FileExplorerRecord[];
  sourceMappings: OntologySourceMapping[];
  submitterPrincipals: ActionSubmitterPrincipal[];
  existingObjectTypeIds?: string[];
  i18n: I18nApi;
  initialState?: CreateObjectTypeInitialState | null;
  initialCreationPreviewSeed: Pick<OntologyObjectTypeCreationPreviewRequest, "name">;
  open: boolean;
  projectContext?: FileExplorerRecord | null;
  onCreate: (value: CreateObjectTypeWizardValue) => void;
};

export function useCreateObjectTypeWizardState({
  creationPreviewEndpoint = defaultCreationPreviewEndpoint,
  dataSources,
  groups,
  projectOptions,
  sourceMappings,
  submitterPrincipals,
  existingObjectTypeIds = [],
  i18n,
  initialState,
  initialCreationPreviewSeed,
  open,
  projectContext,
  onCreate
}: UseCreateObjectTypeWizardStateArgs) {
  const wasOpenRef = useRef(false);
  const [activeStep, setActiveStep] = useState(0);
  const [backingMode, setBackingMode] = useState<CreateObjectTypeWizardValue["backingMode"]>("generated");
  const [datasourceId, setDatasourceId] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState(
    initialState?.projectBinding?.projectId ?? projectContext?.id ?? ""
  );
  const [backingDatasetOpen, setBackingDatasetOpen] = useState(false);
  const [backingDatasetName, setBackingDatasetName] = useState(defaultBackingDatasetName);
  const [backingDatasetTouched, setBackingDatasetTouched] = useState(false);
  const [backingDatasetLocation, setBackingDatasetLocation] = useState("data");
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [permissionRowOpen, setPermissionRowOpen] = useState(false);
  const [permissionDatasetLocation, setPermissionDatasetLocation] = useState("");
  const [name, setName] = useState(i18n.t("objectWizard.defaultName"));
  const [pluralName, setPluralName] = useState(pluralizeName(i18n.t("objectWizard.defaultName")));
  const [pluralNameTouched, setPluralNameTouched] = useState(false);
  const [apiNameTouched, setApiNameTouched] = useState(false);
  const [icon, setIcon] = useState("cube");
  const [iconColor, setIconColor] = useState(defaultObjectTypeIconColor);
  const [developmentStatus, setDevelopmentStatus] = useState<NonNullable<CreateObjectTypeWizardValue["developmentStatus"]>>("experimental");
  const [displayVisibility, setDisplayVisibility] = useState<NonNullable<CreateObjectTypeWizardValue["displayVisibility"]>>("normal");
  const [id, setId] = useState(slugifyObjectTypeId(i18n.t("objectWizard.defaultName")));
  const [description, setDescription] = useState("");
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [interfaceIds, setInterfaceIds] = useState<string[]>([]);
  const [generatedActionKinds, setGeneratedActionKinds] = useState<GeneratedActionKind[]>(defaultGeneratedActionKinds);
  const [submitterScope, setSubmitterScope] = useState<ActionSubmitterScope>(submitterPrincipals[0]?.scope ?? "user");
  const [submitterPrincipalId, setSubmitterPrincipalId] = useState(submitterPrincipals[0]?.principalId ?? "");
  const [submittingActionsOpen, setSubmittingActionsOpen] = useState(false);
  const [creationPreviewError, setCreationPreviewError] = useState<string | null>(null);
  const {
    hasDuplicatePropertyIds,
    hasValidPropertyConfigurations,
    hasPrimaryKeyProperty,
    hasTitleProperty,
    primaryKeyId,
    primaryKeyOptions,
    properties,
    propertyOptions,
    selectedTitleProperty,
    titleKeyOptions,
    titlePropertyId,
    addProperty: addStoredProperty,
    removeProperty: removeStoredProperty,
    resetProperties,
    setPrimaryKeyId,
    setTitlePropertyId,
    updateProperty: updateStoredProperty
  } = useCreateObjectTypePropertiesState();
  const {
    previewTitleProperty,
    titlePickerMenuRef,
    titlePickerOpen,
    titlePickerPosition,
    titlePickerRef,
    titlePreviewPropertyId,
    titlePropertyOptions,
    titlePropertyQuery,
    titleTriggerRef,
    openTitlePicker,
    resetTitlePicker,
    selectTitleProperty,
    setTitlePreviewPropertyId,
    updateTitlePropertyQuery
  } = useCreateObjectTypeTitlePickerState({
    onTitlePropertyIdChange: setTitlePropertyId,
    propertyOptions: titleKeyOptions,
    selectedTitleProperty,
    titlePropertyId
  });
  const {
    creationPreview,
    invalidateCreationPreviewRequests,
    invalidateSubmitRequests,
    isCurrentCreationPreviewRequest,
    isCurrentSubmitRequest,
    nextCreationPreviewRequestSeq,
    nextSubmitRequestSeq,
    previewObjectTypeCreation,
    previewObjectTypeCreationRequest,
    setCreationPreview,
    submitCreationPreview
  } = useCreateObjectTypeCreationPreviewState({
    buildCreationPreviewRequest: creationPreviewRequest,
    creationPreviewEndpoint
  });
  const latestWizardStateRef = useRef({
    apiNameTouched: false,
    backingDatasetName: defaultBackingDatasetName,
    backingDatasetTouched: false,
    creationPreview: null as OntologyObjectTypeCreationPreviewResponse | null,
    pluralNameTouched: false
  });
  latestWizardStateRef.current = {
    apiNameTouched,
    backingDatasetName,
    backingDatasetTouched,
    creationPreview,
    pluralNameTouched
  };

  const selectedProject = useMemo(
    () => projectOptions.find((project) => project.id === selectedProjectId)
      ?? (projectContext?.id === selectedProjectId ? projectContext : null),
    [projectContext, projectOptions, selectedProjectId]
  );
  const defaultBackingDatasetLocation = useMemo(
    () => qualifyProjectBackingDatasetLocation(defaultBackingDatasetLocations[0], selectedProject),
    [selectedProject]
  );
  const backingDatasetLocations = useMemo(
    () => buildProjectBackingDatasetLocations(
      creationPreview?.defaults.backingDatasetLocations ?? defaultBackingDatasetLocations,
      selectedProject
    ),
    [creationPreview?.defaults.backingDatasetLocations, selectedProject]
  );
  const submitterScopes = useMemo(
    () => buildSubmitterScopeOptions(creationPreview, submitterPrincipals),
    [creationPreview, submitterPrincipals]
  );
  const hasBackingDataset = Boolean(permissionDatasetLocation);
  const selectedDatasourceSchema = useMemo(
    () => datasourceSchemaForObjectType(sourceMappings, datasourceId),
    [datasourceId, sourceMappings]
  );
  const selectedDatasourceHasKnownSchema = selectedDatasourceSchema.fields.length > 0
    || Boolean(
      initialState?.datasourceId === datasourceId
      && initialState.properties?.length
    );
  const selectedDatasourceColumnCount = selectedDatasourceSchema.fields.length
    || (initialState?.datasourceId === datasourceId ? initialState.properties?.length ?? 0 : 0);
  const hasUnsupportedDatasourceFields = selectedDatasourceSchema.unsupportedFields.length > 0;
  const hasSelectedDatasource = backingMode === "existing"
    ? dataSources.some((source) => source.id === datasourceId)
      && selectedDatasourceHasKnownSchema
      && !hasUnsupportedDatasourceFields
    : true;
  const actionObjectName = formatActionObjectName(name);
  const generatedActionOptions = useMemo(
    () => buildGeneratedActionOptions(actionObjectName, propertyOptions, primaryKeyId, i18n),
    [actionObjectName, i18n, primaryKeyId, propertyOptions]
  );
  const apiNameConflict = Boolean(id) && existingObjectTypeIds.some((existingId) => existingId === id);
  const hasValidActionSubmitter = !generatedActionKinds.length || submitterScopes.some((option) =>
    option.scope === submitterScope && option.principalId === submitterPrincipalId
  );
  const baseStepValidity = buildStepValidity({
    backingMode,
    generatedActionKinds,
    hasBackingDataset,
    hasDuplicatePropertyIds,
    hasValidPropertyConfigurations,
    hasPrimaryKeyProperty,
    hasSelectedDatasource,
    hasTitleProperty,
    hasSaveLocation: Boolean(selectedProject?.id),
    hasValidActionSubmitter,
    id,
    name,
    pluralName
  });
  const stepValidity = baseStepValidity.map((valid, index) => index === 1 ? valid && !apiNameConflict : valid);
  const canContinue = stepValidity[activeStep] ?? true;
  const canCreate = stepValidity.every(Boolean);
  const canCreateDraft = Boolean(
    selectedProject?.id
    && id.trim()
    && name.trim()
    && !apiNameConflict
    && !hasUnsupportedDatasourceFields
  );
  const currentStepIssues = useMemo(() => [
    ...buildStepIssues({
      activeStep,
      backingMode,
      generatedActionKinds: activeStep >= 3 ? generatedActionKinds : [],
      hasBackingDataset,
      hasDuplicatePropertyIds,
      hasValidPropertyConfigurations,
      hasPrimaryKeyProperty,
      hasSelectedDatasource,
      hasTitleProperty,
      hasSaveLocation: Boolean(selectedProject?.id),
      hasValidActionSubmitter,
      i18n,
      id,
      name,
      pluralName,
      propertyCount: propertyOptions.length
    }),
    ...(activeStep === 0 && backingMode === "existing" && datasourceId && !selectedDatasourceHasKnownSchema
      ? [i18n.t("objectWizard.validation.datasourceSchemaUnavailable")]
      : []),
    ...(activeStep === 0 && hasUnsupportedDatasourceFields
      ? [i18n.t("objectWizard.validation.datasourceComplexTypes", {
          fields: selectedDatasourceSchema.unsupportedFields.map((field) => field.sourceField).join(", ")
        })]
      : []),
    ...(activeStep === 1 && apiNameConflict ? [i18n.t("objectWizard.validation.apiNameExists")] : [])
  ], [
    activeStep,
    apiNameConflict,
    backingMode,
    generatedActionKinds,
    hasBackingDataset,
    hasDuplicatePropertyIds,
    hasValidPropertyConfigurations,
    hasPrimaryKeyProperty,
    hasSelectedDatasource,
    hasTitleProperty,
    hasUnsupportedDatasourceFields,
    hasValidActionSubmitter,
    i18n,
    id,
    name,
    pluralName,
    propertyOptions.length,
    selectedDatasourceHasKnownSchema,
    selectedDatasourceSchema.unsupportedFields
  ]);

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) {
      if (wasOpen) {
        invalidateCreationPreviewRequests();
        invalidateSubmitRequests();
      }
      return undefined;
    }
    if (wasOpen) return undefined;

    const requestSeq = nextCreationPreviewRequestSeq();
    nextSubmitRequestSeq();
    const requestedDatasourceId = initialState?.datasourceId?.trim() || initialState?.datasource?.id;
    const initialDatasourceId = requestedDatasourceId ?? "";
    const initialDatasource = dataSources.find((source) => source.id === initialDatasourceId);
    const defaultName = initialState?.name?.trim()
      || (requestedDatasourceId && initialDatasource ? sourceDisplayName(initialDatasource, i18n) : "")
      || i18n.t("objectWizard.defaultName");
    const initialSelectedProjectId = initialState?.projectBinding?.projectId ?? projectContext?.id ?? projectOptions[0]?.id ?? "";
    const initialSelectedProject = projectOptions.find((project) => project.id === initialSelectedProjectId)
      ?? (projectContext?.id === initialSelectedProjectId ? projectContext : null);
    const initialBackingMode = initialState?.backingMode ?? (requestedDatasourceId ? "existing" : "generated");
    const explicitInitialProperties = normalizedInitialProperties(initialState?.properties);
    const initialDatasourceSchema = datasourceSchemaForObjectType(sourceMappings, initialDatasourceId);
    const schemaInitialProperties = initialDatasourceSchema.unsupportedFields.length
      ? []
      : createObjectTypePropertiesFromSourceFields(initialDatasourceSchema.fields);
    const initialProperties = explicitInitialProperties.length ? explicitInitialProperties : schemaInitialProperties;
    const initialPrimaryKey = selectedInitialPropertyId(initialState?.primaryKey, initialProperties)
      ?? initialProperties.find((property) =>
        property.sourceField === initialDatasourceSchema.mapping?.primaryKeyField
        || property.id === initialDatasourceSchema.mapping?.primaryKeyField
      )?.id
      ?? initialProperties.find((property) => property.required)?.id
      ?? initialProperties[0]?.id
      ?? "";
    const initialTitleProperty = selectedInitialPropertyId(initialState?.titleProperty, initialProperties)
      ?? initialProperties.find((property) =>
        property.sourceField === initialDatasourceSchema.mapping?.displayField
        || property.id === initialDatasourceSchema.mapping?.displayField
      )?.id
      ?? initialProperties.find((property) => property.id !== initialPrimaryKey && property.type === "string")?.id
      ?? initialPrimaryKey;
    const initialPluralName = initialState?.pluralName?.trim() || pluralizeName(defaultName);
    const initialId = initialState?.id?.trim() || slugifyObjectTypeId(defaultName);
    const initialDescription = initialState?.description?.trim()
      || (requestedDatasourceId && initialDatasource ? sourceDescription(initialDatasource, i18n) : "")
      || "";
    const initialIcon = initialState?.icon?.trim() || "cube";
    const initialIconColor = normalizeObjectTypeIconColor(initialState?.iconColor);
    const initialDevelopmentStatus = initialState?.developmentStatus ?? "experimental";
    const initialDisplayVisibility = initialState?.displayVisibility ?? "normal";
    const initialGeneratedActionKinds = initialState?.generatedActionKinds !== undefined
      ? initialState.generatedActionKinds
      : defaultGeneratedActionKinds;
    const initialSubmitter = submitterScopes.find((option) =>
      option.scope === initialState?.actionSubmission?.scope
      && option.principalId === initialState.actionSubmission.principalId
    ) ?? submitterScopes[0];
    const initialBackingDatasetLocation = qualifyProjectBackingDatasetLocation(
      initialState?.backingDatasetLocation?.trim() || defaultBackingDatasetLocation,
      initialSelectedProject
    );
    setCreationPreview(null);
    setActiveStep(0);
    setBackingMode(initialBackingMode);
    setDatasourceId(initialDatasourceId);
    setSelectedProjectId(initialSelectedProjectId);
    setBackingDatasetOpen(false);
    setBackingDatasetName(initialState?.backingDatasetName?.trim() || defaultBackingDatasetName);
    setBackingDatasetTouched(Boolean(initialState?.backingDatasetName));
    setBackingDatasetLocation(initialBackingDatasetLocation);
    setLocationPickerOpen(false);
    setPermissionRowOpen(false);
    setPermissionDatasetLocation(initialState?.permissionDatasetLocation?.trim() || "");
    setName(defaultName);
    setPluralName(initialPluralName);
    setPluralNameTouched(false);
    setApiNameTouched(false);
    setIcon(initialIcon);
    setIconColor(initialIconColor);
    setDevelopmentStatus(initialDevelopmentStatus);
    setDisplayVisibility(initialDisplayVisibility);
    setId(initialId);
    setDescription(initialDescription);
    setGroupIds(initialState?.groupIds ?? []);
    const defaultProperties = defaultCreateObjectTypePropertiesForName(defaultName);
    resetProperties(
      initialProperties.length ? initialProperties : defaultProperties,
      initialProperties.length ? initialPrimaryKey : defaultProperties[0]?.id ?? "",
      initialProperties.length ? initialTitleProperty : ""
    );
    resetTitlePicker();
    setInterfaceIds(initialState?.interfaceIds ?? []);
    setGeneratedActionKinds(initialGeneratedActionKinds);
    setSubmitterScope(initialSubmitter?.scope ?? "user");
    setSubmitterPrincipalId(initialSubmitter?.principalId ?? "");
    setSubmittingActionsOpen(false);
    setCreationPreviewError(null);
    previewObjectTypeCreationRequest({
      ...initialCreationPreviewSeed,
      backingMode: initialBackingMode,
      datasourceId: initialBackingMode === "existing" ? initialDatasourceId : undefined,
      backingDatasetLocation: initialBackingMode === "generated" ? initialBackingDatasetLocation : undefined,
      description: initialDescription,
      generatedActionKinds: initialGeneratedActionKinds,
      icon: initialIcon,
      iconColor: initialIconColor,
      developmentStatus: initialDevelopmentStatus,
      displayVisibility: initialDisplayVisibility,
      groupIds: initialState?.groupIds ?? [],
      id: initialId,
      interfaceIds: initialState?.interfaceIds ?? [],
      name: defaultName,
      pluralName: initialPluralName,
      primaryKey: initialProperties.length ? initialPrimaryKey : undefined,
      properties: initialProperties.length ? initialProperties : undefined,
      titleProperty: initialProperties.length ? initialTitleProperty : undefined,
      actionSubmission: initialSubmitter ? {
        scope: initialSubmitter.scope,
        principalId: initialSubmitter.principalId
      } : undefined
    } satisfies OntologyObjectTypeCreationPreviewRequest, requestSeq)
      .then((preview) => {
        if (!isCurrentCreationPreviewRequest(requestSeq)) return;
        setCreationPreviewError(null);
        setCreationPreview(preview);
        setBackingMode(initialBackingMode);
        setDatasourceId(initialDatasourceId || preview.normalized.datasourceId || "");
        setBackingDatasetName(initialState?.backingDatasetName?.trim() || preview.defaults.backingDatasetName);
        setBackingDatasetTouched(Boolean(initialState?.backingDatasetName));
        setBackingDatasetLocation(qualifyProjectBackingDatasetLocation(
          initialState?.backingDatasetLocation?.trim()
            || preview.normalized.backingDatasetLocation
            || preview.defaults.backingDatasetLocation
            || defaultBackingDatasetLocation,
          initialSelectedProject
        ));
        setPermissionDatasetLocation(initialState?.permissionDatasetLocation?.trim() || preview.normalized.permissionDatasetLocation || "");
        setName(defaultName || preview.normalized.name);
        if (!latestWizardStateRef.current.pluralNameTouched) setPluralName(preview.normalized.pluralName);
        if (!latestWizardStateRef.current.apiNameTouched) setId(initialId || preview.normalized.id);
        setDescription(initialDescription || preview.normalized.description);
        setDevelopmentStatus(
          initialState?.developmentStatus
            ?? preview.normalized.developmentStatus
            ?? initialDevelopmentStatus
        );
        setDisplayVisibility(
          initialState?.displayVisibility
            ?? preview.normalized.displayVisibility
            ?? initialDisplayVisibility
        );
        setGroupIds(initialState?.groupIds ?? preview.normalized.groupIds);
        resetProperties(
          initialProperties.length ? initialProperties : preview.normalized.properties,
          initialProperties.length ? initialPrimaryKey : preview.normalized.primaryKey ?? preview.defaults.properties[0]?.id ?? "",
          initialProperties.length ? initialTitleProperty : preview.normalized.titleProperty ?? ""
        );
        setInterfaceIds(initialState?.interfaceIds ?? []);
        setGeneratedActionKinds(initialState?.generatedActionKinds !== undefined ? initialState.generatedActionKinds : preview.defaults.generatedActionKinds);
        setSubmitterScope(initialSubmitter?.scope ?? preview.normalized.actionSubmission.scope);
        setSubmitterPrincipalId(initialSubmitter?.principalId ?? preview.normalized.actionSubmission.principalId);
      })
      .catch(() => {
        if (!isCurrentCreationPreviewRequest(requestSeq)) return;
        setCreationPreview(null);
        setCreationPreviewError(i18n.t("objectWizard.error.previewUnavailable"));
      });
    return undefined;
  }, [creationPreviewEndpoint, dataSources, defaultBackingDatasetLocation, i18n, initialCreationPreviewSeed, initialState, open, projectContext, projectOptions, sourceMappings, submitterScopes]);

  useEffect(() => {
    if (titlePreviewPropertyId && !propertyOptions.some((property) => property.id === titlePreviewPropertyId)) {
      setTitlePreviewPropertyId("");
    }
  }, [propertyOptions, titlePreviewPropertyId, setTitlePreviewPropertyId]);

  function creationPreviewRequest(overrides: Partial<OntologyObjectTypeCreationPreviewRequest> = {}): OntologyObjectTypeCreationPreviewRequest {
    return buildCreationPreviewRequest({
      backingMode,
      datasourceId,
      backingDatasetName,
      backingDatasetLocation,
      permissionDatasetLocation,
      name,
      pluralName,
      icon,
      iconColor,
      groupIds,
      id,
      description,
      developmentStatus,
      displayVisibility,
      properties,
      primaryKeyId,
      titlePropertyId,
      interfaceIds,
      generatedActionKinds,
      submitterScope,
      submitterPrincipalId
    }, overrides);
  }

  function updateName(value: string) {
    const requestSeq = nextCreationPreviewRequestSeq();
    setName(value);
    void previewObjectTypeCreation({
      name: value,
      ...(latestWizardStateRef.current.apiNameTouched ? {} : { id: "" })
    }, requestSeq)
      .then((preview) => {
        if (!isCurrentCreationPreviewRequest(requestSeq)) return;
        setCreationPreviewError(null);
        const latestWizardState = latestWizardStateRef.current;
        const update = deriveNamePreviewStateUpdate(preview, latestWizardState);
        if (update.id !== undefined) setId(update.id);
        if (update.pluralName !== undefined) setPluralName(update.pluralName);
        if (update.backingDatasetName !== undefined) setBackingDatasetName(update.backingDatasetName);
        if (update.permissionDatasetLocation !== undefined) setPermissionDatasetLocation(update.permissionDatasetLocation);
      })
      .catch(() => {
        if (!isCurrentCreationPreviewRequest(requestSeq)) return;
        setCreationPreviewError(i18n.t("objectWizard.error.previewUnavailable"));
      });
  }

  function updateProperty(index: number, patch: Partial<CreateObjectTypeProperty>) {
    const previousId = properties[index]?.id;
    updateStoredProperty(index, patch);
    if (patch.id !== undefined && previousId !== undefined && titlePreviewPropertyId === previousId) {
      setTitlePreviewPropertyId(patch.id);
    }
  }

  function addProperty() {
    addStoredProperty();
  }

  function removeProperty(index: number) {
    const removedId = properties[index]?.id;
    removeStoredProperty(index);
    if (removedId === titlePreviewPropertyId) setTitlePreviewPropertyId("");
  }

  function toggleGeneratedAction(kind: GeneratedActionKind) {
    setGeneratedActionKinds((items) => items.includes(kind) ? items.filter((item) => item !== kind) : [...items, kind]);
  }

  function selectBackingMode(mode: CreateObjectTypeWizardValue["backingMode"]) {
    setBackingMode(mode);
    if (mode === "existing") {
      selectDatasource(datasourceId || (dataSources.length === 1 ? dataSources[0]?.id ?? "" : ""));
    }
  }

  function selectDatasource(nextDatasourceId: string) {
    setDatasourceId(nextDatasourceId);
    const datasource = dataSources.find((source) => source.id === nextDatasourceId);
    if (datasource) {
      updateName(sourceDisplayName(datasource, i18n));
      setDescription(sourceDescription(datasource, i18n) ?? "");
    }
    const schema = datasourceSchemaForObjectType(sourceMappings, nextDatasourceId);
    if (!schema.fields.length || schema.unsupportedFields.length) return;
    const nextProperties = createObjectTypePropertiesFromSourceFields(schema.fields);
    const mappedPrimaryKey = schema.mapping?.primaryKeyField;
    const mappedDisplayField = schema.mapping?.displayField;
    const nextPrimaryKey = nextProperties.find((property) =>
      property.sourceField === mappedPrimaryKey || property.id === mappedPrimaryKey
    )?.id ?? nextProperties.find((property) => property.required)?.id ?? nextProperties[0]?.id ?? "";
    const nextTitleProperty = nextProperties.find((property) =>
      property.sourceField === mappedDisplayField || property.id === mappedDisplayField
    )?.id ?? nextProperties.find((property) => property.id !== nextPrimaryKey && property.type === "string")?.id ?? nextPrimaryKey;
    resetProperties(nextProperties, nextPrimaryKey, nextTitleProperty);
    resetTitlePicker();
  }

  function selectProject(nextProjectId: string) {
    const previousProject = selectedProject;
    const nextProject = projectOptions.find((project) => project.id === nextProjectId)
      ?? (projectContext?.id === nextProjectId ? projectContext : null);
    setSelectedProjectId(nextProjectId);
    if (backingMode !== "generated" || !nextProject) return;
    const previousBase = projectBackingDatasetBase(previousProject);
    const relativeLocation = previousBase && backingDatasetLocation.startsWith(`${previousBase}/`)
      ? backingDatasetLocation.slice(previousBase.length + 1)
      : backingDatasetLocation.replace(/^\/+/, "");
    const nextLocation = qualifyProjectBackingDatasetLocation(relativeLocation, nextProject);
    setBackingDatasetLocation(nextLocation);
    if (backingDatasetName) setPermissionDatasetLocation(`${nextLocation}/${backingDatasetName}`);
  }

  function selectSubmitterScope(scope: ActionSubmitterScope) {
    const next = selectSubmitterScopeOption(submitterScopes, scope);
    setSubmitterScope(scope);
    setSubmitterPrincipalId(next?.principalId ?? "");
  }

  function openBackingDatasetDialog() {
    setBackingMode("generated");
    setBackingDatasetName((current) => current || slugifyDatasetName(name || id));
    setBackingDatasetOpen(true);
  }

  async function saveBackingDataset() {
    let update = buildBackingDatasetSaveDraftUpdate({
      backingDatasetLocation,
      backingDatasetName,
      id,
      name
    });
    const requestSeq = nextCreationPreviewRequestSeq();
    try {
      const preview = await previewObjectTypeCreation({
        backingMode: "generated",
        backingDatasetName,
        backingDatasetLocation
      }, requestSeq);
      if (!isCurrentCreationPreviewRequest(requestSeq)) return;
      update = deriveBackingDatasetSaveUpdate(preview, update);
    } catch {
      if (!isCurrentCreationPreviewRequest(requestSeq)) return;
      setCreationPreviewError(i18n.t("objectWizard.error.previewUnavailable"));
      return;
    }
    const normalizedUpdate = normalizeBackingDatasetSaveUpdateForProject(update, selectedProject);
    setCreationPreviewError(null);
    setBackingDatasetName(normalizedUpdate.backingDatasetName);
    setBackingDatasetLocation(normalizedUpdate.backingDatasetLocation);
    setBackingDatasetTouched(true);
    setPermissionDatasetLocation(normalizedUpdate.permissionDatasetLocation);
    setLocationPickerOpen(false);
    setBackingDatasetOpen(false);
  }

  async function submit() {
    if (!canCreate) return;
    const submitSeq = nextSubmitRequestSeq();
    const request = creationPreviewRequest();
    const projectBinding = selectedProject ? {
      projectId: selectedProject.id,
      resourceId: selectedProject.id,
      resourceType: selectedProject.kind,
      resourceName: selectedProject.name,
      source: "ontology_manager_create_object_type"
    } : undefined;
    try {
      const preview = await submitCreationPreview(request);
      if (!isCurrentSubmitRequest(submitSeq)) return;
      onCreate({
        ...createValueFromPreview(preview),
        ...(projectBinding ? { projectBinding } : {})
      });
      return;
    } catch {
      if (!isCurrentSubmitRequest(submitSeq)) return;
      setCreationPreviewError(i18n.t("objectWizard.error.previewUnavailable"));
      return;
    }
  }

  function submitIncomplete() {
    if (!canCreateDraft || canCreate || !selectedProject) return;
    const partialProperties = properties
      .filter((property) => property.id.trim())
      .map((property) => ({ ...property, id: slugifyPropertyId(property.id) }));
    const partialPrimaryKey = partialProperties.some((property) => property.id === primaryKeyId)
      ? primaryKeyId
      : undefined;
    const partialTitleProperty = partialProperties.some((property) => property.id === titlePropertyId)
      ? titlePropertyId
      : undefined;
    onCreate({
      backingMode,
      ...(backingMode === "existing" && hasSelectedDatasource && datasourceId ? { datasourceId } : {}),
      ...(backingMode === "generated" && backingDatasetName ? { backingDatasetName } : {}),
      ...(backingMode === "generated" && backingDatasetLocation ? { backingDatasetLocation } : {}),
      ...(backingMode === "generated" && permissionDatasetLocation ? { permissionDatasetLocation } : {}),
      name: name.trim(),
      pluralName: pluralName.trim() || undefined,
      icon,
      iconColor,
      groupIds,
      id: id.trim(),
      description: description.trim(),
      developmentStatus,
      displayVisibility,
      properties: partialProperties,
      primaryKey: partialPrimaryKey,
      titleProperty: partialTitleProperty,
      interfaceIds,
      generatedActionKinds: activeStep >= 3 && hasValidActionSubmitter ? generatedActionKinds : [],
      ...(hasValidActionSubmitter && submitterPrincipalId ? {
        actionSubmission: {
          scope: submitterScope,
          principalId: submitterPrincipalId
        }
      } : {}),
      actionIds: activeStep >= 3 && hasValidActionSubmitter
        ? generatedActionKinds.map((kind) => `${id.trim()}.${kind}`)
        : [],
      projectBinding: {
        projectId: selectedProject.id,
        resourceId: selectedProject.id,
        resourceType: selectedProject.kind,
        resourceName: selectedProject.name,
        source: "ontology_manager_create_object_type"
      },
      incomplete: true
    });
  }

  function createFromCurrentStep() {
    if (canCreate) {
      void submit();
      return;
    }
    submitIncomplete();
  }

  function canNavigateToStep(step: number): boolean {
    if (step <= activeStep) return true;
    return stepValidity.slice(0, step).every(Boolean);
  }

  function goToStep(step: number) {
    if (!canNavigateToStep(step)) return;
    setActiveStep(step);
  }

  function goToPreviousStep() {
    setActiveStep((step) => Math.max(0, step - 1));
  }

  function goToNextStep() {
    if (!canContinue) return;
    setActiveStep((step) => Math.min(maxCreateObjectTypeStepIndex, step + 1));
  }

  function toggleGroup(groupId: string) {
    setGroupIds((items) => items.includes(groupId)
      ? items.filter((item) => item !== groupId)
      : [...items, groupId]);
  }

  function toggleInterface(interfaceId: string) {
    setInterfaceIds((items) => items.includes(interfaceId)
      ? items.filter((item) => item !== interfaceId)
      : [...items, interfaceId]);
  }

  function updateApiName(value: string) {
    nextCreationPreviewRequestSeq();
    setApiNameTouched(true);
    setId(value.trim() ? slugifyObjectTypeId(value) : "");
  }

  function clearApiName() {
    nextCreationPreviewRequestSeq();
    setApiNameTouched(true);
    setId("");
  }

  function updateBackingDatasetName(value: string) {
    setBackingDatasetTouched(true);
    setBackingDatasetName(value);
  }

  function updateBackingDatasetLocation(value: string) {
    setBackingDatasetTouched(true);
    setBackingDatasetLocation(value);
  }

  function updatePluralName(value: string) {
    setPluralNameTouched(true);
    setPluralName(value);
  }

  function clearPluralName() {
    setPluralNameTouched(true);
    setPluralName("");
  }

  return {
    activeStep,
    apiNameConflict,
    backingDatasetLocation,
    backingDatasetLocations,
    backingDatasetName,
    backingDatasetOpen,
    backingMode,
    canContinue,
    canCreate,
    canCreateDraft,
    creationPreviewError,
    currentStepIssues,
    datasourceId,
    description,
    developmentStatus,
    displayVisibility,
    generatedActionKinds,
    generatedActionOptions,
    groupIds,
    groups,
    hasBackingDataset,
    icon,
    iconColor,
    id,
    interfaceIds,
    locationPickerOpen,
    name,
    pluralName,
    projectContext,
    projectOptions,
    permissionRowOpen,
    permissionDatasetLocation,
    previewTitleProperty,
    primaryKeyId,
    primaryKeyOptions,
    properties,
    propertyOptions,
    selectedTitleProperty,
    selectedDatasourceSchema,
    selectedDatasourceColumnCount,
    selectedDatasourceHasKnownSchema,
    selectedProject,
    selectedProjectId,
    stepValidity,
    submittingActionsOpen,
    submitterPrincipalId,
    submitterScope,
    submitterScopes,
    titlePickerMenuRef,
    titlePickerOpen,
    titlePickerPosition,
    titlePickerRef,
    titlePropertyId,
    titlePropertyOptions,
    titlePropertyQuery,
    titleTriggerRef,
    addProperty,
    canNavigateToStep,
    clearApiName,
    clearPluralName,
    createFromCurrentStep,
    goToNextStep,
    goToPreviousStep,
    goToStep,
    openBackingDatasetDialog,
    openTitlePicker,
    removeProperty,
    saveBackingDataset,
    selectSubmitterScope,
    selectTitleProperty,
    setBackingDatasetLocation: updateBackingDatasetLocation,
    setBackingDatasetOpen,
    setBackingMode: selectBackingMode,
    setDatasourceId: selectDatasource,
    setDescription,
    setDevelopmentStatus,
    setDisplayVisibility,
    setIcon,
    setIconColor: (value: string) => setIconColor(normalizeObjectTypeIconColor(value)),
    setLocationPickerOpen,
    setName,
    setPermissionRowOpen,
    setPrimaryKeyId,
    setSelectedProjectId: selectProject,
    setSubmittingActionsOpen,
    setSubmitterPrincipalId,
    setTitlePreviewPropertyId,
    toggleGroup,
    toggleInterface,
    submit,
    submitIncomplete,
    toggleGeneratedAction,
    updateApiName,
    updateBackingDatasetName,
    updateName,
    updatePluralName,
    updateProperty,
    updateTitlePropertyQuery
  };
}

export type CreateObjectTypeWizardState = ReturnType<typeof useCreateObjectTypeWizardState>;

function normalizedInitialProperties(properties: CreateObjectTypeInitialState["properties"]): CreateObjectTypeProperty[] {
  return (properties ?? []).filter((property) => property.id.trim()).map((property) => ({
    ...property,
    id: slugifyPropertyId(property.id),
    label: property.label?.trim() || property.id.trim(),
    sourceField: property.sourceField?.trim() || slugifyPropertyId(property.id),
    type: property.type || "string"
  }));
}

function selectedInitialPropertyId(value: string | undefined, properties: CreateObjectTypeProperty[]): string | undefined {
  if (!value) return undefined;
  const selected = slugifyPropertyId(value);
  return properties.find((property) => property.id === selected)?.id;
}
