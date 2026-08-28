// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { PlatformApplicationsResponse } from "#shared/applications";
import {
  WORKSHOP_RESOURCE_TYPE,
  type WorkshopBindingsResponse,
  type WorkshopPublishApprovalRecord,
  type WorkshopPublishValidationResult
} from "#shared/workshop";
import type { useI18n } from "../../../i18n/context";
import {
  loadWorkshopBindings,
  loadWorkshopDraft,
  loadWorkshopDraftRecords,
  loadWorkshopPublishApprovals,
  loadWorkshopPublishedApps
} from "../clients/workshopClient";
import {
  mergeWorkshopDraftRecords,
  sameWorkshopResourceBinding,
  workshopBindingFromDraft,
  workshopBindingFromRecord,
  type WorkshopResourceBinding
} from "../model";
import { defaultCanvasSections, isWidgetKind } from "../workshopConfig";
import {
  createWorkshopDraftId,
  isWorkshopPublishValidation,
  loadActiveDraftId,
  saveActiveDraftId,
  type WorkshopDraftStorageScope
} from "../workshopDraftStorage";
import { workshopDraftFingerprint } from "../model";
import type { WorkshopPublishedAppRouteTarget } from "../model/share";
import type { WorkshopRuntimeScope } from "../model/workshopRuntimeScope";
import type {
  CanvasSection,
  CanvasSectionId,
  LayoutDirection,
  ObjectSetVariable,
  Page,
  PlacedWidget,
  WorkshopActionFormValues,
  WorkshopActionSubmitStatus,
  WorkshopDataSource,
  WorkshopDraft,
  WorkshopDraftRecord,
  WorkshopOutputObjectSets,
  WorkshopPanel,
  WorkshopSaveStatus,
  WidgetKind
} from "../workshopTypes";

type WorkshopI18n = ReturnType<typeof useI18n>;

type WorkshopResourceSynchronizationState = {
  setActionFormValues: Dispatch<SetStateAction<WorkshopActionFormValues>>;
  setActionSubmitStatus: Dispatch<SetStateAction<Record<string, WorkshopActionSubmitStatus>>>;
  setActiveDraftId: Dispatch<SetStateAction<string>>;
  setActiveObjectSelections: Dispatch<SetStateAction<Record<string, string>>>;
  setActivePageId: Dispatch<SetStateAction<string>>;
  setActivePanel: Dispatch<SetStateAction<WorkshopPanel>>;
  setActiveVariableId: Dispatch<SetStateAction<string | null>>;
  setAppTitle: Dispatch<SetStateAction<string>>;
  setCanvasSections: Dispatch<SetStateAction<CanvasSection[]>>;
  setDataSources: Dispatch<SetStateAction<WorkshopDataSource[]>>;
  setDraftRecords: Dispatch<SetStateAction<WorkshopDraftRecord[]>>;
  setEditingObjectSetVariableId: Dispatch<SetStateAction<string | null>>;
  setHideDividers: Dispatch<SetStateAction<boolean>>;
  setLastSavedAt: Dispatch<SetStateAction<string | null>>;
  setLayoutDirection: Dispatch<SetStateAction<LayoutDirection>>;
  setObjectVariables: Dispatch<SetStateAction<ObjectSetVariable[]>>;
  setOutputObjectSets: Dispatch<SetStateAction<WorkshopOutputObjectSets>>;
  setPages: Dispatch<SetStateAction<Page[]>>;
  setPlacedWidgets: Dispatch<SetStateAction<PlacedWidget[]>>;
  setPreviewMode: Dispatch<SetStateAction<boolean>>;
  setProjectId: Dispatch<SetStateAction<string>>;
  setPurpose: Dispatch<SetStateAction<string>>;
  setPublishApproval: Dispatch<SetStateAction<WorkshopPublishApprovalRecord | null>>;
  setPublishApprovalRequired: Dispatch<SetStateAction<boolean>>;
  setPublishValidation: Dispatch<SetStateAction<WorkshopPublishValidationResult | null>>;
  setPublishedApps: Dispatch<SetStateAction<PlatformApplicationsResponse | null>>;
  setSaveStatus: Dispatch<SetStateAction<WorkshopSaveStatus>>;
  setSelectedSectionId: Dispatch<SetStateAction<CanvasSectionId>>;
  setSelectedWidgetId: Dispatch<SetStateAction<WidgetKind>>;
  setSelectedWidgetInstanceId: Dispatch<SetStateAction<string | null>>;
  setWorkshopBindings: Dispatch<SetStateAction<WorkshopBindingsResponse | null>>;
  setWorkshopMode: Dispatch<SetStateAction<"home" | "editor">>;
  setWorkshopResourceBinding: Dispatch<SetStateAction<WorkshopResourceBinding | null>>;
};

