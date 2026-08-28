import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type {
  OntologyWorkingState,
  OntologySchemaMigrationInstruction,
  OntologyWorkingStateConflictResolutionStrategy,
  OntologyWorkingStateResourceRef,
  OntologyWorkingStateReviewDecision,
  OntologyWorkingStateResponse,
  OntologyWorkingStatesResponse
} from "#shared/ontology";
import { apiGet, apiPatch, apiPost } from "../../shared/api";
import { withProjectIdQuery } from "../../shared/project-query";
import type { I18nApi } from "../../i18n";
import type {
  CreateObjectTypeWizardValue,
  FoundryConfigDraftAction,
  FoundryConfigDraftRecord,
  FoundryConfigDraftResponse,
  FoundryConfigDraftValidationResponse,
  FoundryConfigWorkspaceResponse,
  FoundryData,
  LocalObjectType,
  ObjectType,
  ObjectTypeDeletePolicyItem,
  ObjectTypeDeletePreflightResponse,
  OntologyManagerView,
  OntologyRegistryResponse,
  ProjectResourceBinding,
  SectionId,
  Selection
} from "../../shared/types";
import type { OntologyAuxiliaryResourceDraft } from "../../shared/ontology-auxiliary-resource-model";
import type { OntologyBlueprintDraft } from "../../shared/ontology-blueprint-model";
import { upsertDraftObject } from "../../shared/foundry-draft-collection";
import { selectedPendingReviewDrafts } from "../../shared/ontology-review-model";
import {
  draftMatchesProject,
  draftScope,
  deletionPolicyFromImpact,
  foundryConfigDraftActionPath,
  foundryConfigDraftTransitionRequest,
  ontologyObjectDraftBinding,
  objectTypeDeletionImpact
} from "../OntologyWorkspaceModel";
import {
  projectBindingFromUnknown
} from "../../shared/project-binding-model";
import {
  type WorkspaceNotice
} from "../AppModel";
import {
  ontologyDraftActionAllowed,
  type OntologyProjectCapabilities
} from "../../shared/ontology-authorization-model";

type OntologyWorkspaceActionsOptions = {
  capabilities: OntologyProjectCapabilities;
  canUseAdministrativeSelfApproval: boolean;
  data: FoundryData;
  dirty: boolean;
  effectiveData: FoundryData;
  i18n: I18nApi;
  localDraftObjects: LocalObjectType[];
  ontologyBranchId?: string;
  initialReviewDraftId?: string;
  initialReviewOpen?: boolean;
  projectContextId?: string;
  refreshFoundryConfig: () => Promise<FoundryConfigWorkspaceResponse | null>;
  refreshOntologyRegistry: () => Promise<OntologyRegistryResponse | null>;
  rememberDraftObject: (objectType: LocalObjectType) => void;
  reviewDrafts: FoundryConfigDraftRecord[];
  savedAt: string | null;
  setDirty: Dispatch<SetStateAction<boolean>>;
  setLocalDraftObjects: Dispatch<SetStateAction<LocalObjectType[]>>;
  setSavedAt: Dispatch<SetStateAction<string | null>>;
  setWorkspaceNotice: Dispatch<SetStateAction<string | WorkspaceNotice | null>>;
  onNavigateToSection: (section: SectionId) => void;
  onOntologyViewChange: (view: OntologyManagerView) => void;
  onQueryChange: (query: string) => void;
  onSelect: Dispatch<SetStateAction<Selection>>;
};

function ontologyBranchScope(branchId?: string): { branchId?: string } {
  const normalized = branchId?.trim();
  return normalized && normalized.toLowerCase() !== "main" ? { branchId: normalized } : {};
}

