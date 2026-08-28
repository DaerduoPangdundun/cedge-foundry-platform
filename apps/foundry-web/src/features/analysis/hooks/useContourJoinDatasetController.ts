import { useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import type { I18nApi } from "../../../i18n";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import type { ContourJoinMode } from "../ContourAnalysisCatalogModel";
export type { ContourJoinMode } from "../ContourAnalysisCatalogModel";

export type ContourJoinDatasetPickerItem = {
  id: string;
  name: string;
  path: string;
  icon: "folder-open" | "panel-table" | "cube" | "flows";
  kind: "folder" | "module" | "aipLogic" | "dataset" | "pipeline";
  isDataset?: boolean;
};

export function useContourJoinDatasetController({
  currentDatasetName,
  datasetPath,
  i18n,
  joinBoardRef,
  onNotice,
  parentFolderName,
  projectName,
  resource
}: {
  currentDatasetName: string;
  datasetPath: string;
  i18n: I18nApi;
  joinBoardRef: RefObject<HTMLElement | null>;
  onNotice: (notice: string) => void;
  parentFolderName: string | null;
  projectName: string;
  resource: PlatformProjectResourceRecord;
}) {
  const [joinBoardOpen, setJoinBoardOpen] = useState(false);
  const [joinMode, setJoinMode] = useState<ContourJoinMode>("addColumns");
  const [joinModeMenuOpen, setJoinModeMenuOpen] = useState(false);
  const [joinDatasetMenuOpen, setJoinDatasetMenuOpen] = useState(false);
  const [joinSelectedDatasetName, setJoinSelectedDatasetName] = useState<string | null>(null);
  const [joinDatasetPickerOpen, setJoinDatasetPickerOpen] = useState(false);
  const [joinDatasetPickerLoading, setJoinDatasetPickerLoading] = useState(false);
  const [joinDatasetPickerSearch, setJoinDatasetPickerSearch] = useState("");
  const [joinDatasetPickerSelection, setJoinDatasetPickerSelection] = useState<string | null>(null);
  const [joinDatasetPickerFolderOpen, setJoinDatasetPickerFolderOpen] = useState(false);
  const [joinDatasetPickerFolderLoading, setJoinDatasetPickerFolderLoading] = useState(false);

  const joinDatasetPickerItems = useMemo<ContourJoinDatasetPickerItem[]>(() => {
    const basePath = `/Ontologize Public-33fd9b/${projectName}`;
    const folderName = parentFolderName ?? "Deep Dive: Data Analysis in Contour";
    const primaryDatasetPath = datasetPath || `${basePath}/${folderName}/${resource.name}`;
    return [
      {
        id: "current-folder",
        name: folderName,
        path: `${basePath}/${folderName}`,
        icon: "folder-open",
        kind: "folder"
      },
      {
        id: "current-project",
        name: projectName,
        path: basePath,
        icon: "folder-open",
        kind: "folder"
      },
      {
        id: "current-dataset",
        name: currentDatasetName,
        path: primaryDatasetPath,
        icon: "panel-table",
        kind: "dataset",
        isDataset: true
      },
      {
        id: "intro-to-foundry",
        name: "Intro to Foundry",
        path: "/Ontologize Public-33fd9b/PERSONAL PROJECT: Ben Thomas/Intro to Foundry",
        icon: "folder-open",
        kind: "folder"
      },
      {
        id: "aip",
        name: "AIP",
        path: "/Ontologize Public-33fd9b/PERSONAL PROJECT: Ben Thomas/Intro to Foundry/AIP",
        icon: "folder-open",
        kind: "folder"
      },
      {
        id: "logic",
        name: "logic",
        path: "/Ontologize Public-33fd9b/PERSONAL PROJECT: Josh Miller/Code Repo Training/logic",
        icon: "folder-open",
        kind: "folder"
      },
      {
        id: "research-paper-embeddings",
        name: "[Gena] Research Paper Embeddings object type backing datasource",
        path: "/Ontologize Public-33fd9b/[Gena] Learning Project/z-Archive/Archive/End to End RAG Workflow/[Gena] Research Paper Embeddings object type backing datasource",
        icon: "panel-table",
        kind: "dataset",
        isDataset: true
      }
    ];
  }, [currentDatasetName, datasetPath, parentFolderName, projectName, resource.name]);

  const filteredJoinDatasetPickerItems = useMemo(() => {
    return filterJoinItems(joinDatasetPickerItems, joinDatasetPickerSearch);
  }, [joinDatasetPickerItems, joinDatasetPickerSearch]);

  const joinDatasetPickerFolderItems = useMemo<ContourJoinDatasetPickerItem[]>(() => {
    const folderPath = joinDatasetPickerItems[0]?.path ?? datasetPath;
    return [
      {
        id: "equipment-dataset",
        name: "equipment",
        path: `${folderPath}/equipment`,
        icon: "panel-table",
        kind: "dataset",
        isDataset: true
      },
      {
        id: "parts-dataset",
        name: "parts",
        path: `${folderPath}/parts`,
        icon: "panel-table",
        kind: "dataset",
        isDataset: true
      }
    ];
  }, [datasetPath, joinDatasetPickerItems]);

  const filteredJoinDatasetPickerFolderItems = useMemo(() => {
    return filterJoinItems(joinDatasetPickerFolderItems, joinDatasetPickerSearch);
  }, [joinDatasetPickerFolderItems, joinDatasetPickerSearch]);

  useEffect(() => {
    if (!joinModeMenuOpen && !joinDatasetMenuOpen) return undefined;
    function handleDocumentMouseDown(event: MouseEvent) {
      if (!joinBoardRef.current?.contains(event.target as Node)) {
        setJoinModeMenuOpen(false);
        setJoinDatasetMenuOpen(false);
      }
    }
    function handleDocumentKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setJoinModeMenuOpen(false);
        setJoinDatasetMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleDocumentMouseDown);
    document.addEventListener("keydown", handleDocumentKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleDocumentMouseDown);
      document.removeEventListener("keydown", handleDocumentKeyDown);
    };
  }, [joinBoardRef, joinDatasetMenuOpen, joinModeMenuOpen]);

  useEffect(() => {
    if (!joinDatasetPickerOpen) return undefined;
    setJoinDatasetPickerLoading(true);
    setJoinDatasetPickerSelection(null);
    setJoinDatasetPickerFolderOpen(false);
    setJoinDatasetPickerFolderLoading(false);
    const timer = window.setTimeout(() => setJoinDatasetPickerLoading(false), 620);
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setJoinDatasetPickerOpen(false);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [joinDatasetPickerOpen]);

  useEffect(() => {
    if (!joinDatasetPickerFolderOpen) return undefined;
    setJoinDatasetPickerFolderLoading(true);
    const timer = window.setTimeout(() => setJoinDatasetPickerFolderLoading(false), 620);
    return () => window.clearTimeout(timer);
  }, [joinDatasetPickerFolderOpen]);

  useEffect(() => {
    if (!joinBoardOpen) return;
    window.setTimeout(() => {
      joinBoardRef.current?.scrollIntoView({ block: "center" });
    }, 50);
  }, [joinBoardOpen, joinBoardRef]);

  const resetJoinState = useCallback(() => {
    setJoinBoardOpen(false);
    setJoinMode("addColumns");
    setJoinModeMenuOpen(false);
    setJoinDatasetMenuOpen(false);
    setJoinSelectedDatasetName(null);
    setJoinDatasetPickerOpen(false);
    setJoinDatasetPickerLoading(false);
    setJoinDatasetPickerSearch("");
    setJoinDatasetPickerSelection(null);
    setJoinDatasetPickerFolderOpen(false);
    setJoinDatasetPickerFolderLoading(false);
  }, []);

  function closeJoinMenus() {
    setJoinModeMenuOpen(false);
    setJoinDatasetMenuOpen(false);
  }

  function openJoinBoard() {
    setJoinBoardOpen(true);
    setJoinMode("addColumns");
    setJoinModeMenuOpen(false);
    setJoinDatasetMenuOpen(false);
    setJoinSelectedDatasetName(null);
  }

  function openJoinDatasetPicker() {
    setJoinDatasetMenuOpen(false);
    setJoinModeMenuOpen(false);
    setJoinDatasetPickerSearch("");
    setJoinDatasetPickerSelection(null);
    setJoinDatasetPickerOpen(true);
  }

  function closeJoinDatasetPicker() {
    setJoinDatasetPickerOpen(false);
    setJoinDatasetPickerLoading(false);
    setJoinDatasetPickerFolderOpen(false);
    setJoinDatasetPickerFolderLoading(false);
  }

  function openJoinDatasetPickerFolder(itemId: string) {
    const target = joinDatasetPickerItems.find((item) => item.id === itemId);
    if (target?.isDataset) return;
    setJoinDatasetPickerFolderOpen(true);
    setJoinDatasetPickerSelection(null);
  }

  function selectJoinDatasetFromPicker() {
    const sourceItems = joinDatasetPickerFolderOpen ? joinDatasetPickerFolderItems : joinDatasetPickerItems;
    const selectedItem = sourceItems.find((item) => item.id === joinDatasetPickerSelection);
    if (!selectedItem?.isDataset) return;
    setJoinSelectedDatasetName(selectedItem.name);
    setJoinDatasetPickerOpen(false);
    setJoinDatasetPickerFolderOpen(false);
    setJoinDatasetPickerFolderLoading(false);
    onNotice(i18n.t("contourAnalysis.joinDatasetMenuSelected", { target: selectedItem.name }));
  }

  function closeJoinBoard() {
    setJoinBoardOpen(false);
    setJoinModeMenuOpen(false);
    setJoinDatasetMenuOpen(false);
    setJoinDatasetPickerOpen(false);
  }

  function selectJoinDatasetMenuItem(target: "datasets" | "paths" | "selectDataset", itemName?: string) {
    setJoinDatasetMenuOpen(false);
    if (target === "selectDataset") {
      openJoinDatasetPicker();
      return;
    }
    if (itemName) setJoinSelectedDatasetName(itemName);
    onNotice(i18n.t("contourAnalysis.joinDatasetMenuSelected", {
      target: itemName ?? (target === "datasets" ? currentDatasetName : "Path result")
    }));
  }

  function toggleJoinDatasetMenu() {
    setJoinModeMenuOpen(false);
    setJoinDatasetMenuOpen((open) => !open);
  }

  function toggleJoinModeMenu() {
    setJoinDatasetMenuOpen(false);
    setJoinModeMenuOpen((open) => !open);
  }

  function selectJoinMode(mode: ContourJoinMode) {
    setJoinMode(mode);
    setJoinModeMenuOpen(false);
  }

  return {
    closeJoinBoard,
    closeJoinDatasetPicker,
    closeJoinMenus,
    filteredJoinDatasetPickerFolderItems,
    filteredJoinDatasetPickerItems,
    joinBoardOpen,
    joinDatasetMenuOpen,
    joinDatasetPickerFolderItems,
    joinDatasetPickerFolderLoading,
    joinDatasetPickerFolderOpen,
    joinDatasetPickerItems,
    joinDatasetPickerLoading,
    joinDatasetPickerOpen,
    joinDatasetPickerSearch,
    joinDatasetPickerSelection,
    joinMode,
    joinModeMenuOpen,
    joinSelectedDatasetName,
    openJoinDatasetPicker,
    openJoinDatasetPickerFolder,
    openJoinBoard,
    resetJoinState,
    selectJoinDatasetFromPicker,
    selectJoinDatasetMenuItem,
    selectJoinMode,
    setJoinMode,
    setJoinBoardOpen,
    setJoinDatasetPickerSearch,
    setJoinDatasetPickerSelection,
    setJoinSelectedDatasetName,
    toggleJoinDatasetMenu,
    toggleJoinModeMenu
  };
}

function filterJoinItems(items: ContourJoinDatasetPickerItem[], query: string): ContourJoinDatasetPickerItem[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return items;
  return items.filter((item) =>
    item.name.toLowerCase().includes(normalizedQuery) ||
    item.path.toLowerCase().includes(normalizedQuery) ||
    item.kind.toLowerCase().includes(normalizedQuery)
  );
}
