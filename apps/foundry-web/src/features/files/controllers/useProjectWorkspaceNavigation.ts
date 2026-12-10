import { useEffect, useRef } from "react";
import type { SectionId } from "../../../shared/types";
import { freeApplicationEditorPath } from "../../free-application/editor/freeApplicationStarter";
import { projectApplicationEntryPath } from "../model/projectApplicationEntryModel";
import {
  clearSqlStudioTableRouteTarget,
  setSqlStudioTableRouteTarget
} from "../../sql-studio/model/sqlStudioRoute";
import {
  pipelineBindingFromUnknown,
  pipelineUrlWithResourceBinding
} from "../../pipeline/workspace/pipelineResourceBinding";
import { dataConnectionSourceHrefFromPipelineUrl } from "../../pipeline/integrations/pipelineDataConnectionNavigation";
import {
  projectResourceDatasetPreviewRouteTarget,
  projectResourceFromWorkspaceFile,
  type ProjectWorkspaceFile
} from "../model/filesProjectModel";

type UseProjectWorkspaceNavigationOptions = {
  activeProjectId?: string | null;
  clearProjectFileSelection: () => void;
  currentFolderId: string | null;
  onNavigate: (section: SectionId) => void;
  onProjectReferenceOpen?: (sourceProjectId: string) => void;
  openProjectFolder: (file: ProjectWorkspaceFile) => void;
  projectFolderById: Map<string, ProjectWorkspaceFile>;
  selectProjectFile: (file: ProjectWorkspaceFile) => void;
  setCurrentFolderId: (folderId: string | null) => void;
  setProjectDetailsOpen: (open: boolean) => void;
};

export function useProjectWorkspaceNavigation({
  activeProjectId,
  clearProjectFileSelection,
  currentFolderId,
  onNavigate,
  onProjectReferenceOpen,
  openProjectFolder,
  projectFolderById,
  selectProjectFile,
  setCurrentFolderId,
  setProjectDetailsOpen
}: UseProjectWorkspaceNavigationOptions) {
  const retainedReferenceProjectIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (
      activeProjectId
      && retainedReferenceProjectIdRef.current === activeProjectId
    ) {
      retainedReferenceProjectIdRef.current = null;
      return;
    }
    clearProjectFileSelection();
  }, [activeProjectId]);

  useEffect(() => {
    if (!currentFolderId) return;
    if (projectFolderById.has(currentFolderId)) return;
    setCurrentFolderId(null);
  }, [currentFolderId, projectFolderById]);

  function openProjectFile(file: ProjectWorkspaceFile) {
    if (file.kind === "folder") {
      setCurrentFolderId(file.id);
      openProjectFolder(file);
      return;
    }
    const wrappedResource = projectResourceFromWorkspaceFile(file);
    let resource = wrappedResource;
    if (wrappedResource?.reference?.kind === "file") {
      const sourceReference = wrappedResource.reference;
      resource = {
        ...wrappedResource,
        projectId: sourceReference.projectId,
        resourceId: sourceReference.resourceId
      };
      retainedReferenceProjectIdRef.current = sourceReference.projectId;
      onProjectReferenceOpen?.(sourceReference.projectId);
    }
    selectProjectFile(resource && resource !== wrappedResource
      ? { ...file, id: resource.resourceId, payload: resource }
      : file);
    if (file.applicationEntry && typeof window !== "undefined") {
      clearSqlStudioTableRouteTarget();
      window.history.replaceState(window.history.state, "", projectApplicationEntryPath(file.applicationEntry));
      onNavigate(file.applicationEntry.slug === "cad-cost" ? "cad" : "workshop");
      return;
    }
    if (resource?.resourceType === "runtime-free-application" && typeof window !== "undefined") {
      window.location.assign(freeApplicationEditorPath(resource.projectId, resource.resourceId));
      return;
    }
    const pipelineBinding = pipelineBindingFromUnknown(resource);
    if (pipelineBinding && typeof window !== "undefined") {
      window.history.replaceState(
        window.history.state,
        "",
        pipelineUrlWithResourceBinding(window.location.href, pipelineBinding)
      );
      clearSqlStudioTableRouteTarget();
      onNavigate("pipeline");
      return;
    }
    if (resource?.resourceType === "data-connection-source" && typeof window !== "undefined") {
      window.history.replaceState(
        window.history.state,
        "",
        dataConnectionSourceHrefFromPipelineUrl(
          window.location.href,
          resource.resourceId,
          "overview",
          undefined,
          window.history.state
        )
      );
      onNavigate("dataConnection");
      return;
    }
    if (resource?.resourceType === "upload-files" || file.section === "datasetPreview") {
      const routeTarget = resource ? projectResourceDatasetPreviewRouteTarget(resource) : null;
      if (typeof window !== "undefined" && resource) {
        const url = new URL(window.location.href);
        for (const key of ["sqlTable", "resourceId", "resourceType", "resourceName", "datasetTab", "compare", "create", "freeApp"]) {
          url.searchParams.delete(key);
        }
        url.searchParams.set("section", "datasetPreview");
        url.searchParams.set("projectId", resource.projectId);
        if (routeTarget) {
          url.searchParams.set("sqlTable", routeTarget);
        } else {
          url.searchParams.set("resourceId", resource.resourceId);
          url.searchParams.set("resourceType", resource.resourceType);
        }
        window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      } else if (routeTarget) {
        setSqlStudioTableRouteTarget(routeTarget);
      } else {
        clearSqlStudioTableRouteTarget();
      }
      onNavigate("datasetPreview");
      return;
    }
    if (resource && file.section === "map" && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("section", "map");
      url.searchParams.set("projectId", resource.projectId);
      url.searchParams.set("resourceId", resource.resourceId);
      url.searchParams.set("resourceType", resource.resourceType);
      url.searchParams.set("resourceName", resource.name);
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}?${url.searchParams.toString()}${url.hash}`
      );
      onNavigate("map");
      return;
    }
    if (file.section) onNavigate(file.section);
  }

  function backToFolder(folderId: string | null) {
    setCurrentFolderId(folderId);
    clearProjectFileSelection();
    setProjectDetailsOpen(false);
  }

  return {
    backToFolder,
    openProjectFile
  };
}
