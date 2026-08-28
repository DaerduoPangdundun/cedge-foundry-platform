import { Icon } from "@blueprintjs/core";
import { useEffect, useState, type Dispatch, type MouseEvent as ReactMouseEvent, type ReactNode, type SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import type {
  FileExplorerRecord,
  PlatformProjectRecord,
  PlatformProjectResourceRecord
} from "../../../shared/types";
import { SqlStudioProjectDetails } from "../sql-studio/SqlStudioProjectDetails";
import type {
  FilesCatalogSort,
  InlineRenameSource,
  NewResourceAnchor,
  ProjectRenameTarget,
  ProjectWorkspaceViewMode
} from "../catalog/filesExplorerCatalog";
import { workspaceToolButtons } from "../catalog/filesExplorerCatalog";
import type {
  NewResourceItem,
  ProjectResourceInspectorRow,
  ProjectWorkspaceFile
} from "../model/filesProjectModel";
import type { useProjectMemberManagement } from "./useProjectMemberManagement";
import type { useProjectResourceComposer } from "./useProjectResourceComposer";
import { ProjectOverviewDetailsPanel, type ProjectDetailsMode } from "./ProjectOverviewDetailsPanel";
import { ProjectActivityDetailsPanel } from "./ProjectActivityDetailsPanel";
import { ProjectDiscoverabilityDetailsPanel } from "./ProjectDiscoverabilityDetailsPanel";
import { ProjectResourceComposerDialog } from "./ProjectResourceComposerDialog";
import { ProjectResourceDetailsPanel } from "./ProjectResourceDetailsPanel";
import { ProjectResourceQueuesDetailsPanel } from "./ProjectResourceQueuesDetailsPanel";
import { ProjectWorkspaceSidebar, ProjectWorkspaceTopbar } from "./ProjectWorkspaceChrome";
import { ProjectCoverPageContent, ProjectTrashContent, ProjectWorkspaceContent } from "./ProjectWorkspaceContent";

type ProjectText = {
  actions: string;
  add: string;
  autosaved: string;
  closeDetails: string;
  collections: string;
  copiedToClipboard: string;
  copy: string;
  copyFullPathToClipboard: string;
  copyMetadata: (label: string) => string;
  coverPage: string;
  created: string;
  description: string;
  documentation: string;
  emptyFolder: string;
  emptyTrash: string;
  enterDescription: string;
  externalReferences: string;
  fileReferences: string;
  files: string;
  lastModified: string;
  lastUpdated: string;
  location: string;
  metadata: string;
  name: string;
  noCollections: string;
  noDocumentation: string;
  noPortfolio: string;
  noStatus: string;
  noTags: string;
  pinned: string;
  pinnedDescription: string;
  portfolio: string;
  permanentlyDeleteResource: string;
  preview: string;
  projectOverview: string;
  projectPointOfContact: string;
  projectPointOfContactDescription: string;
  projectWorkspace: string;
  references: string;
  restoreResource: string;
  rid: string;
  space: string;
  status: string;
  tags: string;
  timestampByActor: (timestamp: string, actor: string) => string;
  trash: string;
  views: string;
};

type ProjectWorkspaceViewProps = {
  activePlatformProject: PlatformProjectRecord | null;
  activeProject: FileExplorerRecord;
  activeProjectDisplayName: string;
  activeWorkspaceView: ProjectWorkspaceViewMode;
  archivedProjectFiles: ProjectWorkspaceFile[];
  archivedProjectResourcesHasMore: boolean;
  archivedProjectResourcesLoading: boolean;
  archivedProjectResourcesLoadingMore: boolean;
  canManageActiveProject: boolean;
  canManageActiveProjectMembers: boolean;
  canManageActiveProjectResources: boolean;
  clearProjectFileSelection: () => void;
  copiedMetadataId: string | null;
  currentFolder: ProjectWorkspaceFile | null;
  currentFolderPath: ProjectWorkspaceFile[];
  formatDate: (value?: string) => string;
  formatFileSize: (value: number) => string;
  formatUploadModalFileSize: (value: number) => string;
  i18n: I18nApi;
  inlineRenameRevision: string;
  isSqlStudioProject: boolean;
  memberManagement: ReturnType<typeof useProjectMemberManagement>;
  newResourceAnchor: NewResourceAnchor;
  newResourceOpen: boolean;
  onBackToFolder: (folderId: string | null) => void;
  onCopySqlStudioMetadata: (value: string, rowId: string) => void;
  onFileClick: (event: ReactMouseEvent<HTMLTableRowElement>, file: ProjectWorkspaceFile) => void;
  onFileContextMenu: (event: ReactMouseEvent<HTMLTableRowElement>, file: ProjectWorkspaceFile) => void;
  onFileOpen: (file: ProjectWorkspaceFile) => void;
  onFileSelect: (file: ProjectWorkspaceFile) => void;
  onOpenAutosavedView: () => void;
  onAddFileReference: () => void;
  onOpenCoverView: () => void;
  onOpenExternalReferencesView: () => void;
  onOpenFileActions: (event: ReactMouseEvent<HTMLElement>, file: ProjectWorkspaceFile) => void;
  onOpenFileReferencesView: () => void;
  onOpenFilesView: () => void;
  onLoadMoreArchivedProjectResources: () => Promise<void>;
  onLoadMoreProjectResources: () => Promise<void>;
  onOpenTrashView: () => void;
  onProjectContextChange: (project: FileExplorerRecord | null) => void;
  onProjectChanged: (project: PlatformProjectRecord) => void;
  onProjectFileQueryChange: (query: string) => void;
  onProjectFileSortChange: (sort: FilesCatalogSort) => void;
  onMoveActiveProjectToTrash: () => void;
  onRenameActiveProject: () => void;
  onDeleteProjectResource: (file: ProjectWorkspaceFile) => void;
  onRestoreProjectResource: (file: ProjectWorkspaceFile) => void;
  onToggleNewResourceMenu: (anchor: NewResourceAnchor) => void;
  pipelineCreateDialog: ReactNode;
  portfolioLabel: (portfolio?: string) => string;
  projectDetailsVisible: boolean;
  projectFileBulkActionDialog: ReactNode;
  projectFileContextMenu: ReactNode;
  projectFileQuery: string;
  projectFileSort: FilesCatalogSort;
  projectFiles: ProjectWorkspaceFile[];
  projectResourcesLoading: boolean;
  projectResourcesHasMore: boolean;
  projectResourcesLoadingMore: boolean;
  projectRepositoryRestoreBusyId: string | null;
  projectResourceRestoreBusyId: string | null;
  projectText: ProjectText;
  projectWorkspaceClassName: string;
  renderFileActions: (file: ProjectWorkspaceFile) => ReactNode;
  renderInlineRenameControl: (
    target: ProjectRenameTarget,
    source: InlineRenameSource,
    value: string,
    className: string
  ) => ReactNode;
  renderNewResourceMenu: () => ReactNode;
  renderProjectDescription: (project: FileExplorerRecord, className?: string) => ReactNode;
  repositoryActionDialog: ReactNode;
  renameTargetDialog: ReactNode;
  resourceActionDialog: ReactNode;
  resourceMoveDialog: ReactNode;
  referenceDialog: ReactNode;
  resourceComposer: ReturnType<typeof useProjectResourceComposer>;
  resourceFileDownloadUrl: (resource: PlatformProjectResourceRecord, fileId: string) => string;
  resourceRows: ProjectResourceInspectorRow[];
  resourceSourceUrl: string | null;
  resourceTypeDescriptionKey?: string | null;
  selectedProjectFile: ProjectWorkspaceFile | null;
  selectedProjectFileIds: Set<string>;
  selectedProjectResource: PlatformProjectResourceRecord | null;
  setProjectDetailsOpen: Dispatch<SetStateAction<boolean>>;
  uploadDestinationLabel: string;
  usesExactProjectFileTimestamps: boolean;
};

export function ProjectWorkspaceView({
  activePlatformProject,
  activeProject,
  activeProjectDisplayName,
  activeWorkspaceView,
  archivedProjectFiles,
  archivedProjectResourcesHasMore,
  archivedProjectResourcesLoading,
  archivedProjectResourcesLoadingMore,
  canManageActiveProject,
  canManageActiveProjectMembers,
  canManageActiveProjectResources,
  clearProjectFileSelection,
  copiedMetadataId,
  currentFolder,
  currentFolderPath,
  formatDate,
  formatFileSize,
  formatUploadModalFileSize,
  i18n,
  inlineRenameRevision,
  isSqlStudioProject,
  memberManagement,
  newResourceAnchor,
  newResourceOpen,
  onBackToFolder,
  onCopySqlStudioMetadata,
  onFileClick,
  onFileContextMenu,
  onFileOpen,
  onFileSelect,
  onOpenAutosavedView,
  onAddFileReference,
  onOpenCoverView,
  onOpenExternalReferencesView,
  onOpenFileActions,
  onOpenFileReferencesView,
  onOpenFilesView,
  onLoadMoreArchivedProjectResources,
  onLoadMoreProjectResources,
  onOpenTrashView,
  onProjectContextChange,
  onProjectChanged,
  onProjectFileQueryChange,
  onProjectFileSortChange,
  onMoveActiveProjectToTrash,
  onRenameActiveProject,
  onDeleteProjectResource,
  onRestoreProjectResource,
  onToggleNewResourceMenu,
  pipelineCreateDialog,
  portfolioLabel,
  projectDetailsVisible,
  projectFileBulkActionDialog,
  projectFileContextMenu,
  projectFileQuery,
  projectFileSort,
  projectFiles,
  projectResourcesLoading,
  projectResourcesHasMore,
  projectResourcesLoadingMore,
  projectRepositoryRestoreBusyId,
  projectResourceRestoreBusyId,
  projectText,
  projectWorkspaceClassName,
  renderFileActions,
  renderInlineRenameControl,
  renderNewResourceMenu,
  renderProjectDescription,
  repositoryActionDialog,
  renameTargetDialog,
  resourceActionDialog,
  resourceMoveDialog,
  referenceDialog,
  resourceComposer,
  resourceFileDownloadUrl,
  resourceRows,
  resourceSourceUrl,
  resourceTypeDescriptionKey,
  selectedProjectFile,
  selectedProjectFileIds,
  selectedProjectResource,
  setProjectDetailsOpen,
  uploadDestinationLabel,
  usesExactProjectFileTimestamps
}: ProjectWorkspaceViewProps) {
  const [projectDetailsMode, setProjectDetailsMode] = useState<ProjectDetailsMode>("overview");
  useEffect(() => {
    setProjectDetailsMode("overview");
  }, [activeProject.id]);

  function toggleProjectDetailsMode(mode: ProjectDetailsMode) {
    if (selectedProjectResource) clearProjectFileSelection();
    if (projectDetailsVisible && !selectedProjectResource && projectDetailsMode === mode) {
      setProjectDetailsOpen(false);
      return;
    }
    setProjectDetailsMode(mode);
    setProjectDetailsOpen(true);
    if (mode === "access" && activePlatformProject) {
      void memberManagement.loadProjectMembers(activePlatformProject.projectId);
    }
  }

  return (
    <div className={`${projectWorkspaceClassName}${projectDetailsVisible && projectDetailsMode === "access" ? " project-workspace--access-details" : ""}`}>
      <ProjectWorkspaceTopbar
        activeProject={activeProject}
        activeProjectDisplayName={activeProjectDisplayName}
        canManageActiveProject={canManageActiveProject}
        currentFolderPath={currentFolderPath}
        inlineRenameRevision={inlineRenameRevision}
        renderInlineRenameControl={renderInlineRenameControl}
        onBackToFolder={onBackToFolder}
      />

      <ProjectWorkspaceSidebar
        activeProject={activeProject}
        activeProjectDisplayName={activeProjectDisplayName}
        activeView={activeWorkspaceView}
        onOpenAutosaved={onOpenAutosavedView}
        onOpenCover={onOpenCoverView}
        onOpenExternalReferences={onOpenExternalReferencesView}
        onOpenFileReferences={onOpenFileReferencesView}
        onOpenFiles={onOpenFilesView}
        onOpenTrash={onOpenTrashView}
        text={projectText}
      />

      {activeWorkspaceView === "cover" ? (
        <ProjectCoverPageContent
          activeProject={activeProject}
          activeProjectDisplayName={activeProjectDisplayName}
          canManageProject={canManageActiveProject}
          renderProjectDescription={renderProjectDescription}
          text={projectText}
        />
      ) : activeWorkspaceView === "trash" ? (
        <ProjectTrashContent
          canManageResources={canManageActiveProjectResources}
          formatDate={formatDate}
          projectFiles={archivedProjectFiles}
          query={projectFileQuery}
          resourcesHasMore={archivedProjectResourcesHasMore}
          resourcesLoading={archivedProjectResourcesLoading}
          resourcesLoadingMore={archivedProjectResourcesLoadingMore}
          restoringRepositoryId={projectRepositoryRestoreBusyId}
          restoringResourceId={projectResourceRestoreBusyId}
          sort={projectFileSort}
          text={projectText}
          onDeleteResource={onDeleteProjectResource}
          onLoadMoreResources={onLoadMoreArchivedProjectResources}
          onQueryChange={onProjectFileQueryChange}
          onRestoreResource={onRestoreProjectResource}
          onSortChange={onProjectFileSortChange}
        />
      ) : (
        <ProjectWorkspaceContent
          allowCreateResource={activeWorkspaceView === "files"}
          customCreateLabel={activeWorkspaceView === "fileReferences" && canManageActiveProjectResources
            ? i18n.t("files.references.add")
            : undefined}
          onCustomCreate={activeWorkspaceView === "fileReferences" && canManageActiveProjectResources
            ? onAddFileReference
            : undefined}
          contentTitle={activeWorkspaceView === "autosaved"
            ? projectText.autosaved
            : activeWorkspaceView === "fileReferences"
              ? projectText.fileReferences
              : activeWorkspaceView === "externalReferences"
                ? projectText.externalReferences
                : projectText.files}
          creatingResource={resourceComposer.creatingResource}
          currentFolder={currentFolder}
          formatDate={formatDate}
          isSqlStudioProject={isSqlStudioProject}
          newResourceAnchor={newResourceAnchor}
          newResourceOpen={newResourceOpen}
          emptyTitle={activeWorkspaceView === "autosaved"
            ? i18n.t("files.autosavedEmpty")
            : activeWorkspaceView === "fileReferences"
              ? i18n.t("files.fileReferencesEmpty")
              : activeWorkspaceView === "externalReferences"
                ? i18n.t("files.externalReferencesEmpty")
                : projectText.emptyFolder}
          projectFiles={projectFiles}
          query={projectFileQuery}
          resourcesLoading={projectResourcesLoading}
          resourcesHasMore={projectResourcesHasMore}
          resourcesLoadingMore={projectResourcesLoadingMore}
          renderFileActions={renderFileActions}
          renderInlineRenameControl={renderInlineRenameControl}
          renderNewResourceMenu={renderNewResourceMenu}
          selectedFileIds={selectedProjectFileIds}
          selectedProjectFile={selectedProjectFile}
          sort={projectFileSort}
          text={projectText}
          usesExactProjectFileTimestamps={usesExactProjectFileTimestamps}
          onFileClick={onFileClick}
          onFileContextMenu={onFileContextMenu}
          onFileOpen={onFileOpen}
          onFileSelect={onFileSelect}
          onLoadMoreResources={onLoadMoreProjectResources}
          onOpenFileActions={onOpenFileActions}
          onQueryChange={onProjectFileQueryChange}
          onSortChange={onProjectFileSortChange}
          onToggleNewResourceMenu={onToggleNewResourceMenu}
        />
      )}
      {referenceDialog}

      <aside className="project-workspace__utility" aria-label={i18n.t("files.workspaceTools")}>
        {workspaceToolButtons.map((tool) => {
          const mode = tool.mode;
          const active = Boolean(
            projectDetailsVisible
            && (
              (mode === "overview" && (selectedProjectResource || projectDetailsMode === "overview"))
              || (!selectedProjectResource && projectDetailsMode === mode)
            )
          );
          return (
          <button
            aria-label={i18n.t(tool.labelKey)}
            className={active ? "active" : undefined}
            key={tool.icon}
            title={i18n.t(tool.labelKey)}
            type="button"
            onClick={() => toggleProjectDetailsMode(mode)}
          >
            <Icon icon={tool.icon as never} />
          </button>
          );
        })}
      </aside>

      {projectDetailsVisible ? <aside className="project-workspace__details">
        {isSqlStudioProject ? (
          <SqlStudioProjectDetails
            activeProject={activeProject}
            copiedMetadataId={copiedMetadataId}
            currentFolder={currentFolder}
            onClose={() => selectedProjectFile ? clearProjectFileSelection() : onProjectContextChange(null)}
            onCopy={onCopySqlStudioMetadata}
            projectText={projectText}
            selectedProjectFile={selectedProjectFile}
          />
        ) : selectedProjectResource ? (
          <ProjectResourceDetailsPanel
            canManage={canManageActiveProjectResources}
            file={selectedProjectFile}
            formatFileSize={formatFileSize}
            resource={selectedProjectResource}
            resourceFileDownloadUrl={resourceFileDownloadUrl}
            resourceRows={resourceRows}
            resourceTypeDescriptionKey={resourceTypeDescriptionKey}
            sourceUrl={resourceSourceUrl}
            onClearSelection={clearProjectFileSelection}
            onOpenActions={onOpenFileActions}
          />
        ) : projectDetailsMode === "activity" ? (
          <ProjectActivityDetailsPanel
            formatDate={formatDate}
            projectId={activePlatformProject?.projectId ?? activeProject.id}
            projectName={activeProjectDisplayName}
            onClose={() => setProjectDetailsOpen(false)}
          />
        ) : projectDetailsMode === "discoverability" && activePlatformProject ? (
          <ProjectDiscoverabilityDetailsPanel
            canManage={canManageActiveProject}
            project={activePlatformProject}
            projectName={activeProjectDisplayName}
            onClose={() => setProjectDetailsOpen(false)}
            onProjectChanged={onProjectChanged}
            onProjectContextChange={(project) => onProjectContextChange(project)}
          />
        ) : projectDetailsMode === "resourceQueues" ? (
          <ProjectResourceQueuesDetailsPanel
            projectId={activePlatformProject?.projectId ?? activeProject.id}
            projectName={activeProjectDisplayName}
            onClose={() => setProjectDetailsOpen(false)}
          />
        ) : (
          <ProjectOverviewDetailsPanel
            activePlatformProject={activePlatformProject}
            activeProject={activeProject}
            activeProjectDisplayName={activeProjectDisplayName}
            activeProjectMembers={memberManagement.activeProjectMembers}
            availableProjectPrincipalOptions={memberManagement.availableProjectPrincipalOptions}
            canManageProject={canManageActiveProject}
            canManageMembers={canManageActiveProjectMembers}
            formatDate={formatDate}
            hasPrincipalDirectory={memberManagement.hasPrincipalDirectory}
            loadingMembers={memberManagement.loadingProjectMembers}
            loadingPrincipals={memberManagement.loadingProjectPrincipals}
            loadMorePrincipals={memberManagement.loadMoreProjectPrincipals}
            memberBusy={memberManagement.projectMemberBusy}
            memberNotice={memberManagement.projectMemberNotice}
            ontologyAccessBusy={memberManagement.ontologyAccessBusy}
            ontologyAccessNotice={memberManagement.ontologyAccessNotice}
            ontologyAccessPrincipalId={memberManagement.ontologyAccessPrincipalId}
            ontologyAccessPrincipalOptions={memberManagement.ontologyAccessPrincipalOptions}
            ontologyAccessResult={memberManagement.ontologyAccessResult}
            ontologyResourcePrincipalOptions={memberManagement.projectPrincipalOptions}
            mode={projectDetailsMode}
            newMember={memberManagement.newProjectMember}
            portfolioLabel={portfolioLabel}
            renderProjectDescription={renderProjectDescription}
            onAddMember={memberManagement.handleAddProjectMember}
            onClose={() => setProjectDetailsOpen(false)}
            onDisplayNameChange={memberManagement.setNewProjectMemberDisplayName}
            onMoveProjectToTrash={onMoveActiveProjectToTrash}
            onPrincipalChange={memberManagement.handleProjectMemberPrincipalChange}
            onPrincipalIdChange={memberManagement.setNewProjectMemberPrincipalId}
            onRenameProject={onRenameActiveProject}
            onRefreshMembers={() => {
              if (activePlatformProject) void memberManagement.loadProjectMembers(activePlatformProject.projectId);
            }}
            onRemoveMember={(member) => void memberManagement.handleRemoveProjectMember(member)}
            onMemberCapabilitiesChange={(member, capabilities) => void memberManagement.handleProjectMemberCapabilitiesChange(member, capabilities)}
            onOntologyAccessCheck={(resource) => { void memberManagement.handleOntologyAccessCheck(resource); }}
            onOntologyAccessPrincipalChange={memberManagement.setOntologyAccessPrincipalId}
            onRoleChange={memberManagement.setNewProjectMemberRole}
            onNewMemberCapabilitiesChange={memberManagement.setNewProjectMemberCapabilities}
            onSearchPrincipals={() => { void memberManagement.searchProjectPrincipals(); }}
            principalSearch={memberManagement.projectPrincipalSearch}
            onPrincipalSearchChange={memberManagement.setProjectPrincipalSearch}
          />
        )}
      </aside> : null}

      {resourceComposer.pendingResourceItem ? (
        <ProjectResourceComposerDialog
          busy={resourceComposer.creatingResource}
          fileNames={resourceComposer.newResourceFileNames}
          files={resourceComposer.newResourceFiles}
          formatFileSize={formatUploadModalFileSize}
          item={resourceComposer.pendingResourceItem as NewResourceItem}
          name={resourceComposer.newResourceName}
          uploadDestinationLabel={uploadDestinationLabel}
          uploadDragActive={resourceComposer.uploadDragActive}
          uploadInputRef={resourceComposer.uploadFileInputRef}
          url={resourceComposer.newResourceUrl}
          onClose={resourceComposer.closeResourceComposer}
          onDragEnter={resourceComposer.handleUploadDragEnter}
          onDragLeave={resourceComposer.handleUploadDragLeave}
          onDragOver={resourceComposer.handleUploadDragOver}
          onDrop={resourceComposer.handleUploadDrop}
          onNameChange={resourceComposer.setNewResourceName}
          onRemoveFile={resourceComposer.removePendingUploadFile}
          onSubmit={resourceComposer.handleCreateProjectResource}
          onUploadInputChange={resourceComposer.handleUploadInputChange}
          onUploadInputOpen={() => resourceComposer.uploadFileInputRef.current?.click()}
          onUrlChange={resourceComposer.setNewResourceUrl}
        />
      ) : null}
      {projectFileContextMenu}
      {pipelineCreateDialog}
      {renameTargetDialog}
      {resourceActionDialog}
      {resourceMoveDialog}
      {projectFileBulkActionDialog}
      {repositoryActionDialog}
    </div>
  );
}
