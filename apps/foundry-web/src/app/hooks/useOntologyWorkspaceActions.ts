import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { ontologyLinkTypeCandidates, ontologyResourceBinding } from "#shared/ontology";
import type {
  OntologyWorkingState,
  OntologySchemaMigrationInstruction,
  OntologyWorkingStateConflictResolutionStrategy,
  OntologyWorkingStateResourceRef,
  OntologyWorkingStateResourceReviewBatchRequest,
  OntologyWorkingStateReviewDecision,
  OntologyWorkingStateResponse,
  OntologyWorkingStatesResponse
} from "#shared/ontology";
import { ApiError, apiGet, apiPatch, apiPost } from "../../shared/api";
import { withProjectIdQuery, withProjectResourceQuery } from "../../shared/project-query";
import type { I18nApi } from "../../i18n";
import type {
  ActionTypeRegistryResponse,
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
  SaveObjectTypeConfig,
  SectionId,
  Selection
} from "../../shared/types";
import type { OntologyAuxiliaryResourceDraft } from "../../shared/ontology-auxiliary-resource-model";
import type { OntologyBlueprintDraft } from "../../shared/ontology-blueprint-model";
import { upsertDraftObject } from "../../shared/foundry-draft-collection";
import { resourcesAwaitingOntologyApproval, selectedPendingReviewDrafts } from "../../shared/ontology-review-model";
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
  initialReviewOpen?: boolean;
  projectContextId?: string;
  refreshActionTypeRegistry: () => Promise<ActionTypeRegistryResponse | null>;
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

type BlueprintLinkImpact = {
  linkTypeId: string;
  baselineDigest: string;
  candidateDigest: string;
};

async function loadBlueprintLinkImpact(
  link: OntologyBlueprintDraft["payload"]["links"][number],
  projectId: string,
  branchId?: string
): Promise<BlueprintLinkImpact> {
  const binding = projectBindingFromUnknown(link);
  const path = withProjectResourceQuery(
    `/api/ontology/links/${encodeURIComponent(link.id)}/change-impact`,
    projectId,
    binding?.resourceId,
    binding?.resourceType,
    branchId
  );
  try {
    return await apiPost<BlueprintLinkImpact>(path, link);
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      const blockers = (error.body as { summary?: { blockers?: string[] } } | null)?.summary?.blockers;
      if (Array.isArray(blockers) && blockers.length) throw new Error(`${link.id}: ${blockers.join(" ")}`);
    }
    throw error;
  }
}

