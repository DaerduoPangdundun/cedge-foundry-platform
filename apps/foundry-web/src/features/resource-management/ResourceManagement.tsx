import { Button, Icon, Tag } from "@blueprintjs/core";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../components/layout/ProductContextActions";
import { useI18n } from "../../i18n/context";
import { apiGet, apiPatch } from "../../shared/api";
import { isSectionId } from "../../shared/section-registry";
import type {
  FoundryData,
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse,
  ResourceManagementSummaryResponse,
  SectionId,
  Selection
} from "../../shared/types";
import {
  buildResourceInventoryCsv,
  buildResourceInventoryRows,
  filterResourceInventoryRows,
  listResourceTypes,
  type ResourceInventoryRow,
  type ResourceStatusFilter
} from "./model/ResourceManagementModel";
import {
  resourceManagementNavigationItem,
  resourceManagementViewFromSearch,
  searchForResourceManagementView,
  type ResourceManagementViewId
} from "./model/ResourceManagementNavigation";
import { ResourceManagementSidebar } from "./shell/ResourceManagementShell";
import type { ResourceActionState } from "./model/ResourceManagementTypes";
import { ResourceManagementAipUsage } from "./views/ResourceManagementAipUsage";
import { ResourceManagementAnalysis } from "./views/ResourceManagementAnalysis";
import { ResourceManagementAnomalies } from "./views/ResourceManagementAnomalies";
import { ResourceManagementBudgets } from "./views/ResourceManagementBudgets";
import { ResourceManagementInventory } from "./views/ResourceManagementInventory";
import { ResourceManagementOverview } from "./views/ResourceManagementOverview";
import { ResourceManagementQueues } from "./views/ResourceManagementQueues";
import { ResourceManagementUsageAccounts } from "./views/ResourceManagementUsageAccounts";
import "./ResourceManagement.css";

