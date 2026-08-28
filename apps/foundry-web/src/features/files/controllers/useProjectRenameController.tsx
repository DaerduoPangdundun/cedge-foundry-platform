import { type FormEvent, useEffect, useRef, useState } from "react";
import { apiPatch } from "../../../shared/api";
import type { I18nApi } from "../../../i18n";
import type {
  FileExplorerRecord,
  FoundryCodeRepo,
  FoundryCodeRepositoryUpdateResult,
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse,
  PlatformProjectResponse
} from "../../../shared/types";
import {
  type InlineRenameSource,
  type InlineRenameTarget,
  type ProjectContextMenuState,
  type ProjectRenameTarget
} from "../catalog/filesExplorerCatalog";
import {
  projectRecordToFileRecord,
  projectResourceFromWorkspaceFile,
  repositoryFromProjectWorkspaceFile,
  type ProjectWorkspaceFile
} from "../model/filesProjectModel";

type UseProjectRenameControllerOptions = {
  canManageActiveProjectResources: boolean;
  i18n: I18nApi;
  onNoticeChange: (notice: string | null) => void;
  onProjectChanged: (project: PlatformProjectRecord) => void;
  onProjectContextChange: (project: FileExplorerRecord | null) => void;
  onProjectContextMenuChange: (menu: ProjectContextMenuState) => void;
  onProjectResourceChanged: (resource: PlatformProjectResourceRecord) => void;
  onRepositoryChanged: (repo: FoundryCodeRepo) => void;
  projectContext: FileExplorerRecord | null;
};

