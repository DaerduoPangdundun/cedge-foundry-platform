import { useEffect, useMemo, useRef, useState } from "react";
import type { I18nApi } from "../../../i18n";
import { apiGet, apiPost } from "../../../shared/api";
import type {
  FileExplorerRecord,
  PlatformProjectRecord,
  PlatformProjectResourceListResponse,
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse
} from "../../../shared/types";

type UseProjectFileReferencesOptions = {
  activeProject: FileExplorerRecord | null;
  existingReferences: readonly PlatformProjectResourceRecord[];
  i18n: I18nApi;
  onProjectResourceChanged: (resource: PlatformProjectResourceRecord) => void;
  onNoticeChange: (notice: string | null) => void;
  projects: readonly PlatformProjectRecord[];
};

export function useProjectFileReferences({
  activeProject,
  existingReferences,
  i18n,
  onProjectResourceChanged,
  onNoticeChange,
  projects
}: UseProjectFileReferencesOptions) {
  const [open, setOpen] = useState(false);
  const [sourceProjectId, setSourceProjectId] = useState("");
  const [query, setQuery] = useState("");
  const [resources, setResources] = useState<PlatformProjectResourceRecord[]>([]);
  const [selectedResourceId, setSelectedResourceId] = useState("");
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSequenceRef = useRef(0);

  const sourceProjects = useMemo(
    () => projects.filter((project) => (
      project.status !== "archived"
      && project.projectId !== activeProject?.id
    )),
    [activeProject?.id, projects]
  );
  const referencedTargetIds = useMemo(
    () => new Set(existingReferences.flatMap((reference) => (
      reference.reference?.kind === "file"
        ? [`${reference.reference.projectId}\u0000${reference.reference.resourceId}`]
        : []
    ))),
    [existingReferences]
  );
  const availableResources = resources.filter((resource) => (
    resource.kind !== "folder"
    && resource.placement !== "reference"
    && !referencedTargetIds.has(`${resource.projectId}\u0000${resource.resourceId}`)
  ));

  useEffect(() => {
    if (!open) return;
    if (sourceProjects.some((project) => project.projectId === sourceProjectId)) return;
    setSourceProjectId(sourceProjects[0]?.projectId ?? "");
  }, [open, sourceProjectId, sourceProjects]);

  useEffect(() => {
    if (!open || !sourceProjectId) {
      setResources([]);
      setSelectedResourceId("");
      return;
    }
    const sequence = ++requestSequenceRef.current;
    const timeout = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams({
        limit: "100",
        view: "directory",
        placement: "files"
      });
      if (query.trim()) params.set("query", query.trim());
      void apiGet<PlatformProjectResourceListResponse>(
        `/api/projects/${encodeURIComponent(sourceProjectId)}/resources?${params.toString()}`
      ).then((result) => {
        if (sequence !== requestSequenceRef.current) return;
        setResources(result.items);
        setSelectedResourceId("");
      }).catch((reason) => {
        if (sequence !== requestSequenceRef.current) return;
        setResources([]);
        setError(reason instanceof Error ? reason.message : i18n.t("files.references.loadFailed"));
      }).finally(() => {
        if (sequence === requestSequenceRef.current) setLoading(false);
      });
    }, query.trim() ? 250 : 0);
    return () => window.clearTimeout(timeout);
  }, [open, query, sourceProjectId]);

  function openDialog() {
    setOpen(true);
    setQuery("");
    setError(null);
    setSelectedResourceId("");
  }

  function closeDialog() {
    if (creating) return;
    requestSequenceRef.current += 1;
    setOpen(false);
    setResources([]);
    setSelectedResourceId("");
    setError(null);
  }

  async function createReference() {
    if (!activeProject || !sourceProjectId || !selectedResourceId || creating) return;
    const source = availableResources.find((resource) => resource.resourceId === selectedResourceId);
    if (!source) return;
    setCreating(true);
    setError(null);
    onNoticeChange(null);
    try {
      const result = await apiPost<PlatformProjectResourceResponse>(
        `/api/projects/${encodeURIComponent(activeProject.id)}/resources`,
        {
          name: source.name,
          placement: "reference",
          reference: {
            kind: "file",
            projectId: source.projectId,
            resourceId: source.resourceId
          }
        }
      );
      onProjectResourceChanged(result.resource);
      onNoticeChange(i18n.t("files.references.added", { name: result.resource.name }));
      setOpen(false);
      setResources([]);
      setSelectedResourceId("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : i18n.t("files.references.addFailed"));
    } finally {
      setCreating(false);
    }
  }

  return {
    availableResources,
    closeDialog,
    createReference,
    creating,
    error,
    loading,
    open,
    openDialog,
    query,
    selectedResourceId,
    setQuery,
    setSelectedResourceId,
    setSourceProjectId,
    sourceProjectId,
    sourceProjects
  };
}
