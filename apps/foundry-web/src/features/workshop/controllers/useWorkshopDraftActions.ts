// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import {
  WORKSHOP_DRAFT_SCHEMA_VERSION,
  WORKSHOP_RESOURCE_TYPE,
  workshopCanvasSectionForSave
} from "#shared/workshop";
import type { WorkshopPublishApprovalRecord, WorkshopPublishValidationResult } from "#shared/workshop";
import type { I18nApi } from "../../../i18n";
import {
  publishWorkshopDraft,
  requestWorkshopPublishApproval,
  saveWorkshopDraftRecord
} from "../clients/workshopClient";
import {
  workshopDraftFingerprint,
  workshopBindingFromDraft,
  workshopBindingFromRecord,
  workshopBindingFromUnknown,
  type WorkshopResourceBinding
} from "../model";
import { createWorkshopDraftId, workshopPublishValidationFromError } from "../workshopDraftStorage";
import type {
  CanvasSection,
  CanvasSectionId,
  LayoutDirection,
  ObjectSetVariable,
  Page,
  PlacedWidget,
  WorkshopDataSource,
  WidgetKind,
  WorkshopDraft,
  WorkshopDraftRecord,
  WorkshopSaveStatus
} from "../workshopTypes";

type ReconcileGeneratedObjectVariables = (
  widgets: PlacedWidget[],
  variables: ObjectSetVariable[]
) => {
  changed: boolean;
  variables: ObjectSetVariable[];
  widgets: PlacedWidget[];
};

type ScopeCheck = (scope: { projectId: string; resourceId?: string | null; draftId?: string | null }) => boolean;

