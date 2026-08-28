import { useEffect, useState } from "react";
import type {
  FilesCatalogSort,
  ProjectWorkspaceViewMode
} from "../catalog/filesExplorerCatalog";

type UseProjectWorkspaceControllerOptions = {
  activeProjectId?: string | null;
  isSqlStudioProject: boolean;
};

export function useProjectWorkspaceController({
  activeProjectId,
  isSqlStudioProject
}: UseProjectWorkspaceControllerOptions) {
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [activeWorkspaceView, setActiveWorkspaceView] = useState<ProjectWorkspaceViewMode>("files");
  const [projectDetailsOpen, setProjectDetailsOpen] = useState(false);
  const [projectFileQuery, setProjectFileQuery] = useState("");
  const [projectFileSort, setProjectFileSort] = useState<FilesCatalogSort>("updated-desc");
  const [sqlStudioCopiedMetadataId, setSqlStudioCopiedMetadataId] = useState<string | null>(null);

  useEffect(() => {
    setActiveWorkspaceView("files");
    setCurrentFolderId(null);
    setProjectDetailsOpen(false);
    setProjectFileQuery("");
    setProjectFileSort("updated-desc");
  }, [activeProjectId]);

  useEffect(() => {
    if (!sqlStudioCopiedMetadataId) return;
    const timeout = window.setTimeout(() => setSqlStudioCopiedMetadataId(null), 1400);
    return () => window.clearTimeout(timeout);
  }, [sqlStudioCopiedMetadataId]);

  function copySqlStudioProjectValue(value: string, rowId: string) {
    setSqlStudioCopiedMetadataId(rowId);
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(value).catch(() => undefined);
  }

  return {
    activeWorkspaceView,
    copiedMetadataId: sqlStudioCopiedMetadataId,
    currentFolderId,
    projectFileQuery,
    projectFileSort,
    projectDetailsOpen,
    projectDetailsVisible: isSqlStudioProject || projectDetailsOpen,
    setActiveWorkspaceView,
    setCurrentFolderId,
    setProjectFileQuery,
    setProjectFileSort,
    setProjectDetailsOpen,
    copySqlStudioProjectValue
  };
}
