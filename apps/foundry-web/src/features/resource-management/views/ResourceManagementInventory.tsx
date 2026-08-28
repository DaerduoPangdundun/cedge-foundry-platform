import { Button, Icon, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import { apiGet } from "../../../shared/api";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceFileListResponse,
  PlatformProjectResourceRecord
} from "../../../shared/types";
import type { ResourceInventoryRow, ResourceStatusFilter } from "../ResourceManagementModel";
import { resourceFileCount } from "../ResourceManagementModel";
import { projectResourceIcon } from "../resourceIcon";
import type { ResourceActionState } from "../ResourceManagementTypes";
import { formatDateTime, ResourceEmptyState, ResourcePageHeader, ResourcePanel } from "../ResourceManagementShared";

export function ResourceManagementInventory({
  loading,
  notice,
  projects,
  resourceFilter,
  resourceStatusFilter,
  resourceTypeFilter,
  resourceTypeOptions,
  rows,
  onExport,
  onOpenResource,
  onProjectFilterChange,
  onRefresh,
  onResourceStatusFilterChange,
  onResourceTypeFilterChange,
  onStartResourceAction
}: {
  loading: boolean;
  notice: string | null;
  projects: PlatformProjectRecord[];
  resourceFilter: string;
  resourceStatusFilter: ResourceStatusFilter;
  resourceTypeFilter: string;
  resourceTypeOptions: string[];
  rows: ResourceInventoryRow[];
  onExport: () => void;
  onOpenResource: (row: ResourceInventoryRow) => void;
  onProjectFilterChange: (value: string) => void;
  onRefresh: () => void;
  onResourceStatusFilterChange: (value: ResourceStatusFilter) => void;
  onResourceTypeFilterChange: (value: string) => void;
  onStartResourceAction: (action: ResourceActionState) => void;
}) {
  const i18n = useI18n();
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);
  const [downloadPendingResourceId, setDownloadPendingResourceId] = useState<string | null>(null);

  async function handleDownloadResourceFile(resource: PlatformProjectResourceRecord) {
    setDownloadPendingResourceId(resource.resourceId);
    setDownloadNotice(null);
    try {
      const inlineFileId = resource.files?.[0]?.fileId;
      const fileId = inlineFileId ?? (await apiGet<PlatformProjectResourceFileListResponse>(`${resourceFileListUrl(resource)}?limit=1`)).items[0]?.fileId;
      if (!fileId) {
        setDownloadNotice(i18n.t("resourceManagement.loadFailedWithReason", { reason: i18n.t("resourceManagement.noResources") }));
        return;
      }
      window.open(resourceDownloadUrl(resource, fileId), "_blank", "noopener,noreferrer");
    } catch (error) {
      setDownloadNotice(error instanceof Error
        ? i18n.t("resourceManagement.loadFailedWithReason", { reason: error.message })
        : i18n.t("resourceManagement.loadFailed"));
    } finally {
      setDownloadPendingResourceId(null);
    }
  }

  return (
    <div className="resource-management-view">
      <ResourcePageHeader
        title={i18n.t("resourceManagement.inventoryNav")}
        description={i18n.t("resourceManagement.view.inventory.description")}
        actions={(
          <div className="resource-management-view-actions">
            <Button icon="download" disabled={!rows.length} onClick={onExport}>{i18n.t("resourceManagement.reports")}</Button>
            <Button icon="refresh" loading={loading} onClick={onRefresh}>{i18n.t("resourceManagement.refresh")}</Button>
          </div>
        )}
      />
      <ResourcePanel title={i18n.t("resourceManagement.inventoryTitle", { count: rows.length })} description={i18n.t("resourceManagement.inventoryDescription")}>
        <div className="resource-management-inventory-toolbar" aria-label={i18n.t("resourceManagement.filtersAria")}>
          <select value={resourceFilter} onChange={(event) => onProjectFilterChange(event.currentTarget.value)}>
            <option value="all">{i18n.t("resourceManagement.allProjects")}</option>
            {projects.map((project) => <option key={project.projectId} value={project.projectId}>{project.name}</option>)}
          </select>
          <select value={resourceStatusFilter} onChange={(event) => onResourceStatusFilterChange(event.currentTarget.value as ResourceStatusFilter)}>
            <option value="current">{i18n.t("resourceManagement.currentResources")}</option>
            <option value="active">{i18n.t("resourceManagement.activeOnly")}</option>
            <option value="draft">{i18n.t("resourceManagement.draftResources")}</option>
            <option value="archived">{i18n.t("resourceManagement.archivedOnly")}</option>
            <option value="all">{i18n.t("resourceManagement.allStatuses")}</option>
          </select>
          <select value={resourceTypeFilter} onChange={(event) => onResourceTypeFilterChange(event.currentTarget.value)}>
            <option value="all">{i18n.t("resourceManagement.allTypes")}</option>
            {resourceTypeOptions.map((type) => <option key={type} value={type}>{type}</option>)}
          </select>
          {notice || downloadNotice ? <span className="resource-management-notice">{notice ?? downloadNotice}</span> : null}
        </div>
        <div className="resource-management-table-shell">
          {loading && rows.length === 0 ? (
            <ResourceEmptyState icon="refresh" title={i18n.t("resourceManagement.loadingResources")} description={i18n.t("resourceManagement.liveInventoryDescription")} />
          ) : rows.length === 0 ? (
            <ResourceEmptyState icon="search" title={i18n.t("resourceManagement.noResources")} description={i18n.t("resourceManagement.view.inventory.description")} />
          ) : (
            <table className="resource-management-table resource-management-inventory-table">
              <thead><tr>
                <th>{i18n.t("resourceManagement.name")}</th>
                <th>{i18n.t("resourceManagement.project")}</th>
                <th>{i18n.t("resourceManagement.type")}</th>
                <th>{i18n.t("resourceManagement.status")}</th>
                <th>{i18n.t("resourceManagement.updated")}</th>
                <th>{i18n.t("resourceManagement.files")}</th>
                <th aria-label={i18n.t("resourceManagement.actionsAria")} />
              </tr></thead>
              <tbody>{rows.map((row) => {
                const { project, resource } = row;
                return (
                  <tr key={`${project.projectId}:${resource.resourceId}`} onClick={() => onOpenResource(row)}>
                    <td><Icon icon={projectResourceIcon(resource)} /><span><strong>{resource.name}</strong><small>{resource.resourceId}</small></span></td>
                    <td><span><strong>{project.name}</strong><small>{project.portfolio}</small></span></td>
                    <td><span><strong>{resource.resourceType}</strong><small>{i18n.t(`resourceManagement.kind.${resource.kind}` as never)}</small></span></td>
                    <td><Tag minimal intent={resource.status === "active" ? "success" : resource.status === "draft" ? "warning" : "none"}>{i18n.t(`resourceManagement.status.${resource.status}` as never)}</Tag></td>
                    <td>{formatDateTime(resource.updatedAt, i18n.locale)}</td>
                    <td>{i18n.number(resourceFileCount(resource))}</td>
                    <td><div className="resource-management-table-actions">
                      <Button icon="share" minimal onClick={(event) => { event.stopPropagation(); onOpenResource(row); }} title={i18n.t("resourceManagement.open")} />
                      {resourceFileCount(resource) > 0 ? <Button icon="download" loading={downloadPendingResourceId === resource.resourceId} minimal onClick={(event) => { event.stopPropagation(); void handleDownloadResourceFile(resource); }} title={i18n.t("resourceManagement.download")} /> : null}
                      <Button icon="edit" minimal onClick={(event) => { event.stopPropagation(); onStartResourceAction({ mode: "rename", name: resource.name, project, resource }); }} title={i18n.t("resourceManagement.rename")} />
                      <Button icon={resource.status === "archived" ? "undo" : "archive"} minimal onClick={(event) => { event.stopPropagation(); onStartResourceAction({ mode: resource.status === "archived" ? "restore" : "archive", name: resource.name, project, resource }); }} title={resource.status === "archived" ? i18n.t("resourceManagement.restore") : i18n.t("resourceManagement.archive")} />
                    </div></td>
                  </tr>
                );
              })}</tbody>
            </table>
          )}
        </div>
      </ResourcePanel>
    </div>
  );
}

function resourceDownloadUrl(resource: PlatformProjectResourceRecord, fileId: string): string {
  return `${resourceFileListUrl(resource)}/${encodeURIComponent(fileId)}`;
}

function resourceFileListUrl(resource: PlatformProjectResourceRecord): string {
  return `/api/projects/${encodeURIComponent(resource.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files`;
}
