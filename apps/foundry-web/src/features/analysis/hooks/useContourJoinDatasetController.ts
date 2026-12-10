import { useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import type { I18nApi } from "../../../i18n";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import { apiGet } from "../../../shared/api";
import { loadAnalysisProjectResources } from "../services/analysisService";
import type { ContourDatasetSource } from "../services/contourDatasetSource";
import type { ContourJoinMode } from "../ContourAnalysisCatalogModel";
export type { ContourJoinMode } from "../ContourAnalysisCatalogModel";

export type ContourJoinDatasetPickerItem = {
  id: string;
  name: string;
  path: string;
  icon: "folder-open" | "panel-table" | "cube" | "flows";
  kind: "folder" | "module" | "aipLogic" | "dataset" | "pipeline";
  isDataset?: boolean;
  source?: ContourDatasetSource;
  projectId?: string;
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

  const [joinSelectedSource, setJoinSelectedSource] = useState<ContourDatasetSource | null>(null);
  const [joinDatasetPickerItems, setPickerItems] = useState<ContourJoinDatasetPickerItem[]>([]);
  const [joinDatasetPickerFolderItems, setFolderItems] = useState<ContourJoinDatasetPickerItem[]>([]);
  const [folderProjectId, setFolderProjectId] = useState<string | null>(null);
  const filteredJoinDatasetPickerItems = useMemo(() => filterJoinItems(joinDatasetPickerItems,joinDatasetPickerSearch), [joinDatasetPickerItems,joinDatasetPickerSearch]);
  const filteredJoinDatasetPickerFolderItems = useMemo(() => filterJoinItems(joinDatasetPickerFolderItems,joinDatasetPickerSearch), [joinDatasetPickerFolderItems,joinDatasetPickerSearch]);

  useEffect(() => {
    if (!joinDatasetPickerOpen) return;
    const controller = new AbortController();
    setJoinDatasetPickerLoading(true); setPickerItems([]);
    void (async () => {
      const items: ContourJoinDatasetPickerItem[] = [];
      const seen = new Set<string>();
      let cursor: string | undefined;
      do {
        const page = await apiGet<{items:{projectId:string;name:string}[];nextCursor?:string}>(
          '/api/projects?limit=100' + (cursor ? '&cursor='+encodeURIComponent(cursor) : ''), {signal:controller.signal});
        items.push(...page.items.map(project => ({id:project.projectId,projectId:project.projectId,name:project.name,path:'/'+project.name,icon:'folder-open' as const,kind:'folder' as const})));
        cursor=page.nextCursor;
        if(cursor && seen.has(cursor)) throw new Error('Project pagination repeated a cursor');
        if(cursor) seen.add(cursor);
      } while(cursor);
      if(!controller.signal.aborted) setPickerItems(items);
    })().catch(() => {if(!controller.signal.aborted) onNotice(i18n.t('contourHome.datasetLoadFailed'));})
      .finally(() => {if(!controller.signal.aborted) setJoinDatasetPickerLoading(false);});
    return () => controller.abort();
  }, [joinDatasetPickerOpen,i18n,onNotice]);

  useEffect(() => {
    if(!joinDatasetPickerFolderOpen || !folderProjectId) return;
    const controller = new AbortController();
    setJoinDatasetPickerFolderLoading(true); setFolderItems([]);
    void loadAnalysisProjectResources(folderProjectId,{resourceTypes:['dataset','upload-files'],signal:controller.signal})
      .then(result => {if(!controller.signal.aborted) setFolderItems(result.items.filter(r=>r.status!=='archived').map(r=>({
        id:JSON.stringify([r.projectId,r.resourceId]),name:r.name,path:'/'+r.projectId+'/'+r.name,
        icon:'panel-table',kind:'dataset',isDataset:true,source:{projectId:r.projectId,resourceId:r.resourceId}
      })));})
      .catch(() => {if(!controller.signal.aborted) onNotice(i18n.t('contourHome.datasetLoadFailed'));})
      .finally(() => {if(!controller.signal.aborted) setJoinDatasetPickerFolderLoading(false);});
    return () => controller.abort();
  }, [folderProjectId,joinDatasetPickerFolderOpen,i18n,onNotice]);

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
    setJoinSelectedSource(null);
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
    setJoinSelectedSource(null);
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
    if (!itemId) {setJoinDatasetPickerFolderOpen(false);setJoinDatasetPickerSelection(null);return;}
    const target = joinDatasetPickerItems.find((item) => item.id === itemId);
    if (!target?.projectId) return;
    setFolderProjectId(target.projectId);
    setJoinDatasetPickerFolderOpen(true);
    setJoinDatasetPickerSelection(null);
  }

  function selectJoinDatasetFromPicker() {
    const sourceItems = joinDatasetPickerFolderOpen ? joinDatasetPickerFolderItems : joinDatasetPickerItems;
    const selectedItem = sourceItems.find((item) => item.id === joinDatasetPickerSelection);
    if (!selectedItem?.isDataset || !selectedItem.source) return;
    setJoinSelectedSource(selectedItem.source);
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
    openJoinDatasetPicker();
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
    joinSelectedSource,
    setJoinSelectedSource,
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