export function useOntologyWorkspaceActions(options: OntologyWorkspaceActionsOptions) {
  const workspaceScope = useMemo(() => ({
    projectId: options.projectContextId,
    branchId: options.ontologyBranchId ?? "main"
  }), [options.projectContextId, options.ontologyBranchId]);
  const currentWorkspaceScope = useRef<typeof workspaceScope | null>(workspaceScope);
  const previousWorkspaceScope = useRef(workspaceScope);
  const pendingDraftActions = useMemo(() => new Set<string>(), [workspaceScope]);
  useLayoutEffect(() => {
    currentWorkspaceScope.current = workspaceScope;
    return () => { currentWorkspaceScope.current = null; };
  }, [workspaceScope]);
  const requests = useMemo(() => ({
    workingStateRead: 0,
    objectConfigSaveInFlight: false,
    localDraftSaveInFlight: false,
    objectTypeDeleteInFlight: false
  }), [workspaceScope]);
  const [pendingSaves, setPendingSaves] = useState({ scope: workspaceScope, count: 0 });
  const saving = pendingSaves.scope === workspaceScope && pendingSaves.count > 0;
  function setSaving(pending: boolean) {
    if (currentWorkspaceScope.current !== workspaceScope) return;
    setPendingSaves(current => ({
      scope: workspaceScope,
      count: Math.max(0, (current.scope === workspaceScope ? current.count : 0) + (pending ? 1 : -1))
    }));
  }
  const [reviewChangesOpen, setReviewChangesOpen] = useState(Boolean(options.initialReviewOpen));
  const [reviewFocusDraftIds, setReviewFocusDraftIds] = useState<string[] | null>(null);
  const [reviewChangesError, setReviewChangesError] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState<{
    scope: typeof workspaceScope;
    drafts: FoundryConfigDraftRecord[];
  }>();
  const workspaceDrafts = options.data.foundryConfig?.drafts;
  // A mutation response is authoritative even when the subsequent GET fails
  // or returns an older revision. Retire it once the workspace catches up.
  const acknowledgedDrafts = acknowledged?.scope === workspaceScope ? acknowledged.drafts : [];
  function mergeAcknowledgedDrafts(drafts: FoundryConfigDraftRecord[], updates: FoundryConfigDraftRecord[]) {
    if (!updates.length) return drafts;
    const byId = new Map(drafts.map(draft => [draft.draftId, draft]));
    for (const draft of updates) byId.set(draft.draftId, draft);
    return [...byId.values()];
  }
  function rememberAcknowledgedDrafts(drafts: FoundryConfigDraftRecord[]) {
    if (!drafts.length || currentWorkspaceScope.current !== workspaceScope) return;
    setAcknowledged(current => ({
      scope: workspaceScope,
      drafts: mergeAcknowledgedDrafts(current?.scope === workspaceScope ? current.drafts : [], drafts)
    }));
  }
  const reviewWorkspaceDrafts = mergeAcknowledgedDrafts(workspaceDrafts ?? [], acknowledgedDrafts);
  const [workingStateLoad, setWorkingStateLoad] = useState<{
    scope: typeof workspaceScope;
    states: OntologyWorkingState[];
  }>();
  const ontologyWorkingStates = workingStateLoad?.scope === workspaceScope ? workingStateLoad.states : [];
  type DeleteRequest = { scope: typeof workspaceScope; objectType: ObjectType; binding: ProjectResourceBinding };
  const [deleteCheck, setDeleteCheck] = useState<{
    request: DeleteRequest;
    loading: boolean;
    preflight?: ObjectTypeDeletePreflightResponse;
    error?: string;
  } | null>(null);
  const currentDeleteCheck = deleteCheck?.request.scope === workspaceScope ? deleteCheck : null;

  function requireCapability(allowed: boolean, permission: string): boolean {
    if (currentWorkspaceScope.current !== workspaceScope) return false;
    if (allowed) return true;
    options.setWorkspaceNotice({
      message: `This operation requires ${permission} for the current project.`,
      scope: "ontology",
      intent: "warning"
    });
    return false;
  }

  async function refreshOntologyWorkingStates(): Promise<OntologyWorkingState[]> {
    const { projectId, branchId } = workspaceScope;
    if (!projectId || currentWorkspaceScope.current !== workspaceScope) return [];
    const read = ++requests.workingStateRead;
    const isCurrent = () => currentWorkspaceScope.current === workspaceScope && read === requests.workingStateRead;
    try {
      const response = await apiGet<OntologyWorkingStatesResponse>(
        withProjectIdQuery("/api/ontology/working-states", projectId, branchId)
      );
      if (!isCurrent()) return [];
      const states = response.workingStates;
      setWorkingStateLoad(current => {
        if (!current || current.scope !== workspaceScope) return { scope: workspaceScope, states };
        // A read can lag the revision just acknowledged by a review write.
        // Keep removals authoritative and only compare matching proposals.
        const previous = new Map(current.states.map(state => [state.workingStateId, state]));
        return { scope: workspaceScope, states: states.map(state => {
          const known = previous.get(state.workingStateId);
          return known && known.projectId === state.projectId && known.branchId === state.branchId
            && known.revision > state.revision ? known : state;
        }) };
      });
      return states;
    } catch (error) {
      if (!isCurrent()) return [];
      throw error;
    }
  }

  useLayoutEffect(() => {
    const previous = previousWorkspaceScope.current;
    previousWorkspaceScope.current = workspaceScope;
    // The first project resolution may be opening a deep-linked review.
    if (previous.branchId === workspaceScope.branchId && (!previous.projectId || previous.projectId === workspaceScope.projectId)) return;
    setReviewChangesOpen(false);
    setReviewFocusDraftIds(null);
    setReviewChangesError(null);
  }, [workspaceScope]);

  useEffect(() => {
    if (!acknowledged) return;
    setAcknowledged(current => {
      if (!current || current.scope !== workspaceScope) return undefined;
      const remaining = current.drafts.filter(draft => {
        const stored = workspaceDrafts?.find(item => item.draftId === draft.draftId);
        if (!stored) return true;
        return stored.revision !== undefined && draft.revision !== undefined
          ? stored.revision < draft.revision
          : stored.updatedAt < draft.updatedAt;
      });
      if (remaining.length === current.drafts.length) return current;
      return remaining.length ? { scope: workspaceScope, drafts: remaining } : undefined;
    });
  }, [workspaceScope, workspaceDrafts, acknowledged]);

  useEffect(() => {
    void refreshOntologyWorkingStates().catch((error: unknown) => {
      if (currentWorkspaceScope.current !== workspaceScope) return;
      setReviewChangesError(error instanceof Error ? error.message : "Failed to load ontology working states");
    });
  }, [workspaceScope, options.data.foundryConfig?.generatedAt]);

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

  function requiredDraftBinding(payload: unknown): ProjectResourceBinding {
    const binding = currentProjectBinding(projectBindingFromUnknown(payload));
    if (!binding || binding.projectId !== workspaceScope.projectId) {
      throw new Error(options.i18n.t("workspace.platformDraftRequired"));
    }
    return binding;
  }

  async function openCreatedDraft(draft: FoundryConfigDraftRecord, kind: "action" | "resource" | "delete") {
    if (currentWorkspaceScope.current !== workspaceScope) return;
    const config = await options.refreshFoundryConfig().catch(() => null);
    if (currentWorkspaceScope.current !== workspaceScope) return;
    const stored = config?.drafts.find(item => item.draftId === draft.draftId);
    const updated = stored ?? draft;
    if (!stored) {
      rememberAcknowledgedDrafts([draft]);
      void refreshOntologyWorkingStates().catch(() => undefined);
    }
    if (kind === "resource") {
      void options.refreshOntologyRegistry().catch(() => null);
      options.onOntologyViewChange("resources");
      options.onNavigateToSection("ontology");
    }
    options.onSelect({ type: "foundryConfigDraft", id: updated.draftId, payload: updated });
    setReviewChangesError(null);
    setReviewFocusDraftIds([updated.draftId]);
    setReviewChangesOpen(true);
    const key = kind === "action" ? "workspace.actionTypeDraftCreated"
      : kind === "resource" ? "workspace.ontologyResourceDraftCreated" : "workspace.objectTypeDeleteDraftCreated";
    options.setWorkspaceNotice(options.i18n.t(key, { title: updated.title }));
  }

  async function saveLocalOnlyDrafts(): Promise<number> {
    const missingBindingMessage = options.i18n.t("workspace.platformDraftRequired");
    if (!workspaceScope.projectId) throw new Error(missingBindingMessage);
    const localOnlyDrafts = options.localDraftObjects.filter((draft) =>
      !draft.draftId && draftMatchesProject(draft, workspaceScope.projectId)
    );
    const draftsWithBindings = localOnlyDrafts.map((draft) => {
      const binding = currentProjectBinding(draft.projectBinding ?? projectBindingFromUnknown(draft));
      if (!binding || binding.projectId !== workspaceScope.projectId) throw new Error(missingBindingMessage);
      return { draft, binding };
    });
    const { objectTypeDraftPayload, objectTypeName } = await import("../../shared/foundry-model");
    if (currentWorkspaceScope.current !== workspaceScope) return 0;

    const results = await Promise.allSettled(draftsWithBindings.map(async ({ draft, binding }) => {
      const scopedDraft = { ...draft, projectBinding: binding };
      const response = await apiPost<FoundryConfigDraftResponse>("/api/foundry-config/drafts/object-types", {
        title: objectTypeName(scopedDraft),
        ...ontologyBranchScope(workspaceScope.branchId),
        ...draftScope(binding),
        objectType: objectTypeDraftPayload(scopedDraft)
      });
      return { local: draft, stored: response.draft };
    }));
    const accepted = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
    const savedDrafts = new Set(accepted.map(item => item.local));
    // Reconcile even after navigation. Remove only the exact local versions
    // acknowledged by the server so a newer edit or failed save remains local.
    if (savedDrafts.size) options.setLocalDraftObjects((items) => items.filter((item) => !savedDrafts.has(item)));
    if (currentWorkspaceScope.current !== workspaceScope) return savedDrafts.size;
    rememberAcknowledgedDrafts(accepted.map(item => item.stored));
    const failure = results.find((result) => result.status === "rejected");
    if (savedDrafts.size) await options.refreshFoundryConfig().catch(() => null);
    if (failure) throw failure.reason;
    if (currentWorkspaceScope.current === workspaceScope) options.setDirty(false);
    return savedDrafts.size;
  }

  async function handleCreateActionTypeDraft(payload: Record<string, unknown>): Promise<void> {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const binding = requiredDraftBinding(payload);
      const scopedPayload = { ...payload, ...draftScope(binding), projectBinding: binding };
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
      await openCreatedDraft(result.draft, "action");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveOntologyAuxiliaryResourceDraft(draft: OntologyAuxiliaryResourceDraft): Promise<void> {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const binding = requiredDraftBinding(draft.payload);
      const scopedPayload = { ...draft.payload, ...draftScope(binding), projectBinding: binding };
      const editingExistingLink = draft.kind === "linkType"
        && Array.isArray(draft.payload.links)
        && draft.payload.links.some((link) => link?.id === draft.id && link.operation !== "delete" && link.deleted !== true)
        && ontologyLinkTypeCandidates(options.effectiveData.ontology?.links ?? [], draft.id, binding).some(link => {
          const existing = ontologyResourceBinding(link);
          return existing.resourceId === binding.resourceId && existing.resourceType === binding.resourceType;
        });
      const request = {
        title: draft.title,
        payload: scopedPayload,
        notes: [`${draft.kind} ${draft.id} saved from Ontology Manager`]
      };
      const result = editingExistingLink
        ? await apiPost<FoundryConfigDraftResponse>(withProjectResourceQuery(
            `/api/ontology/links/${encodeURIComponent(draft.id)}/drafts`,
            binding.projectId, binding.resourceId, binding.resourceType, options.ontologyBranchId
          ), request)
        : await apiPost<FoundryConfigDraftResponse>("/api/foundry-config/drafts", {
            ...request,
            kind: "ontology",
            ...ontologyBranchScope(options.ontologyBranchId),
            ...draftScope(binding)
          });
      await openCreatedDraft(result.draft, "resource");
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
      if (!binding || binding.projectId !== workspaceScope.projectId) {
        throw new Error(options.i18n.t("ontology.linkWizard.changeImpactMissingScope"));
      }
      const branchScope = ontologyBranchScope(workspaceScope.branchId);
      const updatedLinkIds = new Set(draft.payload.importOperations.updatedLinkTypeIds);
      const linkChangeImpacts = await Promise.all(draft.payload.links
        .filter((link) => updatedLinkIds.has(link.id))
        .map((link) => loadBlueprintLinkImpact(link, binding.projectId, branchScope.branchId)));
      if (currentWorkspaceScope.current !== workspaceScope) return;
      const scopedPayload = {
        ...draft.payload,
        ...draftScope(binding),
        projectBinding: binding,
        ...(linkChangeImpacts.length ? { linkChangeImpacts } : {})
      };
      const result = await apiPost<FoundryConfigDraftResponse>("/api/foundry-config/drafts", {
        kind: "ontology",
        title: draft.title,
        ...branchScope,
        payload: scopedPayload,
        ...draftScope(binding),
        notes: [
          `Ontology blueprint ${draft.id} imported from ${fileName || "JSON file"}`,
          "Import created a governed draft; no resources were published or overwritten."
        ]
      });
      await openCreatedDraft(result.draft, "resource");
    } finally {
      setSaving(false);
    }
  }

  async function handleNewDraftObject(wizard?: CreateObjectTypeWizardValue) {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    const binding = currentOntologyObjectBinding(wizard?.projectBinding);
    if (!binding) {
      options.setWorkspaceNotice(options.i18n.t("workspace.platformDraftRequired"));
      return;
    }
    const [{ normalizeOntologyPropertyType, objectTypeDraftPayload, objectTypeName }, { objectTypeFromFoundryDraft }] = await Promise.all([
      import("../../shared/foundry-model"),
      import("../../shared/foundry-draft-model")
    ]);
    if (currentWorkspaceScope.current !== workspaceScope) return;
    const index = options.localDraftObjects.length + 1;
    const now = new Date().toISOString();
    const wizardProperties: LocalObjectType["properties"] = (wizard?.properties ?? [{ id: "id", label: "ID", type: "string", required: true, sourceField: "id" }]).map((property) => ({
      ...property,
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
      projectBinding: binding,
      generatedActionKinds: wizard?.generatedActionKinds,
      actionSubmission: wizard?.actionSubmission,
      localDraft: true,
      editedAt: now
    };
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
      const backendDraft = objectTypeFromFoundryDraft(result.draft) ?? {
        ...draft, draftId: result.draft.draftId, draftStatus: result.draft.status,
        draftRevision: result.draft.revision, editedAt: result.draft.updatedAt
      };
      if (currentWorkspaceScope.current !== workspaceScope) return;
      await options.refreshFoundryConfig().catch(() => null);
      if (currentWorkspaceScope.current !== workspaceScope) return;
      options.rememberDraftObject(backendDraft);
      options.setDirty(true);
      options.onQueryChange("");
      options.onOntologyViewChange("resources");
      options.onNavigateToSection("ontology");
      options.onSelect({ type: "objectType", id: backendDraft.id, payload: backendDraft });
      options.setWorkspaceNotice(options.i18n.t("workspace.backendDraftCreated", { title: objectTypeName(backendDraft) }));
    } catch (err) {
      if (currentWorkspaceScope.current !== workspaceScope) return;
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

  const handleSaveObjectTypeConfig: SaveObjectTypeConfig = async (objectType, { retainLocalOnFailure = true } = {}) => {
    if (requests.objectConfigSaveInFlight) return { status: "failed", message: options.i18n.t("status.loading") };
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) {
      return { status: "failed", message: options.i18n.t("workspace.platformDraftRequired") };
    }
    // Publication must replace the definition at its existing scope.
    const binding = currentProjectBinding(objectType.projectBinding ?? projectBindingFromUnknown(objectType));
    if (!binding || (workspaceScope.projectId && binding.projectId !== workspaceScope.projectId)) {
      const message = options.i18n.t("workspace.platformDraftRequired");
      options.setWorkspaceNotice({ message, scope: "ontology", intent: "warning" });
      return { status: "failed", message };
    }
    const now = new Date().toISOString();
    const draftObject: LocalObjectType = {
      ...objectType,
      projectBinding: binding,
      localDraft: true,
      editedAt: objectType.draftId ? objectType.editedAt : now
    };
    requests.objectConfigSaveInFlight = true;
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const [{ objectTypeDraftPayload, objectTypeName }, { objectTypeFromFoundryDraft }] = await Promise.all([
        import("../../shared/foundry-model"),
        import("../../shared/foundry-draft-model")
      ]);
      if (currentWorkspaceScope.current !== workspaceScope) return { status: "scopeChanged" };
      const requestBody = {
        title: objectTypeName(draftObject),
        notes: [`Object type config edited from Foundry web at ${now}`],
        ...ontologyBranchScope(options.ontologyBranchId),
        ...draftScope(binding),
        objectType: objectTypeDraftPayload(draftObject)
      };
      const original = draftObject.draftId ? workspaceDrafts?.find(item => item.draftId === draftObject.draftId) : undefined;
      const result = draftObject.draftId
        ? await apiPatch<FoundryConfigDraftResponse>(
            withProjectResourceQuery(
              `/api/foundry-config/drafts/object-types/${encodeURIComponent(draftObject.draftId)}`,
              binding.projectId, binding.resourceId, binding.resourceType, requestBody.branchId
            ),
            {
              ...requestBody,
              // The displayed version takes precedence over a later background refresh.
              expectedRevision: draftObject.draftRevision ?? original?.revision,
              expectedUpdatedAt: draftObject.editedAt ?? original?.updatedAt,
              expectedStatus: draftObject.draftStatus ?? original?.status
            }
          )
        : await apiPost<FoundryConfigDraftResponse>("/api/foundry-config/drafts/object-types", requestBody);
      const backendDraft = objectTypeFromFoundryDraft(result.draft) ?? {
        ...draftObject,
        draftId: result.draft.draftId,
        draftRevision: result.draft.revision,
        editedAt: result.draft.updatedAt,
        draftStatus: result.draft.status,
        validation: result.draft.validation
      };
      if (currentWorkspaceScope.current !== workspaceScope) return { status: "scopeChanged" };
      await options.refreshFoundryConfig().catch(() => null);
      if (currentWorkspaceScope.current !== workspaceScope) return { status: "scopeChanged" };
      options.rememberDraftObject(backendDraft);
      options.setDirty(false);
      options.setSavedAt(result.draft.updatedAt);
      options.onQueryChange("");
      options.onSelect(current => current?.type === "objectType" && current.id === backendDraft.id
        ? { type: "objectType", id: backendDraft.id, payload: backendDraft }
        : current);
      options.setWorkspaceNotice(options.i18n.t(
        draftObject.draftId ? "workspace.objectConfigDraftUpdated" : "workspace.objectConfigDraftCreated",
        { title: objectTypeName(backendDraft) }
      ));
      return { status: "saved", objectType: backendDraft };
    } catch (err) {
      if (currentWorkspaceScope.current !== workspaceScope) return { status: "scopeChanged" };
      if (retainLocalOnFailure) {
        options.setLocalDraftObjects(items => upsertDraftObject(items, draftObject));
        options.setDirty(true);
        options.onSelect(current => current?.type === "objectType" && current.id === draftObject.id
          ? { type: "objectType", id: draftObject.id, payload: draftObject }
          : current);
      }
      const message = err instanceof Error ? err.message : options.i18n.t("workspace.objectConfigSaveFailed");
      options.setWorkspaceNotice({ message, scope: "ontology", intent: "danger" });
      return { status: "failed", message };
    } finally {
      requests.objectConfigSaveInFlight = false;
      setSaving(false);
    }
  };

  async function handleSaveWorkspace() {
    if (requests.localDraftSaveInFlight) return;
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    requests.localDraftSaveInFlight = true;
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const count = await saveLocalOnlyDrafts();
      if (currentWorkspaceScope.current !== workspaceScope) return;
      options.setWorkspaceNotice(options.i18n.t("workspace.savedToBackend", { count }));
    } catch (err) {
      if (currentWorkspaceScope.current !== workspaceScope) return;
      options.setDirty(true);
      options.setWorkspaceNotice(err instanceof Error ? err.message : options.i18n.t("workspace.saveToBackendFailed"));
    } finally {
      requests.localDraftSaveInFlight = false;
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
    const binding = currentProjectBinding(objectType.projectBinding ?? projectBindingFromUnknown(objectType));
    if (!binding || (workspaceScope.projectId && binding.projectId !== workspaceScope.projectId)) {
      options.setWorkspaceNotice({
        message: options.i18n.t("workspace.platformDraftRequired"),
        scope: "ontology",
        intent: "warning"
      });
      return;
    }
    const request: DeleteRequest = { scope: workspaceScope, objectType, binding };
    setDeleteCheck({ request, loading: true });
    try {
      const response = await apiPost<ObjectTypeDeletePreflightResponse>(
        `/api/foundry-config/drafts/object-types/${encodeURIComponent(objectType.id)}/delete/preflight`,
        {
          ...ontologyBranchScope(options.ontologyBranchId),
          ...draftScope(binding),
          deletionImpact: objectTypeDeletionImpact(objectType, options.effectiveData, options.i18n)
        }
      );
      const preflight = localizedDeletePreflightResponse(response, options.i18n);
      setDeleteCheck((current) => current?.request === request
        ? { request, loading: false, preflight }
        : current);
    } catch (err) {
      const error = err instanceof Error ? err.message : options.i18n.t("workspace.draftActionFailed");
      setDeleteCheck((current) => current?.request === request
        ? { request, loading: false, error }
        : current);
    }
  }

  function closeDeletePreflight() {
    setDeleteCheck(null);
  }

  async function handleCreateObjectTypeDeleteDraft() {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    if (!currentDeleteCheck?.preflight?.canCreateDraft || requests.objectTypeDeleteInFlight) return;
    const { request, preflight } = currentDeleteCheck;
    if (currentWorkspaceScope.current !== request.scope) return;
    const { binding, objectType } = request;
    requests.objectTypeDeleteInFlight = true;
    setDeleteCheck((current) => current?.request === request ? { ...current, error: undefined } : current);
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const result = await apiPost<FoundryConfigDraftResponse>(
        `/api/foundry-config/drafts/object-types/${encodeURIComponent(objectType.id)}/delete`,
        {
          ...ontologyBranchScope(request.scope.branchId),
          ...draftScope(binding),
          deletionImpact: preflight.deletionImpact,
          notes: [`Delete object type ${objectType.id} requested from Foundry web`]
        }
      );
      await openCreatedDraft(result.draft, "delete");
      setDeleteCheck((current) => current?.request === request ? null : current);
    } catch (err) {
      const error = err instanceof Error ? err.message : options.i18n.t("workspace.objectConfigSaveFailed");
      setDeleteCheck((current) => current?.request === request ? { ...current, error } : current);
    } finally {
      requests.objectTypeDeleteInFlight = false;
      setSaving(false);
    }
  }

  function handleOpenDeleteDependency(item: ObjectTypeDeletePolicyItem) {
    const id = typeof item.id === "string" ? item.id : "";
    closeDeletePreflight();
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
    if (!localOnlyDrafts.length || !options.capabilities.edit) {
      setReviewChangesOpen(true);
      return;
    }

    if (requests.localDraftSaveInFlight) return;
    requests.localDraftSaveInFlight = true;
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const count = await saveLocalOnlyDrafts();
      if (currentWorkspaceScope.current !== workspaceScope) return;
      options.setWorkspaceNotice(options.i18n.t("workspace.savedToBackend", { count }));
    } catch (err) {
      if (currentWorkspaceScope.current !== workspaceScope) return;
      const message = err instanceof Error ? err.message : options.i18n.t("workspace.saveToBackendFailed");
      setReviewChangesError(message);
      options.setWorkspaceNotice(message);
    } finally {
      requests.localDraftSaveInFlight = false;
      setSaving(false);
      if (currentWorkspaceScope.current === workspaceScope) setReviewChangesOpen(true);
    }
  }

  function handleOpenOntologyReviewDraft(draftId: string, { refreshWorkspace = true } = {}) {
    if (currentWorkspaceScope.current !== workspaceScope) return;
    setReviewChangesError(null);
    setReviewFocusDraftIds([draftId]);
    setReviewChangesOpen(true);
    if (!refreshWorkspace || options.data.foundryConfig?.drafts.some((draft) => draft.draftId === draftId)) return;
    void options.refreshFoundryConfig().catch((error: unknown) => {
      if (currentWorkspaceScope.current !== workspaceScope) return;
      setReviewChangesError(error instanceof Error ? error.message : options.i18n.t("workspace.objectTypeDraftUnavailable"));
    });
  }

  async function handleSavePendingOntologyChanges(draftIds: string[]) {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    const drafts = selectedPendingReviewDrafts(mergeAcknowledgedDrafts(options.reviewDrafts, acknowledgedDrafts), draftIds);
    if (!drafts.length) {
      setReviewChangesOpen(false);
      return;
    }
    const draftsToSubmit = drafts.filter((draft) => draft.status !== "in_review");
    if (draftsToSubmit.some(draft => pendingDraftActions.has(draft.draftId))) return;
    for (const draft of draftsToSubmit) pendingDraftActions.add(draft.draftId);
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const results = await Promise.allSettled(draftsToSubmit.map((draft) => apiPost<FoundryConfigDraftResponse>(
        foundryConfigDraftActionPath(draft, "review"),
        foundryConfigDraftTransitionRequest(draft, [
          `Submitted for ontology review from Foundry web at ${new Date().toISOString()}`
        ])
      )));
      if (currentWorkspaceScope.current !== workspaceScope) return;
      rememberAcknowledgedDrafts(results.flatMap(result => result.status === "fulfilled" ? [result.value.draft] : []));
      await Promise.allSettled([options.refreshFoundryConfig(), refreshOntologyWorkingStates()]);
      if (currentWorkspaceScope.current !== workspaceScope) return;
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
      if (currentWorkspaceScope.current !== workspaceScope) return;
      const message = err instanceof Error ? err.message : options.i18n.t("workspace.saveToOntologyFailed");
      setReviewChangesError(message);
      options.setWorkspaceNotice({ message, scope: "ontology", intent: "danger" });
    } finally {
      for (const draft of draftsToSubmit) pendingDraftActions.delete(draft.draftId);
      setSaving(false);
    }
  }

  async function handleReviewChanges() {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    const localDraftObjects = options.localDraftObjects.filter(draft => draftMatchesProject(draft, workspaceScope.projectId));
    setSaving(true);
    options.setWorkspaceNotice(null);
    try {
      const draftsWithIds = localDraftObjects.filter((draft) => draft.draftId);
      const validations = await Promise.all(draftsWithIds.map((draft) => apiPost<FoundryConfigDraftValidationResponse>(
        foundryConfigDraftActionPath({ ...draft, ...ontologyBranchScope(workspaceScope.branchId) }, "validate")
      )));
      if (currentWorkspaceScope.current !== workspaceScope) return;
      const foundryConfig = await options.refreshFoundryConfig();
      if (currentWorkspaceScope.current !== workspaceScope) return;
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
      if (currentWorkspaceScope.current !== workspaceScope) return;
      options.onNavigateToSection("governance");
      options.onSelect({
        type: "workspaceChanges",
        id: "local-workspace",
        payload: {
          dirty: options.dirty,
          savedAt: options.savedAt,
          localDraftObjects
        }
      });
      options.setWorkspaceNotice(options.i18n.t("workspace.validationFallback"));
    } finally {
      setSaving(false);
    }
  }

  async function handleFoundryDraftAction(
    draft: FoundryConfigDraftRecord,
    action: FoundryConfigDraftAction,
    workingState?: OntologyWorkingState
  ) {
    if (!requireCapability(
      ontologyDraftActionAllowed(options.capabilities, action),
      action === "publish" ? "ontology.publish" : action === "reject" ? "ontology.review" : "ontology.edit"
    )) return;
    if (pendingDraftActions.has(draft.draftId)) return;
    pendingDraftActions.add(draft.draftId);
    setSaving(true);
    setReviewChangesError(null);
    options.setWorkspaceNotice(null);
    try {
      const reviewed = action === "publish" && workingState?.workingStateId === draft.draftId ? workingState : undefined;
      const path = foundryConfigDraftActionPath(reviewed?.projectId ? {
        draftId: draft.draftId,
        projectId: reviewed.projectId,
        resourceId: reviewed.resourceId,
        resourceType: reviewed.resourceType,
        branchId: reviewed.branchId
      } : draft, action);
      const body = action === "validate"
        ? {}
        : foundryConfigDraftTransitionRequest(reviewed ? {
            status: reviewed.phase,
            updatedAt: reviewed.updatedAt,
            revision: reviewed.revision
          } : draft, [`${action} requested from Foundry web`]);
      const result = await apiPost<FoundryConfigDraftResponse | FoundryConfigDraftValidationResponse>(path, body);
      if (currentWorkspaceScope.current !== workspaceScope) return;
      rememberAcknowledgedDrafts([result.draft]);
      const reads: Promise<unknown>[] = [];
      if (draft.kind === "ontology" || draft.kind === "ontology_object_type" || draft.kind === "action_type") {
        reads.push(refreshOntologyWorkingStates());
      }
      if (action === "publish") {
        reads.push(options.refreshOntologyRegistry(), options.refreshActionTypeRegistry());
      }
      const [foundryConfig] = await Promise.all([options.refreshFoundryConfig().catch(() => null), Promise.allSettled(reads)]);
      if (currentWorkspaceScope.current !== workspaceScope) return;
      const stored = foundryConfig?.drafts.find(item => item.draftId === draft.draftId);
      const updatedDraft = stored && (stored.revision ?? 0) >= (result.draft.revision ?? 0) ? stored : result.draft;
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
      if (currentWorkspaceScope.current !== workspaceScope) return;
      const message = err instanceof Error ? err.message : options.i18n.t("workspace.draftActionFailed");
      if (action === "publish" && err instanceof ApiError && err.status === 409) {
        await Promise.allSettled([options.refreshFoundryConfig(), refreshOntologyWorkingStates()]);
        if (currentWorkspaceScope.current !== workspaceScope) return;
      }
      setReviewChangesError(message);
      options.setWorkspaceNotice({ message, scope: "ontology", intent: "danger" });
    } finally {
      pendingDraftActions.delete(draft.draftId);
      setSaving(false);
    }
  }

  async function refreshUpdatedWorkingState(updated: OntologyWorkingState) {
    if (currentWorkspaceScope.current !== workspaceScope) return false;
    setWorkingStateLoad(current => {
      if (!current || current.scope !== workspaceScope) return current;
      return {
        ...current,
        states: current.states.map(state => state.workingStateId === updated.workingStateId
          && state.projectId === updated.projectId && state.branchId === updated.branchId && state.revision <= updated.revision
          ? updated : state)
      };
    });
    await Promise.allSettled([options.refreshFoundryConfig(), refreshOntologyWorkingStates()]);
    return currentWorkspaceScope.current === workspaceScope;
  }

  function reportWorkingStateError(error: unknown) {
    if (currentWorkspaceScope.current !== workspaceScope) return;
    const message = error instanceof Error ? error.message : options.i18n.t("workspace.draftActionFailed");
    setReviewChangesError(message);
    options.setWorkspaceNotice({ message, scope: "ontology", intent: "danger" });
  }

  async function handleRebaseOntologyWorkingState(workingState: OntologyWorkingState) {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    const projectId = workingState.projectId ?? options.projectContextId;
    if (!projectId) return;
    setSaving(true);
    setReviewChangesError(null);
    options.setWorkspaceNotice(null);
    try {
      const response = await apiPost<OntologyWorkingStateResponse>(
        withProjectIdQuery(
          `/api/ontology/working-states/${encodeURIComponent(workingState.workingStateId)}/rebase`,
          projectId,
          ontologyBranchScope(workingState.branchId).branchId
        ),
        { expectedRevision: workingState.revision }
      );
      if (!await refreshUpdatedWorkingState(response.workingState)) return;
      options.setWorkspaceNotice(options.i18n.t("workspace.ontologyWorkingStateRebased", {
        title: response.workingState.title
      }));
    } catch (error) {
      reportWorkingStateError(error);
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
    const projectId = workingState.projectId ?? resource.projectId ?? options.projectContextId;
    if (!projectId) return;
    setSaving(true);
    setReviewChangesError(null);
    options.setWorkspaceNotice(null);
    try {
      const response = await apiPost<OntologyWorkingStateResponse>(
        withProjectIdQuery(
          `/api/ontology/working-states/${encodeURIComponent(workingState.workingStateId)}/resource-reviews`,
          projectId,
          ontologyBranchScope(workingState.branchId).branchId
        ),
        {
          resource,
          decision,
          expectedRevision: workingState.revision
        }
      );
      if (!await refreshUpdatedWorkingState(response.workingState)) return;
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
      reportWorkingStateError(error);
    } finally {
      setSaving(false);
    }
  }

  async function handleAdministrativeApproveOntologyWorkingState(workingState: OntologyWorkingState) {
    if (!requireCapability(options.capabilities.review, "ontology.review")) return;
    const projectId = workingState.projectId ?? options.projectContextId;
    if (!projectId || !options.canUseAdministrativeSelfApproval) return;
    const resources = resourcesAwaitingOntologyApproval(workingState);
    if (!resources.length) return;
    setSaving(true);
    setReviewChangesError(null);
    options.setWorkspaceNotice(null);
    try {
      const reason = "Single-admin environment: platform administrator approved all resources after explicit UI confirmation.";
      const { workingState: reviewed } = await apiPost<OntologyWorkingStateResponse>(
        withProjectIdQuery(
          `/api/ontology/working-states/${encodeURIComponent(workingState.workingStateId)}/resource-reviews`,
          projectId,
          ontologyBranchScope(workingState.branchId).branchId
        ),
        {
          resources,
          decision: "approved",
          administrativeOverrideReason: reason,
          expectedRevision: workingState.revision
        } satisfies OntologyWorkingStateResourceReviewBatchRequest
      );
      if (!await refreshUpdatedWorkingState(reviewed)) return;
      options.setWorkspaceNotice({
        message: options.i18n.t("workspace.ontologyAdministrativeApprovalComplete", {
          title: reviewed.title,
          count: resources.length
        }),
        scope: "ontology",
        intent: "success"
      });
    } catch (error) {
      reportWorkingStateError(error);
    } finally {
      setSaving(false);
    }
  }

  async function handleResolveOntologyWorkingStateConflicts(
    workingState: OntologyWorkingState,
    strategy: Extract<OntologyWorkingStateConflictResolutionStrategy, "use_main" | "keep_working">
  ) {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    const projectId = workingState.projectId ?? options.projectContextId;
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
          ontologyBranchScope(workingState.branchId).branchId
        ),
        {
          resolutions: conflicts.map((conflict) => ({ resource: conflict.resource, strategy })),
          expectedRevision: workingState.revision
        }
      );
      if (!await refreshUpdatedWorkingState(response.workingState)) return;
      options.setWorkspaceNotice({
        message: options.i18n.t("workspace.ontologyConflictsResolved", {
          title: response.workingState.title,
          count: conflicts.length
        }),
        scope: "ontology",
        intent: "success"
      });
    } catch (error) {
      reportWorkingStateError(error);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveOntologySchemaMigrationPlan(
    workingState: OntologyWorkingState,
    instructions: OntologySchemaMigrationInstruction[]
  ) {
    if (!requireCapability(options.capabilities.edit, "ontology.edit")) return;
    const projectId = workingState.projectId ?? options.projectContextId;
    if (!projectId) return;
    setSaving(true);
    setReviewChangesError(null);
    options.setWorkspaceNotice(null);
    try {
      const response = await apiPost<OntologyWorkingStateResponse>(
        withProjectIdQuery(
          `/api/ontology/working-states/${encodeURIComponent(workingState.workingStateId)}/schema-migration-plan`,
          projectId,
          ontologyBranchScope(workingState.branchId).branchId
        ),
        { instructions, expectedRevision: workingState.revision }
      );
      if (currentWorkspaceScope.current !== workspaceScope) return;
      await apiPost(
        withProjectIdQuery(
          `/api/foundry-config/drafts/${encodeURIComponent(workingState.workingStateId)}/validate`,
          projectId,
          ontologyBranchScope(workingState.branchId).branchId
        ),
        {}
      );
      if (!await refreshUpdatedWorkingState(response.workingState)) return;
      options.setWorkspaceNotice({
        message: options.i18n.t("workspace.ontologySchemaMigrationPlanSaved", {
          title: workingState.title,
          count: instructions.length
        }),
        scope: "ontology",
        intent: "success"
      });
    } catch (error) {
      reportWorkingStateError(error);
    } finally {
      setSaving(false);
    }
  }

  return {
    deletePreflight: currentDeleteCheck?.preflight ?? null,
    deletePreflightError: currentDeleteCheck?.error ?? null,
    deletePreflightLoading: currentDeleteCheck?.loading ?? false,
    deletePreflightObject: currentDeleteCheck?.request.objectType ?? null,
    deletePreflightOpen: currentDeleteCheck !== null,
    closeDeletePreflight,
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
    reviewWorkspaceDrafts,
    ontologyWorkingStates,
    saving,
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