interface WorkshopResourceSynchronizationOptions {
  activeDraftBinding: WorkshopResourceBinding | null;
  activeDraftId: string;
  activeProjectId: string;
  activeWorkshopBinding: WorkshopResourceBinding | null;
  currentDraftFingerprint: string;
  dataRuntimeId?: string;
  defaultPages: Page[];
  defaultProjectId: string;
  draftRecordsRef: MutableRefObject<WorkshopDraftRecord[]>;
  i18n: WorkshopI18n;
  isCurrentWorkshopScope: (scope: WorkshopRuntimeScope) => boolean;
  publishApproval: WorkshopPublishApprovalRecord | null;
  reconcileGeneratedObjectVariables: (
    widgets: PlacedWidget[],
    variables: ObjectSetVariable[]
  ) => { changed: boolean; widgets: PlacedWidget[]; variables: ObjectSetVariable[] };
  saveStatus: WorkshopSaveStatus;
  savedDraftFingerprintRef: MutableRefObject<string | null>;
  selectedWorkshopBinding: WorkshopResourceBinding | null;
  selectedWorkshopProjectId: string;
  selectedWorkshopResourceId: string;
  selectedWorkshopResourceName: string;
  sharedPublishedRouteTarget: WorkshopPublishedAppRouteTarget | null;
  state: WorkshopResourceSynchronizationState;
  workshopScopeResetKeyRef: MutableRefObject<string | null>;
}

