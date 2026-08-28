import { useEffect, useMemo, useRef, useState } from "react";
import type { DataConnectionRegistryResponse, Selection } from "../../../../shared/types";
import type { useI18n } from "../../../../i18n/context";
import {
  combinedQuery,
  currentSelectionSnapshot,
  findBrowserItem,
  pushSelectionHistory,
  redoSelectionHistory,
  selectedBrowserItem,
  selectionForBrowserItem,
  selectionForSnapshot,
  sourceMapById,
  tabForKind,
  toBrowserItems,
  undoSelectionHistory,
  type ActiveSelection,
  type BrowserItem,
  type DetailTab,
  type SelectableKind,
  type SelectionSnapshot,
  type Source,
  type SourceDetailTab,
  type TabId
} from "../../domain/dataConnectionModel";
import { sourceDisplaySystem } from "../../source-creation/domain/sourceCreationModel";
import { dataConnectionSearchText, dataConnectionText } from "../../i18n/dataConnectionI18n";

export function sourceDetailTabFromRoute(value: string | null): SourceDetailTab {
  if (value === "overview" || value === "connectionSettings" || value === "editSyncs" || value === "virtualTables" || value === "logs") {
    return value;
  }
  return "exploreSource";
}

export function sourceSyncIdFromLocationHref(href: string): string | null {
  try {
    const syncId = new URL(href).searchParams.get("syncId")?.trim();
    return syncId || null;
  } catch {
    return null;
  }
}

export function sourceRouteFromLocationHref(href: string): { sourceId: string; sourceTab: SourceDetailTab; syncId: string | null } | null {
  try {
    const url = new URL(href);
    const sourceId = url.searchParams.get("sourceId")?.trim();
    if (!sourceId) return null;
    const syncId = url.searchParams.get("syncId")?.trim() || null;
    return { sourceId, sourceTab: sourceDetailTabFromRoute(url.searchParams.get("sourceTab")), syncId };
  } catch {
    return null;
  }
}

