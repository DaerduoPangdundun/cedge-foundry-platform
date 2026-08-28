import { useState } from "react";
import { apiPatch } from "../../../shared/api";
import type { I18nApi } from "../../../i18n";
import type {
  FileExplorerRecord,
  PlatformProjectRecord,
  PlatformProjectResponse
} from "../../../shared/types";
import { fileProjectCanManage } from "../../../shared/project-records";

type ProjectLifecycleAction = {
  mode: "moveToTrash";
  project: FileExplorerRecord;
};

type UseProjectLifecycleControllerOptions = {
  i18n: I18nApi;
  onNoticeChange: (notice: string | null) => void;
  onProjectChanged: (project: PlatformProjectRecord) => void;
  onProjectContextChange: (project: FileExplorerRecord | null) => void;
  projectContext: FileExplorerRecord | null;
};

export function useProjectLifecycleController({
  i18n,
  onNoticeChange,
  onProjectChanged,
  onProjectContextChange,
  projectContext
}: UseProjectLifecycleControllerOptions) {
  const [projectAction, setProjectAction] = useState<ProjectLifecycleAction | null>(null);
  const [projectActionBusy, setProjectActionBusy] = useState(false);
  const [projectRestoreBusyId, setProjectRestoreBusyId] = useState<string | null>(null);

  function canManageProject(project: FileExplorerRecord | null | undefined): boolean {
    if (!project || !fileProjectCanManage(project)) return false;
    const payload = project.payload as Partial<PlatformProjectRecord> | undefined;
    return payload?.metadata?.kind !== "system";
  }

  function openMoveProjectToTrash(project: FileExplorerRecord) {
    if (!canManageProject(project)) {
      onNoticeChange(i18n.t("files.projectManagementReadOnly"));
      return;
    }
    setProjectAction({ mode: "moveToTrash", project });
  }

  function closeProjectAction() {
    if (projectActionBusy) return;
    setProjectAction(null);
  }

  async function handleMoveProjectToTrash() {
    if (!projectAction || projectActionBusy) return;
    setProjectActionBusy(true);
    onNoticeChange(null);
    try {
      const result = await apiPatch<PlatformProjectResponse>(
        `/api/projects/${encodeURIComponent(projectAction.project.id)}`,
        { status: "archived" }
      );
      const project = result.project;
      if (!project) throw new Error(i18n.t("files.projectActionFailed"));
      onProjectChanged(project);
      if (projectContext?.id === project.projectId) {
        onProjectContextChange(null);
      }
      onNoticeChange(i18n.t("files.projectMovedToTrash", { name: project.name }));
      setProjectAction(null);
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.projectActionFailed"));
    } finally {
      setProjectActionBusy(false);
    }
  }

  async function handleRestoreProject(projectRecord: FileExplorerRecord) {
    if (!canManageProject(projectRecord) || projectRestoreBusyId) {
      if (!canManageProject(projectRecord)) onNoticeChange(i18n.t("files.projectManagementReadOnly"));
      return;
    }
    setProjectRestoreBusyId(projectRecord.id);
    onNoticeChange(null);
    try {
      const result = await apiPatch<PlatformProjectResponse>(
        `/api/projects/${encodeURIComponent(projectRecord.id)}`,
        { status: "active" }
      );
      const project = result.project;
      if (!project) throw new Error(i18n.t("files.projectActionFailed"));
      onProjectChanged(project);
      onNoticeChange(i18n.t("files.projectRestored", { name: project.name }));
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.projectActionFailed"));
    } finally {
      setProjectRestoreBusyId(null);
    }
  }

  return {
    canManageProject,
    closeProjectAction,
    handleMoveProjectToTrash,
    handleRestoreProject,
    openMoveProjectToTrash,
    projectAction,
    projectActionBusy,
    projectRestoreBusyId
  };
}
