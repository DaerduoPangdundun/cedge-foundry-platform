import { Button, Callout, Card, Checkbox, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiGet, apiPatch, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import type {
  PlatformAuthSessionResponse,
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectResourceReleaseListResponse,
  PlatformProjectResourceReleaseResponse,
  PlatformProjectResourceReleaseValidationResponse,
  PlatformProjectResourceResponse,
  ResourceManagementSummaryResponse,
  SectionId
} from "../../../shared/types";
import {
  buildResourceInventoryCsv,
  buildResourceInventoryRows,
  filterResourceInventoryRows,
  listResourceTypes,
  resourceFileCount,
  summarizeResourceInventory,
  type ResourceInventoryRow,
  type ResourceStatusFilter
} from "../../resource-management/model/ResourceManagementModel";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { compactDateTimeLabel, serviceAccountErrorMessage } from "../shared/utils";
import { projectResourceIcon } from "../../resource-management/resourceIcon";

type ResourcePanelAction = "archive" | "restore";

function resourceStatusIntent(status: PlatformProjectResourceRecord["status"]): Intent {
  if (status === "active") return Intent.SUCCESS;
  if (status === "archived") return Intent.WARNING;
  return Intent.PRIMARY;
}

function releaseStatusIntent(status: PlatformProjectResourceReleaseResponse["status"]): Intent {
  if (status === "published") return Intent.SUCCESS;
  if (status === "rolled_back") return Intent.WARNING;
  if (status === "approved") return Intent.PRIMARY;
  if (status === "rejected") return Intent.DANGER;
  return Intent.WARNING;
}

function releaseExecutionIntent(outcome: "committed" | "conflict" | "failed"): Intent {
  if (outcome === "committed") return Intent.SUCCESS;
  if (outcome === "conflict") return Intent.WARNING;
  return Intent.DANGER;
}

function dateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function ControlPanelResourceManagement({
  authSession,
  onNavigate
}: {
  authSession: PlatformAuthSessionResponse | null;
  onNavigate: (section: SectionId) => void;
}) {
  const i18n = useI18n();
  const canManage = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [projects, setProjects] = useState<PlatformProjectRecord[]>([]);
  const [resourcesByProject, setResourcesByProject] = useState<Record<string, PlatformProjectResourceRecord[]>>({});
  const [query, setQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState("all");
  const [resourceTypeFilter, setResourceTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<ResourceStatusFilter>("current");
  const [loading, setLoading] = useState(false);
  const [pendingResourceId, setPendingResourceId] = useState<string | null>(null);
  const [selectedReleaseResourceIds, setSelectedReleaseResourceIds] = useState<string[]>([]);
  const [releaseActionPending, setReleaseActionPending] = useState(false);
  const [releases, setReleases] = useState<PlatformProjectResourceReleaseResponse[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows = useMemo(() => buildResourceInventoryRows(projects, resourcesByProject), [projects, resourcesByProject]);
  const totals = useMemo(() => summarizeResourceInventory(projects, rows), [projects, rows]);
  const resourceTypes = useMemo(() => listResourceTypes(rows), [rows]);
  const releaseExecutionSummary = useMemo(() => {
    const executions = releases.flatMap((release) => release.executions ?? []);
    return {
      total: executions.length,
      committed: executions.filter((execution) => execution.outcome === "committed").length,
      conflict: executions.filter((execution) => execution.outcome === "conflict").length,
      failed: executions.filter((execution) => execution.outcome === "failed").length,
      requiresReview: releases.filter((release) => {
        const latest = release.executions?.[0];
        return latest?.outcome === "conflict" || latest?.outcome === "failed";
      }).length
    };
  }, [releases]);
  const filteredRows = useMemo(
    () => filterResourceInventoryRows(rows, {
      projectId: projectFilter,
      query,
      resourceType: resourceTypeFilter,
      status: statusFilter
    }),
    [projectFilter, query, resourceTypeFilter, rows, statusFilter]
  );
  const staleDraftCount = rows.filter(({ resource }) => resource.status === "draft").length;
  const archivedCount = rows.filter(({ resource }) => resource.status === "archived").length;
  const modelResourceCount = rows.filter(({ resource }) => /model|training|embedding|vector/i.test(`${resource.resourceType} ${resource.kind} ${resource.name}`)).length;
  const selectedReleaseRows = rows.filter(({ resource }) => selectedReleaseResourceIds.includes(resource.resourceId));
  const selectedReleaseProjectIds = new Set(selectedReleaseRows.map(({ project }) => project.projectId));
  const selectedReleaseProjectId = selectedReleaseProjectIds.size === 1 ? selectedReleaseRows[0]?.project.projectId ?? null : null;

  const loadResources = useCallback(async (showNotice = false) => {
    if (!canManage) return;
    setLoading(true);
    setError(null);
    try {
      const summary = await apiGet<ResourceManagementSummaryResponse>("/api/resource-management/summary");
      const resourcesByProjectId = new Map<string, PlatformProjectResourceRecord[]>();
      summary.resourceRows.forEach(({ project, resource }) => {
        resourcesByProjectId.set(project.projectId, [...(resourcesByProjectId.get(project.projectId) ?? []), resource]);
      });
      summary.projectRecords.forEach((project) => {
        if (!resourcesByProjectId.has(project.projectId)) resourcesByProjectId.set(project.projectId, []);
      });
      const entries = Array.from(resourcesByProjectId.entries());
      const loadedCount = summary.inventory.resources;
      setProjects(summary.projectRecords);
      setResourcesByProject(Object.fromEntries(entries));
      if (showNotice) {
        setNotice(i18n.t("resourceManagement.resourcesLoaded", { count: loadedCount }));
      }
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.resourceManagement.loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [canManage, i18n]);

  const loadReleases = useCallback(async (projectId: string) => {
    try {
      const result = await apiGet<PlatformProjectResourceReleaseListResponse>(
        `/api/projects/${encodeURIComponent(projectId)}/resource-releases`
      );
      setReleases(result.releases);
    } catch (releaseError) {
      setError(serviceAccountErrorMessage(releaseError, i18n.t("aipControl.resourceManagement.releaseLoadFailed")));
    }
  }, [i18n]);

  useEffect(() => {
    void loadResources(false);
  }, [loadResources]);

  useEffect(() => {
    if (projectFilter === "all") {
      setReleases([]);
      return;
    }
    void loadReleases(projectFilter);
  }, [loadReleases, projectFilter]);

  function replaceResource(resource: PlatformProjectResourceRecord) {
    setResourcesByProject((current) => {
      const projectResources = current[resource.projectId] ?? [];
      return {
        ...current,
        [resource.projectId]: [resource, ...projectResources.filter((item) => item.resourceId !== resource.resourceId)]
      };
    });
  }

  async function applyResourceAction(row: ResourceInventoryRow, action: ResourcePanelAction) {
    const nextStatus = action === "archive" ? "archived" : "active";
    setPendingResourceId(row.resource.resourceId);
    setNotice(null);
    setError(null);
    try {
      const result = await apiPatch<PlatformProjectResourceResponse>(
        `/api/projects/${encodeURIComponent(row.resource.projectId)}/resources/${encodeURIComponent(row.resource.resourceId)}`,
        { status: nextStatus }
      );
      replaceResource(result.resource);
      setNotice(i18n.t(action === "archive" ? "resourceManagement.resourceArchived" : "resourceManagement.resourceRestored", { name: result.resource.name }));
    } catch (actionError) {
      setError(serviceAccountErrorMessage(actionError, i18n.t("resourceManagement.actionFailed")));
    } finally {
      setPendingResourceId(null);
    }
  }

  function toggleReleaseResource(row: ResourceInventoryRow, checked: boolean) {
    setNotice(null);
    setError(null);
    setSelectedReleaseResourceIds((current) => {
      if (!checked) return current.filter((resourceId) => resourceId !== row.resource.resourceId);
      const currentRows = rows.filter(({ resource }) => current.includes(resource.resourceId));
      const currentProjectId = currentRows[0]?.project.projectId;
      if (currentProjectId && currentProjectId !== row.project.projectId) {
        setNotice(i18n.t("aipControl.resourceManagement.releaseProjectReset"));
        return [row.resource.resourceId];
      }
      return current.includes(row.resource.resourceId) ? current : [...current, row.resource.resourceId];
    });
  }

  async function createReleaseRequest() {
    if (!selectedReleaseProjectId || !selectedReleaseResourceIds.length) return;
    setReleaseActionPending(true);
    setNotice(null);
    setError(null);
    try {
      const validation = await apiPost<PlatformProjectResourceReleaseValidationResponse>(
        `/api/projects/${encodeURIComponent(selectedReleaseProjectId)}/resource-releases/validate`,
        { resourceIds: selectedReleaseResourceIds }
      );
      if (!validation.valid) {
        setError(validation.issues.map((issue) => issue.message).join(" "));
        return;
      }
      const created = await apiPost<PlatformProjectResourceReleaseResponse>(
        `/api/projects/${encodeURIComponent(selectedReleaseProjectId)}/resource-releases`,
        {
          resourceIds: selectedReleaseResourceIds,
          title: i18n.t("aipControl.resourceManagement.releaseApprovalTitle", { count: selectedReleaseResourceIds.length }),
          summary: i18n.t("aipControl.resourceManagement.releaseApprovalSummary")
        }
      );
      setSelectedReleaseResourceIds([]);
      setNotice(i18n.t("aipControl.resourceManagement.releaseRequested", { approvalId: created.approvalId }));
      await loadReleases(selectedReleaseProjectId);
    } catch (releaseError) {
      setError(serviceAccountErrorMessage(releaseError, i18n.t("aipControl.resourceManagement.releaseRequestFailed")));
    } finally {
      setReleaseActionPending(false);
    }
  }

  async function publishRelease(release: PlatformProjectResourceReleaseResponse) {
    setReleaseActionPending(true);
    setNotice(null);
    setError(null);
    try {
      const published = await apiPost<PlatformProjectResourceReleaseResponse>(
        `/api/projects/${encodeURIComponent(release.projectId)}/resource-releases/${encodeURIComponent(release.releaseId)}/publish`,
        {}
      );
      published.resources?.forEach(replaceResource);
      setNotice(published.transaction
        ? i18n.t("aipControl.resourceManagement.releasePublishedAtomic", {
            count: published.transaction.resourceCount,
            operations: published.transaction.operationCount
          })
        : i18n.t("aipControl.resourceManagement.releasePublished", { count: published.resources?.length ?? 0 }));
      await loadReleases(release.projectId);
    } catch (releaseError) {
      setError(serviceAccountErrorMessage(releaseError, i18n.t("aipControl.resourceManagement.releasePublishFailed")));
    } finally {
      setReleaseActionPending(false);
    }
  }

  async function requestReleaseRollback(release: PlatformProjectResourceReleaseResponse) {
    setReleaseActionPending(true);
    setNotice(null);
    setError(null);
    try {
      const requested = await apiPost<PlatformProjectResourceReleaseResponse>(
        `/api/projects/${encodeURIComponent(release.projectId)}/resource-releases/${encodeURIComponent(release.releaseId)}/rollback`,
        {
          title: i18n.t("aipControl.resourceManagement.rollbackApprovalTitle", { count: release.snapshots.length }),
          summary: i18n.t("aipControl.resourceManagement.rollbackApprovalSummary")
        }
      );
      setNotice(i18n.t("aipControl.resourceManagement.rollbackRequested", { approvalId: requested.rollback?.approvalId ?? "" }));
      await loadReleases(release.projectId);
    } catch (releaseError) {
      setError(serviceAccountErrorMessage(releaseError, i18n.t("aipControl.resourceManagement.rollbackRequestFailed")));
    } finally {
      setReleaseActionPending(false);
    }
  }

  async function executeReleaseRollback(release: PlatformProjectResourceReleaseResponse) {
    setReleaseActionPending(true);
    setNotice(null);
    setError(null);
    try {
      const rolledBack = await apiPost<PlatformProjectResourceReleaseResponse>(
        `/api/projects/${encodeURIComponent(release.projectId)}/resource-releases/${encodeURIComponent(release.releaseId)}/rollback/execute`,
        {}
      );
      rolledBack.resources?.forEach(replaceResource);
      setNotice(rolledBack.transaction
        ? i18n.t("aipControl.resourceManagement.rollbackExecutedAtomic", {
            count: rolledBack.transaction.resourceCount,
            operations: rolledBack.transaction.operationCount
          })
        : i18n.t("aipControl.resourceManagement.rollbackExecuted", { count: rolledBack.resources?.length ?? 0 }));
      await loadReleases(release.projectId);
    } catch (releaseError) {
      setError(serviceAccountErrorMessage(releaseError, i18n.t("aipControl.resourceManagement.rollbackExecuteFailed")));
    } finally {
      setReleaseActionPending(false);
    }
  }

  function exportCsv() {
    const blob = new Blob([buildResourceInventoryCsv(filteredRows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `control-panel-resource-inventory-${dateSlug(new Date())}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setNotice(i18n.t("resourceManagement.reportExported", { count: filteredRows.length }));
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.resourceManagement.title")}</h1>
            <p>{i18n.t("aipControl.resourceManagement.subtitle")}</p>
          </div>
          <div className="aip-control-resource-actions">
            <Button icon="pulse" onClick={() => onNavigate("resourceManagement")}>
              {i18n.t("aipControl.resourceManagement.openFullPage")}
            </Button>
            <Button icon="refresh" loading={loading} disabled={!canManage} onClick={() => void loadResources(true)}>
              {i18n.t("common.refresh")}
            </Button>
          </div>
        </div>
      </header>

      <div className="control-panel-home-body">
        {!canManage ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.resourceManagement.permissionTitle")}>
            {i18n.t("aipControl.resourceManagement.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.resourceManagement.errorTitle")}>{error}</Callout> : null}
        {notice ? <Callout intent={Intent.SUCCESS}>{notice}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.resourceManagement.metrics")}>
          <div><strong>{totals.projects}</strong><span>{i18n.t("resourceManagement.realProjects")}</span></div>
          <div><strong>{totals.resources}</strong><span>{i18n.t("resourceManagement.realResources")}</span></div>
          <div><strong>{totals.active}</strong><span>{i18n.t("resourceManagement.activeResources")}</span></div>
          <div><strong>{totals.files}</strong><span>{i18n.t("resourceManagement.files")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.resourceManagement.posture")}</h2>
              <p>{i18n.t("aipControl.resourceManagement.postureDescription")}</p>
            </div>
          </header>
          <div className="aip-control-resource-posture-grid">
            <ResourcePostureCard icon="archive" label={i18n.t("resourceManagement.archivedResources")} value={String(archivedCount)} intent={archivedCount ? Intent.WARNING : Intent.SUCCESS} />
            <ResourcePostureCard icon="edit" label={i18n.t("resourceManagement.draftResources")} value={String(staleDraftCount)} intent={staleDraftCount ? Intent.PRIMARY : Intent.NONE} />
            <ResourcePostureCard icon="learning" label={i18n.t("aipControl.resourceManagement.modelResources")} value={String(modelResourceCount)} intent={Intent.NONE} />
            <ResourcePostureCard icon="database" label={i18n.t("aipControl.resourceManagement.resourceTypes")} value={String(resourceTypes.length)} intent={Intent.NONE} />
          </div>
        </section>

        <Card className="aip-control-resource-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-resource-search">
            <InputGroup
              id="control-panel-resource-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.resourceManagement.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("resourceManagement.project")} labelFor="control-panel-resource-project">
            <HTMLSelect id="control-panel-resource-project" fill value={projectFilter} onChange={(event) => setProjectFilter(event.currentTarget.value)}>
              <option value="all">{i18n.t("resourceManagement.allProjects")} ({projects.length})</option>
              {projects.map((project) => <option key={project.projectId} value={project.projectId}>{project.name}</option>)}
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("resourceManagement.type")} labelFor="control-panel-resource-type">
            <HTMLSelect id="control-panel-resource-type" fill value={resourceTypeFilter} onChange={(event) => setResourceTypeFilter(event.currentTarget.value)}>
              <option value="all">{i18n.t("resourceManagement.allTypes")} ({resourceTypes.length})</option>
              {resourceTypes.map((type) => <option key={type} value={type}>{type}</option>)}
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("resourceManagement.status")} labelFor="control-panel-resource-status">
            <HTMLSelect id="control-panel-resource-status" fill value={statusFilter} onChange={(event) => setStatusFilter(event.currentTarget.value as ResourceStatusFilter)}>
              <option value="current">{i18n.t("resourceManagement.currentResources")} ({totals.resources - totals.archived})</option>
              <option value="active">{i18n.t("resourceManagement.activeOnly")} ({totals.active})</option>
              <option value="draft">{i18n.t("resourceManagement.draftResources")} ({totals.draft})</option>
              <option value="archived">{i18n.t("resourceManagement.archivedOnly")} ({totals.archived})</option>
              <option value="all">{i18n.t("resourceManagement.allStatuses")} ({totals.resources})</option>
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!filteredRows.length} onClick={exportCsv}>
            {i18n.t("resourceManagement.download")}
          </Button>
          <Button
            icon="endorsed"
            intent={Intent.PRIMARY}
            loading={releaseActionPending}
            disabled={!selectedReleaseProjectId || !selectedReleaseResourceIds.length}
            onClick={() => void createReleaseRequest()}
          >
            {i18n.t("aipControl.resourceManagement.createRelease", { count: selectedReleaseResourceIds.length })}
          </Button>
        </Card>

        {projectFilter !== "all" ? (
          <section className="control-panel-home-panel">
            <header>
              <div>
                <h2>{i18n.t("aipControl.resourceManagement.releases")}</h2>
                <p>{i18n.t("aipControl.resourceManagement.releasesDescription")}</p>
              </div>
              <span>{i18n.t("aipControl.resourceManagement.releaseCount", { count: releases.length })}</span>
            </header>
            {releaseExecutionSummary?.total ? (
              <div className="aip-control-release-health" aria-label={i18n.t("aipControl.resourceManagement.releaseHealth") }>
                <Tag minimal intent={Intent.SUCCESS}>
                  {i18n.t("aipControl.resourceManagement.releaseHealthCommitted", { count: releaseExecutionSummary.committed })}
                </Tag>
                <Tag minimal intent={releaseExecutionSummary.conflict ? Intent.WARNING : Intent.NONE}>
                  {i18n.t("aipControl.resourceManagement.releaseHealthConflict", { count: releaseExecutionSummary.conflict })}
                </Tag>
                <Tag minimal intent={releaseExecutionSummary.failed ? Intent.DANGER : Intent.NONE}>
                  {i18n.t("aipControl.resourceManagement.releaseHealthFailed", { count: releaseExecutionSummary.failed })}
                </Tag>
                {releaseExecutionSummary.requiresReview ? (
                  <Tag intent={Intent.WARNING} icon="warning-sign">
                    {i18n.t("aipControl.resourceManagement.releaseHealthReview", { count: releaseExecutionSummary.requiresReview })}
                  </Tag>
                ) : null}
              </div>
            ) : null}
            {releases.length ? (
              <div className="aip-control-resource-list">
                {releases.map((release) => (
                  <Card className="aip-control-resource-row is-release" key={release.releaseId}>
                    <span className="control-panel-task-card-icon"><Icon icon="endorsed" /></span>
                    <span className="aip-control-resource-row-main">
                      <strong>{i18n.t("aipControl.resourceManagement.releaseBundle", { count: release.snapshots.length })}</strong>
                      <em>{release.snapshots.map((snapshot) => snapshot.name).join(", ")}</em>
                      <small>{release.approvalId}</small>
                      {release.executions?.length ? (
                        <div className="aip-control-release-executions">
                          {release.executions.slice(0, 3).map((execution) => (
                            <span className="aip-control-release-execution" key={execution.transactionId}>
                              <Tag minimal intent={releaseExecutionIntent(execution.outcome)}>
                                {i18n.t(`aipControl.resourceManagement.releaseExecutionOutcome.${execution.outcome}`)}
                              </Tag>
                              <code>{execution.transactionId}</code>
                              <small>
                                {i18n.t("aipControl.resourceManagement.releaseExecutionSummary", {
                                  action: i18n.t(`aipControl.resourceManagement.releaseExecutionAction.${execution.action}`),
                                  count: execution.resourceCount,
                                  operations: execution.operationCount,
                                  time: compactDateTimeLabel(execution.completedAt)
                                })}
                              </small>
                              {execution.error || execution.issues?.length ? (
                                <em>{execution.error ?? execution.issues?.map((issue) => issue.message).join("; ")}</em>
                              ) : null}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </span>
                    <span className="aip-control-resource-tags">
                      <Tag minimal intent={releaseStatusIntent(release.status)}>{i18n.t(`aipControl.resourceManagement.releaseStatus.${release.status}`)}</Tag>
                      {release.rollback ? (
                        <Tag minimal intent={release.rollback.status === "rejected" ? Intent.DANGER : release.rollback.status === "rolled_back" ? Intent.WARNING : Intent.PRIMARY}>
                          {i18n.t(`aipControl.resourceManagement.rollbackStatus.${release.rollback.status}`)}
                        </Tag>
                      ) : null}
                    </span>
                    <span className="aip-control-resource-row-actions">
                      {release.status === "approved" ? (
                        <Button icon="cloud-upload" intent={Intent.SUCCESS} small loading={releaseActionPending} onClick={() => void publishRelease(release)}>
                          {i18n.t("aipControl.resourceManagement.publishRelease")}
                        </Button>
                      ) : null}
                      {release.status === "published" && (!release.rollback || release.rollback.status === "rejected") ? (
                        <Button icon="history" intent={Intent.WARNING} small loading={releaseActionPending} onClick={() => void requestReleaseRollback(release)}>
                          {i18n.t("aipControl.resourceManagement.requestRollback")}
                        </Button>
                      ) : null}
                      {release.status === "published" && release.rollback?.status === "approved" ? (
                        <Button icon="undo" intent={Intent.DANGER} small loading={releaseActionPending} onClick={() => void executeReleaseRollback(release)}>
                          {i18n.t("aipControl.resourceManagement.executeRollback")}
                        </Button>
                      ) : null}
                    </span>
                  </Card>
                ))}
              </div>
            ) : (
              <NonIdealState icon="endorsed" title={i18n.t("aipControl.resourceManagement.noReleases")} />
            )}
          </section>
        ) : null}

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.resourceManagement.inventory")}</h2>
              <p>{i18n.t("resourceManagement.inventoryDescription")}</p>
            </div>
            <span>{i18n.t("aipControl.resourceManagement.visibleCount", { count: filteredRows.length })}</span>
          </header>
          {loading ? (
            <div className="aip-control-resource-loading"><Spinner size={24} />{i18n.t("resourceManagement.loadingResources")}</div>
          ) : filteredRows.length ? (
            <div className="aip-control-resource-list">
              {filteredRows.slice(0, 80).map((row) => (
                <Card className="aip-control-resource-row is-selectable" key={`${row.project.projectId}:${row.resource.resourceId}`}>
                  <Checkbox
                    aria-label={i18n.t("aipControl.resourceManagement.selectForRelease", { name: row.resource.name })}
                    checked={selectedReleaseResourceIds.includes(row.resource.resourceId)}
                    disabled={row.resource.status !== "draft" || releaseActionPending}
                    onChange={(event) => toggleReleaseResource(row, event.currentTarget.checked)}
                  />
                  <span className="control-panel-task-card-icon"><Icon icon={projectResourceIcon(row.resource)} /></span>
                  <span className="aip-control-resource-row-main">
                    <strong>{row.resource.name}</strong>
                    <em>{row.project.name} / {row.resource.resourceType}</em>
                    <small>{compactDateTimeLabel(row.resource.updatedAt)} · {resourceFileCount(row.resource)} {i18n.t("resourceManagement.files")}</small>
                  </span>
                  <span className="aip-control-resource-tags">
                    <Tag minimal intent={resourceStatusIntent(row.resource.status)}>{row.resource.status}</Tag>
                    {row.resource.tags.slice(0, 3).map((tag) => <Tag key={tag} minimal>{tag}</Tag>)}
                  </span>
                  <span className="aip-control-resource-row-actions">
                    <Button icon="folder-open" small onClick={() => onNavigate(isSectionId(row.resource.section) ? row.resource.section : "files")}>
                      {i18n.t("resourceManagement.open")}
                    </Button>
                    <Button
                      icon={row.resource.status === "archived" ? "undo" : "archive"}
                      intent={row.resource.status === "archived" ? Intent.PRIMARY : Intent.WARNING}
                      loading={pendingResourceId === row.resource.resourceId}
                      small
                      onClick={() => void applyResourceAction(row, row.resource.status === "archived" ? "restore" : "archive")}
                    >
                      {row.resource.status === "archived" ? i18n.t("resourceManagement.restore") : i18n.t("resourceManagement.archive")}
                    </Button>
                  </span>
                </Card>
              ))}
            </div>
          ) : (
            <NonIdealState icon="search" title={i18n.t("resourceManagement.noResources")} description={i18n.t("aipControl.resourceManagement.emptyDescription")} />
          )}
        </section>
      </div>
    </>
  );
}

function isSectionId(value: unknown): value is SectionId {
  return typeof value === "string" && [
    "overview",
    "files",
    "datasetPreview",
    "resourceManagement",
    "controlPanel",
    "aipLogic",
    "agentStudio",
    "marketplace",
    "dataConnection",
    "pipeline",
    "modelStudio",
    "sqlStudio",
    "workflowLineage",
    "analysis",
    "workshop",
    "ontology",
    "code",
    "actions",
    "toolboxes",
    "sources",
    "scenarios",
    "governance"
  ].includes(value);
}

function ResourcePostureCard({
  icon,
  intent,
  label,
  value
}: {
  icon: string;
  intent: Intent;
  label: string;
  value: string;
}) {
  return (
    <Card className={`aip-control-resource-posture-card is-${intent}`}>
      <Icon icon={icon as never} />
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}
