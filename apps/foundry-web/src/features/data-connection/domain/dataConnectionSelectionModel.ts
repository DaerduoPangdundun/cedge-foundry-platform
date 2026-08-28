import type { DataConnectionRegistryResponse, DataConnectionStatus, Selection } from "../../../shared/types";
import {
  agentDisplayHost,
  agentDisplayName,
  agentDisplayRuntime,
  sourceDisplayRuntime,
  sourceDisplaySystem
} from "../source-creation/domain/sourceCreationModel";

export type Source = DataConnectionRegistryResponse["sources"][number];
export type SourceType = NonNullable<DataConnectionRegistryResponse["sourceTypes"]>[number];
export type Sync = DataConnectionRegistryResponse["syncs"][number];
export type Agent = DataConnectionRegistryResponse["agents"][number];
export type Webhook = DataConnectionRegistryResponse["webhooks"][number];
export type TabId = "sources" | "syncs" | "agents" | "webhooks" | "external";
export type BrowserView = "modules" | "workflows";
export type DetailTab = "columns" | "relations" | "details";
export type SelectableKind = "source" | "sync" | "agent" | "webhook";
export type ActiveSelection = { kind: SelectableKind | "config"; id: string };
export type SelectionSnapshot = { active: ActiveSelection | null; activeTab: TabId; detailTab: DetailTab };

export type BrowserItem =
  | { kind: "source"; id: string; label: string; subtitle: string; status: DataConnectionStatus; icon: string; sourceId: string; payload: Source; meta: string }
  | { kind: "sync"; id: string; label: string; subtitle: string; status: DataConnectionStatus; icon: string; sourceId: string; payload: Sync; meta: string }
  | { kind: "agent"; id: string; label: string; subtitle: string; status: DataConnectionStatus; icon: string; sourceId: string; payload: Agent; meta: string }
  | { kind: "webhook"; id: string; label: string; subtitle: string; status: DataConnectionStatus; icon: string; sourceId: string; payload: Webhook; meta: string };

export type SelectionHistoryState = {
  undoStack: SelectionSnapshot[];
  redoStack: SelectionSnapshot[];
  current: SelectionSnapshot;
};

export type SelectionHistoryRestore = {
  snapshot: SelectionSnapshot;
  undoStack: SelectionSnapshot[];
  redoStack: SelectionSnapshot[];
};

export type BrowserGroupLabels = {
  notAvailable: string;
  statusLabel: (status: DataConnectionStatus) => string;
};

export const dataConnectionSelectableTabs: Array<Exclude<TabId, "external">> = ["sources", "syncs", "agents", "webhooks"];
export const selectionHistoryLimit = 25;

export function sourceIcon(kind: string): string {
  if (kind.includes("wrs") || kind.includes("cloud")) return "cloud";
  if (kind.includes("export")) return "archive";
  if (kind.includes("public")) return "globe-network";
  if (kind.includes("derived")) return "git-merge";
  return "database";
}

export function matchesConnectionQuery(query: string, ...values: unknown[]): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const text = values
    .filter((value) => value !== undefined && value !== null)
    .map((value) => typeof value === "string" ? value : JSON.stringify(value))
    .join(" ")
    .toLowerCase();
  return terms.every((term) => text.includes(term));
}

export function combinedQuery(...queries: string[]): string {
  return queries.map((part) => part.trim()).filter(Boolean).join(" ");
}

export function sourceMapById(sources: Source[]): Map<string, Source> {
  return new Map(sources.map((source) => [source.id, source]));
}

export function toBrowserItems(
  tab: TabId,
  registry: DataConnectionRegistryResponse,
  query: string,
  localize: (value: unknown) => string = (value) => typeof value === "string" ? value : value === undefined || value === null ? "" : JSON.stringify(value) ?? String(value)
): BrowserItem[] {
  const sourceMap = sourceMapById(registry.sources);
  if (tab === "sources") {
    return registry.sources
      .filter((source) => matchesConnectionQuery(
        query,
        source.name,
        localize(source.name),
        sourceDisplaySystem(source),
        localize(sourceDisplaySystem(source)),
        source.description,
        localize(source.description),
        source.kind
      ))
      .map((source) => ({
        kind: "source" as const,
        id: source.id,
        label: source.name,
        subtitle: sourceDisplayRuntime(source),
        status: source.status,
        icon: sourceIcon(source.kind),
        sourceId: source.id,
        payload: source,
        meta: sourceDisplaySystem(source)
      }));
  }
  if (tab === "syncs") {
    return registry.syncs
      .filter((sync) => matchesConnectionQuery(query, sync.name, localize(sync.name), sync.target, localize(sync.target), sync.description, localize(sync.description), sync.mode, localize(sync.mode)))
      .map((sync) => ({
        kind: "sync" as const,
        id: sync.id,
        label: sync.name,
        subtitle: sourceMap.get(sync.sourceId)?.name ?? sync.target,
        status: sync.status,
        icon: "flow-linear",
        sourceId: sync.sourceId,
        payload: sync,
        meta: sync.mode
      }));
  }
  if (tab === "agents") {
    return registry.agents
      .filter((agent) => {
        const source = sourceMap.get(agent.sourceId);
        return matchesConnectionQuery(
          query,
          agentDisplayName(agent, source),
          localize(agentDisplayName(agent, source)),
          agentDisplayRuntime(agent),
          localize(agentDisplayRuntime(agent)),
          agentDisplayHost(agent),
          localize(agentDisplayHost(agent)),
          agent.capabilities,
          localize(agent.capabilities)
        );
      })
      .map((agent) => ({
        kind: "agent" as const,
        id: agent.id,
        label: agentDisplayName(agent, sourceMap.get(agent.sourceId)),
        subtitle: sourceMap.get(agent.sourceId)?.name ?? agentDisplayHost(agent),
        status: agent.status,
        icon: "console",
        sourceId: agent.sourceId,
        payload: agent,
        meta: agentDisplayRuntime(agent)
      }));
  }
  if (tab === "webhooks") {
    return registry.webhooks
      .filter((webhook) => matchesConnectionQuery(query, webhook.name, localize(webhook.name), webhook.endpointPolicy, localize(webhook.endpointPolicy), webhook.direction, localize(webhook.direction), webhook.description, localize(webhook.description)))
      .map((webhook) => ({
        kind: "webhook" as const,
        id: webhook.id,
        label: webhook.name,
        subtitle: sourceMap.get(webhook.sourceId)?.name ?? webhook.direction,
        status: webhook.status,
        icon: "exchange",
        sourceId: webhook.sourceId,
        payload: webhook,
        meta: webhook.direction
      }));
  }
  return [];
}

