import { SQL_STUDIO_PROJECT } from "#shared/projects";
import { useMemo, useRef, useState } from "react";
import { PROJECT_CONTEXT_STORAGE_KEY, readStorageItem, writeStorageItem } from "../../shared/constants";
import type { FileExplorerRecord, PlatformProjectRecord } from "../../shared/types";
import {
  dedupeFileExplorerRecordsById,
  isUserVisibleProjectRecord,
  projectRecordFromFileRecord,
  projectRecordToFileRecord,
  projectReferenceMatchesFileRecord
} from "../../shared/project-records";

export function useWorkspaceProjectContext(options: {
  initialFilesHomeVisible: boolean;
  isOntologyResourceSelectionActive: () => boolean;
  onOntologyResourceProjectChange: () => void;
}) {
  const [filesHomeVisible, setFilesHomeVisible] = useState(options.initialFilesHomeVisible);
  const [projectContext, setProjectContext] = useState<FileExplorerRecord | null>(null);
  const projectContextIdRef = useRef("");
  const filesDirectoryRequestedRef = useRef(false);
  const loadRequestIdRef = useRef(0);
  const [preferredProjectContextId, setPreferredProjectContextId] = useState(() => readStorageItem(PROJECT_CONTEXT_STORAGE_KEY) ?? "");
  const [projectContextInitialized, setProjectContextInitialized] = useState(false);
  const [platformProjects, setPlatformProjects] = useState<PlatformProjectRecord[]>([]);
  const [platformProjectsLoaded, setPlatformProjectsLoaded] = useState(false);

  const userProjectContextOptions = useMemo(
    () => platformProjects.filter(isUserVisibleProjectRecord).map(projectRecordToFileRecord),
    [platformProjects]
  );
  const projectContextOptions = useMemo<FileExplorerRecord[]>(() => {
    return dedupeFileExplorerRecordsById([
      ...userProjectContextOptions,
      ...(projectContext ? [projectContext] : [])
    ]);
  }, [userProjectContextOptions, projectContext]);

  function canonicalProjectContext(nextProject: FileExplorerRecord | null): FileExplorerRecord | null {
    if (!nextProject) return null;
    const payloadProject = projectRecordFromFileRecord(nextProject);
    if (payloadProject) return projectRecordToFileRecord(payloadProject);
    return userProjectContextOptions.find((project) =>
      projectReferenceMatchesFileRecord(project, nextProject.id)
      || projectReferenceMatchesFileRecord(project, nextProject.name)
    ) ?? nextProject;
  }

  function handleProjectContextChange(nextProject: FileExplorerRecord | null) {
    const canonicalProject = canonicalProjectContext(nextProject);
    const nextProjectId = canonicalProject?.id ?? "";
    // Rename, visibility and CAD unit updates also publish the active project.
    // Only changing its identity starts a different runtime request scope.
    const projectChanged = projectContextIdRef.current !== nextProjectId;
    projectContextIdRef.current = nextProjectId;
    if (projectChanged) loadRequestIdRef.current += 1;
    if (projectChanged && options.isOntologyResourceSelectionActive()) {
      options.onOntologyResourceProjectChange();
    }
    setProjectContext(canonicalProject);
    setProjectContextInitialized(true);
    setPreferredProjectContextId(nextProjectId);
    writeStorageItem(PROJECT_CONTEXT_STORAGE_KEY, nextProjectId);
  }

  function handleFilesProjectContextChange(nextProject: FileExplorerRecord | null) {
    if (!nextProject) {
      filesDirectoryRequestedRef.current = true;
      setFilesHomeVisible(true);
      handleProjectContextChange(null);
      return;
    }
    filesDirectoryRequestedRef.current = false;
    setFilesHomeVisible(false);
    handleProjectContextChange(nextProject);
  }

  function openSqlStudioProjectFilesLink() {
    const projectId = SQL_STUDIO_PROJECT.projectId;
    setPreferredProjectContextId(projectId);
    writeStorageItem(PROJECT_CONTEXT_STORAGE_KEY, projectId);
    if (typeof window === "undefined") return;
    const target = `${window.location.origin}/foundry/?section=files`;
    const opened = window.open(target, "_blank");
    if (opened) {
      opened.opener = null;
      return;
    }
    window.location.assign(target);
  }

  function isCurrentProjectScope(projectId: string): boolean {
    return projectContextIdRef.current === projectId;
  }

  function isCurrentLoadRequest(requestId: number, projectId: string): boolean {
    return loadRequestIdRef.current === requestId && isCurrentProjectScope(projectId);
  }

  return {
    filesDirectoryRequestedRef,
    filesHomeVisible,
    handleFilesProjectContextChange,
    handleProjectContextChange,
    isCurrentLoadRequest,
    isCurrentProjectScope,
    loadRequestIdRef,
    openSqlStudioProjectFilesLink,
    platformProjectsLoaded,
    preferredProjectContextId,
    projectContext,
    projectContextIdRef,
    projectContextInitialized,
    projectContextOptions,
    setFilesHomeVisible,
    setPlatformProjects,
    setPlatformProjectsLoaded,
    userProjectContextOptions
  };
}
