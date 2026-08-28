import { Button, Icon, Tag } from "@blueprintjs/core";
import type {
  DataConnectionConnectorObjectRef,
  DataConnectionOperationStatus,
  DataConnectionSchemaField,
  DataConnectionSourcePreviewResponse
} from "#shared/data-connection";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import type { DataConnectionStatus } from "../../../shared/types";
import { statusIntent } from "../../../shared/utils";
import { dataConnectionText, dataConnectionTexts } from "../i18n/dataConnectionI18n";
import type { DetailTab, Source, SourceType, Sync, TabId } from "./dataConnectionSelectionModel";
export {
  allBrowserItems,
  browserGroupKey,
  combinedQuery,
  currentSelectionSnapshot,
  dataConnectionSelectableTabs,
  findBrowserItem,
  groupBrowserItems,
  matchesConnectionQuery,
  pushSelectionHistory,
  redoSelectionHistory,
  sameSnapshot,
  selectedBrowserItem,
  selectionForBrowserItem,
  selectionForSnapshot,
  selectionHistoryLimit,
  selectionType,
  sourceIcon,
  sourceMapById,
  tabForKind,
  toBrowserItems,
  undoSelectionHistory
} from "./dataConnectionSelectionModel";
export type {
  ActiveSelection,
  Agent,
  BrowserGroupLabels,
  BrowserItem,
  BrowserView,
  DetailTab,
  SelectableKind,
  SelectionHistoryRestore,
  SelectionHistoryState,
  SelectionSnapshot,
  Source,
  SourceType,
  Sync,
  TabId,
  Webhook
} from "./dataConnectionSelectionModel";

export type SourceDetailTab = "overview" | "connectionSettings" | "editSyncs" | "virtualTables" | "exploreSource" | "logs";
export type OperationStatus = DataConnectionOperationStatus;
export type SourceField = DataConnectionSchemaField;
export type OperationRecord = {
  id: string;
  title: string;
  target: string;
  status: OperationStatus;
  detail: string;
  diagnostics?: string[];
  createdAt: string;
  icon: string;
  badge?: string;
  scope?:
    | { kind: "source"; sourceId: string }
    | { kind: "sync"; syncId: string; sourceId?: string };
};
export type SourceExploreResource = {
  id: string;
  name: string;
  path: string;
  size: string;
  lastUpdated: string;
  kind: "file" | "table" | "key" | "resource";
  objectRef?: string;
  syncId?: string;
};
export type SourceExploreSyncContract = {
  id: string;
  name: string;
  target: string;
};
export type SourceExploreSyncPlanStep = {
  id: "scope" | "contract" | "asset";
  icon: string;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
};

export const tabIds: TabId[] = ["sources", "syncs", "agents", "webhooks", "external"];
export const detailTabs: DetailTab[] = ["columns", "relations", "details"];
export const sourceExploreSyncPlanSteps: SourceExploreSyncPlanStep[] = [
  {
    id: "scope",
    icon: "selection",
    titleKey: "dataConnection.syncPlanScopeTitle",
    descriptionKey: "dataConnection.syncPlanScopeDescription"
  },
  {
    id: "contract",
    icon: "flow-linear",
    titleKey: "dataConnection.syncPlanContractTitle",
    descriptionKey: "dataConnection.syncPlanContractDescription"
  },
  {
    id: "asset",
    icon: "database",
    titleKey: "dataConnection.syncPlanAssetTitle",
    descriptionKey: "dataConnection.syncPlanAssetDescription"
  }
];
export const sourceDetailTabs: Array<{ id: SourceDetailTab; labelKey: MessageKey }> = [
  { id: "overview", labelKey: "dataConnection.sourceTab.overview" },
  { id: "connectionSettings", labelKey: "dataConnection.settings" },
  { id: "editSyncs", labelKey: "dataConnection.sourceTab.editSyncs" },
  { id: "virtualTables", labelKey: "dataConnection.sourceTab.mirroredData" },
  { id: "exploreSource", labelKey: "dataConnection.sourceTab.exploreSource" },
  { id: "logs", labelKey: "dataConnection.sourceTab.logs" }
];

export function statusTag(status: DataConnectionStatus, label: string) {
  return (
    <Tag className="dc-status-tag" minimal intent={statusIntent(status)}>
      {label}
    </Tag>
  );
}

export function operationStatusIntent(status: OperationStatus): "success" | "warning" | "danger" {
  if (status === "completed") return "success";
  if (status === "blocked") return "danger";
  return "warning";
}

export function operationStatusLabel(status: OperationStatus, i18n: ReturnType<typeof useI18n>): string {
  if (status === "completed") return i18n.t("dataConnection.operationCompleted");
  if (status === "blocked") return i18n.t("dataConnection.operationBlocked");
  return i18n.t("dataConnection.operationQueued");
}