export function dataConnectionSourceHomeUrlFromHref(href: string): string | null {
  try {
    const url = new URL(href);
    url.searchParams.set("section", "dataConnection");
    url.searchParams.delete("sourceId");
    url.searchParams.delete("sourceTab");
    url.searchParams.delete("syncId");
    url.searchParams.delete("sourceCatalog");
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

export function dataConnectionSourceCatalogUrlFromHref(href: string): string | null {
  try {
    const url = new URL(href);
    url.searchParams.set("section", "dataConnection");
    url.searchParams.set("sourceCatalog", "true");
    url.searchParams.delete("sourceId");
    url.searchParams.delete("sourceTab");
    url.searchParams.delete("syncId");
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

export function sourceCatalogFromLocationHref(href: string): boolean {
  try {
    return new URL(href).searchParams.get("sourceCatalog") === "true";
  } catch {
    return false;
  }
}

export function dataConnectionSourceDetailUrlFromHref(
  href: string,
  sourceId: string,
  sourceTab: SourceDetailTab = "overview",
  syncId: string | null = null,
  projectId: string | null = null
): string | null {
  try {
    const url = new URL(href);
    url.searchParams.set("section", "dataConnection");
    if (projectId) url.searchParams.set("projectId", projectId);
    url.searchParams.set("sourceId", sourceId);
    url.searchParams.set("sourceTab", sourceTab);
    url.searchParams.delete("sourceCatalog");
    if (syncId) {
      url.searchParams.set("syncId", syncId);
    } else {
      url.searchParams.delete("syncId");
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

function dataConnectionRegistryPending(dataConnection: DataConnectionRegistryResponse | null): boolean {
  return !dataConnection || (dataConnection.version === "pending" && dataConnection.sources.length === 0 && dataConnection.syncs.length === 0);
}

function sourceRouteFromLocation(): { sourceId: string; sourceTab: SourceDetailTab; syncId: string | null } | null {
  return typeof window === "undefined" ? null : sourceRouteFromLocationHref(window.location.href);
}

function sourceCatalogFromLocation(): boolean {
  return typeof window !== "undefined" && sourceCatalogFromLocationHref(window.location.href);
}

function clearDataConnectionSourceRoute() {
  if (typeof window === "undefined") return;
  const url = dataConnectionSourceHomeUrlFromHref(window.location.href);
  if (url) window.history.replaceState(window.history.state, "", url);
}

function replaceDataConnectionSourceCatalogRoute() {
  if (typeof window === "undefined") return;
  const url = dataConnectionSourceCatalogUrlFromHref(window.location.href);
  if (url) window.history.replaceState(window.history.state, "", url);
}

function replaceDataConnectionSourceRoute(sourceId: string, sourceTab: SourceDetailTab, syncId: string | null, projectId: string | null) {
  if (typeof window === "undefined") return;
  const url = dataConnectionSourceDetailUrlFromHref(window.location.href, sourceId, sourceTab, syncId, projectId);
  if (url) window.history.replaceState(window.history.state, "", url);
}

export function useDataConnectionWorkbenchController({
  currentProjectId,
  dataConnection,
  i18n,
  onSourceOpened,
  onSelect,
  query
}: {
  currentProjectId: string | null;
  dataConnection: DataConnectionRegistryResponse | null;
  i18n: ReturnType<typeof useI18n>;
  onSourceOpened: (sourceId: string) => void;
  onSelect: (selection: Selection) => void;
  query: string;
}) {
  const [activeTab, setActiveTab] = useState<TabId>("sources");
  const initialSourceCatalogOpen = sourceCatalogFromLocation();
  const [sourceHomeOpen, setSourceHomeOpen] = useState(!initialSourceCatalogOpen);
  const [sourceCatalogOpen, setSourceCatalogOpen] = useState(initialSourceCatalogOpen);
  const [liveSourceId, setLiveSourceId] = useState<string | null>(null);
  const [draftLiveSource, setDraftLiveSource] = useState<Source | null>(null);
  const [sourceDetailTab, setSourceDetailTab] = useState<SourceDetailTab>("exploreSource");
  const [detailTab, setDetailTab] = useState<DetailTab>("columns");
  const [active, setActive] = useState<ActiveSelection | null>(null);
  const [localQuery, setLocalQuery] = useState("");
  const [undoStack, setUndoStack] = useState<SelectionSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<SelectionSnapshot[]>([]);
  const [routeSource, setRouteSource] = useState(() => sourceRouteFromLocation());
  const routeSourceHandledRef = useRef<string | null>(null);

  const effectiveQuery = combinedQuery(query, localQuery);
  const items = useMemo(() => dataConnection ? toBrowserItems(activeTab, dataConnection, effectiveQuery, (value) => dataConnectionSearchText(i18n, value)) : [], [activeTab, dataConnection, effectiveQuery, i18n]);
  const activeItem = useMemo(() => dataConnection ? selectedBrowserItem(dataConnection, active, activeTab, effectiveQuery, (value) => dataConnectionSearchText(i18n, value)) : null, [active, activeTab, dataConnection, effectiveQuery, i18n]);
  const sourceMap = useMemo(() => dataConnection ? sourceMapById(dataConnection.sources) : new Map<string, Source>(), [dataConnection]);
  const activeSource = activeItem ? sourceMap.get(activeItem.sourceId) ?? null : dataConnection?.sources[0] ?? null;
  const registryLiveSource = dataConnection?.sources.find((source) => source.id === liveSourceId) ?? null;
  const liveSource = registryLiveSource ?? (draftLiveSource?.id === liveSourceId ? draftLiveSource : null);
  const contextSourceName = dataConnectionText(i18n, sourceDisplaySystem(activeSource ?? dataConnection?.sources[0])) || i18n.t("dataConnection.title");
  const isRouteSourcePending = Boolean(
    routeSource
    && activeTab === "sources"
    && sourceHomeOpen
    && !sourceCatalogOpen
    && !liveSource
    && dataConnectionRegistryPending(dataConnection)
  );
  const isRouteSourceNotFound = Boolean(
    routeSource
    && activeTab === "sources"
    && sourceHomeOpen
    && !sourceCatalogOpen
    && !liveSource
    && !dataConnectionRegistryPending(dataConnection)
    && !sourceMap.has(routeSource.sourceId)
  );
  const isLiveSourceSurface = activeTab === "sources" && Boolean(liveSource) && !sourceCatalogOpen && !sourceHomeOpen;
  const isSourceCatalogSurface = activeTab === "sources" && sourceCatalogOpen;
  const isSourceHomeSurface = activeTab === "sources" && sourceHomeOpen && !sourceCatalogOpen && !isRouteSourcePending && !isRouteSourceNotFound;
  const isExternalSurface = activeTab === "external";

  function currentSnapshot(): SelectionSnapshot {
    return currentSelectionSnapshot({ active, activeTab, detailTab });
  }

  function rememberSelection() {
    const snapshot = currentSnapshot();
    setUndoStack((history) => pushSelectionHistory(history, snapshot));
    setRedoStack([]);
  }

  function emitSelection(snapshot: SelectionSnapshot) {
    if (!dataConnection) return;
    const selection = selectionForSnapshot(dataConnection, snapshot);
    if (selection) onSelect(selection);
  }

  function restoreSnapshot(snapshot: SelectionSnapshot) {
    setActive(snapshot.active);
    setActiveTab(snapshot.activeTab);
    setDetailTab(snapshot.detailTab);
    emitSelection(snapshot);
  }

  function undoSelection() {
    const restored = undoSelectionHistory({ undoStack, redoStack, current: currentSnapshot() });
    if (!restored) return;
    setUndoStack(restored.undoStack);
    setRedoStack(restored.redoStack);
    restoreSnapshot(restored.snapshot);
  }

  function redoSelection() {
    const restored = redoSelectionHistory({ undoStack, redoStack, current: currentSnapshot() });
    if (!restored) return;
    setUndoStack(restored.undoStack);
    setRedoStack(restored.redoStack);
    restoreSnapshot(restored.snapshot);
  }

  function clearSourceRoute() {
    clearDataConnectionSourceRoute();
    setRouteSource(null);
    routeSourceHandledRef.current = null;
  }

  function selectBrowserItem(item: BrowserItem, recordHistory = true) {
    if (recordHistory) rememberSelection();
    setSourceHomeOpen(false);
    setSourceCatalogOpen(false);
    setLiveSourceId(null);
    setDraftLiveSource(null);
    setActive({ kind: item.kind, id: item.id });
    if (item.kind !== "source") setDetailTab("details");
    onSelect(selectionForBrowserItem(item));
  }

  function selectRelated(kind: SelectableKind, id: string) {
    if (!dataConnection) return;
    const item = findBrowserItem(dataConnection, kind, id);
    if (!item) return;
    setSourceHomeOpen(false);
    setSourceCatalogOpen(false);
    setActiveTab(tabForKind(kind));
    selectBrowserItem(item);
  }

  function openSourceCatalog() {
    setRouteSource(null);
    routeSourceHandledRef.current = null;
    replaceDataConnectionSourceCatalogRoute();
    setActiveTab("sources");
    setSourceHomeOpen(false);
    setSourceCatalogOpen(true);
    setLiveSourceId(null);
    setDraftLiveSource(null);
    setActive(null);
    onSelect(null);
  }

  function openLiveSource(source: Source, tab: SourceDetailTab = "overview", syncId: string | null = null) {
    rememberSelection();
    onSourceOpened(source.id);
    setActiveTab("sources");
    setSourceHomeOpen(false);
    setSourceCatalogOpen(false);
    setDraftLiveSource(dataConnection?.sources.some((registrySource) => registrySource.id === source.id) ? null : source);
    setLiveSourceId(source.id);
    setSourceDetailTab(tab);
    setActive({ kind: "source", id: source.id });
    setDetailTab("columns");
    replaceDataConnectionSourceRoute(source.id, tab, syncId, currentProjectId);
    onSelect({ type: "dataConnectionSource", id: source.id, payload: source, displayId: dataConnectionText(i18n, source.name) });
  }

  useEffect(() => {
    if (!routeSource || !dataConnection) return;
    const source = sourceMap.get(routeSource.sourceId);
    if (!source) return;
    const routeKey = `${routeSource.sourceId}:${routeSource.sourceTab}:${routeSource.syncId ?? ""}`;
    if (routeSourceHandledRef.current === routeKey) return;
    routeSourceHandledRef.current = routeKey;
    openLiveSource(source, routeSource.sourceTab, routeSource.syncId);
    if (!routeSource.syncId) return;
    const sync = dataConnection.syncs.find((candidate) => candidate.id === routeSource.syncId && candidate.sourceId === source.id);
    if (!sync) return;
    setActive({ kind: "sync", id: sync.id });
    setDetailTab("details");
    onSelect({ type: "dataConnectionSync", id: sync.id, payload: sync, displayId: dataConnectionText(i18n, sync.name) });
  }, [dataConnection, i18n, onSelect, routeSource, sourceMap]);

  function activateTab(tab: TabId) {
    clearSourceRoute();
    setActiveTab(tab);
    setLiveSourceId(null);
    setDraftLiveSource(null);
    if (!dataConnection) return;
    rememberSelection();
    if (tab === "sources") {
      setSourceHomeOpen(true);
      setSourceCatalogOpen(false);
      setActive(null);
      onSelect(null);
      return;
    }
    setSourceHomeOpen(false);
    setSourceCatalogOpen(false);
    if (tab === "external") {
      setActive(null);
      onSelect(null);
      return;
    }
    const first = toBrowserItems(tab, dataConnection, effectiveQuery, (value) => dataConnectionSearchText(i18n, value))[0];
    if (first) selectBrowserItem(first, false);
    else setActive(null);
  }

  function changeSourceDetailTab(tab: SourceDetailTab) {
    setSourceDetailTab(tab);
    if (liveSourceId) replaceDataConnectionSourceRoute(liveSourceId, tab, null, currentProjectId);
  }

  function showWorkbench() {
    clearSourceRoute();
    setSourceHomeOpen(false);
    setSourceCatalogOpen(false);
    setLiveSourceId(null);
    setDraftLiveSource(null);
    if (!dataConnection) return;
    const first = toBrowserItems("sources", dataConnection, effectiveQuery, (value) => dataConnectionSearchText(i18n, value))[0];
    if (first) selectBrowserItem(first, false);
  }

  function closeCatalogToHome() {
    clearSourceRoute();
    setSourceCatalogOpen(false);
    setSourceHomeOpen(true);
  }

  function backToSourcesHome() {
    clearSourceRoute();
    setLiveSourceId(null);
    setDraftLiveSource(null);
    setSourceHomeOpen(true);
    setSourceCatalogOpen(false);
    setActive(null);
    onSelect(null);
  }

  return {
    active,
    activeItem,
    activeSource,
    activeTab,
    contextSourceName,
    detailTab,
    effectiveQuery,
    isExternalSurface,
    isLiveSourceSurface,
    isRouteSourceNotFound,
    isRouteSourcePending,
    isSourceCatalogSurface,
    isSourceHomeSurface,
    items,
    liveSource,
    localQuery,
    routeSource,
    redoDisabled: !redoStack.length,
    sourceDetailTab,
    sourceMap,
    undoDisabled: !undoStack.length,
    activateTab,
    backToSourcesHome,
    closeCatalogToHome,
    openLiveSource,
    openSourceCatalog,
    redoSelection,
    selectBrowserItem,
    selectRelated,
    setDetailTab,
    setLocalQuery,
    setSourceDetailTab: changeSourceDetailTab,
    showWorkbench,
    undoSelection
  };
}

export type DataConnectionWorkbenchController = ReturnType<typeof useDataConnectionWorkbenchController>;