export function useWorkshopResourceSynchronizationController({
  activeDraftBinding,
  activeDraftId,
  activeProjectId,
  activeWorkshopBinding,
  currentDraftFingerprint,
  dataRuntimeId,
  defaultPages,
  defaultProjectId,
  draftRecordsRef,
  i18n,
  isCurrentWorkshopScope,
  publishApproval,
  reconcileGeneratedObjectVariables,
  saveStatus,
  savedDraftFingerprintRef,
  selectedWorkshopBinding,
  selectedWorkshopProjectId,
  selectedWorkshopResourceId,
  selectedWorkshopResourceName,
  sharedPublishedRouteTarget,
  state,
  workshopScopeResetKeyRef
}: WorkshopResourceSynchronizationOptions) {
  const currentStorageScope = (
    binding: WorkshopResourceBinding | WorkshopDraftStorageScope | null = activeWorkshopBinding ?? activeDraftBinding
  ): WorkshopDraftStorageScope | null => binding ?? (activeProjectId ? { projectId: activeProjectId } : null);

  function saveScopedActiveDraftId(
    draftId: string,
    binding: WorkshopResourceBinding | WorkshopDraftStorageScope | null = activeWorkshopBinding ?? activeDraftBinding
  ): void {
    const scope = currentStorageScope(binding);
    if (scope?.projectId) saveActiveDraftId(draftId, scope);
  }

  function applyLoadedDraft(
    draft: Partial<WorkshopDraft>,
    status: WorkshopSaveStatus,
    record?: WorkshopDraftRecord
  ): void {
    const binding = workshopBindingFromRecord(record) ?? workshopBindingFromDraft(draft);
    const reconciled = reconcileGeneratedObjectVariables(
      Array.isArray(draft.placedWidgets) ? draft.placedWidgets : [],
      Array.isArray(draft.objectVariables) ? draft.objectVariables : []
    );
    const loadedPages = draft.pages?.length ? draft.pages : defaultPages;
    const loadedActivePageId = draft.activePageId && loadedPages.some((page) => page.id === draft.activePageId)
      ? draft.activePageId
      : loadedPages[0]!.id;
    state.setAppTitle(record?.title ?? draft.title ?? i18n.t("workshop.untitledApp"));
    state.setProjectId(binding?.projectId ?? record?.projectId ?? draft.projectId ?? defaultProjectId);
    state.setWorkshopResourceBinding(binding);
    state.setPurpose(typeof draft.purpose === "string" ? draft.purpose : record?.purpose ?? "");
    state.setPages(loadedPages);
    state.setActivePageId(loadedActivePageId);
    state.setCanvasSections(draft.canvasSections?.length ? draft.canvasSections : defaultCanvasSections);
    state.setDataSources(Array.isArray(draft.dataSources) ? draft.dataSources : []);
    state.setObjectVariables(reconciled.variables);
    state.setActiveVariableId(draft.activeVariableId ?? null);
    const loadedPageSection = draft.canvasSections?.find((section) =>
      (section.pageId ?? loadedPages[0]!.id) === loadedActivePageId);
    state.setSelectedSectionId(
      draft.selectedSectionId && draft.canvasSections?.some((section) => section.id === draft.selectedSectionId)
        ? draft.selectedSectionId
        : loadedPageSection?.id ?? draft.canvasSections?.[0]?.id ?? "left"
    );
    state.setSelectedWidgetId(isWidgetKind(draft.selectedWidgetId) ? draft.selectedWidgetId : "objectTable");
    state.setSelectedWidgetInstanceId(draft.selectedWidgetInstanceId ?? null);
    state.setPlacedWidgets(reconciled.widgets);
    state.setEditingObjectSetVariableId(null);
    state.setActionFormValues({});
    state.setActionSubmitStatus({});
    state.setActiveObjectSelections({});
    state.setOutputObjectSets({});
    state.setLayoutDirection(draft.layoutDirection ?? "columns");
    state.setHideDividers(typeof draft.hideDividers === "boolean" ? draft.hideDividers : false);
    state.setLastSavedAt(draft.savedAt ?? null);
    state.setSaveStatus(status);
    state.setPublishApproval(null);
    state.setPublishApprovalRequired(false);
    state.setPublishValidation(isWorkshopPublishValidation(draft.publishValidation) ? draft.publishValidation : null);
    savedDraftFingerprintRef.current = workshopDraftFingerprint({
      title: record?.title ?? draft.title ?? i18n.t("workshop.untitledApp"),
      projectId: binding?.projectId ?? record?.projectId ?? draft.projectId ?? defaultProjectId,
      purpose: typeof draft.purpose === "string" ? draft.purpose : record?.purpose ?? "",
      pages: loadedPages,
      canvasSections: draft.canvasSections?.length ? draft.canvasSections : defaultCanvasSections,
      dataSources: Array.isArray(draft.dataSources) ? draft.dataSources : [],
      objectVariables: reconciled.variables,
      placedWidgets: reconciled.widgets,
      layoutDirection: draft.layoutDirection ?? "columns",
      hideDividers: typeof draft.hideDividers === "boolean" ? draft.hideDividers : false
    });
  }

  function resetDraftState(
    title = i18n.t("workshop.untitledApp"),
    binding: WorkshopResourceBinding | null = selectedWorkshopBinding
  ): void {
    state.setAppTitle(title);
    state.setProjectId(binding?.projectId ?? defaultProjectId);
    state.setWorkshopResourceBinding(binding);
    state.setPurpose("");
    state.setPages(defaultPages);
    state.setActivePageId(defaultPages[0]!.id);
    state.setCanvasSections(defaultCanvasSections);
    state.setDataSources([]);
    state.setObjectVariables([]);
    state.setActiveVariableId(null);
    state.setSelectedSectionId("left");
    state.setSelectedWidgetId("objectTable");
    state.setSelectedWidgetInstanceId(null);
    state.setPlacedWidgets([]);
    state.setEditingObjectSetVariableId(null);
    state.setActionFormValues({});
    state.setActionSubmitStatus({});
    state.setActiveObjectSelections({});
    state.setOutputObjectSets({});
    state.setLayoutDirection("columns");
    state.setHideDividers(false);
    state.setLastSavedAt(null);
    state.setSaveStatus("local");
    state.setPublishApproval(null);
    state.setPublishApprovalRequired(false);
    state.setPublishValidation(null);
    state.setPreviewMode(false);
    savedDraftFingerprintRef.current = null;
  }

  async function loadPublishedApps(requestProjectId = activeProjectId): Promise<void> {
    try {
      const response = await loadWorkshopPublishedApps(requestProjectId);
      if (isCurrentWorkshopScope({ projectId: requestProjectId })) state.setPublishedApps(response);
    } catch {
      if (isCurrentWorkshopScope({ projectId: requestProjectId })) state.setPublishedApps(null);
    }
  }

  async function loadDraftRecords(requestProjectId = activeProjectId): Promise<void> {
    const requestStartedAt = new Date().toISOString();
    try {
      const response = await loadWorkshopDraftRecords(requestProjectId);
      if (!isCurrentWorkshopScope({ projectId: requestProjectId })) return;
      const mergedDrafts = mergeWorkshopDraftRecords({
        currentRecords: draftRecordsRef.current,
        fetchedRecords: response.drafts,
        preserveDraftId: activeDraftId,
        preserveUpdatedAfter: requestStartedAt,
        projectId: requestProjectId
      });
      state.setDraftRecords(mergedDrafts);
      state.setActiveDraftId((current) => {
        if (current && mergedDrafts.some((draft) => draft.draftId === current)) return current;
        if (current && !mergedDrafts.length) return current;
        const nextDraft = mergedDrafts[0];
        const nextDraftId = nextDraft?.draftId ?? createWorkshopDraftId(i18n.t("workshop.untitledApp"));
        saveScopedActiveDraftId(nextDraftId, workshopBindingFromRecord(nextDraft) ?? { projectId: requestProjectId });
        return nextDraftId;
      });
    } catch {
      if (!isCurrentWorkshopScope({ projectId: requestProjectId })) return;
      state.setDraftRecords((records) => records.filter((record) => record.projectId === requestProjectId));
      state.setActiveDraftId((current) => {
        if (current) return current;
        const nextDraftId = createWorkshopDraftId(i18n.t("workshop.untitledApp"));
        saveScopedActiveDraftId(nextDraftId, { projectId: requestProjectId });
        return nextDraftId;
      });
    }
  }

  useEffect(() => {
    const sharedRouteBinding: WorkshopResourceBinding | null = sharedPublishedRouteTarget?.resourceId
      ? {
          projectId: sharedPublishedRouteTarget.projectId,
          resourceId: sharedPublishedRouteTarget.resourceId,
          resourceType: WORKSHOP_RESOURCE_TYPE
        }
      : null;
    const nextBinding = selectedWorkshopBinding ?? sharedRouteBinding;
    const scopeKey = nextBinding
      ? `resource:${nextBinding.projectId}:${nextBinding.resourceId}`
      : defaultProjectId ? `project:${defaultProjectId}` : "none";
    if (workshopScopeResetKeyRef.current === scopeKey) return;
    workshopScopeResetKeyRef.current = scopeKey;
    if (scopeKey === "none") {
      state.setActiveDraftId((current) => current ? "" : current);
      resetDraftState(i18n.t("workshop.untitledApp"), null);
      return;
    }
    const scope = nextBinding ?? (defaultProjectId ? { projectId: defaultProjectId } : null);
    const cachedDraftId = scope ? loadActiveDraftId(scope) : "";
    state.setProjectId(defaultProjectId);
    state.setWorkshopResourceBinding(nextBinding);
    state.setActiveDraftId(sharedPublishedRouteTarget?.draftId ?? cachedDraftId);
    resetDraftState(selectedWorkshopBinding?.resourceName ?? i18n.t("workshop.untitledApp"), nextBinding);
  }, [
    defaultProjectId,
    activeWorkshopBinding?.resourceId,
    selectedWorkshopBinding?.resourceId,
    sharedPublishedRouteTarget?.draftId,
    sharedPublishedRouteTarget?.resourceId
  ]);

  useEffect(() => {
    if (!savedDraftFingerprintRef.current) return;
    if (saveStatus !== "server" && saveStatus !== "published" && saveStatus !== "approvalRequested") return;
    if (currentDraftFingerprint !== savedDraftFingerprintRef.current) {
      state.setSaveStatus("local");
      state.setPublishApproval(null);
    }
  }, [currentDraftFingerprint, saveStatus]);

  useEffect(() => {
    const binding = activeWorkshopBinding ?? activeDraftBinding;
    if (!activeDraftId || !binding) {
      state.setPublishApproval(null);
      state.setPublishApprovalRequired(false);
      return undefined;
    }
    let cancelled = false;
    const refreshApproval = async () => {
      try {
        const response = await loadWorkshopPublishApprovals({ binding, draftId: activeDraftId });
        if (cancelled || !isCurrentWorkshopScope({
          projectId: binding.projectId,
          resourceId: binding.resourceId,
          draftId: activeDraftId
        })) return;
        state.setPublishApprovalRequired(response.approvalRequired);
        state.setPublishApproval([...response.approvals].sort((left, right) =>
          Date.parse(right.requestedAt) - Date.parse(left.requestedAt))[0] ?? null);
      } catch {
        // Approval tracking must not block draft editing when policy services are unavailable.
      }
    };
    void refreshApproval();
    if (publishApproval?.status !== "pending") return () => { cancelled = true; };
    const intervalId = window.setInterval(() => { void refreshApproval(); }, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [
    activeDraftBinding?.projectId,
    activeDraftBinding?.resourceId,
    activeDraftId,
    activeWorkshopBinding?.projectId,
    activeWorkshopBinding?.resourceId,
    publishApproval?.status
  ]);

  useEffect(() => {
    if (!selectedWorkshopProjectId || !selectedWorkshopResourceId) return;
    const binding: WorkshopResourceBinding = {
      projectId: selectedWorkshopProjectId,
      resourceId: selectedWorkshopResourceId,
      resourceType: WORKSHOP_RESOURCE_TYPE,
      ...(selectedWorkshopResourceName ? { resourceName: selectedWorkshopResourceName } : {})
    };
    const title = selectedWorkshopResourceName || i18n.t("workshop.untitledApp");
    state.setProjectId((current) => current === selectedWorkshopProjectId ? current : selectedWorkshopProjectId);
    state.setWorkshopResourceBinding((current) => sameWorkshopResourceBinding(current, binding) ? current : binding);
    if (!activeDraftId) {
      resetDraftState(title, binding);
      const draftId = createWorkshopDraftId(title);
      state.setActiveDraftId(draftId);
      saveScopedActiveDraftId(draftId, binding);
    }
    state.setWorkshopMode("editor");
    state.setActivePanel("overview");
  }, [activeDraftId, i18n.locale, selectedWorkshopProjectId, selectedWorkshopResourceId, selectedWorkshopResourceName]);

  useEffect(() => {
    let cancelled = false;
    const requestProjectId = activeProjectId;
    if (!requestProjectId) {
      state.setWorkshopBindings((current) => current === null ? current : null);
      state.setPublishedApps((current) => current === null ? current : null);
      state.setDraftRecords((current) => current.length ? [] : current);
      state.setActiveDraftId((current) => current ? "" : current);
      return;
    }
    loadWorkshopBindings(requestProjectId, i18n.locale)
      .then((response) => {
        if (!cancelled && isCurrentWorkshopScope({ projectId: requestProjectId })) state.setWorkshopBindings(response);
      })
      .catch(() => {
        if (!cancelled && isCurrentWorkshopScope({ projectId: requestProjectId })) state.setWorkshopBindings(null);
      });
    void loadPublishedApps(requestProjectId);
    void loadDraftRecords(requestProjectId);
    return () => { cancelled = true; };
  }, [activeProjectId, dataRuntimeId, i18n.locale]);

  useEffect(() => {
    if (!activeDraftId) return;
    const requestProjectId = activeProjectId;
    const requestDraftId = activeDraftId;
    const requestBinding = activeWorkshopBinding ?? activeDraftBinding;
    const requestResourceId = requestBinding?.resourceId ?? null;
    if (!requestBinding) return;
    saveScopedActiveDraftId(requestDraftId, requestBinding);
    let cancelled = false;
    loadWorkshopDraft(requestDraftId, requestBinding)
      .then((response) => {
        if (cancelled || !response.draft?.payload) return;
        if (!isCurrentWorkshopScope({
          projectId: requestProjectId,
          resourceId: requestResourceId,
          draftId: requestDraftId
        })) return;
        if (response.draft.draftId !== requestDraftId || response.draft.projectId !== requestProjectId) return;
        const responseBinding = workshopBindingFromRecord(response.draft);
        if (requestResourceId && responseBinding?.resourceId !== requestResourceId) return;
        applyLoadedDraft({
          ...response.draft.payload,
          activeVariableId: null,
          selectedSectionId: response.draft.payload.canvasSections[0]?.id ?? "left",
          selectedWidgetId: "objectTable",
          selectedWidgetInstanceId: null,
          savedAt: response.draft.updatedAt
        }, "server", response.draft);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [activeDraftId, activeProjectId, activeWorkshopBinding?.resourceId, activeDraftBinding?.resourceId, dataRuntimeId]);

  return { applyLoadedDraft, loadDraftRecords, loadPublishedApps, resetDraftState, saveScopedActiveDraftId };
}
