import { type FormEvent, useState } from "react";
import { apiPost } from "../../../shared/api";
import type { I18nApi } from "../../../i18n";
import type {
  FileExplorerRecord,
  FilesTab,
  FoundryCodeRepo,
  PlatformProjectRecord,
  PlatformProjectResponse,
  SectionId,
  Selection
} from "../../../shared/types";
import {
  projectRecordToFileRecord,
} from "../model/filesProjectModel";
import { type FilesCatalogMode, type FilesCatalogSort } from "../catalog/filesExplorerCatalog";

type UseFilesCatalogControllerOptions = {
  i18n: I18nApi;
  onNavigate: (section: SectionId) => void;
  onNoticeChange: (notice: string | null) => void;
  onProjectChanged: (project: PlatformProjectRecord) => void;
  onProjectContextChange: (project: FileExplorerRecord | null) => void;
  onProjectResourcesInitialized: (projectId: string) => void;
  onSelect: (selection: Selection) => void;
};

export function useFilesCatalogController({
  i18n,
  onNavigate,
  onNoticeChange,
  onProjectChanged,
  onProjectContextChange,
  onProjectResourcesInitialized,
  onSelect
}: UseFilesCatalogControllerOptions) {
  const [activeTab, setActiveTab] = useState<FilesTab>("projects");
  const [catalogMode, setCatalogMode] = useState<FilesCatalogMode>("explore");
  const [projectFilter, setProjectFilter] = useState<"recents" | "favorites">("recents");
  const [spaceFilter, setSpaceFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [sortMode, setSortMode] = useState<FilesCatalogSort>("updated-desc");
  const [localQuery, setLocalQuery] = useState("");
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => new Set());
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectDescription, setNewProjectDescription] = useState("");
  const [newProjectPortfolio, setNewProjectPortfolio] = useState("");
  const [creatingProject, setCreatingProject] = useState(false);

  function handleOpen(record: FileExplorerRecord) {
    if (record.kind === "portfolio") {
      onSelect({ type: "foundryFileportfolio", id: record.id, payload: record.payload ?? record });
      setCatalogMode("browse");
      setActiveTab("projects");
      setProjectFilter("recents");
      setSpaceFilter(record.portfolio?.trim() || record.name);
      setTagFilter("all");
      setSortMode("updated-desc");
      setLocalQuery("");
      return;
    }
    if (record.kind === "repository") {
      const repo = record.payload as FoundryCodeRepo | undefined;
      onSelect({ type: "foundryCodeRepository", id: repo?.repoId ?? record.id, payload: record.payload ?? record });
    } else {
      onSelect({ type: `foundryFile${record.kind}`, id: record.id, payload: record.payload ?? record });
    }
    if (record.kind === "project") {
      onProjectContextChange(record);
      return;
    }
    if (record.section) onNavigate(record.section);
  }

  function openExploreCatalog() {
    setCatalogMode("explore");
    setActiveTab("projects");
    setProjectFilter("recents");
    setSpaceFilter("all");
    setTagFilter("all");
    setSortMode("updated-desc");
    setLocalQuery("");
  }

  function openCatalogTab(tabId: FilesTab) {
    setCatalogMode("browse");
    setActiveTab(tabId);
    if (tabId === "projects") {
      setProjectFilter("recents");
      setSpaceFilter("all");
      setTagFilter("all");
      setSortMode("updated-desc");
      setLocalQuery("");
    }
  }

  function handleToggleFavorite(record: FileExplorerRecord) {
    setFavoriteIds((current) => {
      const next = new Set(current);
      if (next.has(record.id)) next.delete(record.id);
      else next.add(record.id);
      return next;
    });
  }

  function openNewProjectDialog() {
    setNewProjectName("");
    setNewProjectDescription("");
    setNewProjectPortfolio("");
    setNewProjectOpen(true);
  }

  function closeNewProjectDialog() {
    if (creatingProject) return;
    setNewProjectOpen(false);
  }

  async function handleNewProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = newProjectName.trim();
    if (!trimmedName) return;
    const description = newProjectDescription.trim();
    const portfolio = newProjectPortfolio.trim();
    setCreatingProject(true);
    onNoticeChange(null);
    try {
      const result = await apiPost<PlatformProjectResponse>("/api/projects", {
        name: trimmedName,
        description: description || undefined,
        portfolio: portfolio || undefined,
      });
      const createdProject = result.project;
      if (!createdProject) return;
      const project = projectRecordToFileRecord(createdProject);
      onProjectChanged(createdProject);
      onProjectResourcesInitialized(createdProject.projectId);
      setCatalogMode("browse");
      setActiveTab("projects");
      onProjectContextChange(project);
      setNewProjectOpen(false);
      onSelect({ type: "foundryFileproject", id: project.id, payload: project });
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.loadFailed"));
    } finally {
      setCreatingProject(false);
    }
  }

  return {
    activeTab,
    catalogMode,
    closeNewProjectDialog,
    creatingProject,
    favoriteIds,
    handleNewProject,
    handleOpen,
    handleToggleFavorite,
    localQuery,
    newProjectDescription,
    newProjectName,
    newProjectOpen,
    newProjectPortfolio,
    openCatalogTab,
    openExploreCatalog,
    openNewProjectDialog,
    projectFilter,
    setLocalQuery,
    setNewProjectDescription,
    setNewProjectName,
    setNewProjectPortfolio,
    setProjectFilter,
    setSortMode,
    setSpaceFilter,
    setTagFilter,
    sortMode,
    spaceFilter,
    tagFilter
  };
}