export function useWorkshopDraftActions({
  activeAppTitle,
  activeDraftBinding,
  activeDraftId,
  activeProjectId,
  activeVariableId,
  activeWorkshopBinding,
  bindMissingSavedObjectSets,
  canvasSections,
  dataSources,
  hideDividers,
  i18n,
  isCurrentWorkshopScope,
  layoutDirection,
  loadDraftRecords,
  loadPublishedApps,
  objectVariables,
  placedWidgets,
  publishApproval,
  publishValidation,
  purpose,
  pages,
  activePageId,
  reconcileGeneratedObjectVariables,
  savedDraftFingerprintRef,
  saveDraftSeqRef,
  selectedSectionId,
  selectedWidgetId,
  selectedWidgetInstanceId,
  setActiveDraftId,
  setDraftRecords,
  setLastSavedAt,
  setObjectVariables,
  setPlacedWidgets,
  setPublishApproval,
  setPublishApprovalRequired,
  setPublishValidation,
  setSaveStatus,
  setWorkshopResourceBinding
}: {
  activeAppTitle: string;
  activeDraftBinding: WorkshopResourceBinding | null;
  activeDraftId: string;
  activeProjectId: string;
  activeVariableId: string | null;
  activeWorkshopBinding: WorkshopResourceBinding | null;
  bindMissingSavedObjectSets: (
    variables: ObjectSetVariable[],
    binding?: WorkshopResourceBinding | null
  ) => Promise<ObjectSetVariable[]>;
  canvasSections: CanvasSection[];
  dataSources: WorkshopDataSource[];
  hideDividers: boolean;
  i18n: I18nApi;
  isCurrentWorkshopScope: ScopeCheck;
  layoutDirection: LayoutDirection;
  loadDraftRecords: (projectId?: string) => Promise<void>;
  loadPublishedApps: (projectId?: string) => Promise<void>;
  objectVariables: ObjectSetVariable[];
  placedWidgets: PlacedWidget[];
  publishApproval: WorkshopPublishApprovalRecord | null;
  publishValidation: WorkshopPublishValidationResult | null;
  purpose: string;
  pages: Page[];
  activePageId: string;
  reconcileGeneratedObjectVariables: ReconcileGeneratedObjectVariables;
  savedDraftFingerprintRef: MutableRefObject<string | null>;
  saveDraftSeqRef: MutableRefObject<number>;
  selectedSectionId: CanvasSectionId;
  selectedWidgetId: WidgetKind;
  selectedWidgetInstanceId: string | null;
  setActiveDraftId: Dispatch<SetStateAction<string>>;
  setDraftRecords: Dispatch<SetStateAction<WorkshopDraftRecord[]>>;
  setLastSavedAt: Dispatch<SetStateAction<string | null>>;
  setObjectVariables: Dispatch<SetStateAction<ObjectSetVariable[]>>;
  setPlacedWidgets: Dispatch<SetStateAction<PlacedWidget[]>>;
  setPublishApproval: Dispatch<SetStateAction<WorkshopPublishApprovalRecord | null>>;
  setPublishApprovalRequired: Dispatch<SetStateAction<boolean>>;
  setPublishValidation: Dispatch<SetStateAction<WorkshopPublishValidationResult | null>>;
  setSaveStatus: Dispatch<SetStateAction<WorkshopSaveStatus>>;
  setWorkshopResourceBinding: Dispatch<SetStateAction<WorkshopResourceBinding | null>>;
}) {
  function buildDraft(
    savedAt: string,
    variables: ObjectSetVariable[],
    validation: WorkshopPublishValidationResult | null = publishValidation,
    widgets: PlacedWidget[] = placedWidgets,
    binding: WorkshopResourceBinding | null = activeWorkshopBinding
  ): WorkshopDraft {
    return {
      schemaVersion: WORKSHOP_DRAFT_SCHEMA_VERSION,
      title: activeAppTitle,
      projectId: activeProjectId,
      ...(binding ? {
        resourceId: binding.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        projectBinding: {
          projectId: binding.projectId,
          resourceId: binding.resourceId,
          resourceType: WORKSHOP_RESOURCE_TYPE
        }
      } : {}),
      purpose,
      pages,
      canvasSections: canvasSections.map(workshopCanvasSectionForSave),
      dataSources,
      objectVariables: variables,
      activeVariableId,
      activePageId,
      selectedSectionId,
      selectedWidgetId,
      selectedWidgetInstanceId,
      placedWidgets: widgets,
      layoutDirection,
      hideDividers,
      savedAt,
      ...(validation ? { publishValidation: validation } : {})
    };
  }

  function fingerprintFromDraft(draft: WorkshopDraft): string {
    return workshopDraftFingerprint({
      title: draft.title ?? activeAppTitle,
      projectId: draft.projectId ?? activeProjectId,
      purpose: draft.purpose,
      pages: draft.pages ?? pages,
      canvasSections: draft.canvasSections,
      dataSources: draft.dataSources ?? [],
      objectVariables: draft.objectVariables,
      placedWidgets: draft.placedWidgets,
      layoutDirection: draft.layoutDirection,
      hideDividers: draft.hideDividers
    });
  }

  async function saveDraftToPlatform(options: { skipUnchanged?: boolean } = {}): Promise<{ draft: WorkshopDraft; draftId: string; platformSaved: boolean }> {
    const requestSeq = ++saveDraftSeqRef.current;
    const requestProjectId = activeProjectId;
    const requestResourceId = activeWorkshopBinding?.resourceId ?? activeDraftBinding?.resourceId ?? null;
    const draftId = activeDraftId || createWorkshopDraftId(activeAppTitle);
    if (!activeDraftId) setActiveDraftId(draftId);
    const canApplySaveResult = (binding: WorkshopResourceBinding | null = null) =>
      requestSeq === saveDraftSeqRef.current
      && isCurrentWorkshopScope({
        projectId: requestProjectId,
        resourceId: binding?.resourceId ?? requestResourceId,
        draftId
      });
    const savedAt = new Date().toISOString();
    const reconciled = reconcileGeneratedObjectVariables(placedWidgets, objectVariables);
    let draftObjectVariables = reconciled.changed ? reconciled.variables : objectVariables;
    let draftPlacedWidgets = reconciled.changed ? reconciled.widgets : placedWidgets;
    if (reconciled.changed) {
      setObjectVariables(reconciled.variables);
      setPlacedWidgets(reconciled.widgets);
    }
    let targetBinding = activeWorkshopBinding;
    setSaveStatus("saving");
    if (!targetBinding) {
      const provisionalDraft = buildDraft(savedAt, draftObjectVariables, null, draftPlacedWidgets, null);
      try {
        const initialResponse = await saveWorkshopDraftRecord({
          binding: null,
          draft: provisionalDraft,
          draftId,
          projectId: activeProjectId,
          purpose,
          title: activeAppTitle
        });
        if (!canApplySaveResult(workshopBindingFromRecord(initialResponse.draft))) {
          return { draft: provisionalDraft, draftId, platformSaved: false };
        }
        targetBinding = workshopBindingFromRecord(initialResponse.draft);
        if (targetBinding) setWorkshopResourceBinding(targetBinding);
      } catch {
        if (canApplySaveResult()) setSaveStatus("failed");
        return { draft: provisionalDraft, draftId, platformSaved: false };
      }
    }
    try {
      draftObjectVariables = await bindMissingSavedObjectSets(draftObjectVariables, targetBinding);
    } catch {
      draftObjectVariables = reconciled.changed ? reconciled.variables : objectVariables;
    }
    if (draftObjectVariables !== objectVariables) {
      if (!canApplySaveResult(targetBinding)) return { draft: buildDraft(savedAt, objectVariables, null, draftPlacedWidgets, targetBinding), draftId, platformSaved: false };
      setObjectVariables(draftObjectVariables);
    }
    const draft = buildDraft(savedAt, draftObjectVariables, null, draftPlacedWidgets, targetBinding);
    if (!canApplySaveResult(targetBinding)) return { draft, draftId, platformSaved: false };
    if (options.skipUnchanged && targetBinding && savedDraftFingerprintRef.current === fingerprintFromDraft(draft)) {
      setSaveStatus("server");
      return { draft, draftId, platformSaved: true };
    }
    try {
      const response = await saveWorkshopDraftRecord({
        binding: targetBinding,
        draft,
        draftId,
        projectId: activeProjectId,
        purpose,
        title: activeAppTitle
      });
      const responseBinding = workshopBindingFromRecord(response.draft);
      if (!canApplySaveResult(responseBinding)) {
        return { draft, draftId, platformSaved: false };
      }
      const platformDraft: WorkshopDraft = {
        ...draft,
        savedAt: response.draft.updatedAt,
        ...(response.draft.resourceId ? {
          resourceId: response.draft.resourceId,
          resourceType: WORKSHOP_RESOURCE_TYPE,
          ...(response.draft.projectBinding ? { projectBinding: response.draft.projectBinding } : {})
        } : {})
      };
      setWorkshopResourceBinding(responseBinding);
      savedDraftFingerprintRef.current = fingerprintFromDraft(platformDraft);
      setLastSavedAt(response.draft.updatedAt);
      setSaveStatus("server");
      setDraftRecords((records) => {
        const nextRecord = { ...response.draft, payload: platformDraft };
        return [nextRecord, ...records.filter((record) => record.draftId !== response.draft.draftId)];
      });
      void loadDraftRecords(response.draft.projectId);
      return { draft: platformDraft, draftId, platformSaved: true };
    } catch {
      if (canApplySaveResult(targetBinding)) setSaveStatus("failed");
      return { draft, draftId, platformSaved: false };
    }
  }

  async function saveDraft() {
    setPublishValidation(null);
    await saveDraftToPlatform();
  }

  async function requestPublishApproval() {
    setPublishValidation(null);
    const { draft, draftId, platformSaved } = await saveDraftToPlatform({ skipUnchanged: true });
    if (!platformSaved) return;
    const publishBinding = workshopBindingFromDraft(draft);
    if (!publishBinding) {
      setSaveStatus("approvalFailed");
      return;
    }
    setSaveStatus("requestingApproval");
    const requestScope = {
      projectId: publishBinding.projectId,
      resourceId: publishBinding.resourceId,
      draftId
    };
    try {
      const response = await requestWorkshopPublishApproval({
        binding: publishBinding,
        draftId,
        notes: i18n.t("workshop.publishApprovalNotes"),
        ...(publishValidation ? { validation: publishValidation } : {})
      });
      if (!isCurrentWorkshopScope(requestScope)) return;
      setPublishApproval(response.approval);
      setPublishApprovalRequired(response.approvalRequired);
      setLastSavedAt(response.approval.requestedAt);
      setSaveStatus("approvalRequested");
    } catch (error) {
      if (!isCurrentWorkshopScope(requestScope)) return;
      const validation = workshopPublishValidationFromError(error);
      if (validation) setPublishValidation(validation);
      setSaveStatus("approvalFailed");
    }
  }

  async function publishDraft() {
    setPublishValidation(null);
    const { draft, draftId, platformSaved } = await saveDraftToPlatform({ skipUnchanged: true });
    if (!platformSaved) return;
    const publishBinding = workshopBindingFromDraft(draft);
    if (!publishBinding) {
      setSaveStatus("publishFailed");
      return;
    }
    setSaveStatus("publishing");
    const requestScope = {
      projectId: publishBinding.projectId,
      resourceId: publishBinding.resourceId,
      draftId
    };
    try {
      const publishResponse = await publishWorkshopDraft({
        approvalId: publishApproval?.status === "approved" ? publishApproval.approvalId : undefined,
        binding: publishBinding,
        draftId,
        notes: i18n.t("workshop.publishNotes")
      });
      if (!isCurrentWorkshopScope(requestScope)) return;
      const publishedDraft: WorkshopDraft = {
        ...draft,
        savedAt: publishResponse.published.publishedAt,
        ...(publishResponse.published.resourceId ? {
          resourceId: publishResponse.published.resourceId,
          resourceType: WORKSHOP_RESOURCE_TYPE,
          ...(publishResponse.published.projectBinding ? { projectBinding: publishResponse.published.projectBinding } : {})
        } : {}),
        publishValidation: publishResponse.validation
      };
      setWorkshopResourceBinding(workshopBindingFromUnknown(publishResponse.published));
      setLastSavedAt(publishResponse.published.publishedAt);
      setPublishValidation(publishResponse.validation);
      setSaveStatus("published");
      void loadPublishedApps(publishBinding.projectId);
      void loadDraftRecords(publishBinding.projectId);
    } catch (error) {
      if (!isCurrentWorkshopScope(requestScope)) return;
      const validation = workshopPublishValidationFromError(error);
      if (validation) setPublishValidation(validation);
      setSaveStatus("publishFailed");
    }
  }

  return {
    buildDraft,
    publishDraft,
    requestPublishApproval,
    saveDraft,
    saveDraftToPlatform
  };
}
