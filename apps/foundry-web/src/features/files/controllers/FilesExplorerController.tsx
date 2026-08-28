import { SQL_STUDIO_PROJECT } from "#shared/projects";
import { useEffect, useMemo, useRef } from "react";
import { useI18n } from "../../../i18n/context";
import type {
  FileExplorerRecord,
  FoundryData,
  PlatformProjectResourceRecord,
  SectionId,
  Selection
} from "../../../shared/types";
import { workspaceProjectFileFocusId } from "../../../shared/workspace-route-state";
import { fileProjectCanManageMembers } from "../../../shared/project-records";
import { FilesCatalogView } from "../home/FilesCatalogView";
import { ProjectFileRowActions } from "../project/ProjectFileRowActions";
import { ProjectFileReferenceDialog } from "../project/ProjectFileReferenceDialog";
import { ProjectRepositoryRowActions } from "../project/ProjectRepositoryRowActions";
import { ProjectRowActions } from "../project/ProjectRowActions";
import { ProjectWorkspaceView } from "../project/ProjectWorkspaceView";
import { useProjectFileActions } from "../project/useProjectFileActions";
import { useProjectFileSelection } from "../project/useProjectFileSelection";
import { useProjectFileReferences } from "../project/useProjectFileReferences";
import { useProjectResourceComposer } from "../project/useProjectResourceComposer";
import { useFilesExplorerRows } from "../hooks/useFilesExplorerRows";
import {
  filterAndSortProjectWorkspaceFiles,
  useProjectWorkspaceFiles
} from "../hooks/useProjectWorkspaceFiles";
import {
  projectRecordFromFileRecord,
  projectRecordToFileRecord,
  projectResourcesToWorkspaceFiles,
  projectResourceFromWorkspaceFile,
  repositoryFromProjectWorkspaceFile,
  type ProjectWorkspaceFile
} from "../model/filesProjectModel";
import { buildFilesExplorerOverlays } from "./FilesExplorerOverlays";
import { useFilesCatalogController } from "./useFilesCatalogController";
import {
  projectResourceCollectionKey,
  useFilesExplorerData,
  type ProjectResourceCollection
} from "./useFilesExplorerData";
import { useFilesExplorerPresentation } from "./useFilesExplorerPresentation";
import { useProjectContextMenuController } from "./useProjectContextMenuController";
import { useProjectCreateMenuController } from "./useProjectCreateMenuController";
import { useProjectMembersController } from "./useProjectMembersController";
import { useProjectLifecycleController } from "./useProjectLifecycleController";
import { useProjectRenameController } from "./useProjectRenameController";
import { useProjectWorkspaceController } from "./useProjectWorkspaceController";
import { useProjectWorkspaceNavigation } from "./useProjectWorkspaceNavigation";
import { useSelectedProjectResourceDetails } from "./useSelectedProjectResourceDetails";

