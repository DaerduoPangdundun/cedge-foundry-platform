import type { FileExplorerRecord } from "../../../shared/types";
import {
  ProjectFileBulkActionDialog,
  ProjectMoveToTrashDialog,
  ProjectRenameTargetDialog,
  ProjectRepositoryActionDialog,
  ProjectResourceActionDialog,
  ProjectResourceMoveDialog
} from "../project/ProjectActionDialogs";
import { ProjectFileContextMenu } from "../project/ProjectFileContextMenu";
import { ProjectPipelineCreateDialog } from "../project/ProjectPipelineCreateDialog";
import type { ProjectWorkspaceFile } from "../model/filesProjectModel";
import type { useProjectFileActions } from "../project/useProjectFileActions";
import type { useProjectResourceComposer } from "../project/useProjectResourceComposer";
import type { useProjectContextMenuController } from "./useProjectContextMenuController";
import type { useProjectLifecycleController } from "./useProjectLifecycleController";
import type { useProjectRenameController } from "./useProjectRenameController";

type FilesExplorerOverlaysOptions = {
  activeProject: FileExplorerRecord | null;
  activeProjectDisplayName: string;
  contextMenu: ReturnType<typeof useProjectContextMenuController>;
  fileActions: ReturnType<typeof useProjectFileActions>;
  onOpenProjectFile: (file: ProjectWorkspaceFile) => void;
  projectFilesForAction: (file: ProjectWorkspaceFile) => ProjectWorkspaceFile[];
  projectLifecycle: ReturnType<typeof useProjectLifecycleController>;
  projectLocationLabel: (projectName: string, portfolio?: string, projectId?: string) => string;
  rename: ReturnType<typeof useProjectRenameController>;
  resourceComposer: ReturnType<typeof useProjectResourceComposer>;
};

export function buildFilesExplorerOverlays({
  activeProject,
  activeProjectDisplayName,
  contextMenu,
  fileActions,
  onOpenProjectFile,
  projectFilesForAction,
  projectLifecycle,
  projectLocationLabel,
  rename,
  resourceComposer
}: FilesExplorerOverlaysOptions) {
  const repositoryActionDialog = fileActions.repositoryAction ? (
    <ProjectRepositoryActionDialog
      action={fileActions.repositoryAction}
      busy={fileActions.repositoryActionBusy}
      name={fileActions.repositoryActionName}
      onClose={fileActions.closeRepositoryAction}
      onDelete={fileActions.handleDeleteRepository}
      onMoveToTrash={fileActions.handleArchiveRepository}
      onNameChange={fileActions.setRepositoryActionName}
      onRename={fileActions.handleRenameRepository}
    />
  ) : null;

  const projectResourceActionDialog = fileActions.projectResourceAction ? (
    <ProjectResourceActionDialog
      action={fileActions.projectResourceAction}
      busy={fileActions.projectResourceActionBusy}
      name={fileActions.projectResourceActionName}
      onClose={fileActions.closeProjectResourceAction}
      onDelete={fileActions.handleDeleteProjectResource}
      onMoveToTrash={fileActions.handleArchiveProjectResource}
      onNameChange={fileActions.setProjectResourceActionName}
      onRename={fileActions.handleRenameProjectResource}
    />
  ) : null;

  const projectResourceMoveDialog = fileActions.projectResourceMove ? (
    <ProjectResourceMoveDialog
      busy={fileActions.projectResourceMoveBusy}
      currentParentId={fileActions.projectResourceMove.file.parentId ?? ""}
      destinations={fileActions.projectResourceMoveDestinations}
      name={fileActions.projectResourceMove.file.name}
      selectedDestinationId={fileActions.projectResourceMoveDestinationId}
      onClose={fileActions.closeProjectResourceMove}
      onConfirm={() => void fileActions.handleMoveProjectResource()}
      onDestinationChange={fileActions.setProjectResourceMoveDestinationId}
    />
  ) : null;

  const projectFileBulkActionDialog = fileActions.projectFileBulkAction ? (
    <ProjectFileBulkActionDialog
      action={fileActions.projectFileBulkAction}
      busy={fileActions.projectFileBulkActionBusy}
      label={fileActions.projectFileBulkActionLabel(fileActions.projectFileBulkAction.files)}
      onClose={fileActions.closeProjectFileBulkAction}
      onConfirm={() => void fileActions.handleProjectFileBulkAction()}
    />
  ) : null;

  const projectActionDialog = projectLifecycle.projectAction ? (
    <ProjectMoveToTrashDialog
      busy={projectLifecycle.projectActionBusy}
      projectName={projectLifecycle.projectAction.project.name}
      onClose={projectLifecycle.closeProjectAction}
      onConfirm={() => void projectLifecycle.handleMoveProjectToTrash()}
    />
  ) : null;

  const renameTargetDialog = rename.renameTarget ? (
    <ProjectRenameTargetDialog
      busy={rename.renameTargetBusy}
      name={rename.renameTargetName}
      onClose={rename.closeRenameTarget}
      onNameChange={rename.setRenameTargetName}
      onSubmit={rename.handleRenameTargetSubmit}
    />
  ) : null;

  const pipelineCreateDialog = resourceComposer.pendingPipelineItem && activeProject ? (
    <ProjectPipelineCreateDialog
      busy={resourceComposer.creatingPipeline}
      locationLabel={projectLocationLabel(activeProjectDisplayName, activeProject.portfolio, activeProject.id)}
      name={resourceComposer.pipelineCreateName}
      type={resourceComposer.pipelineCreateType}
      onClose={resourceComposer.closePipelineCreateDialog}
      onNameChange={resourceComposer.setPipelineCreateName}
      onSubmit={resourceComposer.handleCreatePipelineResource}
      onTypeChange={resourceComposer.setPipelineCreateType}
    />
  ) : null;

  const projectFileContextMenu = contextMenu.projectContextMenu ? (
    <ProjectFileContextMenu
      canArchiveOrDeleteFile={fileActions.canArchiveOrDeleteProjectFile}
      canMoveFile={fileActions.canMoveProjectFile}
      canRenameFile={rename.canRenameProjectFile}
      menu={contextMenu.projectContextMenu}
      menuRef={contextMenu.contextMenuRef}
      projectFilesForAction={projectFilesForAction}
      onCopyLink={contextMenu.copyProjectFileLink}
      onCopyRid={contextMenu.copyProjectFileRid}
      onDatasetAction={contextMenu.handleProjectDatasetContextAction}
      onMoveToTrash={fileActions.openProjectFileMoveToTrash}
      onMove={fileActions.openProjectFileMove}
      onOpen={(file) => {
        contextMenu.setProjectContextMenu(null);
        onOpenProjectFile(file);
      }}
      onRename={rename.openRenameTarget}
      onRemoveReference={(file) => void fileActions.handleRemoveProjectReference(file)}
      onSaveToFiles={(file) => void fileActions.handleSaveAutosavedResourceToFiles(file)}
      onTogglePinned={(file) => void fileActions.handleToggleProjectResourcePinned(file)}
    />
  ) : null;

  return {
    pipelineCreateDialog,
    projectActionDialog,
    projectFileBulkActionDialog,
    projectFileContextMenu,
    projectResourceActionDialog,
    projectResourceMoveDialog,
    renameTargetDialog,
    repositoryActionDialog
  };
}
