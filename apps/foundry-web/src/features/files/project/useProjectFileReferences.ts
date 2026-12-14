import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  const pendingCreate = useRef<symbol | null>(null);

  useLayoutEffect(() => {
    setOpen(false);
    setSourceProjectId("");
    setQuery("");
    setCreating(false);
    setError(null);
    return () => { pendingCreate.current = null; };
  }, [activeProject?.id]);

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
  const validSource = sourceProjects.some((project) => project.projectId === sourceProjectId);
  const availableResources = resources.filter((resource) => (
    validSource && resource.projectId === sourceProjectId
    && resource.kind !== "folder"
    && resource.placement !== "reference"
    && !referencedTargetIds.has(`${resource.projectId}\u0000${resource.resourceId}`)
  ));

  useEffect(() => {
    if (!open || validSource) return;
    setSourceProjectId(sourceProjects[0]?.projectId ?? "");
  }, [open, sourceProjects, validSource]);

  useLayoutEffect(() => {
    setResources([]);
    setSelectedResourceId("");
    setLoading(open && validSource);
    setError(null);
    if (!open || !validSource) return;
    let active = true;
    const timeout = window.setTimeout(() => {
      const params = new URLSearchParams({
        limit: "100",
        view: "directory",
        placement: "files"
      });
      if (query.trim()) params.set("query", query.trim());
      void apiGet<PlatformProjectResourceListResponse>(
        `/api/projects/${encodeURIComponent(sourceProjectId)}/resources?${params.toString()}`
      ).then((result) => {
        if (!active) return;
        setResources(result.items);
      }).catch((reason) => {
        if (!active) return;
        setError(reason instanceof Error ? reason.message : i18n.t("files.references.loadFailed"));
      }).finally(() => {
        if (active) setLoading(false);
      });
    }, query.trim() ? 250 : 0);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [open, query, sourceProjectId, validSource]);

  function openDialog() {
    setOpen(true);
    setQuery("");
    setError(null);
    setSelectedResourceId("");
  }

  function closeDialog() {
    if (pendingCreate.current) return;
    setOpen(false);
  }

  async function createReference() {
    if (!open || !activeProject || !sourceProjectId || !selectedResourceId || pendingCreate.current) return;
    const source = availableResources.find((resource) => resource.resourceId === selectedResourceId);
    if (!source) return;
    const request = Symbol();
    pendingCreate.current = request;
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
      if (pendingCreate.current !== request) return;
      if (result.resource.projectId !== activeProject.id) throw new Error(i18n.t("files.references.addFailed"));
      onProjectResourceChanged(result.resource);
      onNoticeChange(i18n.t("files.references.added", { name: result.resource.name }));
      setOpen(false);
    } catch (reason) {
      if (pendingCreate.current !== request) return;
      setError(reason instanceof Error ? reason.message : i18n.t("files.references.addFailed"));
    } finally {
      if (pendingCreate.current === request) {
        pendingCreate.current = null;
        setCreating(false);
      }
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