export function FilesExplorer({
  data,
  projectContext,
  query,
  onNavigate,
  onProjectContextChange,
  onSelect
}: {
  data: FoundryData;
  projectContext: FileExplorerRecord | null;
  query: string;
  onNavigate: (section: SectionId) => void;
  onProjectContextChange: (project: FileExplorerRecord | null) => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const explorerData = useFilesExplorerData({
    activeProjectId: projectContext?.id,
    i18n
  });
  const catalog = useFilesCatalogController({
    i18n,
    onNavigate,
    onNoticeChange: explorerData.setNotice,
    onProjectChanged: explorerData.markProjectChanged,
    onProjectContextChange,
    onProjectResourcesInitialized: explorerData.initializeProjectResources,
    onSelect
  });
  const openExploreCatalogRef = useRef(catalog.openExploreCatalog);
  const previousProjectContextIdRef = useRef(projectContext?.id ?? null);
  openExploreCatalogRef.current = catalog.openExploreCatalog;

  useEffect(() => {
    const currentProjectContextId = projectContext?.id ?? null;
    const previousProjectContextId = previousProjectContextIdRef.current;
    previousProjectContextIdRef.current = currentProjectContextId;
    if (previousProjectContextId && !currentProjectContextId) {
      openExploreCatalogRef.current();
    }
  }, [projectContext?.id]);
  const rows = useFilesExplorerRows({
    activeTab: catalog.activeTab,
    archivedProjects: explorerData.archivedProjects,
    catalogMode: catalog.catalogMode,
    data,
    favoriteIds: catalog.favoriteIds,
    i18n,
    localQuery: catalog.localQuery,
    persistedProjects: explorerData.persistedProjects,
    projectContext,
    projectFilter: catalog.projectFilter,
    query,
    repos: explorerData.repos,
    spaceFilter: catalog.spaceFilter,
    sortMode: catalog.sortMode,
    tagFilter: catalog.tagFilter
  });
  const {
    activePlatformProject,
    activeProject,
    activeProjectId,
    activeTabLabel,
    browserSkeletonRowCount,
    browserVisibleRows,
    isProjectsBrowseCatalog,
    isTrashBrowseCatalog,
    portfolioOptions,
    tagOptions,
    tabs,
    visibleRows
  } = rows;
  const isSqlStudioProject = activeProject?.id === SQL_STUDIO_PROJECT.projectId;
  const canManageActiveProjectMembers = fileProjectCanManageMembers(activeProject);
  const memberManagement = useProjectMembersController({
    activePlatformProject,
    canManageActiveProjectMembers,
    i18n,
    onProjectChanged: explorerData.markProjectChanged,
    persistedProjects: explorerData.persistedProjects
  });

  const workspace = useProjectWorkspaceController({
    activeProjectId,
    isSqlStudioProject
  });
  const presentation = useFilesExplorerPresentation(i18n);
  const projectWorkspaceFiles = useProjectWorkspaceFiles({
    activeProject,
    archivedProjectResources: explorerData.archivedProjectResources,
    archivedRepos: explorerData.archivedRepos,
    currentFolderId: workspace.currentFolderId,
    i18n,
    projectResources: explorerData.projectResources,
    repos: explorerData.repos
  });
  const activeProjectResourceCollection = useMemo<ProjectResourceCollection | null>(() => {
    if (workspace.activeWorkspaceView === "autosaved") return { placement: "autosaved" };
    if (workspace.activeWorkspaceView === "fileReferences") {
      return { placement: "reference", referenceKind: "file" };
    }
    if (workspace.activeWorkspaceView === "externalReferences") {
      return { placement: "reference", referenceKind: "external" };
    }
    return null;
  }, [workspace.activeWorkspaceView]);
  const activeProjectResourceCollectionKey = activeProject && activeProjectResourceCollection
    ? projectResourceCollectionKey(activeProject.id, activeProjectResourceCollection)
    : null;
  useEffect(() => {
    if (!activeProject || !activeProjectResourceCollection) return;
    void explorerData.loadProjectResourceCollection(activeProject.id, activeProjectResourceCollection);
  }, [activeProject?.id, workspace.activeWorkspaceView]);
  const collectionProjectFiles = useMemo(
    () => projectResourcesToWorkspaceFiles(
      activeProjectResourceCollectionKey
        ? explorerData.projectResourceCollections[activeProjectResourceCollectionKey] ?? []
        : [],
      i18n.t("status.draft")
    ),
    [activeProjectResourceCollectionKey, explorerData.projectResourceCollections, i18n]
  );
  const unfilteredActiveProjectFiles = activeProjectResourceCollection
    ? collectionProjectFiles
    : projectWorkspaceFiles.projectFiles;
  const activeProjectFiles = useMemo(
    () => filterAndSortProjectWorkspaceFiles(
      unfilteredActiveProjectFiles,
      workspace.projectFileQuery,
      workspace.projectFileSort
    ),
    [
      unfilteredActiveProjectFiles,
      workspace.projectFileQuery,
      workspace.projectFileSort
    ]
  );
  const archivedProjectFiles = useMemo(
    () => filterAndSortProjectWorkspaceFiles(
      projectWorkspaceFiles.archivedProjectFiles,
      workspace.projectFileQuery,
      workspace.projectFileSort
    ),
    [
      projectWorkspaceFiles.archivedProjectFiles,
      workspace.projectFileQuery,
      workspace.projectFileSort
    ]
  );
  const fileReferenceCollectionKey = activeProject
    ? projectResourceCollectionKey(activeProject.id, { placement: "reference", referenceKind: "file" })
    : null;
  const fileReferences = useProjectFileReferences({
    activeProject,
    existingReferences: fileReferenceCollectionKey
      ? explorerData.projectResourceCollections[fileReferenceCollectionKey] ?? []
      : [],
    i18n,
    onNoticeChange: explorerData.setNotice,
    onProjectResourceChanged: explorerData.markProjectResourceChanged,
    projects: explorerData.persistedProjects
  });
  const {
    clearProjectFileSelection,
    focusProjectFile,
    handleProjectFileClick,
    openProjectFolder,
    projectFilesForAction,
    removeProjectFileSelectionId,
    removeProjectFileSelectionIds,
    selectProjectFileIds,
    selectProjectFile,
    selectedProjectFile,
    selectedProjectFileIds
  } = useProjectFileSelection({
    activeProject,
    isSqlStudioProject,
    projectFiles: activeProjectFiles,
    onProjectDetailsOpenChange: workspace.setProjectDetailsOpen,
    onSelect
  });
  const routedProjectFileFocusRef = useRef("");
  useEffect(() => {
    if (!activeProjectId || typeof window === "undefined") return;
    const resourceId = workspaceProjectFileFocusId(window.location.href, activeProjectId);
    if (!resourceId) {
      routedProjectFileFocusRef.current = "";
      return;
    }
    const focusKey = `${activeProjectId}:${resourceId}`;
    if (routedProjectFileFocusRef.current === focusKey) return;
    const file = projectWorkspaceFiles.displayedProjectFiles.find((item) => item.id === resourceId);
    if (!file) {
      if (
        explorerData.projectResourceNextCursor[activeProjectId]
        && !explorerData.projectResourceLoadingMore[activeProjectId]
      ) {
        void explorerData.loadMoreProjectResources(activeProjectId);
      }
      return;
    }
    workspace.setCurrentFolderId(file.parentId ?? null);
    selectProjectFile(file);
    routedProjectFileFocusRef.current = focusKey;
  }, [
    activeProjectId,
    explorerData.projectResourceLoadingMore,
    explorerData.projectResourceNextCursor,
    projectWorkspaceFiles.displayedProjectFiles,
    selectProjectFile,
    workspace
  ]);
  const selectedResourceDetails = useSelectedProjectResourceDetails({
    formatDate: presentation.formatLastViewed,
    i18n,
    resourceTypeItems: explorerData.resourceTypeItems,
    selectedProjectFile,
    safeExternalResourceUrl: presentation.safeExternalResourceUrl
  });
  const uploadDestinationLabel = [
    projectWorkspaceFiles.activeProjectDisplayName,
    ...projectWorkspaceFiles.currentFolderPath.map((folder) => folder.name)
  ].filter(Boolean).join(" / ");
  const workspaceNavigation = useProjectWorkspaceNavigation({
    activeProjectId,
    clearProjectFileSelection,
    currentFolderId: workspace.currentFolderId,
    onNavigate,
    onProjectReferenceOpen: (sourceProjectId) => {
      const sourceProject = explorerData.persistedProjects.find(
        (project) => project.projectId === sourceProjectId
      );
      if (sourceProject) onProjectContextChange(projectRecordToFileRecord(sourceProject));
    },
    openProjectFolder,
    projectFolderById: projectWorkspaceFiles.projectFolderById,
    selectProjectFile,
    setCurrentFolderId: workspace.setCurrentFolderId,
    setProjectDetailsOpen: workspace.setProjectDetailsOpen
  });

  const contextMenu = useProjectContextMenuController({
    focusProjectFile,
    i18n,
    onNavigate,
    onNoticeChange: explorerData.setNotice,
    onSelect
  });

  function handleProjectResourceDeleted(resource: PlatformProjectResourceRecord) {
    explorerData.deleteProjectResourceFromLists(resource);
    removeProjectFileSelectionId(resource.resourceId);
  }

  const fileActions = useProjectFileActions({
    canManageActiveProjectResources: projectWorkspaceFiles.canManageActiveProjectResources,
    i18n,
    onNoticeChange: explorerData.setNotice,
    onProjectContextMenuChange: contextMenu.setProjectContextMenu,
    onProjectResourceChanged: explorerData.markProjectResourceChanged,
    onProjectResourceDeleted: handleProjectResourceDeleted,
    onRemoveProjectFileSelectionId: removeProjectFileSelectionId,
    onRemoveProjectFileSelectionIds: removeProjectFileSelectionIds,
    onRepositoryChanged: explorerData.markRepositoryChanged,
    onRepositoryRemoved: explorerData.removeRepositoryFromList,
    projectFiles: activeProjectResourceCollection
      ? collectionProjectFiles
      : projectWorkspaceFiles.displayedProjectFiles,
    projectFilesForAction
  });

  function openProjectWorkspaceFilesView() {
    workspace.setActiveWorkspaceView("files");
    workspace.setCurrentFolderId(null);
    clearProjectFileSelection();
    workspace.setProjectDetailsOpen(false);
  }

  function openProjectWorkspaceCoverView() {
    workspace.setActiveWorkspaceView("cover");
    workspace.setCurrentFolderId(null);
    clearProjectFileSelection();
    workspace.setProjectDetailsOpen(false);
  }

  function openProjectWorkspaceCollectionView(
    view: "autosaved" | "fileReferences" | "externalReferences",
    collection: ProjectResourceCollection
  ) {
    workspace.setActiveWorkspaceView(view);
    workspace.setCurrentFolderId(null);
    clearProjectFileSelection();
    workspace.setProjectDetailsOpen(false);
    if (activeProject) void explorerData.loadProjectResourceCollection(activeProject.id, collection);
  }

  function openProjectWorkspaceTrashView() {
    workspace.setActiveWorkspaceView("trash");
    workspace.setCurrentFolderId(null);
    clearProjectFileSelection();
    workspace.setProjectDetailsOpen(false);
    if (activeProject) void explorerData.loadArchivedProjectResources(activeProject.id);
  }

  function restoreProjectWorkspaceFile(file: ProjectWorkspaceFile) {
    const resource = projectResourceFromWorkspaceFile(file);
    if (resource) {
      void fileActions.handleRestoreProjectResource(resource);
      return;
    }
    const repo = repositoryFromProjectWorkspaceFile(file);
    if (repo) void fileActions.handleRestoreRepository(repo);
  }

  function deleteProjectWorkspaceFile(file: ProjectWorkspaceFile) {
    const resource = projectResourceFromWorkspaceFile(file);
    if (resource) {
      void fileActions.handleDeleteProjectResource(resource);
      return;
    }
    const repo = repositoryFromProjectWorkspaceFile(file);
    if (repo) fileActions.openRepositoryAction("delete", repo);
  }
  const rename = useProjectRenameController({
    canManageActiveProjectResources: projectWorkspaceFiles.canManageActiveProjectResources,
    i18n,
    onNoticeChange: explorerData.setNotice,
    onProjectChanged: explorerData.markProjectChanged,
    onProjectContextChange,
    onProjectContextMenuChange: contextMenu.setProjectContextMenu,
    onProjectResourceChanged: explorerData.markProjectResourceChanged,
    onRepositoryChanged: explorerData.markRepositoryChanged,
    projectContext
  });
  const projectLifecycle = useProjectLifecycleController({
    i18n,
    onNoticeChange: explorerData.setNotice,
    onProjectChanged: explorerData.markProjectChanged,
    onProjectContextChange,
    projectContext
  });
  const resourceComposer = useProjectResourceComposer({
    activeProject,
    activeProjectDisplayName: projectWorkspaceFiles.activeProjectDisplayName,
    currentFolder: projectWorkspaceFiles.currentFolder,
    i18n,
    onNavigate,
    onNoticeChange: explorerData.setNotice,
    onProjectResourceChanged: explorerData.markProjectResourceChanged,
    onSelect,
    onSelectProjectFileIds: selectProjectFileIds,
    projectResources: activeProject ? explorerData.projectResources[activeProject.id] ?? [] : [],
    uploadDestinationLabel
  });
  const createMenu = useProjectCreateMenuController({
    i18n,
    keyboardShortcutEnabled: Boolean(activeProject),
    onNewResource: resourceComposer.openNewResource,
    onRefreshResourceTypes: () => void explorerData.refreshResourceTypeItems(),
    resourceTypeItems: explorerData.resourceTypeItems
  });
  const projectWorkspaceClassName = [
    "project-workspace",
    isSqlStudioProject ? "project-workspace--sql-studio" : "",
    workspace.projectDetailsVisible ? "" : "project-workspace--details-collapsed"
  ].filter(Boolean).join(" ");
  const usesExactProjectFileTimestamps = isSqlStudioProject;

  const overlays = buildFilesExplorerOverlays({
    activeProject,
    activeProjectDisplayName: projectWorkspaceFiles.activeProjectDisplayName,
    contextMenu,
    fileActions,
    onOpenProjectFile: workspaceNavigation.openProjectFile,
    projectFilesForAction,
    projectLifecycle,
    projectLocationLabel: presentation.projectLocationLabel,
    rename,
    resourceComposer
  });

  if (activeProject) {
    return (
      <ProjectWorkspaceView
        activePlatformProject={activePlatformProject}
        activeProject={activeProject}
        activeProjectDisplayName={projectWorkspaceFiles.activeProjectDisplayName}
        activeWorkspaceView={workspace.activeWorkspaceView}
        archivedProjectFiles={archivedProjectFiles}
        canManageActiveProject={projectLifecycle.canManageProject(activeProject)}
        canManageActiveProjectMembers={canManageActiveProjectMembers}
        canManageActiveProjectResources={projectWorkspaceFiles.canManageActiveProjectResources}
        clearProjectFileSelection={clearProjectFileSelection}
        copiedMetadataId={workspace.copiedMetadataId}
        currentFolder={projectWorkspaceFiles.currentFolder}
        currentFolderPath={projectWorkspaceFiles.currentFolderPath}
        formatDate={presentation.formatLastViewed}
        formatFileSize={presentation.formatFileSize}
        formatUploadModalFileSize={presentation.formatFileSize}
        i18n={i18n}
        inlineRenameRevision={rename.inlineRenameRevision}
        isSqlStudioProject={isSqlStudioProject}
        memberManagement={memberManagement}
        newResourceAnchor={createMenu.newResourceAnchor}
        newResourceOpen={createMenu.newResourceOpen}
        pipelineCreateDialog={overlays.pipelineCreateDialog}
        portfolioLabel={presentation.projectPortfolioLabel}
        projectDetailsVisible={workspace.projectDetailsVisible}
        projectFileBulkActionDialog={overlays.projectFileBulkActionDialog}
        projectFileContextMenu={overlays.projectFileContextMenu}
        projectFileQuery={workspace.projectFileQuery}
        projectFileSort={workspace.projectFileSort}
        projectFiles={activeProjectFiles}
        projectResourcesLoading={activeProjectResourceCollectionKey
          ? Boolean(explorerData.projectResourceCollectionLoading[activeProjectResourceCollectionKey])
          : Boolean(explorerData.projectResourceLoading[activeProject.id])}
        projectResourcesHasMore={activeProjectResourceCollectionKey
          ? Boolean(explorerData.projectResourceCollectionNextCursor[activeProjectResourceCollectionKey])
          : Boolean(explorerData.projectResourceNextCursor[activeProject.id])}
        projectResourcesLoadingMore={activeProjectResourceCollectionKey
          ? Boolean(explorerData.projectResourceCollectionLoadingMore[activeProjectResourceCollectionKey])
          : Boolean(explorerData.projectResourceLoadingMore[activeProject.id])}
        archivedProjectResourcesLoading={Boolean(explorerData.archivedProjectResourceLoading[activeProject.id])}
        archivedProjectResourcesHasMore={Boolean(explorerData.archivedProjectResourceNextCursor[activeProject.id])}
        archivedProjectResourcesLoadingMore={Boolean(explorerData.archivedProjectResourceLoadingMore[activeProject.id])}
        projectRepositoryRestoreBusyId={fileActions.repositoryRestoreBusyId}
        projectText={presentation.projectText}
        projectWorkspaceClassName={projectWorkspaceClassName}
        renderFileActions={(file) => (
          <ProjectFileRowActions file={file} onOpenActions={contextMenu.openProjectFileActionsMenu} />
        )}
        renderInlineRenameControl={rename.renderInlineRenameControl}
        renderNewResourceMenu={createMenu.renderNewResourceMenu}
        renderProjectDescription={(project, className = "project-details-description-edit") => rename.renderInlineProjectDescriptionControl(
          project,
          project.description || i18n.t("files.enterDescription"),
          className
        )}
        renameTargetDialog={overlays.renameTargetDialog}
        repositoryActionDialog={overlays.repositoryActionDialog}
        resourceActionDialog={overlays.projectResourceActionDialog}
        resourceMoveDialog={overlays.projectResourceMoveDialog}
        resourceComposer={resourceComposer}
        resourceFileDownloadUrl={presentation.resourceFileDownloadUrl}
        resourceRows={selectedResourceDetails.selectedProjectResourceRows}
        resourceSourceUrl={selectedResourceDetails.selectedProjectResourceSourceUrl}
        resourceTypeDescriptionKey={selectedResourceDetails.selectedProjectResourceType?.descriptionKey}
        selectedProjectFile={selectedProjectFile}
        selectedProjectFileIds={selectedProjectFileIds}
        selectedProjectResource={selectedResourceDetails.selectedProjectResource}
        setProjectDetailsOpen={workspace.setProjectDetailsOpen}
        uploadDestinationLabel={uploadDestinationLabel}
        usesExactProjectFileTimestamps={usesExactProjectFileTimestamps}
        onBackToFolder={(folderId) => {
          workspace.setActiveWorkspaceView("files");
          workspaceNavigation.backToFolder(folderId);
        }}
        onCopySqlStudioMetadata={workspace.copySqlStudioProjectValue}
        onFileClick={handleProjectFileClick}
        onFileContextMenu={contextMenu.handleProjectFileContextMenu}
        onFileOpen={workspaceNavigation.openProjectFile}
        onFileSelect={selectProjectFile}
        onOpenAutosavedView={() => openProjectWorkspaceCollectionView("autosaved", { placement: "autosaved" })}
        onOpenCoverView={openProjectWorkspaceCoverView}
        onOpenExternalReferencesView={() => openProjectWorkspaceCollectionView(
          "externalReferences",
          { placement: "reference", referenceKind: "external" }
        )}
        onOpenFileActions={contextMenu.openProjectFileActionsMenu}
        onOpenFileReferencesView={() => openProjectWorkspaceCollectionView(
          "fileReferences",
          { placement: "reference", referenceKind: "file" }
        )}
        onAddFileReference={fileReferences.openDialog}
        onOpenFilesView={openProjectWorkspaceFilesView}
        onLoadMoreProjectResources={() => activeProjectResourceCollection
          ? explorerData.loadMoreProjectResourceCollection(activeProject.id, activeProjectResourceCollection)
          : explorerData.loadMoreProjectResources(activeProject.id)}
        onLoadMoreArchivedProjectResources={() => explorerData.loadMoreArchivedProjectResources(activeProject.id)}
        onOpenTrashView={openProjectWorkspaceTrashView}
        onProjectContextChange={onProjectContextChange}
        onProjectChanged={explorerData.markProjectChanged}
        onProjectFileQueryChange={workspace.setProjectFileQuery}
        onProjectFileSortChange={workspace.setProjectFileSort}
        onMoveActiveProjectToTrash={() => projectLifecycle.openMoveProjectToTrash(activeProject)}
        onRenameActiveProject={() => rename.openRenameTarget({
          kind: "project",
          id: activeProject.id,
          name: projectWorkspaceFiles.activeProjectDisplayName
        })}
        onDeleteProjectResource={deleteProjectWorkspaceFile}
        onRestoreProjectResource={restoreProjectWorkspaceFile}
        onToggleNewResourceMenu={createMenu.toggleNewResourceMenu}
        projectResourceRestoreBusyId={fileActions.projectResourceRestoreBusyId}
        referenceDialog={<ProjectFileReferenceDialog controller={fileReferences} />}
      />
    );
  }

  return (
    <>
      <FilesCatalogView
        activeTab={catalog.activeTab}
        activeTabLabel={activeTabLabel}
        browsePortfolioLabel={presentation.browsePortfolioLabel}
        browserSkeletonRowCount={browserSkeletonRowCount}
        browserVisibleRows={browserVisibleRows}
        catalogMode={catalog.catalogMode}
        creatingProject={catalog.creatingProject}
        formatBrowseLastModified={presentation.formatBrowseLastModified}
        formatLastViewed={presentation.formatLastViewed}
        isProjectsBrowseCatalog={isProjectsBrowseCatalog}
        isTrashBrowseCatalog={isTrashBrowseCatalog}
        loading={explorerData.loading}
        localQuery={catalog.localQuery}
        newProjectDescription={catalog.newProjectDescription}
        newProjectName={catalog.newProjectName}
        newProjectOpen={catalog.newProjectOpen}
        newProjectPortfolio={catalog.newProjectPortfolio}
        notice={explorerData.notice}
        portfolioDescription={i18n.t("files.projectAdvancedDescription", { portfolio: presentation.projectPortfolioLabel(catalog.newProjectPortfolio) })}
        portfolioOptions={portfolioOptions}
        projectFilter={catalog.projectFilter}
        projectPortfolioLabel={presentation.projectPortfolioLabel}
        renderRepositoryActions={(repo) => (
          <ProjectRepositoryRowActions repo={repo} onOpenAction={fileActions.openRepositoryAction} />
        )}
        renderProjectActions={(project) => (
          <ProjectRowActions
            canManage={projectLifecycle.canManageProject(project)}
            mode={projectRecordFromFileRecord(project)?.status === "archived" ? "trash" : "active"}
            project={project}
            restoring={projectLifecycle.projectRestoreBusyId === project.id}
            onMoveToTrash={projectLifecycle.openMoveProjectToTrash}
            onOpen={catalog.handleOpen}
            onRename={(target) => rename.openRenameTarget({
              kind: "project",
              id: target.id,
              name: target.name
            })}
            onRestore={projectLifecycle.handleRestoreProject}
          />
        )}
        renderProjectName={(project) => rename.renderInlineRenameControl(
          { kind: "project", id: project.id, name: project.name },
          "catalog-row",
          project.name,
          "files-project-name-edit"
        )}
        renderProjectDescription={(project) => rename.renderInlineProjectDescriptionControl(
          project,
          project.description || i18n.t("files.noDescription"),
          "files-project-description-edit"
        )}
        spaceFilter={catalog.spaceFilter}
        sortMode={catalog.sortMode}
        tagFilter={catalog.tagFilter}
        tagOptions={tagOptions}
        tabs={tabs}
        visibleRows={visibleRows}
        onCloseNewProjectDialog={catalog.closeNewProjectDialog}
        onLocalQueryChange={catalog.setLocalQuery}
        onNewProjectDescriptionChange={catalog.setNewProjectDescription}
        onNewProjectNameChange={catalog.setNewProjectName}
        onNewProjectPortfolioChange={catalog.setNewProjectPortfolio}
        onOpenCatalogTab={catalog.openCatalogTab}
        onOpenExploreCatalog={catalog.openExploreCatalog}
        onOpenNewProjectDialog={catalog.openNewProjectDialog}
        onOpenRecord={catalog.handleOpen}
        onProjectFilterChange={catalog.setProjectFilter}
        onSpaceFilterChange={catalog.setSpaceFilter}
        onSortModeChange={catalog.setSortMode}
        onSubmitNewProject={catalog.handleNewProject}
        onTagFilterChange={catalog.setTagFilter}
        onToggleFavorite={catalog.handleToggleFavorite}
      />
      {overlays.projectResourceActionDialog}
      {overlays.projectFileBulkActionDialog}
      {overlays.projectActionDialog}
      {overlays.repositoryActionDialog}
    </>
  );
}