export function allBrowserItems(registry: DataConnectionRegistryResponse): BrowserItem[] {
  return dataConnectionSelectableTabs.flatMap((tab) => toBrowserItems(tab, registry, ""));
}

export function findBrowserItem(registry: DataConnectionRegistryResponse, kind: SelectableKind, id: string): BrowserItem | undefined {
  return allBrowserItems(registry).find((candidate) => candidate.kind === kind && candidate.id === id);
}

export function selectedBrowserItem(
  registry: DataConnectionRegistryResponse,
  active: ActiveSelection | null,
  activeTab: TabId,
  query: string,
  localize?: (value: unknown) => string
): BrowserItem | null {
  if (activeTab === "external") return null;
  const tabItems = toBrowserItems(activeTab, registry, query, localize);
  if (active?.kind && active.kind !== "config") {
    return findBrowserItem(registry, active.kind, active.id) ?? tabItems[0] ?? null;
  }
  return tabItems[0] ?? null;
}

export function selectionType(kind: SelectableKind): string {
  const byKind: Record<SelectableKind, string> = {
    source: "dataConnectionSource",
    sync: "dataConnectionSync",
    agent: "dataConnectionAgent",
    webhook: "dataConnectionWebhook"
  };
  return byKind[kind];
}

export function selectionForBrowserItem(item: BrowserItem): NonNullable<Selection> {
  return { type: selectionType(item.kind), id: item.id, payload: item.payload, displayId: item.label };
}

export function selectionForSnapshot(registry: DataConnectionRegistryResponse, snapshot: SelectionSnapshot): NonNullable<Selection> | undefined {
  if (snapshot.active?.kind === "config") {
    return { type: "dataConnectionConfig", id: "configuration", payload: registry.configuration };
  }
  if (!snapshot.active) return undefined;
  const item = findBrowserItem(registry, snapshot.active.kind, snapshot.active.id);
  return item ? selectionForBrowserItem(item) : undefined;
}

export function sameSnapshot(left: SelectionSnapshot, right: SelectionSnapshot): boolean {
  return left.activeTab === right.activeTab
    && left.detailTab === right.detailTab
    && left.active?.kind === right.active?.kind
    && left.active?.id === right.active?.id;
}

export function currentSelectionSnapshot(snapshot: SelectionSnapshot): SelectionSnapshot {
  return {
    active: snapshot.active,
    activeTab: snapshot.activeTab,
    detailTab: snapshot.detailTab
  };
}

export function pushSelectionHistory(history: SelectionSnapshot[], snapshot: SelectionSnapshot, limit = selectionHistoryLimit): SelectionSnapshot[] {
  const last = history[history.length - 1];
  if (last && sameSnapshot(last, snapshot)) return history;
  return [...history, snapshot].slice(-limit);
}

export function undoSelectionHistory(history: SelectionHistoryState, limit = selectionHistoryLimit): SelectionHistoryRestore | null {
  const previous = history.undoStack[history.undoStack.length - 1];
  if (!previous) return null;
  return {
    snapshot: previous,
    undoStack: history.undoStack.slice(0, -1),
    redoStack: [history.current, ...history.redoStack].slice(0, limit)
  };
}

export function redoSelectionHistory(history: SelectionHistoryState, limit = selectionHistoryLimit): SelectionHistoryRestore | null {
  const next = history.redoStack[0];
  if (!next) return null;
  return {
    snapshot: next,
    undoStack: [...history.undoStack, history.current].slice(-limit),
    redoStack: history.redoStack.slice(1)
  };
}

export function tabForKind(kind: SelectableKind): TabId {
  if (kind === "source") return "sources";
  if (kind === "sync") return "syncs";
  if (kind === "agent") return "agents";
  return "webhooks";
}

export function browserGroupKey(
  item: BrowserItem,
  sourceMap: Map<string, Source>,
  activeTab: TabId,
  browserView: BrowserView,
  labels: BrowserGroupLabels
): string {
  const source = sourceMap.get(item.sourceId);
  return browserView === "modules"
    ? activeTab === "sources" ? item.meta : source ? sourceDisplaySystem(source) : labels.notAvailable
    : item.kind === "source" ? labels.statusLabel(item.status) : item.meta;
}

export function groupBrowserItems(
  items: BrowserItem[],
  sourceMap: Map<string, Source>,
  activeTab: TabId,
  browserView: BrowserView,
  labels: BrowserGroupLabels
): Array<[string, BrowserItem[]]> {
  const map = new Map<string, BrowserItem[]>();
  for (const item of items) {
    const key = browserGroupKey(item, sourceMap, activeTab, browserView, labels);
    map.set(key, [...(map.get(key) ?? []), item]);
  }
  return Array.from(map.entries());
}