export function ResourceManagement({
  data: _data,
  query,
  onNavigate,
  onQueryChange,
  onSelect
}: {
  data: FoundryData;
  query: string;
  onNavigate: (section: SectionId) => void;
  onQueryChange: (query: string) => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const [activeView, setActiveView] = useState<ResourceManagementViewId>(() => (
    typeof window === "undefined" ? "overview" : resourceManagementViewFromSearch(window.location.search)
  ));
  const [inventoryProjects, setInventoryProjects] = useState<PlatformProjectRecord[]>([]);
  const [inventoryResources, setInventoryResources] = useState<Record<string, PlatformProjectResourceRecord[]>>({});
  const [resourceSummary, setResourceSummary] = useState<ResourceManagementSummaryResponse | null>(null);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventoryNotice, setInventoryNotice] = useState<string | null>(null);
  const [resourceFilter, setResourceFilter] = useState("all");
  const [resourceStatusFilter, setResourceStatusFilter] = useState<ResourceStatusFilter>("current");
  const [resourceTypeFilter, setResourceTypeFilter] = useState("all");
  const [resourceAction, setResourceAction] = useState<ResourceActionState>(null);
  const [resourceActionPending, setResourceActionPending] = useState(false);

  const inventoryRows = useMemo(
    () => buildResourceInventoryRows(inventoryProjects, inventoryResources),
    [inventoryProjects, inventoryResources]
  );
  const filteredInventoryRows = useMemo(
    () => filterResourceInventoryRows(inventoryRows, {
      projectId: resourceFilter,
      query,
      resourceType: resourceTypeFilter,
      status: resourceStatusFilter
    }),
    [inventoryRows, query, resourceFilter, resourceStatusFilter, resourceTypeFilter]
  );
  const resourceTypeOptions = useMemo(() => listResourceTypes(inventoryRows), [inventoryRows]);

  const loadResourceManagement = useCallback(async (showNotice = false) => {
    setInventoryLoading(true);
    if (showNotice) setInventoryNotice(null);
    try {
      const summary = await apiGet<ResourceManagementSummaryResponse>("/api/resource-management/summary");
      const entries = new Map<string, PlatformProjectResourceRecord[]>();
      summary.resourceRows.forEach(({ project, resource }) => {
        entries.set(project.projectId, [...(entries.get(project.projectId) ?? []), resource]);
      });
      setResourceSummary(summary);
      setInventoryProjects(summary.projectRecords);
      setInventoryResources(Object.fromEntries(entries));
      if (showNotice) setInventoryNotice(i18n.t("resourceManagement.resourcesLoaded", { count: summary.inventory.resources }));
    } catch (error) {
      setInventoryNotice(error instanceof Error
        ? i18n.t("resourceManagement.loadFailedWithReason", { reason: error.message })
        : i18n.t("resourceManagement.loadFailed"));
    } finally {
      setInventoryLoading(false);
    }
  }, [i18n]);

  useEffect(() => {
    void loadResourceManagement(false);
  }, [loadResourceManagement]);

  useEffect(() => {
    function handlePopState() {
      setActiveView(resourceManagementViewFromSearch(window.location.search));
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  function handleViewChange(view: ResourceManagementViewId) {
    setActiveView(view);
    onSelect({ type: "resourceManagementAction", id: view, payload: { action: view } });
    if (typeof window !== "undefined") {
      const search = searchForResourceManagementView(window.location.search, view);
      window.history.pushState(window.history.state, "", `${window.location.pathname}${search}${window.location.hash}`);
    }
  }

  function markResourceChanged(resource: PlatformProjectResourceRecord) {
    setInventoryResources((current) => ({
      ...current,
      [resource.projectId]: [resource, ...(current[resource.projectId] ?? []).filter((item) => item.resourceId !== resource.resourceId)]
    }));
  }

  async function submitResourceAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resourceAction) return;
    const name = resourceAction.name.trim();
    if (resourceAction.mode === "rename" && !name) return;
    setResourceActionPending(true);
    setInventoryNotice(null);
    try {
      const status = resourceAction.mode === "archive" ? "archived" : resourceAction.mode === "restore" ? "active" : undefined;
      const result = await apiPatch<PlatformProjectResourceResponse>(
        `/api/projects/${encodeURIComponent(resourceAction.resource.projectId)}/resources/${encodeURIComponent(resourceAction.resource.resourceId)}`,
        {
          ...(resourceAction.mode === "rename" ? { name } : {}),
          ...(status ? { status } : {})
        }
      );
      markResourceChanged(result.resource);
      setInventoryNotice(i18n.t(
        resourceAction.mode === "rename"
          ? "resourceManagement.resourceRenamed"
          : resourceAction.mode === "archive"
            ? "resourceManagement.resourceArchived"
            : "resourceManagement.resourceRestored",
        { name: result.resource.name }
      ));
      setResourceAction(null);
    } catch (error) {
      setInventoryNotice(error instanceof Error
        ? i18n.t("resourceManagement.actionFailedWithReason", { reason: error.message })
        : i18n.t("resourceManagement.actionFailed"));
    } finally {
      setResourceActionPending(false);
    }
  }

  function openResource(row: ResourceInventoryRow) {
    onSelect({ type: "projectResource", id: row.resource.resourceId, payload: { project: row.project, resource: row.resource } });
    if (isSectionId(row.resource.section)) {
      onNavigate(row.resource.section);
      return;
    }
    if (row.resource.sourceUrl) window.open(row.resource.sourceUrl, "_blank", "noopener,noreferrer");
  }

  function exportCurrentInventoryReport() {
    const csv = buildResourceInventoryCsv(filteredInventoryRows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `resource-inventory-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setInventoryNotice(i18n.t("resourceManagement.reportExported", { count: filteredInventoryRows.length }));
  }

  const contextHandlersRef = useRef({
    onQueryChange,
    onRefresh: () => void loadResourceManagement(true)
  });
  contextHandlersRef.current = {
    onQueryChange,
    onRefresh: () => void loadResourceManagement(true)
  };
  const activeItem = resourceManagementNavigationItem(activeView);
  const contextActions = useMemo(() => (
    <div className="resource-management-context-actions">
      <Tag minimal>{i18n.t(activeItem.labelKey)}</Tag>
      <div className="resource-management-search" role="search">
        <Icon icon="search" />
        <input
          aria-label={i18n.t("resourceManagement.searchAria")}
          placeholder={i18n.t("resourceManagement.searchPlaceholder")}
          value={query}
          onChange={(event) => contextHandlersRef.current.onQueryChange(event.currentTarget.value)}
        />
        <kbd>Ctrl K</kbd>
      </div>
      <Button icon="refresh" minimal onClick={() => contextHandlersRef.current.onRefresh()}>
        {i18n.t("resourceManagement.enrollmentName")}
      </Button>
    </div>
  ), [activeItem.labelKey, i18n, query]);

  useProductContextCrumb(null);
  useProductContextMenu(false);
  useProductContextActions(contextActions);

  return (
    <section className="resource-management-page">
      <ResourceManagementSidebar
        activeView={activeView}
        loading={inventoryLoading}
        onRefresh={() => void loadResourceManagement(true)}
        onViewChange={handleViewChange}
      />
      <main className="resource-management-main">
        {inventoryNotice && activeView !== "inventory" ? <div className="resource-management-global-notice" role="status">{inventoryNotice}</div> : null}
        {renderResourceManagementView({
          activeView,
          loading: inventoryLoading,
          summary: resourceSummary,
          inventory: {
            notice: inventoryNotice,
            projects: inventoryProjects,
            resourceFilter,
            resourceStatusFilter,
            resourceTypeFilter,
            resourceTypeOptions,
            rows: filteredInventoryRows
          },
          onExportInventory: exportCurrentInventoryReport,
          onOpenAipControl: () => onNavigate("controlPanel"),
          onOpenResource: openResource,
          onProjectFilterChange: setResourceFilter,
          onRefresh: () => void loadResourceManagement(true),
          onResourceStatusFilterChange: setResourceStatusFilter,
          onResourceTypeFilterChange: setResourceTypeFilter,
          onStartResourceAction: setResourceAction,
          onViewChange: handleViewChange
        })}
        <ResourceActionDialog
          action={resourceAction}
          pending={resourceActionPending}
          onClose={() => setResourceAction(null)}
          onNameChange={(name) => setResourceAction((current) => current ? { ...current, name } : current)}
          onSubmit={submitResourceAction}
        />
      </main>
    </section>
  );
}

type RenderViewOptions = {
  activeView: ResourceManagementViewId;
  loading: boolean;
  summary: ResourceManagementSummaryResponse | null;
  inventory: {
    notice: string | null;
    projects: PlatformProjectRecord[];
    resourceFilter: string;
    resourceStatusFilter: ResourceStatusFilter;
    resourceTypeFilter: string;
    resourceTypeOptions: string[];
    rows: ResourceInventoryRow[];
  };
  onExportInventory: () => void;
  onOpenAipControl: () => void;
  onOpenResource: (row: ResourceInventoryRow) => void;
  onProjectFilterChange: (value: string) => void;
  onRefresh: () => void;
  onResourceStatusFilterChange: (value: ResourceStatusFilter) => void;
  onResourceTypeFilterChange: (value: string) => void;
  onStartResourceAction: (action: ResourceActionState) => void;
  onViewChange: (view: ResourceManagementViewId) => void;
};

function renderResourceManagementView(options: RenderViewOptions) {
  switch (options.activeView) {
    case "analysis": return <ResourceManagementAnalysis summary={options.summary} />;
    case "anomalies": return <ResourceManagementAnomalies summary={options.summary} />;
    case "budgets": return <ResourceManagementBudgets summary={options.summary} />;
    case "usageAccounts": return <ResourceManagementUsageAccounts summary={options.summary} />;
    case "resourceQueues": return <ResourceManagementQueues summary={options.summary} />;
    case "aipUsage": return <ResourceManagementAipUsage summary={options.summary} onOpenAipControl={options.onOpenAipControl} />;
    case "inventory": return (
      <ResourceManagementInventory
        loading={options.loading}
        notice={options.inventory.notice}
        projects={options.inventory.projects}
        resourceFilter={options.inventory.resourceFilter}
        resourceStatusFilter={options.inventory.resourceStatusFilter}
        resourceTypeFilter={options.inventory.resourceTypeFilter}
        resourceTypeOptions={options.inventory.resourceTypeOptions}
        rows={options.inventory.rows}
        onExport={options.onExportInventory}
        onOpenResource={options.onOpenResource}
        onProjectFilterChange={options.onProjectFilterChange}
        onRefresh={options.onRefresh}
        onResourceStatusFilterChange={options.onResourceStatusFilterChange}
        onResourceTypeFilterChange={options.onResourceTypeFilterChange}
        onStartResourceAction={options.onStartResourceAction}
      />
    );
    case "overview":
    default: return (
      <ResourceManagementOverview
        loading={options.loading}
        summary={options.summary}
        onRefresh={options.onRefresh}
        onViewChange={options.onViewChange}
      />
    );
  }
}

function ResourceActionDialog({
  action,
  pending,
  onClose,
  onNameChange,
  onSubmit
}: {
  action: ResourceActionState;
  pending: boolean;
  onClose: () => void;
  onNameChange: (name: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const i18n = useI18n();
  if (!action) return null;
  const isRename = action.mode === "rename";
  const titleKey = action.mode === "rename"
    ? "resourceManagement.renameTitle"
    : action.mode === "archive"
      ? "resourceManagement.archiveTitle"
      : "resourceManagement.restoreTitle";
  const descriptionKey = action.mode === "rename"
    ? "resourceManagement.renameDescription"
    : action.mode === "archive"
      ? "resourceManagement.archiveDescription"
      : "resourceManagement.restoreDescription";
  return (
    <div className="resource-management-dialog-backdrop" role="presentation">
      <form aria-label={i18n.t(titleKey)} className="resource-management-action-dialog" onSubmit={onSubmit} role="dialog">
        <header>
          <h2>{i18n.t(titleKey)}</h2>
          <button aria-label={i18n.t("resourceManagement.cancel")} onClick={onClose} type="button"><Icon icon="cross" /></button>
        </header>
        <p>{i18n.t(descriptionKey, { name: action.resource.name, project: action.project.name })}</p>
        {isRename ? <label><span>{i18n.t("resourceManagement.newName")}</span><input autoFocus value={action.name} onChange={(event) => onNameChange(event.currentTarget.value)} /></label> : null}
        <footer>
          <Button disabled={pending} onClick={onClose} type="button">{i18n.t("resourceManagement.cancel")}</Button>
          <Button disabled={isRename && !action.name.trim()} intent={action.mode === "archive" ? "warning" : "primary"} loading={pending} type="submit">
            {i18n.t(action.mode === "rename" ? "resourceManagement.saveRename" : action.mode === "archive" ? "resourceManagement.confirmArchive" : "resourceManagement.confirmRestore")}
          </Button>
        </footer>
      </form>
    </div>
  );
}