export function useProjectRenameController({
  canManageActiveProjectResources,
  i18n,
  onNoticeChange,
  onProjectChanged,
  onProjectContextChange,
  onProjectContextMenuChange,
  onProjectResourceChanged,
  onRepositoryChanged,
  projectContext
}: UseProjectRenameControllerOptions) {
  const [renameTarget, setRenameTarget] = useState<ProjectRenameTarget | null>(null);
  const [renameTargetName, setRenameTargetName] = useState("");
  const [renameTargetBusy, setRenameTargetBusy] = useState(false);
  const [inlineRenameTarget, setInlineRenameTarget] = useState<InlineRenameTarget | null>(null);
  const [inlineRenameName, setInlineRenameName] = useState("");
  const [inlineRenameBusy, setInlineRenameBusy] = useState(false);
  const inlineRenameInputRef = useRef<HTMLInputElement | null>(null);
  const [inlineProjectDescriptionTarget, setInlineProjectDescriptionTarget] = useState<FileExplorerRecord | null>(null);
  const [inlineProjectDescription, setInlineProjectDescription] = useState("");
  const [inlineProjectDescriptionBusy, setInlineProjectDescriptionBusy] = useState(false);
  const inlineProjectDescriptionInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!inlineRenameTarget) return;
    window.requestAnimationFrame(() => {
      inlineRenameInputRef.current?.focus();
      inlineRenameInputRef.current?.select();
    });
  }, [inlineRenameTarget]);

  useEffect(() => {
    if (!inlineProjectDescriptionTarget) return;
    window.requestAnimationFrame(() => {
      inlineProjectDescriptionInputRef.current?.focus();
      inlineProjectDescriptionInputRef.current?.select();
    });
  }, [inlineProjectDescriptionTarget]);

  function openRenameTarget(target: ProjectRenameTarget) {
    onProjectContextMenuChange(null);
    setRenameTarget(target);
    setRenameTargetName(target.kind === "project" ? target.name : target.file.name);
  }

  function closeRenameTarget() {
    if (renameTargetBusy) return;
    setRenameTarget(null);
    setRenameTargetName("");
  }

  function inlineRenameTargetNameFor(target: ProjectRenameTarget): string {
    return target.kind === "project" ? target.name : target.file.name;
  }

  function inlineRenameMatches(target: ProjectRenameTarget, source: InlineRenameSource): boolean {
    if (!inlineRenameTarget || inlineRenameTarget.source !== source) return false;
    if (inlineRenameTarget.kind !== target.kind) return false;
    if (inlineRenameTarget.kind === "project" && target.kind === "project") {
      return inlineRenameTarget.id === target.id;
    }
    if (inlineRenameTarget.kind === "file" && target.kind === "file") {
      return inlineRenameTarget.file.id === target.file.id;
    }
    return false;
  }

  function canRenameProjectFile(file: ProjectWorkspaceFile): boolean {
    if (projectResourceFromWorkspaceFile(file)) return canManageActiveProjectResources;
    return Boolean(repositoryFromProjectWorkspaceFile(file));
  }

  function openInlineRenameTarget(target: ProjectRenameTarget, source: InlineRenameSource) {
    if (target.kind === "file" && !canRenameProjectFile(target.file)) return;
    onProjectContextMenuChange(null);
    setRenameTarget(null);
    setInlineProjectDescriptionTarget(null);
    setInlineProjectDescription("");
    setInlineRenameTarget({ ...target, source });
    setInlineRenameName(inlineRenameTargetNameFor(target));
  }

  function closeInlineRenameTarget() {
    if (inlineRenameBusy) return;
    setInlineRenameTarget(null);
    setInlineRenameName("");
  }

  function openInlineProjectDescriptionTarget(project: FileExplorerRecord) {
    onProjectContextMenuChange(null);
    setRenameTarget(null);
    setInlineRenameTarget(null);
    setInlineRenameName("");
    setInlineProjectDescriptionTarget(project);
    setInlineProjectDescription(project.description ?? "");
  }

  function closeInlineProjectDescriptionTarget() {
    if (inlineProjectDescriptionBusy) return;
    setInlineProjectDescriptionTarget(null);
    setInlineProjectDescription("");
  }

  async function commitProjectRename(projectId: string, name: string) {
    const result = await apiPatch<PlatformProjectResponse>(
      `/api/projects/${encodeURIComponent(projectId)}`,
      { name }
    );
    const project = result.project;
    if (!project) throw new Error(i18n.t("files.projectResourceActionFailed"));
    const projectRecord = projectRecordToFileRecord(project);
    onProjectChanged(project);
    if (projectContext?.id === project.projectId) {
      onProjectContextChange(projectRecord);
    }
    onNoticeChange(i18n.t("files.projectRenamed", { name: project.name }));
  }

  async function commitProjectDescription(projectId: string, description: string) {
    const result = await apiPatch<PlatformProjectResponse>(
      `/api/projects/${encodeURIComponent(projectId)}`,
      { description: description || null }
    );
    const project = result.project;
    if (!project) throw new Error(i18n.t("files.projectResourceActionFailed"));
    const projectRecord = projectRecordToFileRecord(project);
    onProjectChanged(project);
    if (projectContext?.id === project.projectId) {
      onProjectContextChange(projectRecord);
    }
    onNoticeChange(i18n.t("files.projectDescriptionUpdated"));
  }

  async function commitFileRename(file: ProjectWorkspaceFile, name: string) {
    const resource = projectResourceFromWorkspaceFile(file);
    if (resource && canManageActiveProjectResources) {
      const result = await apiPatch<PlatformProjectResourceResponse>(
        `/api/projects/${encodeURIComponent(resource.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`,
        { name }
      );
      onProjectResourceChanged(result.resource);
      onNoticeChange(i18n.t("files.projectResourceRenamed", { name: result.resource.name }));
      return;
    }

    const repo = repositoryFromProjectWorkspaceFile(file);
    if (repo) {
      const result = await apiPatch<FoundryCodeRepositoryUpdateResult>(
        `/api/code/repos/${encodeURIComponent(repo.repoId)}`,
        {
          name,
          projectContext: repo.projectContext
        }
      );
      onRepositoryChanged(result.repo);
      onNoticeChange(i18n.t("files.repositoryRenamed", { name: result.repo.name }));
      return;
    }

    throw new Error(i18n.t("files.projectResourceActionFailed"));
  }

  async function handleRenameTargetSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renameTarget) return;
    const name = renameTargetName.trim();
    if (!name) return;
    setRenameTargetBusy(true);
    onNoticeChange(null);
    try {
      if (renameTarget.kind === "project") {
        await commitProjectRename(renameTarget.id, name);
      } else {
        await commitFileRename(renameTarget.file, name);
      }
      setRenameTarget(null);
      setRenameTargetName("");
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.projectResourceActionFailed"));
    } finally {
      setRenameTargetBusy(false);
    }
  }

  async function commitInlineRenameTarget() {
    if (!inlineRenameTarget || inlineRenameBusy) return;
    const name = inlineRenameName.trim();
    if (!name) {
      closeInlineRenameTarget();
      return;
    }
    if (name === inlineRenameTargetNameFor(inlineRenameTarget)) {
      closeInlineRenameTarget();
      return;
    }

    setInlineRenameBusy(true);
    onNoticeChange(null);
    try {
      if (inlineRenameTarget.kind === "project") {
        await commitProjectRename(inlineRenameTarget.id, name);
      } else {
        await commitFileRename(inlineRenameTarget.file, name);
      }
      setInlineRenameTarget(null);
      setInlineRenameName("");
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.projectResourceActionFailed"));
    } finally {
      setInlineRenameBusy(false);
    }
  }

  async function commitInlineProjectDescriptionTarget() {
    if (!inlineProjectDescriptionTarget || inlineProjectDescriptionBusy) return;
    const description = inlineProjectDescription.trim();
    const originalDescription = inlineProjectDescriptionTarget.description?.trim() ?? "";
    if (description === originalDescription) {
      closeInlineProjectDescriptionTarget();
      return;
    }

    setInlineProjectDescriptionBusy(true);
    onNoticeChange(null);
    try {
      await commitProjectDescription(inlineProjectDescriptionTarget.id, description);
      setInlineProjectDescriptionTarget(null);
      setInlineProjectDescription("");
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.projectResourceActionFailed"));
    } finally {
      setInlineProjectDescriptionBusy(false);
    }
  }

  function renderInlineRenameControl(
    target: ProjectRenameTarget,
    source: InlineRenameSource,
    label: string,
    className: string
  ) {
    if (target.kind === "file" && !canRenameProjectFile(target.file)) {
      return <span className={className}>{label}</span>;
    }

    if (inlineRenameMatches(target, source)) {
      return (
        <input
          aria-label={i18n.t("files.renameItem")}
          className={`${className} ${className}--input`}
          disabled={inlineRenameBusy}
          ref={inlineRenameInputRef}
          size={inlineInputSize(inlineRenameName)}
          value={inlineRenameName}
          onBlur={() => void commitInlineRenameTarget()}
          onChange={(event) => setInlineRenameName(event.currentTarget.value)}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
            if (event.key === "Escape") {
              event.preventDefault();
              closeInlineRenameTarget();
            }
          }}
        />
      );
    }

    return (
      <button
        aria-label={i18n.t("files.renameItem")}
        className={className}
        onClick={(event) => {
          event.stopPropagation();
          openInlineRenameTarget(target, source);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        title={i18n.t("files.renameItem")}
        type="button"
      >
        <span>{label}</span>
      </button>
    );
  }

  function renderInlineProjectDescriptionControl(
    project: FileExplorerRecord,
    label: string,
    className: string
  ) {
    if (inlineProjectDescriptionTarget?.id === project.id) {
      return (
        <input
          aria-label={i18n.t("files.description")}
          className={`${className} ${className}--input`}
          disabled={inlineProjectDescriptionBusy}
          ref={inlineProjectDescriptionInputRef}
          size={inlineInputSize(inlineProjectDescription)}
          value={inlineProjectDescription}
          onBlur={() => void commitInlineProjectDescriptionTarget()}
          onChange={(event) => setInlineProjectDescription(event.currentTarget.value)}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
            if (event.key === "Escape") {
              event.preventDefault();
              closeInlineProjectDescriptionTarget();
            }
          }}
        />
      );
    }

    return (
      <button
        aria-label={i18n.t("files.description")}
        className={className}
        onClick={(event) => {
          event.stopPropagation();
          openInlineProjectDescriptionTarget(project);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        title={i18n.t("files.description")}
        type="button"
      >
        <span>{label}</span>
      </button>
    );
  }

  const inlineRenameRevision = inlineRenameTarget
    ? [
      inlineRenameTarget.kind,
      inlineRenameTarget.kind === "project" ? inlineRenameTarget.id : inlineRenameTarget.file.id,
      inlineRenameTarget.source,
      inlineRenameName,
      inlineRenameBusy ? "busy" : "idle"
    ].join("\u001f")
    : "none";

  return {
    canRenameProjectFile,
    closeRenameTarget,
    handleRenameTargetSubmit,
    openRenameTarget,
    renameTarget,
    renameTargetBusy,
    renameTargetName,
    inlineRenameRevision,
    renderInlineProjectDescriptionControl,
    renderInlineRenameControl,
    setRenameTargetName
  };
}

function inlineInputSize(value: string) {
  return Math.max(Array.from(value).length, 1);
}