export function tabLabel(tab: TabId, i18n: ReturnType<typeof useI18n>): string {
  const labels: Record<TabId, string> = {
    syncs: i18n.t("dataConnection.tabs.syncs"),
    sources: i18n.t("dataConnection.tabs.sources"),
    agents: i18n.t("dataConnection.tabs.agents"),
    webhooks: i18n.t("dataConnection.tabs.webhooks"),
    external: i18n.t("dataConnection.tabs.externalStacks")
  };
  return labels[tab];
}

export function FactList({ rows }: { rows: Array<[string, string | number | undefined]> }) {
  const i18n = useI18n();
  return (
    <dl className="dc-facts">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{dataConnectionText(i18n, label)}</dt>
          <dd>{dataConnectionText(i18n, value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function TagList({ emptyLabel, items, intent }: { emptyLabel: string; items: string[]; intent?: "primary" | "success" | "warning" | "danger" }) {
  const i18n = useI18n();
  if (!items.length) return <span className="dc-muted">{emptyLabel}</span>;
  return (
    <div className="dc-tag-list">
      {items.map((item) => (
        <Tag intent={intent} key={item} minimal>
          {dataConnectionText(i18n, item)}
        </Tag>
      ))}
    </div>
  );
}

export function OperationFeed({ operations, onClear }: { operations: OperationRecord[]; onClear: () => void }) {
  const i18n = useI18n();
  return (
    <aside className="dc-operation-feed">
      <div className="dc-operation-feed-heading">
        <Icon icon="history" />
        <strong>{i18n.t("dataConnection.operationLog")}</strong>
        <Button disabled={!operations.length} icon="trash" minimal onClick={onClear} small title={i18n.t("dataConnection.clearOperations")} />
      </div>
      <div className="dc-operation-list">
        {operations.map((operation) => (
          <div className="dc-operation-row" key={operation.id}>
            <Icon icon={operation.icon as never} />
            <span>
              <strong>{dataConnectionText(i18n, operation.title)}</strong>
              <small>{dataConnectionText(i18n, operation.target)} - {dataConnectionText(i18n, operation.detail)}</small>
              {operation.diagnostics?.length ? (
                <ul className="dc-operation-diagnostics">
                  {operation.diagnostics.map((diagnostic) => (
                    <li key={diagnostic}>{dataConnectionText(i18n, diagnostic)}</li>
                  ))}
                </ul>
              ) : null}
            </span>
            <div className="dc-operation-row-tags">
              {operation.badge ? <Tag minimal>{dataConnectionText(i18n, operation.badge)}</Tag> : null}
              <Tag minimal intent={operationStatusIntent(operation.status)}>{operationStatusLabel(operation.status, i18n)}</Tag>
            </div>
            <time>{operation.createdAt}</time>
          </div>
        ))}
        {!operations.length ? <div className="dc-browser-empty">{i18n.t("dataConnection.noOperations")}</div> : null}
      </div>
    </aside>
  );
}

export function formatConnectionDate(value: string | undefined, locale: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(locale, { month: "short", day: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export function formatExploreSize(value: string | number | undefined): string {
  if (value === undefined || value === "") return "";
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return String(value);
  if (numeric < 1024) return `${numeric}B`;
  if (numeric < 1024 * 1024) return `${Number((numeric / 1024).toFixed(2))}kB`;
  return `${Number((numeric / (1024 * 1024)).toFixed(2))}MB`;
}

export function sourcePreviewFieldIndex(fields: DataConnectionSchemaField[] | undefined, ...names: string[]): number {
  const normalized = names.map((name) => name.toLowerCase());
  return fields?.findIndex((field) => normalized.includes(field.name.toLowerCase()) || (field.sourceField ? normalized.includes(field.sourceField.toLowerCase()) : false)) ?? -1;
}

export function sourceExploreRootLabel(source: Source): string {
  if (source.runtime === "s3_client") return "/";
  if (source.runtime === "postgres_client") return "public";
  if (source.runtime === "redis_client") return "db0";
  return "root";
}

export function sourceExplorePathLabel(source: Source, path: string): string {
  if (source.runtime === "s3_client") return path.replace(/^foundry\/source\//, "") || path;
  return path;
}

export function sourceExploreDirectoryLabel(source: Source, path: string): string {
  const displayPath = sourceExplorePathLabel(source, path);
  if (source.runtime !== "s3_client") return displayPath;
  const parts = displayPath.split("/").filter(Boolean);
  if (parts.length <= 1) return displayPath;
  return parts.slice(0, -1).join("/");
}

function postgresExploreOrigin(
  source: Source,
  activeSyncs: Sync[],
  preview: DataConnectionSourcePreviewResponse | null
): string | null {
  const previewOrigin = preview?.fields.find((field) => field.origin && field.origin !== source.system)?.origin?.trim();
  if (previewOrigin) return previewOrigin;
  const syncTarget = activeSyncs.find((sync) => sync.sourceId === source.id)?.target.trim() ?? activeSyncs[0]?.target.trim();
  return syncTarget || null;
}

export function sourceExploreResources(
  source: Source,
  activeSyncs: Sync[],
  preview: DataConnectionSourcePreviewResponse | null,
  discoveredSources: DataConnectionConnectorObjectRef[],
  locale: string,
  formatRows: (count: number) => string
): SourceExploreResource[] {
  if (discoveredSources.length) {
    return discoveredSources.map((discovered) => ({
      id: discovered.objectRef,
      name: discovered.name,
      path: discovered.path || discovered.type,
      size: discovered.childCount !== undefined ? formatRows(discovered.childCount) : "",
      lastUpdated: formatConnectionDate(source.health.lastCheckedAt, locale),
      kind: connectorObjectRefExploreKind(discovered.type),
      objectRef: discovered.objectRef,
      syncId: discovered.syncId
    }));
  }

  if (source.runtime === "external_http" && source.objectRefs?.length) {
    return source.objectRefs.map((objectRef) => {
      const sync = activeSyncs.find((candidate) => candidate.objectRefs?.includes(objectRef));
      return {
        id: objectRef,
        name: sync?.name ?? objectRef,
        path: sync?.target ?? sourceExploreRootLabel(source),
        size: sync?.rows !== undefined ? formatRows(sync.rows) : "",
        lastUpdated: formatConnectionDate(sync?.lastRunAt ?? source.health.lastCheckedAt, locale),
        kind: connectorObjectRefExploreKind(objectRef.split(":")[0] ?? objectRef),
        objectRef
      };
    });
  }

  if (source.runtime === "s3_client" && preview?.rows.length) {
    const keyIndex = sourcePreviewFieldIndex(preview.fields, "Object Key", "key");
    const sizeIndex = sourcePreviewFieldIndex(preview.fields, "Size Bytes", "size");
    const lastModifiedIndex = sourcePreviewFieldIndex(preview.fields, "Last Modified", "lastModified");
    return preview.rows.flatMap((row) => {
      const key = row[keyIndex]?.trim();
      if (!key) return [];
      const name = key.split("/").filter(Boolean).pop() ?? key;
      return [{
        id: key,
        name,
        path: sourceExploreDirectoryLabel(source, key),
        size: formatExploreSize(row[sizeIndex]),
        lastUpdated: formatConnectionDate(row[lastModifiedIndex], locale),
        kind: "file"
      }];
    });
  }

  if (source.runtime === "postgres_client") {
    const origin = postgresExploreOrigin(source, activeSyncs, preview);
    if (!origin) return [];
    const tableName = origin.split(".").filter(Boolean).pop() ?? origin;
    return [{
      id: `${source.id}:${origin}`,
      name: tableName,
      path: origin,
      size: preview?.rowCount !== undefined ? formatRows(preview.rowCount) : activeSyncs[0]?.rows !== undefined ? formatRows(activeSyncs[0].rows) : "",
      lastUpdated: formatConnectionDate(source.health.lastCheckedAt, locale),
      kind: "table"
    }];
  }

  if (source.runtime === "redis_client" && preview?.rows.length) {
    const keyIndex = sourcePreviewFieldIndex(preview.fields, "Key");
    const typeIndex = sourcePreviewFieldIndex(preview.fields, "Type");
    const sizeIndex = sourcePreviewFieldIndex(preview.fields, "Size");
    return preview.rows.flatMap((row) => {
      const key = row[keyIndex]?.trim();
      if (!key) return [];
      return [{
        id: key,
        name: key,
        path: row[typeIndex] ? `${sourceExploreRootLabel(source)}/${row[typeIndex]}` : sourceExploreRootLabel(source),
        size: formatExploreSize(row[sizeIndex]),
        lastUpdated: formatConnectionDate(source.health.lastCheckedAt, locale),
        kind: "key"
      }];
    });
  }

  return activeSyncs.map((sync) => ({
    id: sync.id,
    name: sync.name,
    path: sync.target,
    size: sync.rows !== undefined ? formatRows(sync.rows) : "",
    lastUpdated: formatConnectionDate(sync.lastRunAt ?? source.health.lastCheckedAt, locale),
    kind: "resource"
  }));
}

function connectorObjectRefExploreKind(type: string): SourceExploreResource["kind"] {
  const normalized = type.toLowerCase();
  if (normalized === "tracker" || normalized.includes("table") || normalized.includes("entity_set")) return "table";
  if (normalized.includes("key")) return "key";
  return "resource";
}

export function sourceTypeStatusIntent(status: SourceType["status"]): "success" | "primary" | "warning" | "none" {
  if (status === "generally_available") return "success";
  if (status === "beta") return "primary";
  if (status === "experimental") return "warning";
  return "none";
}

export function sourceTypeStatusLabel(status: SourceType["status"], i18n: ReturnType<typeof useI18n>): string {
  if (status === "generally_available") return i18n.t("dataConnection.sourceTypeGa");
  if (status === "beta") return i18n.t("dataConnection.sourceTypeBeta");
  if (status === "experimental") return i18n.t("dataConnection.sourceTypeExperimental");
  return i18n.t("dataConnection.sourceTypePlanned");
}

export function localizedDataConnectionTags(i18n: ReturnType<typeof useI18n>, values: string[]): string[] {
  return dataConnectionTexts(i18n, values);
}
