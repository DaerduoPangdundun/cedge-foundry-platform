import { useEffect, useMemo, useState } from "react";
import { apiPatch } from "../../../shared/api";
import type {
  FileExplorerRecord,
  PlatformProjectRecord,
  PlatformProjectResponse
} from "../../../shared/types";
import { projectRecordToFileRecord } from "../model/filesProjectModel";

type UseProjectDiscoverabilityOptions = {
  project: PlatformProjectRecord;
  onProjectChanged: (project: PlatformProjectRecord) => void;
  onProjectContextChange: (project: FileExplorerRecord) => void;
};

function normalizedTags(tags: string[]): string[] {
  return Array.from(new Set(tags.map((tag) => tag.trim()).filter(Boolean)));
}

export function useProjectDiscoverability({
  project,
  onProjectChanged,
  onProjectContextChange
}: UseProjectDiscoverabilityOptions) {
  const [tags, setTags] = useState(project.tags);
  const [persistedTags, setPersistedTags] = useState(project.tags);
  const [tagDraft, setTagDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTags(project.tags);
    setPersistedTags(project.tags);
    setTagDraft("");
    setError(null);
  }, [project.projectId, project.tags]);

  const dirty = useMemo(
    () => JSON.stringify(normalizedTags(tags)) !== JSON.stringify(normalizedTags(persistedTags)),
    [persistedTags, tags]
  );

  function addDraftTags() {
    const additions = tagDraft.split(",").map((tag) => tag.trim()).filter(Boolean);
    if (!additions.length) return;
    setTags((current) => normalizedTags([...current, ...additions]));
    setTagDraft("");
  }

  function removeTag(tag: string) {
    setTags((current) => current.filter((candidate) => candidate !== tag));
  }

  function reset() {
    setTags(persistedTags);
    setTagDraft("");
    setError(null);
  }

  async function save() {
    if (!dirty || saving) return;
    setSaving(true);
    setError(null);
    try {
      const response = await apiPatch<PlatformProjectResponse>(
        `/api/projects/${encodeURIComponent(project.projectId)}`,
        { tags: normalizedTags(tags) }
      );
      if (!response.project) throw new Error("project not found");
      onProjectChanged(response.project);
      onProjectContextChange(projectRecordToFileRecord(response.project));
      setTags(response.project.tags);
      setPersistedTags(response.project.tags);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  }

  return {
    addDraftTags,
    dirty,
    error,
    removeTag,
    reset,
    save,
    saving,
    setTagDraft,
    tagDraft,
    tags
  };
}