export function useOntologyWorkspaceActions(options: OntologyWorkspaceActionsOptions) {
  const [saving, setSaving] = useState(false);
  const [reviewChangesOpen, setReviewChangesOpen] = useState(Boolean(options.initialReviewOpen));
  const [reviewFocusDraftIds, setReviewFocusDraftIds] = useState<string[] | null>(
    options.initialReviewDraftId ? [options.initialReviewDraftId] : null
  );
  const [reviewChangesError, setReviewChangesError] = useState<string | null>(null);
  const [ontologyWorkingStates, setOntologyWorkingStates] = useState<OntologyWorkingState[]>([]);
  const [deletePreflightOpen, setDeletePreflightOpen] = useState(false);
  const [deletePreflightLoading, setDeletePreflightLoading] = useState(false);
  const [deletePreflightError, setDeletePreflightError] = useState<string | null>(null);
  const [deletePreflightObject, setDeletePreflightObject] = useState<ObjectType | null>(null);
  const [deletePreflight, setDeletePreflight] = useState<ObjectTypeDeletePreflightResponse | null>(null);

  function requireCapability(allowed: boolean, permission: string): boolean {
    if (allowed) return true;
    options.setWorkspaceNotice({
      message: `This operation requires ${permission} for the current project.`,
      scope: "ontology",
      intent: "warning"
    });
    return false;
  }

  async function refreshOntologyWorkingStates(): Promise<OntologyWorkingState[]> {
    const projectId = options.projectContextId;
    if (!projectId) {
      setOntologyWorkingStates([]);
      return [];
    }
    const response = await apiGet<OntologyWorkingStatesResponse>(
      withProjectIdQuery(
        "/api/ontology/working-states",
        projectId,
        ontologyBranchScope(options.ontologyBranchId).branchId
      )
    );
    setOntologyWorkingStates(response.workingStates);
    return response.workingStates;
  }

  useEffect(() => {
    if (!options.projectContextId) {
      setOntologyWorkingStates([]);
      return;
    }
    void refreshOntologyWorkingStates().catch((error: unknown) => {
      setReviewChangesError(error instanceof Error ? error.message : "Failed to load ontology working states");
    });
  }, [options.projectContextId, options.ontologyBranchId, options.data.foundryConfig?.generatedAt]);

  function currentProjectBinding(binding?: ProjectResourceBinding | null): ProjectResourceBinding | undefined {
    const projectId = binding?.projectId ?? options.projectContextId;
    if (!projectId) return undefined;
    return {
      projectId,
      ...(binding?.resourceId ? { resourceId: binding.resourceId } : {}),
      ...(binding?.resourceType ? { resourceType: binding.resourceType } : {}),
      ...(binding?.resourceName ? { resourceName: binding.resourceName } : {}),
      ...(binding?.source ? { source: binding.source } : {})
    };
  }

  function currentOntologyObjectBinding(binding?: ProjectResourceBinding | null): ProjectResourceBinding | undefined {
    return ontologyObjectDraftBinding(binding, options.projectContextId);
  }

  async function saveLocalOnlyDrafts(): Promise<number> {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return 0;
    const { objectTypeDraftPayload, objectTypeName } = await import("../../shared/foundry-model");
    const localOnlyDrafts = options.localDraftObjects.filter((draft) =>
      !draft.draftId && draftMatchesProject(draft, options.projectContextId)
    );
    await Promise.all(localOnlyDrafts.map((draft) => {
      const binding = currentOntologyObjectBinding(draft.projectBinding);
      const scopedDraft = { ...draft, ...(binding ? { projectBinding: binding } : {}) };
      return apiPost<FoundryConfigDraftResponse>("/api/foundry-config/drafts/object-types", {
        title: objectTypeName(scopedDraft),
        ...ontologyBranchScope(options.ontologyBranchId),
        ...draftScope(binding),
        objectType: objectTypeDraftPayload(scopedDraft)
      });
    }));
    await options.refreshFoundryConfig();
    options.setDirty(false);
    return localOnlyDrafts.length;
  }

  async function handleCreateActionTypeDraft(payload: Record<string, unknown>): Promise<void> {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const binding = currentProjectBinding(projectBindingFromUnknown(payload));
      const scopedPayload = {
        ...payload,
        ...draftScope(binding),
        ...(binding ? { projectBinding: binding } : {})
      };
      const title = typeof payload.title === "string" && payload.title.trim()
        ? payload.title.trim()
        : typeof payload.name === "string" && payload.name.trim()
          ? payload.name.trim()
          : "Action type";
      const result = await apiPost<FoundryConfigDraftResponse>("/api/foundry-config/drafts", {
        kind: "action_type",
        title,
        ...ontologyBranchScope(options.ontologyBranchId),
        payload: scopedPayload,
        ...draftScope(binding),
        notes: [`Action type ${typeof payload.id === "string" ? payload.id : title} created from Ontology Manager`]
      });
      const foundryConfig = await options.refreshFoundryConfig();
      const updatedDraft = foundryConfig?.drafts.find((item) => item.draftId === result.draft.draftId) ?? result.draft;
      options.onSelect({ type: "foundryConfigDraft", id: updatedDraft.draftId, payload: updatedDraft });
      setReviewFocusDraftIds([updatedDraft.draftId]);
      setReviewChangesOpen(true);
      options.setWorkspaceNotice(options.i18n.t("workspace.actionTypeDraftCreated", { title: updatedDraft.title }));
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveOntologyAuxiliaryResourceDraft(draft: OntologyAuxiliaryResourceDraft): Promise<void> {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const binding = currentProjectBinding(projectBindingFromUnknown(draft.payload));
      const scopedPayload = {
        ...draft.payload,
        ...draftScope(binding),
        ...(binding ? { projectBinding: binding } : {})
      };
      const editingPublishedLink = draft.kind === "linkType"
        && Boolean(options.effectiveData.ontology?.links.some((link) => link.id === draft.id));
      const scopeQuery = new URLSearchParams({
        projectId: binding?.projectId ?? ""
      });
      if (binding?.resourceId) scopeQuery.set("resourceId", binding.resourceId);
      if (binding?.resourceType) scopeQuery.set("resourceType", binding.resourceType);
      if (options.ontologyBranchId) scopeQuery.set("branchId", options.ontologyBranchId);
      const draftPath = editingPublishedLink
        ? `/api/ontology/links/${encodeURIComponent(draft.id)}/drafts?${scopeQuery.toString()}`
        : "/api/foundry-config/drafts";
      const result = await apiPost<FoundryConfigDraftResponse>(draftPath, {
        kind: "ontology",
        title: draft.title,
        ...ontologyBranchScope(options.ontologyBranchId),
        payload: scopedPayload,
        ...draftScope(binding),
        notes: [`${draft.kind} ${draft.id} saved from Ontology Manager`]
      });
      const foundryConfig = await options.refreshFoundryConfig();
      const updatedDraft = foundryConfig?.drafts.find((item) => item.draftId === result.draft.draftId) ?? result.draft;
      await options.refreshOntologyRegistry();
      options.onOntologyViewChange("resources");
      options.onNavigateToSection("ontology");
      options.onSelect({ type: "foundryConfigDraft", id: updatedDraft.draftId, payload: updatedDraft });
      setReviewFocusDraftIds([updatedDraft.draftId]);
      setReviewChangesOpen(true);
      options.setWorkspaceNotice(options.i18n.t("workspace.ontologyResourceDraftCreated", { title: updatedDraft.title }));
    } finally {
      setSaving(false);
    }
  }

  async function handleImportOntologyBlueprint(draft: OntologyBlueprintDraft, fileName: string): Promise<void> {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const binding = currentProjectBinding(projectBindingFromUnknown(draft.payload));
      const scopedPayload = {
        ...draft.payload,
        ...draftScope(binding),
        ...(binding ? { projectBinding: binding } : {})
      };
      const result = await apiPost<FoundryConfigDraftResponse>("/api/foundry-config/drafts", {
        kind: "ontology",
        title: draft.title,
        ...ontologyBranchScope(options.ontologyBranchId),
        payload: scopedPayload,
        ...draftScope(binding),
        notes: [
          `Ontology blueprint ${draft.id} imported from ${fileName || "JSON file"}`,
          "Import created a governed draft; no resources were published or overwritten."
        ]
      });
      const foundryConfig = await options.refreshFoundryConfig();
      const updatedDraft = foundryConfig?.drafts.find((item) => item.draftId === result.draft.draftId) ?? result.draft;
      await options.refreshOntologyRegistry();
      options.onOntologyViewChange("resources");
      options.onNavigateToSection("ontology");
      options.onSelect({ type: "foundryConfigDraft", id: updatedDraft.draftId, payload: updatedDraft });
      setReviewFocusDraftIds([updatedDraft.draftId]);
      setReviewChangesOpen(true);
      options.setWorkspaceNotice(options.i18n.t("workspace.ontologyResourceDraftCreated", { title: updatedDraft.title }));
    } finally {
      setSaving(false);
    }
  }

  async function handleNewDraftObject(wizard?: CreateObjectTypeWizardValue) {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    const { normalizeOntologyPropertyType, objectTypeDraftPayload, objectTypeName } = await import("../../shared/foundry-model");
    const index = options.localDraftObjects.length + 1;
    const now = new Date().toISOString();
    const wizardProperties: LocalObjectType["properties"] = (wizard?.properties ?? [{ id: "id", label: "ID", type: "string", required: true, sourceField: "id" }]).map((property) => ({
      id: property.id,
      apiName: property.apiName ?? property.id,
      label: property.label ?? property.id,
      type: normalizeOntologyPropertyType(property.type),
      required: property.required,
      sourceField: property.sourceField,
      developmentStatus: property.developmentStatus ?? "experimental",
      displayVisibility: property.displayVisibility ?? wizard?.displayVisibility ?? "normal"
    }));
    const primaryKey = wizard?.incomplete
      ? wizard.primaryKey
      : wizard?.primaryKey ?? wizardProperties.find((property) => property.required)?.id ?? wizardProperties[0]?.id ?? "id";
    const displayField = wizard?.incomplete
      ? wizard.titleProperty
      : wizard?.titleProperty
        ?? wizardProperties.find((property) => ["name", "title", "number"].includes(property.id.toLowerCase()))?.id
        ?? wizardProperties[0]?.id
        ?? primaryKey;
    const draftName = wizard?.name || options.i18n.t("workspace.newDraftName", { count: index });
    const binding = currentOntologyObjectBinding(wizard?.projectBinding);
    const draft: LocalObjectType = {
      id: wizard?.id || `LocalDraftObject${Date.now()}`,
      name: draftName,
      pluralName: wizard?.pluralName,
      icon: wizard?.icon,
      iconColor: wizard?.iconColor,
      apiName: wizard?.id,
      developmentStatus: wizard?.developmentStatus ?? "experimental",
      displayVisibility: wizard?.displayVisibility ?? "normal",
      label: draftName,
      description: wizard?.description || options.i18n.t("workspace.localDraftDescription"),
      category: "custom",
      groups: wizard?.groupIds,
      interfaces: wizard?.interfaceIds,
      ...(primaryKey ? { primaryKey } : {}),
      ...(displayField ? { displayField } : {}),
      dataSources: wizard?.backingMode === "existing" && wizard.datasourceId
        ? [wizard.datasourceId]
        : wizard?.backingDatasetLocation && wizard.backingDatasetName
          ? [`generated:${wizard.backingDatasetLocation}/${wizard.backingDatasetName}`]
          : wizard?.permissionDatasetLocation
            ? [`generated:${wizard.permissionDatasetLocation}`]
            : [],
      lifecycleStates: ["draft"],
      keyProperties: wizardProperties.filter((property) => property.required).map((property) => property.id),
      properties: wizardProperties,
      derivedSignals: [],
      tools: wizard?.actionIds ?? [],
      mappedTools: wizard?.actionIds ?? [],
      ...(binding ? { projectBinding: binding } : {}),
      generatedActionKinds: wizard?.generatedActionKinds,
      actionSubmission: wizard?.actionSubmission,
      localDraft: true,
      editedAt: now
    };
    if (!binding) {
      options.setWorkspaceNotice(options.i18n.t("workspace.platformDraftRequired"));
      return;
    }
    setSaving(true);
    options.setWorkspaceNotice(null);
    setReviewChangesError(null);
    try {
      const result = await apiPost<FoundryConfigDraftResponse>("/api/foundry-config/drafts/object-types", {
        title: objectTypeName(draft),
        ...ontologyBranchScope(options.ontologyBranchId),
        ...draftScope(binding),
        objectType: objectTypeDraftPayload(draft)
      });
      const { objectTypeFromFoundryDraft } = await import("../../shared/foundry-draft-model");
      const backendDraft = objectTypeFromFoundryDraft(result.draft) ?? { ...draft, draftId: result.draft.draftId, draftStatus: result.draft.status };
      await options.refreshFoundryConfig();
      options.rememberDraftObject(backendDraft);
      options.setDirty(true);
      options.onQueryChange("");
      options.onOntologyViewChange("resources");
      options.onNavigateToSection("ontology");
      options.onSelect({ type: "objectType", id: backendDraft.id, payload: backendDraft });
      options.setWorkspaceNotice(options.i18n.t("workspace.backendDraftCreated", { title: objectTypeName(backendDraft) }));
    } catch (err) {
      options.setLocalDraftObjects((items) => {
        return [...items, draft];
      });
      options.setDirty(true);
      options.onQueryChange("");
      options.onOntologyViewChange("resources");
      options.onNavigateToSection("ontology");
      options.onSelect({ type: "objectType", id: draft.id, payload: draft });
      options.setWorkspaceNotice(err instanceof Error ? err.message : options.i18n.t("workspace.platformDraftRequired"));
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveObjectTypeConfig(objectType: ObjectType) {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    const { objectTypeDraftPayload, objectTypeName } = await import("../../shared/foundry-model");
    const now = new Date().toISOString();
    const binding = currentOntologyObjectBinding(objectType.projectBinding);
    if (!binding) {
      options.setWorkspaceNotice(options.i18n.t("workspace.platformDraftRequired"));
      return;
    }
    const draftObject: LocalObjectType = {
      ...objectType,
      projectBinding: binding,
      localDraft: true,
      editedAt: now
    };
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const requestBody = {
        title: objectTypeName(draftObject),
        notes: [`Object type config edited from Foundry web at ${now}`],
        ...ontologyBranchScope(options.ontologyBranchId),
        ...draftScope(binding),
        objectType: objectTypeDraftPayload(draftObject)
      };
      const result = draftObject.draftId
        ? await apiPatch<FoundryConfigDraftResponse>(
            withProjectIdQuery(
              `/api/foundry-config/drafts/object-types/${encodeURIComponent(draftObject.draftId)}`,
              binding.projectId
            ),
            requestBody
          )
        : await apiPost<FoundryConfigDraftResponse>("/api/foundry-config/drafts/object-types", requestBody);
      const { objectTypeFromFoundryDraft } = await import("../../shared/foundry-draft-model");
      const backendDraft = objectTypeFromFoundryDraft(result.draft) ?? {
        ...draftObject,
        draftId: result.draft.draftId,
        draftStatus: result.draft.status,
        validation: result.draft.validation
      };
      await options.refreshFoundryConfig();
      options.rememberDraftObject(backendDraft);
      options.setDirty(false);
      options.setSavedAt(result.draft.updatedAt);
      options.onQueryChange("");
      options.onSelect({ type: "objectType", id: backendDraft.id, payload: backendDraft });
      options.setWorkspaceNotice(options.i18n.t(
        draftObject.draftId ? "workspace.objectConfigDraftUpdated" : "workspace.objectConfigDraftCreated",
        { title: objectTypeName(backendDraft) }
      ));
    } catch (err) {
      options.setLocalDraftObjects((items) => {
        return upsertDraftObject(items, draftObject);
      });
      options.setDirty(true);
      options.onQueryChange("");
      options.onSelect({ type: "objectType", id: draftObject.id, payload: draftObject });
      options.setWorkspaceNotice(err instanceof Error ? err.message : options.i18n.t("workspace.objectConfigSaveFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveWorkspace() {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const count = await saveLocalOnlyDrafts();
      options.setWorkspaceNotice(options.i18n.t("workspace.savedToBackend", { count }));
    } catch (err) {
      options.setDirty(true);
      options.setWorkspaceNotice(err instanceof Error ? err.message : options.i18n.t("workspace.saveToBackendFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteObjectType(objectType: ObjectType) {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    if (objectType.localDraft) {
      const draft = objectType.draftId
        ? options.reviewDrafts.find((item) => item.draftId === objectType.draftId)
        : undefined;
      if (!draft) {
        options.setWorkspaceNotice({
          message: options.i18n.t("workspace.objectTypeDraftUnavailable"),
          scope: "ontology",
          intent: "danger"
        });
        return;
      }
      await handleFoundryDraftAction(draft, "reject");
      return;
    }
    setDeletePreflightObject(objectType);
    setDeletePreflight(null);
    setDeletePreflightError(null);
    setDeletePreflightOpen(true);
    setDeletePreflightLoading(true);
    try {
      const binding = currentOntologyObjectBinding(objectType.projectBinding);
      const response = await apiPost<ObjectTypeDeletePreflightResponse>(
        `/api/foundry-config/drafts/object-types/${encodeURIComponent(objectType.id)}/delete/preflight`,
        {
          ...ontologyBranchScope(options.ontologyBranchId),
          ...draftScope(binding),
          deletionImpact: objectTypeDeletionImpact(objectType, options.effectiveData, options.i18n)
        }
      );
      setDeletePreflight(localizedDeletePreflightResponse(response, options.i18n));
    } catch (err) {
      setDeletePreflightError(err instanceof Error ? err.message : options.i18n.t("workspace.draftActionFailed"));
    } finally {
      setDeletePreflightLoading(false);
    }
  }

  async function handleCreateObjectTypeDeleteDraft() {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    const objectType = deletePreflightObject;
    if (!objectType) return;
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const binding = currentOntologyObjectBinding(objectType.projectBinding);
      const result = await apiPost<FoundryConfigDraftResponse>(
        `/api/foundry-config/drafts/object-types/${encodeURIComponent(objectType.id)}/delete`,
        {
          ...ontologyBranchScope(options.ontologyBranchId),
          ...draftScope(binding),
          deletionImpact: deletePreflight?.deletionImpact ?? objectTypeDeletionImpact(objectType, options.effectiveData, options.i18n),
          notes: [`Delete object type ${objectType.id} requested from Foundry web`]
        }
      );
      const foundryConfig = await options.refreshFoundryConfig();
      const updatedDraft = foundryConfig?.drafts.find((item) => item.draftId === result.draft.draftId) ?? result.draft;
      setDeletePreflightOpen(false);
      setDeletePreflightObject(null);
      setDeletePreflight(null);
      options.onSelect({ type: "foundryConfigDraft", id: updatedDraft.draftId, payload: updatedDraft });
      setReviewFocusDraftIds([updatedDraft.draftId]);
      setReviewChangesOpen(true);
      options.setWorkspaceNotice(options.i18n.t("workspace.objectTypeDeleteDraftCreated", { title: updatedDraft.title }));
    } catch (err) {
      options.setWorkspaceNotice(err instanceof Error ? err.message : options.i18n.t("workspace.objectConfigSaveFailed"));
    } finally {
      setSaving(false);
    }
  }

  function handleOpenDeleteDependency(item: ObjectTypeDeletePolicyItem) {
    const id = typeof item.id === "string" ? item.id : "";
    setDeletePreflightOpen(false);
    if (item.kind === "action_type") {
      options.onOntologyViewChange("resources");
      options.onSelect(id ? { type: "actionType", id, payload: item } : null);
      options.onNavigateToSection("ontology");
      return;
    }
    if (item.kind === "application") {
      const producer = typeof item.producer === "string" ? item.producer : "";
      options.onNavigateToSection(producer === "agent" ? "agentStudio" : producer === "workshop" ? "workshop" : "overview");
      options.onSelect(id ? { type: "platformApplication", id, payload: item } : null);
      return;
    }
    if (item.kind === "business_capability") {
      options.onNavigateToSection("governance");
      options.onSelect(id ? { type: "businessCapability", id, payload: item } : null);
    }
  }

  async function handleOpenOntologyReviewChanges() {
    setReviewChangesError(null);
    setReviewFocusDraftIds(null);
    const localOnlyDrafts = options.localDraftObjects.filter((draft) =>
      !draft.draftId && draftMatchesProject(draft, options.projectContextId)
    );
    if (!localOnlyDrafts.length) {
      setReviewChangesOpen(true);
      return;
    }

    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const count = await saveLocalOnlyDrafts();
      options.setWorkspaceNotice(options.i18n.t("workspace.savedToBackend", { count }));
    } catch (err) {
      const message = err instanceof Error ? err.message : options.i18n.t("workspace.saveToBackendFailed");
      setReviewChangesError(message);
      options.setWorkspaceNotice(message);
    } finally {
      setSaving(false);
      setReviewChangesOpen(true);
    }
  }

  function handleOpenOntologyReviewDraft(draftId: string) {
    setReviewChangesError(null);
    setReviewFocusDraftIds([draftId]);
    setReviewChangesOpen(true);
  }

  async function handleSavePendingOntologyChanges(draftIds: string[]) {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    const drafts = selectedPendingReviewDrafts(options.reviewDrafts, draftIds);
    if (!drafts.length) {
      setReviewChangesOpen(false);
      return;
    }
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const draftsToSubmit = drafts.filter((draft) => draft.status !== "in_review");
      const results = await Promise.allSettled(draftsToSubmit.map((draft) => apiPost<FoundryConfigDraftResponse>(
        foundryConfigDraftActionPath(draft, "review"),
        foundryConfigDraftTransitionRequest(draft, [
          `Submitted for ontology review from Foundry web at ${new Date().toISOString()}`
        ])
      )));
      await options.refreshFoundryConfig();
      await refreshOntologyWorkingStates();
      const failures = results.filter((result): result is PromiseRejectedResult => result.status === "rejected");
      if (failures.length) {
        throw new Error(failures
          .map((failure) => failure.reason instanceof Error ? failure.reason.message : String(failure.reason))
          .join(" | "));
      }
      options.setDirty(false);
      setReviewChangesOpen(false);
      options.setWorkspaceNotice({
        message: options.i18n.t("workspace.submittedForOntologyReview", { count: draftsToSubmit.length }),
        scope: "ontology",
        intent: "primary"
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : options.i18n.t("workspace.saveToOntologyFailed");
      setReviewChangesError(message);
      options.setWorkspaceNotice({ message, scope: "ontology", intent: "danger" });
    } finally {
      setSaving(false);
    }
  }

  async function handleReviewChanges() {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const draftsWithIds = options.localDraftObjects.filter((draft) => draft.draftId);
      const validations = await Promise.all(draftsWithIds.map((draft) => apiPost<FoundryConfigDraftValidationResponse>(
        foundryConfigDraftActionPath(draft, "validate")
      )));
      const foundryConfig = await options.refreshFoundryConfig();
      options.setWorkspaceNotice(options.i18n.t("workspace.validationComplete", { count: validations.length }));
      options.onNavigateToSection("governance");
      options.onSelect({
        type: "workspaceChanges",
        id: "foundry-config-workspace",
        payload: {
          dirty: options.dirty,
          savedAt: options.savedAt,
          drafts: foundryConfig?.drafts ?? [],
          validations
        }
      });
    } catch {
      options.onNavigateToSection("governance");
      options.onSelect({
        type: "workspaceChanges",
        id: "local-workspace",
        payload: {
          dirty: options.dirty,
          savedAt: options.savedAt,
          localDraftObjects: options.localDraftObjects
        }
      });
      options.setWorkspaceNotice(options.i18n.t("workspace.validationFallback"));
    } finally {
      setSaving(false);
    }
  }

  async function handleFoundryDraftAction(draft: FoundryConfigDraftRecord, action: FoundryConfigDraftAction) {
    if (!requireCapability(
      ontologyDraftActionAllowed(options.capabilities, action),
      action === "publish" ? "ontology.publish" : action === "reject" ? "ontology.review" : "ontology.edit"
    )) return;
    setSaving(true);
    setReviewChangesError(null);
    options.setWorkspaceNotice(null);
    try {
      const path = foundryConfigDraftActionPath(draft, action);
      const body = action === "validate"
        ? {}
        : foundryConfigDraftTransitionRequest(draft, [`${action} requested from Foundry web`]);
      const result = await apiPost<FoundryConfigDraftResponse | FoundryConfigDraftValidationResponse>(path, body);
      const foundryConfig = await options.refreshFoundryConfig();
      if (draft.kind === "ontology" || draft.kind === "ontology_object_type") {
        await refreshOntologyWorkingStates();
      }
      if (action === "publish") {
        await options.refreshOntologyRegistry();
      }
      const updatedDraft = foundryConfig?.drafts.find((item) => item.draftId === draft.draftId) ?? result.draft;
      options.onSelect({ type: "foundryConfigDraft", id: updatedDraft.draftId, payload: updatedDraft });
      options.setWorkspaceNotice(options.i18n.t(
        action === "validate"
          ? "workspace.draftValidated"
          : action === "review"
            ? "workspace.draftReviewRequested"
            : action === "publish"
              ? "workspace.draftPublished"
              : "workspace.draftRejected",
        { title: updatedDraft.title }
      ));
    } catch (err) {
      const message = err instanceof Error ? err.message : options.i18n.t("workspace.draftActionFailed");
      setReviewChangesError(message);
      options.setWorkspaceNotice({ message, scope: "ontology", intent: "danger" });
    } finally {
      setSaving(false);
    }
  }

  async function handleRebaseOntologyWorkingState(workingState: OntologyWorkingState) {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    const projectId = options.projectContextId;
    if (!projectId) return;
    setSaving(true);
    setReviewChangesError(null);
    options.setWorkspaceNotice(null);
    try {
      const response = await apiPost<OntologyWorkingStateResponse>(
        withProjectIdQuery(
          `/api/ontology/working-states/${encodeURIComponent(workingState.workingStateId)}/rebase`,
          projectId,
          ontologyBranchScope(options.ontologyBranchId).branchId
        ),
        { expectedRevision: workingState.revision }
      );
      await options.refreshFoundryConfig();
      await refreshOntologyWorkingStates();
      options.setWorkspaceNotice(options.i18n.t("workspace.ontologyWorkingStateRebased", {
        title: response.workingState.title
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : options.i18n.t("workspace.draftActionFailed");
      setReviewChangesError(message);
      options.setWorkspaceNotice({ message, scope: "ontology", intent: "danger" });
    } finally {
      setSaving(false);
    }
  }

  async function handleReviewOntologyWorkingStateResource(
    workingState: OntologyWorkingState,
    resource: OntologyWorkingStateResourceRef,
    decision: OntologyWorkingStateReviewDecision
  ) {
    if (!requireCapability(options.capabilities.review, "ontology.review")) return;
    const projectId = options.projectContextId;
    if (!projectId) return;
    setSaving(true);
    setReviewChangesError(null);
    options.setWorkspaceNotice(null);
    try {
      const response = await apiPost<OntologyWorkingStateResponse>(
        withProjectIdQuery(
          `/api/ontology/working-states/${encodeURIComponent(workingState.workingStateId)}/resource-reviews`,
          projectId,
          ontologyBranchScope(options.ontologyBranchId).branchId
        ),
        {
          resource,
          decision,
          expectedRevision: workingState.revision
        }
      );
      await options.refreshFoundryConfig();
      await refreshOntologyWorkingStates();
      options.setWorkspaceNotice({
        message: options.i18n.t(
          decision === "approved"
            ? "workspace.ontologyResourceReviewApproved"
            : "workspace.ontologyResourceReviewRejected",
          { title: response.workingState.title, resource: resource.label ?? resource.id }
        ),
        scope: "ontology",
        intent: decision === "approved" ? "success" : "warning"
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : options.i18n.t("workspace.draftActionFailed");
      setReviewChangesError(message);
      options.setWorkspaceNotice({ message, scope: "ontology", intent: "danger" });
    } finally {
      setSaving(false);
    }
  }

  async function handleAdministrativeApproveOntologyWorkingState(workingState: OntologyWorkingState) {
    if (!requireCapability(options.capabilities.review, "ontology.review")) return;
    const projectId = options.projectContextId;
    if (!projectId || !options.canUseAdministrativeSelfApproval) return;
    setSaving(true);
    setReviewChangesError(null);
    options.setWorkspaceNotice(null);
    try {
      let currentWorkingState = workingState;
      const reason = "Single-admin environment: platform administrator approved all resources after explicit UI confirmation.";
      for (const policy of workingState.protectionPolicies) {
        const alreadyApproved = currentWorkingState.resourceReviews.some((review) =>
          review.decision === "approved"
          && review.resource.kind === policy.resource.kind
          && review.resource.id === policy.resource.id
        );
        if (alreadyApproved) continue;
        const response = await apiPost<OntologyWorkingStateResponse>(
          withProjectIdQuery(
            `/api/ontology/working-states/${encodeURIComponent(workingState.workingStateId)}/resource-reviews`,
            projectId,
            ontologyBranchScope(options.ontologyBranchId).branchId
          ),
          {
            resource: policy.resource,
            decision: "approved",
            administrativeOverrideReason: reason,
            expectedRevision: currentWorkingState.revision
          }
        );
        currentWorkingState = response.workingState;
      }
      await options.refreshFoundryConfig();
      await refreshOntologyWorkingStates();
      options.setWorkspaceNotice({
        message: options.i18n.t("workspace.ontologyAdministrativeApprovalComplete", {
          title: currentWorkingState.title,
          count: workingState.protectionPolicies.length
        }),
        scope: "ontology",
        intent: "success"
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : options.i18n.t("workspace.draftActionFailed");
      setReviewChangesError(message);
      options.setWorkspaceNotice({ message, scope: "ontology", intent: "danger" });
    } finally {
      setSaving(false);
    }
  }

  async function handleResolveOntologyWorkingStateConflicts(
    workingState: OntologyWorkingState,
    strategy: Extract<OntologyWorkingStateConflictResolutionStrategy, "use_main" | "keep_working">
  ) {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    const projectId = options.projectContextId;
    if (!projectId) return;
    const conflicts = workingState.conflicts.filter((conflict) =>
      conflict.code === "resource_created" || conflict.code === "resource_modified" || conflict.code === "resource_deleted"
    );
    if (!conflicts.length) return;
    setSaving(true);
    setReviewChangesError(null);
    options.setWorkspaceNotice(null);
    try {
      const response = await apiPost<OntologyWorkingStateResponse>(
        withProjectIdQuery(
          `/api/ontology/working-states/${encodeURIComponent(workingState.workingStateId)}/resolve-conflicts`,
          projectId,
          ontologyBranchScope(options.ontologyBranchId).branchId
        ),
        {
          resolutions: conflicts.map((conflict) => ({ resource: conflict.resource, strategy })),
          expectedRevision: workingState.revision
        }
      );
      await options.refreshFoundryConfig();
      await refreshOntologyWorkingStates();
      options.setWorkspaceNotice({
        message: options.i18n.t("workspace.ontologyConflictsResolved", {
          title: response.workingState.title,
          count: conflicts.length
        }),
        scope: "ontology",
        intent: "success"
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : options.i18n.t("workspace.draftActionFailed");
      setReviewChangesError(message);
      options.setWorkspaceNotice({ message, scope: "ontology", intent: "danger" });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveOntologySchemaMigrationPlan(
    workingState: OntologyWorkingState,
    instructions: OntologySchemaMigrationInstruction[]
  ) {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    const projectId = options.projectContextId;
    if (!projectId) return;
    setSaving(true);
    setReviewChangesError(null);
    options.setWorkspaceNotice(null);
    try {
      await apiPost<OntologyWorkingStateResponse>(
        withProjectIdQuery(
          `/api/ontology/working-states/${encodeURIComponent(workingState.workingStateId)}/schema-migration-plan`,
          projectId,
          ontologyBranchScope(options.ontologyBranchId).branchId
        ),
        { instructions, expectedRevision: workingState.revision }
      );
      await apiPost(
        withProjectIdQuery(
          `/api/foundry-config/drafts/${encodeURIComponent(workingState.workingStateId)}/validate`,
          projectId,
          ontologyBranchScope(options.ontologyBranchId).branchId
        ),
        {}
      );
      await options.refreshFoundryConfig();
      await refreshOntologyWorkingStates();
      options.setWorkspaceNotice({
        message: options.i18n.t("workspace.ontologySchemaMigrationPlanSaved", {
          title: workingState.title,
          count: instructions.length
        }),
        scope: "ontology",
        intent: "success"
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : options.i18n.t("workspace.draftActionFailed");
      setReviewChangesError(message);
      options.setWorkspaceNotice({ message, scope: "ontology", intent: "danger" });
    } finally {
      setSaving(false);
    }
  }

  return {
    deletePreflight,
    deletePreflightError,
    deletePreflightLoading,
    deletePreflightObject,
    deletePreflightOpen,
    handleCreateActionTypeDraft,
    handleCreateObjectTypeDeleteDraft,
    handleDeleteObjectType,
    handleFoundryDraftAction,
    handleImportOntologyBlueprint,
    handleNewDraftObject,
    handleOpenDeleteDependency,
    handleOpenOntologyReviewDraft,
    handleOpenOntologyReviewChanges,
    handleAdministrativeApproveOntologyWorkingState,
    handleRebaseOntologyWorkingState,
    handleReviewOntologyWorkingStateResource,
    handleResolveOntologyWorkingStateConflicts,
    handleSaveOntologySchemaMigrationPlan,
    handleReviewChanges,
    handleSaveObjectTypeConfig,
    handleSaveOntologyAuxiliaryResourceDraft,
    handleSavePendingOntologyChanges,
    handleSaveWorkspace,
    reviewChangesError,
    reviewChangesOpen,
    reviewFocusDraftIds,
    ontologyWorkingStates,
    saving,
    setDeletePreflightOpen,
    setReviewChangesOpen
  };
}

function localizedDeletePreflightResponse(response: ObjectTypeDeletePreflightResponse, i18n: Pick<I18nApi, "number" | "t">): ObjectTypeDeletePreflightResponse {
  return {
    ...response,
    deletionImpact: {
      ...response.deletionImpact,
      deletionPolicy: deletionPolicyFromImpact(response.deletionImpact, i18n) as ObjectTypeDeletePreflightResponse["deletionImpact"]["deletionPolicy"]
    }
  };
}
