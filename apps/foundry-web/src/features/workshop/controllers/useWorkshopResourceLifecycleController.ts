// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import {
  WORKSHOP_RESOURCE_TYPE
} from "#shared/workshop";
import type {
  WorkshopDraftPayload,
  WorkshopPublishedAppDetail,
  WorkshopPublishedAppRollbackRequest,
  WorkshopSharePolicyUpdateRequest
} from "#shared/workshop";
import type { PlatformApplicationSummary } from "#shared/applications";
import type { Selection } from "../../../shared/types";
import type { useI18n } from "../../../i18n/context";
import {
  loadWorkshopPublishedApp,
  rollbackWorkshopPublishedApp,
  updateWorkshopSharePolicy
} from "../clients/workshopClient";
import { createWorkshopDraftId } from "../workshopDraftStorage";
import type { WorkshopResourceBinding } from "../model";
import type {
  WorkshopDraft,
  WorkshopDraftRecord,
  WorkshopPanel,
  WorkshopSaveStatus,
  WorkshopTemplateId
} from "../workshopTypes";

type WorkshopI18n = ReturnType<typeof useI18n>;
type CreateDraftRequest = { initialFileName: string; templateId?: WorkshopTemplateId } | null;

interface WorkshopResourceLifecycleControllerOptions {
  activeDraftBinding: WorkshopResourceBinding | null;
  activeDraftId: string;
  activeProjectId: string;
  activeShareBinding: WorkshopResourceBinding | null;
  activeWorkshopBinding: WorkshopResourceBinding | null;
  activeScopeRef: MutableRefObject<{
    projectId: string;
    resourceId: string | null;
    draftId: string | null;
  }>;
  applyLoadedDraft: (
    draft: Partial<WorkshopDraft>,
    status: WorkshopSaveStatus,
    record?: WorkshopDraftRecord
  ) => void;
  createRequest: CreateDraftRequest;
  currentPublishedApp: PlatformApplicationSummary | null;
  draftRecords: WorkshopDraftRecord[];
  i18n: WorkshopI18n;
  loadPublishedApps: (projectId?: string) => Promise<void>;
  onSelect: (selection: Selection) => void;
  publishedAppLoadSeqRef: MutableRefObject<number>;
  resetDraftState: (title?: string, binding?: WorkshopResourceBinding | null) => void;
  savedDraftFingerprintRef: MutableRefObject<string | null>;
  selectedWorkshopBinding: WorkshopResourceBinding | null;
  setActiveDraftId: Dispatch<SetStateAction<string>>;
  setActivePanel: Dispatch<SetStateAction<WorkshopPanel>>;
  setActivePublishedDetail: Dispatch<SetStateAction<WorkshopPublishedAppDetail | null>>;
  setCreateRequest: Dispatch<SetStateAction<CreateDraftRequest>>;
  setImportDialogOpen: Dispatch<SetStateAction<boolean>>;
  setPendingTemplateId: Dispatch<SetStateAction<WorkshopTemplateId | null>>;
  setWorkshopMode: Dispatch<SetStateAction<"home" | "editor">>;
}

