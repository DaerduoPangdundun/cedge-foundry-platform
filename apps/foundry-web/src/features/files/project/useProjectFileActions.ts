import { type FormEvent, useState } from "react";
import { apiDelete, apiPatch, apiPost } from "../../../shared/api";
import type { PlatformAgentDeleteResponse, PlatformAgentDraftResponse } from "#shared/agents";
import type { I18nApi } from "../../../i18n";
import type {
  FoundryCodeRepo,
  FoundryCodeRepositoryDeleteResult,
  FoundryCodeRepositoryUpdateResult,
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse
} from "../../../shared/types";
import type {
  ProjectContextMenuState,
  ProjectFileBulkAction,
  ProjectFileBulkActionMode,
  ProjectResourceActionMode,
  RepositoryActionMode
} from "../catalog/filesExplorerCatalog";
import {
  canRestoreProjectResource,
  projectFolderPath,
  projectMoveDestinationFolders,
  projectResourceFromWorkspaceFile,
  repositoryFromProjectWorkspaceFile,
  type ProjectWorkspaceFile
} from "../model/filesProjectModel";

type UseProjectFileActionsOptions = {
  canManageActiveProjectResources: boolean;
  i18n: I18nApi;
  onNoticeChange: (notice: string | null) => void;
  onProjectContextMenuChange: (menu: ProjectContextMenuState) => void;
  onProjectResourceChanged: (resource: PlatformProjectResourceRecord) => void;
  onProjectResourceDeleted: (resource: PlatformProjectResourceRecord) => void;
  onRemoveProjectFileSelectionId: (id: string) => void;
  onRemoveProjectFileSelectionIds: (ids: Iterable<string>) => void;
  onRepositoryChanged: (repo: FoundryCodeRepo) => void;
  onRepositoryRemoved: (repoId: string) => void;
  projectFiles: ProjectWorkspaceFile[];
  projectFilesForAction: (file: ProjectWorkspaceFile) => ProjectWorkspaceFile[];
};