export function useWorkshopResourceLifecycleController({
  activeDraftBinding,
  activeDraftId,
  activeProjectId,
  activeShareBinding,
  activeWorkshopBinding,
  activeScopeRef,
  applyLoadedDraft,
  createRequest,
  currentPublishedApp,
  draftRecords,
  i18n,
  loadPublishedApps,
  onSelect,
  publishedAppLoadSeqRef,
  resetDraftState,
  savedDraftFingerprintRef,
  selectedWorkshopBinding,
  setActiveDraftId,
  setActivePanel,
  setActivePublishedDetail,
  setCreateRequest,
  setImportDialogOpen,
  setPendingTemplateId,
  setWorkshopMode
}: WorkshopResourceLifecycleControllerOptions) {
  async function updateActiveSharePolicy(request: WorkshopSharePolicyUpdateRequest) {
    const binding = activeShareBinding;
    const draftId = activeDraftId;
    if (!binding || !draftId) throw new Error("Published Workshop app is not ready for sharing.");
    const response = await updateWorkshopSharePolicy({ binding, draftId, request });
    await loadPublishedApps(binding.projectId);
    if (currentPublishedApp) {
      const detailResponse = await loadWorkshopPublishedApp(currentPublishedApp);
      setActivePublishedDetail(detailResponse.app);
    }
    return response.published.sharePolicy;
  }

  async function rollbackActivePublishedVersion(request: WorkshopPublishedAppRollbackRequest) {
    const binding = activeShareBinding;
    const draftId = activeDraftId;
    const app = currentPublishedApp;
    if (!binding || !draftId || !app) {
      throw new Error("Published Workshop app is not ready for rollback.");
    }
    await rollbackWorkshopPublishedApp({ binding, draftId, request });
    await loadPublishedApps(binding.projectId);
    const detailResponse = await loadWorkshopPublishedApp(app);
    if (detailResponse.app) {
      setActivePublishedDetail(detailResponse.app);
      setActiveDraftId(detailResponse.app.draftId);
      applyLoadedDraft(publishedDraft(detailResponse.app), "published");
    }
    return detailResponse.app;
  }

  function selectPublishedApp(app: PlatformApplicationSummary) {
    setWorkshopMode("editor");
    setActivePanel("overview");
    const matchingDraft = draftRecords.find((record) => record.draftId === app.producerAppId);
    if (matchingDraft) {
      setActiveDraftId(matchingDraft.draftId);
      applyLoadedDraft({ ...matchingDraft.payload, savedAt: matchingDraft.updatedAt }, "server", matchingDraft);
    }
    void loadPublishedAppIntoEditor(app);
    onSelect({
      type: "platformApplication",
      id: app.applicationId,
      payload: { ...app, referenceCount: app.assetReferences.length }
    });
  }

  async function loadPublishedAppIntoEditor(app: PlatformApplicationSummary) {
    const requestSeq = ++publishedAppLoadSeqRef.current;
    try {
      const response = await loadWorkshopPublishedApp(app);
      if (!response.app?.payload || requestSeq !== publishedAppLoadSeqRef.current) return;
      if (activeScopeRef.current.projectId !== app.projectId) return;
      if (response.app.draftId !== app.producerAppId
        || response.app.projectId !== app.projectId
        || response.app.resourceId !== app.resourceId) return;
      setActivePublishedDetail(response.app);
      setActiveDraftId(response.app.draftId);
      applyLoadedDraft(publishedDraft(response.app), "published");
    } catch {
      undefined;
    }
  }

  function selectDraftRecord(record: WorkshopDraftRecord) {
    setWorkshopMode("editor");
    setActivePublishedDetail(null);
    setActiveDraftId(record.draftId);
    applyLoadedDraft({ ...record.payload, savedAt: record.updatedAt }, "server", record);
    setActivePanel("overview");
    onSelect({ type: "workshopDraft", id: record.draftId, payload: record });
  }

  function openCreateDraftDialog(title?: string, templateId?: WorkshopTemplateId) {
    setCreateRequest({
      initialFileName: defaultCreateFileName(i18n, title, templateId),
      templateId
    });
  }

  function confirmCreateDraft(fileName: string) {
    if (!createRequest) return;
    setCreateRequest(null);
    createNewDraft(fileName, createRequest.templateId);
  }

  function createNewDraft(title = i18n.t("workshop.untitledApp"), templateId?: WorkshopTemplateId) {
    const binding = selectedWorkshopBinding ?? null;
    const draftId = createWorkshopDraftId(title);
    setActiveDraftId(draftId);
    resetDraftState(title, binding);
    setWorkshopMode("editor");
    setActivePanel("overview");
    setPendingTemplateId(templateId ?? null);
    onSelect({
      type: "workshopDraft",
      id: draftId,
      payload: {
        draftId,
        title,
        projectId: binding?.projectId ?? activeProjectId,
        ...(binding ? {
          resourceId: binding.resourceId,
          resourceType: WORKSHOP_RESOURCE_TYPE,
          projectBinding: binding
        } : {}),
        version: 0
      }
    });
  }

  function importDraft(payload: WorkshopDraftPayload, fileName: string) {
    const title = payload.title?.trim()
      || fileName.replace(/\.json$/i, "")
      || i18n.t("workshop.untitledApp");
    const draftId = createWorkshopDraftId(title);
    const targetBinding = activeWorkshopBinding ?? activeDraftBinding ?? selectedWorkshopBinding;
    const firstPageId = payload.pages?.[0]?.id;
    const firstSection = payload.canvasSections.find((section) =>
      !firstPageId || (section.pageId ?? firstPageId) === firstPageId
    ) ?? payload.canvasSections[0];
    setImportDialogOpen(false);
    setActiveDraftId(draftId);
    applyLoadedDraft({
      ...payload,
      ...(targetBinding ? {
        resourceId: targetBinding.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        projectBinding: targetBinding
      } : {}),
      activePageId: firstPageId,
      activeVariableId: payload.objectVariables.find((variable) =>
        variable.source === "active_object"
      )?.id ?? null,
      selectedSectionId: firstSection?.id ?? "left",
      selectedWidgetId: "objectTable",
      selectedWidgetInstanceId: null,
      savedAt: null
    }, "local");
    savedDraftFingerprintRef.current = null;
    setWorkshopMode("editor");
    setActivePanel("overview");
    onSelect({
      type: "workshopDraft",
      id: draftId,
      payload: {
        draftId,
        title,
        projectId: activeProjectId,
        ...(targetBinding ? {
          resourceId: targetBinding.resourceId,
          resourceType: WORKSHOP_RESOURCE_TYPE,
          projectBinding: targetBinding
        } : {}),
        version: 0,
        importedFrom: fileName
      }
    });
  }

  return {
    confirmCreateDraft,
    importDraft,
    openCreateDraftDialog,
    rollbackActivePublishedVersion,
    selectDraftRecord,
    selectPublishedApp,
    updateActiveSharePolicy
  };
}

function publishedDraft(app: WorkshopPublishedAppDetail): WorkshopDraft {
  return {
    ...app.payload,
    ...(app.resourceId ? {
      resourceId: app.resourceId,
      resourceType: WORKSHOP_RESOURCE_TYPE,
      ...(app.projectBinding ? { projectBinding: app.projectBinding } : {})
    } : {}),
    activeVariableId: null,
    selectedSectionId: app.payload.canvasSections[0]?.id ?? "left",
    selectedWidgetId: "objectTable",
    selectedWidgetInstanceId: null,
    savedAt: app.publishedAt,
    ...(app.publishValidation ? { publishValidation: app.publishValidation } : {})
  };
}

function defaultCreateFileName(
  i18n: WorkshopI18n,
  title?: string,
  templateId?: WorkshopTemplateId
): string {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  const timestamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  const baseTitle = templateId && title?.trim()
    ? title.trim()
    : i18n.t("workshop.saveAs.defaultModuleName");
  return i18n.t("workshop.saveAs.defaultFileName", { name: baseTitle, timestamp });
}