export function useProjectFileActions({
  canManageActiveProjectResources,
  i18n,
  onNoticeChange,
  onProjectContextMenuChange,
  onProjectResourceChanged,
  onProjectResourceDeleted,
  onRemoveProjectFileSelectionId,
  onRemoveProjectFileSelectionIds,
  onRepositoryChanged,
  onRepositoryRemoved,
  projectFiles,
  projectFilesForAction
}: UseProjectFileActionsOptions) {
  const [repositoryAction, setRepositoryAction] = useState<{ mode: RepositoryActionMode; repo: FoundryCodeRepo } | null>(null);
  const [repositoryActionName, setRepositoryActionName] = useState("");
  const [repositoryActionBusy, setRepositoryActionBusy] = useState(false);
  const [repositoryRestoreBusyId, setRepositoryRestoreBusyId] = useState<string | null>(null);
  const [projectResourceAction, setProjectResourceAction] = useState<{ mode: ProjectResourceActionMode; resource: PlatformProjectResourceRecord } | null>(null);
  const [projectResourceActionName, setProjectResourceActionName] = useState("");
  const [projectResourceActionBusy, setProjectResourceActionBusy] = useState(false);
  const [projectResourceRestoreBusyId, setProjectResourceRestoreBusyId] = useState<string | null>(null);
  const [projectResourcePinBusyId, setProjectResourcePinBusyId] = useState<string | null>(null);
  const [projectResourceMove, setProjectResourceMove] = useState<{
    file: ProjectWorkspaceFile;
    resource: PlatformProjectResourceRecord;
  } | null>(null);
  const [projectResourceMoveDestinationId, setProjectResourceMoveDestinationId] = useState("");
  const [projectResourceMoveBusy, setProjectResourceMoveBusy] = useState(false);
  const [projectFileBulkAction, setProjectFileBulkAction] = useState<ProjectFileBulkAction | null>(null);
  const [projectFileBulkActionBusy, setProjectFileBulkActionBusy] = useState(false);

  async function permanentlyDeleteProjectResource(resource: PlatformProjectResourceRecord): Promise<PlatformProjectResourceRecord> {
    if (resource.resourceType === "runtime-agent") {
      const agentId = typeof resource.metadata?.agentId === "string" ? resource.metadata.agentId.trim() : "";
      if (!agentId) throw new Error("runtime-agent resource is missing its lifecycle Agent ID");
      const query = new URLSearchParams({
        projectId: resource.projectId,
        resourceId: resource.resourceId,
        resourceType: "runtime-agent"
      });
      await apiDelete<PlatformAgentDeleteResponse>(`/api/agents/${encodeURIComponent(agentId)}/draft?${query}`, {});
      return { ...resource, status: "deleted" };
    }
    return (await apiDelete<PlatformProjectResourceResponse>(
      `/api/projects/${encodeURIComponent(resource.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`,
      undefined
    )).resource;
  }

  function projectFileBulkActionLabel(files: ProjectWorkspaceFile[]): string {
    return files.length === 1 ? files[0].name : i18n.t("files.fileCount", { count: files.length });
  }

  function openProjectFileBulkAction(mode: ProjectFileBulkActionMode, file: ProjectWorkspaceFile): boolean {
    const files = projectFilesForAction(file);
    if (files.length <= 1) return false;
    onProjectContextMenuChange(null);
    setProjectFileBulkAction({ mode, files });
    return true;
  }

  function closeProjectFileBulkAction() {
    if (projectFileBulkActionBusy) return;
    setProjectFileBulkAction(null);
  }

  function openProjectResourceAction(mode: ProjectResourceActionMode, resource: PlatformProjectResourceRecord) {
    onProjectContextMenuChange(null);
    setProjectResourceAction({ mode, resource });
    setProjectResourceActionName(resource.name);
  }

  function closeProjectResourceAction() {
    if (projectResourceActionBusy) return;
    setProjectResourceAction(null);
    setProjectResourceActionName("");
  }

  function openRepositoryAction(mode: RepositoryActionMode, repo: FoundryCodeRepo) {
    onProjectContextMenuChange(null);
    setRepositoryAction({ mode, repo });
    setRepositoryActionName(repo.name);
  }

  function closeRepositoryAction() {
    if (repositoryActionBusy) return;
    setRepositoryAction(null);
    setRepositoryActionName("");
  }

  function canArchiveOrDeleteProjectFile(file: ProjectWorkspaceFile): boolean {
    if (projectResourceFromWorkspaceFile(file)) return canManageActiveProjectResources;
    if (repositoryFromProjectWorkspaceFile(file)) return true;
    return false;
  }

  function projectResourceMoveDestinations(file: ProjectWorkspaceFile) {
    const folderById = new Map(
      projectFiles.filter((candidate) => candidate.kind === "folder").map((folder) => [folder.id, folder])
    );
    return projectMoveDestinationFolders(file, projectFiles).map((folder) => ({
      id: folder.id,
      label: projectFolderPath(folder, folderById).map((pathFolder) => pathFolder.name).join(" / ")
    }));
  }

  function canMoveProjectFile(file: ProjectWorkspaceFile): boolean {
    if (!canManageActiveProjectResources || !projectResourceFromWorkspaceFile(file)) return false;
    if (projectFilesForAction(file).length > 1) return false;
    return Boolean(file.parentId || projectResourceMoveDestinations(file).length);
  }

  function openProjectFileMove(file: ProjectWorkspaceFile) {
    const resource = projectResourceFromWorkspaceFile(file);
    if (!resource || !canMoveProjectFile(file)) {
      onProjectContextMenuChange(null);
      return;
    }
    onProjectContextMenuChange(null);
    setProjectResourceMove({ file, resource });
    setProjectResourceMoveDestinationId(file.parentId ?? "");
  }

  function closeProjectResourceMove() {
    if (projectResourceMoveBusy) return;
    setProjectResourceMove(null);
    setProjectResourceMoveDestinationId("");
  }

  async function handleMoveProjectResource() {
    if (!projectResourceMove || projectResourceMoveBusy) return;
    const { file, resource } = projectResourceMove;
    if (projectResourceMoveDestinationId === (file.parentId ?? "")) return;
    const validDestinationIds = new Set(projectResourceMoveDestinations(file).map((destination) => destination.id));
    if (projectResourceMoveDestinationId && !validDestinationIds.has(projectResourceMoveDestinationId)) {
      onNoticeChange(i18n.t("files.projectResourceMoveUnavailable"));
      return;
    }

    setProjectResourceMoveBusy(true);
    onNoticeChange(null);
    try {
      const result = await apiPatch<PlatformProjectResourceResponse>(
        `/api/projects/${encodeURIComponent(resource.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`,
        {
          metadataPatch: {
            parentFolderId: projectResourceMoveDestinationId || null
          }
        }
      );
      onProjectResourceChanged(result.resource);
      onRemoveProjectFileSelectionId(resource.resourceId);
      onNoticeChange(i18n.t("files.projectResourceMoved", { name: result.resource.name }));
      setProjectResourceMove(null);
      setProjectResourceMoveDestinationId("");
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.projectResourceActionFailed"));
    } finally {
      setProjectResourceMoveBusy(false);
    }
  }

  async function handleSaveAutosavedResourceToFiles(file: ProjectWorkspaceFile) {
    const resource = projectResourceFromWorkspaceFile(file);
    if (!resource || resource.placement !== "autosaved" || !canManageActiveProjectResources) return;
    onProjectContextMenuChange(null);
    onNoticeChange(null);
    try {
      const result = await apiPatch<PlatformProjectResourceResponse>(
        `/api/projects/${encodeURIComponent(resource.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`,
        { placement: "files" }
      );
      onProjectResourceChanged(result.resource);
      onRemoveProjectFileSelectionId(resource.resourceId);
      onNoticeChange(i18n.t("files.savedToFiles", { name: result.resource.name }));
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.projectResourceActionFailed"));
    }
  }

  async function handleRemoveProjectReference(file: ProjectWorkspaceFile) {
    const resource = projectResourceFromWorkspaceFile(file);
    if (!resource || resource.placement !== "reference" || !canManageActiveProjectResources) return;
    onProjectContextMenuChange(null);
    onNoticeChange(null);
    try {
      onProjectResourceDeleted(await permanentlyDeleteProjectResource(resource));
      onNoticeChange(i18n.t("files.references.removed", { name: resource.name }));
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.references.removeFailed"));
    }
  }

  function openProjectFileMoveToTrash(file: ProjectWorkspaceFile) {
    if (openProjectFileBulkAction("archive", file)) return;
    const resource = projectResourceFromWorkspaceFile(file);
    if (resource && canManageActiveProjectResources) {
      void handleArchiveProjectResource(resource);
      return;
    }
    const repo = repositoryFromProjectWorkspaceFile(file);
    if (repo) {
      openRepositoryAction("archive", repo);
      return;
    }
    onProjectContextMenuChange(null);
  }

  async function handleProjectFileBulkAction() {
    if (!projectFileBulkAction) return;
    const { mode, files } = projectFileBulkAction;
    if (!files.every(canArchiveOrDeleteProjectFile)) return;
    const actedFileIds: string[] = [];
    setProjectFileBulkActionBusy(true);
    onNoticeChange(null);
    try {
      for (const file of files) {
        const resource = projectResourceFromWorkspaceFile(file);
        if (resource) {
          if (mode === "archive") {
            const result = await apiPatch<PlatformProjectResourceResponse>(
              `/api/projects/${encodeURIComponent(resource.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`,
              { status: "archived" }
            );
            onProjectResourceChanged(result.resource);
          } else {
            onProjectResourceDeleted(await permanentlyDeleteProjectResource(resource));
          }
          actedFileIds.push(file.id);
          continue;
        }

        const repo = repositoryFromProjectWorkspaceFile(file);
        if (repo) {
          if (mode === "archive") {
            const result = await apiPatch<FoundryCodeRepositoryUpdateResult>(
              `/api/code/repos/${encodeURIComponent(repo.repoId)}`,
              {
                archived: true,
                projectContext: repo.projectContext
              }
            );
            onRepositoryChanged(result.repo);
          } else {
            await apiDelete<FoundryCodeRepositoryDeleteResult>(
              `/api/code/repos/${encodeURIComponent(repo.repoId)}`,
              {
                projectContext: repo.projectContext
              }
            );
            onRepositoryRemoved(repo.repoId);
          }
          actedFileIds.push(file.id);
          continue;
        }
      }

      onRemoveProjectFileSelectionIds(actedFileIds);
      onNoticeChange(i18n.t(mode === "archive" ? "files.projectItemsMovedToTrash" : "files.projectResourceDeleted", {
        name: projectFileBulkActionLabel(files)
      }));
      setProjectFileBulkAction(null);
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.projectResourceActionFailed"));
    } finally {
      setProjectFileBulkActionBusy(false);
    }
  }

  async function handleRenameProjectResource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!projectResourceAction || projectResourceAction.mode !== "rename") return;
    const name = projectResourceActionName.trim();
    if (!name) return;
    const { resource } = projectResourceAction;
    setProjectResourceActionBusy(true);
    onNoticeChange(null);
    try {
      if (resource.resourceType === "runtime-agent") {
        const agentId = typeof resource.metadata?.agentId === "string" ? resource.metadata.agentId.trim() : "";
        if (!agentId) throw new Error("runtime-agent resource is missing its lifecycle Agent ID");
        const query = new URLSearchParams({ projectId: resource.projectId, resourceId: resource.resourceId, resourceType: "runtime-agent" });
        await apiPost<PlatformAgentDraftResponse>(`/api/agents/${encodeURIComponent(agentId)}/draft?${query}`, { name });
        const renamed = { ...resource, name };
        onProjectResourceChanged(renamed);
        onNoticeChange(i18n.t("files.projectResourceRenamed", { name }));
        setProjectResourceAction(null);
        setProjectResourceActionName("");
        return;
      }
      const result = await apiPatch<PlatformProjectResourceResponse>(
        `/api/projects/${encodeURIComponent(resource.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`,
        { name }
      );
      onProjectResourceChanged(result.resource);
      onNoticeChange(i18n.t("files.projectResourceRenamed", { name: result.resource.name }));
      setProjectResourceAction(null);
      setProjectResourceActionName("");
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.projectResourceActionFailed"));
    } finally {
      setProjectResourceActionBusy(false);
    }
  }

  async function handleArchiveProjectResource(resourceOverride?: PlatformProjectResourceRecord) {
    if (projectResourceActionBusy) return;
    const resource = resourceOverride ?? (projectResourceAction?.mode === "archive" ? projectResourceAction.resource : null);
    if (!resource) return;
    setProjectResourceActionBusy(true);
    onNoticeChange(null);
    try {
      const result = await apiPatch<PlatformProjectResourceResponse>(
        `/api/projects/${encodeURIComponent(resource.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`,
        { status: "archived" }
      );
      onProjectResourceChanged(result.resource);
      onNoticeChange(i18n.t("files.projectResourceMovedToTrash", { name: result.resource.name }));
      setProjectResourceAction(null);
      setProjectResourceActionName("");
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.projectResourceActionFailed"));
    } finally {
      setProjectResourceActionBusy(false);
    }
  }

  async function handleDeleteProjectResource(resourceOverride?: PlatformProjectResourceRecord) {
    if (projectResourceActionBusy) return;
    const resource = resourceOverride ?? (projectResourceAction?.mode === "delete" ? projectResourceAction.resource : null);
    if (!resource) return;
    setProjectResourceActionBusy(true);
    onNoticeChange(null);
    try {
      const deleted = await permanentlyDeleteProjectResource(resource);
      onProjectResourceDeleted(deleted);
      onNoticeChange(i18n.t("files.projectResourceDeleted", { name: deleted.name }));
      setProjectResourceAction(null);
      setProjectResourceActionName("");
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.projectResourceActionFailed"));
    } finally {
      setProjectResourceActionBusy(false);
    }
  }

  async function handleRestoreProjectResource(resource: PlatformProjectResourceRecord) {
    if (projectResourceRestoreBusyId) return;
    if (!canRestoreProjectResource(resource)) {
      onNoticeChange(i18n.t("files.projectResourceRestoreUnavailable"));
      return;
    }
    setProjectResourceRestoreBusyId(resource.resourceId);
    onNoticeChange(null);
    try {
      const result = await apiPatch<PlatformProjectResourceResponse>(
        `/api/projects/${encodeURIComponent(resource.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`,
        { status: "active" }
      );
      onProjectResourceChanged(result.resource);
      onNoticeChange(i18n.t("files.projectResourceRestored", { name: result.resource.name }));
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.projectResourceActionFailed"));
    } finally {
      setProjectResourceRestoreBusyId(null);
    }
  }

  async function handleToggleProjectResourcePinned(file: ProjectWorkspaceFile) {
    const resource = projectResourceFromWorkspaceFile(file);
    if (!resource || !canManageActiveProjectResources || projectResourcePinBusyId) return;
    const pinned = !file.pinned;
    setProjectResourcePinBusyId(resource.resourceId);
    onProjectContextMenuChange(null);
    onNoticeChange(null);
    try {
      const result = await apiPatch<PlatformProjectResourceResponse>(
        `/api/projects/${encodeURIComponent(resource.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`,
        {
          metadataPatch: { pinned }
        }
      );
      onProjectResourceChanged(result.resource);
      onNoticeChange(i18n.t(pinned ? "files.resourcePinned" : "files.resourceUnpinned", {
        name: result.resource.name
      }));
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.projectResourceActionFailed"));
    } finally {
      setProjectResourcePinBusyId(null);
    }
  }

  async function handleRenameRepository(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!repositoryAction || repositoryAction.mode !== "rename") return;
    const name = repositoryActionName.trim();
    if (!name) return;
    setRepositoryActionBusy(true);
    onNoticeChange(null);
    try {
      const result = await apiPatch<FoundryCodeRepositoryUpdateResult>(
        `/api/code/repos/${encodeURIComponent(repositoryAction.repo.repoId)}`,
        {
          name,
          projectContext: repositoryAction.repo.projectContext
        }
      );
      onRepositoryChanged(result.repo);
      onNoticeChange(i18n.t("files.repositoryRenamed", { name: result.repo.name }));
      setRepositoryAction(null);
      setRepositoryActionName("");
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.repositoryActionFailed"));
    } finally {
      setRepositoryActionBusy(false);
    }
  }

  async function handleArchiveRepository() {
    if (!repositoryAction || repositoryAction.mode !== "archive") return;
    setRepositoryActionBusy(true);
    onNoticeChange(null);
    try {
      const result = await apiPatch<FoundryCodeRepositoryUpdateResult>(
        `/api/code/repos/${encodeURIComponent(repositoryAction.repo.repoId)}`,
        {
          archived: true,
          projectContext: repositoryAction.repo.projectContext
        }
      );
      onRepositoryChanged(result.repo);
      onNoticeChange(i18n.t("files.repositoryMovedToTrash", { name: result.repo.name }));
      setRepositoryAction(null);
      setRepositoryActionName("");
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.repositoryActionFailed"));
    } finally {
      setRepositoryActionBusy(false);
    }
  }

  async function handleDeleteRepository() {
    if (!repositoryAction || repositoryAction.mode !== "delete") return;
    const repo = repositoryAction.repo;
    setRepositoryActionBusy(true);
    onNoticeChange(null);
    try {
      await apiDelete<FoundryCodeRepositoryDeleteResult>(
        `/api/code/repos/${encodeURIComponent(repo.repoId)}`,
        {
          projectContext: repo.projectContext
        }
      );
      onRepositoryRemoved(repo.repoId);
      onNoticeChange(i18n.t("files.repositoryDeleted", { name: repo.name }));
      setRepositoryAction(null);
      setRepositoryActionName("");
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.repositoryActionFailed"));
    } finally {
      setRepositoryActionBusy(false);
    }
  }

  async function handleRestoreRepository(repo: FoundryCodeRepo) {
    if (repositoryRestoreBusyId) return;
    setRepositoryRestoreBusyId(repo.repoId);
    onNoticeChange(null);
    try {
      const result = await apiPatch<FoundryCodeRepositoryUpdateResult>(
        `/api/code/repos/${encodeURIComponent(repo.repoId)}`,
        {
          archived: false,
          projectContext: repo.projectContext
        }
      );
      onRepositoryChanged(result.repo);
      onNoticeChange(i18n.t("files.repositoryRestored", { name: result.repo.name }));
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.repositoryActionFailed"));
    } finally {
      setRepositoryRestoreBusyId(null);
    }
  }

  return {
    canArchiveOrDeleteProjectFile,
    canMoveProjectFile,
    closeProjectFileBulkAction,
    closeProjectResourceMove,
    closeProjectResourceAction,
    closeRepositoryAction,
    handleArchiveProjectResource,
    handleArchiveRepository,
    handleDeleteProjectResource,
    handleDeleteRepository,
    handleProjectFileBulkAction,
    handleMoveProjectResource,
    handleRenameProjectResource,
    handleRenameRepository,
    handleRestoreRepository,
    handleRestoreProjectResource,
    handleRemoveProjectReference,
    handleSaveAutosavedResourceToFiles,
    handleToggleProjectResourcePinned,
    openProjectFileMoveToTrash,
    openProjectFileMove,
    openProjectResourceAction,
    openRepositoryAction,
    projectFileBulkAction,
    projectFileBulkActionBusy,
    projectFileBulkActionLabel,
    projectResourceAction,
    projectResourceActionBusy,
    projectResourceActionName,
    projectResourceRestoreBusyId,
    projectResourcePinBusyId,
    projectResourceMove,
    projectResourceMoveBusy,
    projectResourceMoveDestinationId,
    projectResourceMoveDestinations: projectResourceMove
      ? projectResourceMoveDestinations(projectResourceMove.file)
      : [],
    repositoryAction,
    repositoryActionBusy,
    repositoryActionName,
    repositoryRestoreBusyId,
    setProjectResourceActionName,
    setProjectResourceMoveDestinationId,
    setRepositoryActionName
  };
}
