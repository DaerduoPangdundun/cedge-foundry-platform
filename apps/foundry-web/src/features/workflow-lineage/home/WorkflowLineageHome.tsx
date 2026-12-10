import { Button, Callout, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { lazy, Suspense, useMemo, useState, type KeyboardEvent } from "react";
import type { PlatformApplicationSummary } from "#shared/applications";
import type { WorkflowLineageEdge, WorkflowLineageNode, WorkflowLineageNodeKind } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";
import { WorkflowLineageHomeContextSlots } from "../panels/WorkflowLineageContextSlots";
import { WorkflowLineageResourceLibrary } from "./WorkflowLineageResourceLibrary";
import { workflowLineageResourceContext } from "../domain/WorkflowLineageImpact";
import { WorkflowLineageApplicationPreview } from "./WorkflowLineageApplicationPreview";
import { WorkflowLineageLoading } from "../loading/WorkflowLineageLoading";
import { statusLabels } from "../domain/WorkflowLineageCoreModel";
import "./WorkflowLineageHomeDashboard.css";
const LazyWorkflowCatalog = lazy(() => import("../orchestration/WorkflowCatalog").then(module => ({ default: module.WorkflowCatalog })));

type HomeProps = {
  actorKey?: string | null;
  available: boolean; currentProjectId: string | null; i18n: I18nApi; loading: boolean;
  nodes: readonly WorkflowLineageNode[]; edges?: readonly WorkflowLineageEdge[]; notice: string | null;
  title: string; workshopApps: PlatformApplicationSummary[]; workshopAppsLoading: boolean; workspaceLabel: string;
  workshopAppsFailed?: boolean; onRetryWorkshopApps?: () => void;
  onNewWorkflow: () => void; onNoticeDismiss: () => void; onOpenGraph: () => void; onOpenHistory: () => void;
  onOpenResource: (node: WorkflowLineageNode) => void; onOpenWorkshop: (draftId: string) => void;
};
type HomeView = "overview" | "resources" | "attention" | "processes";
const views: HomeView[] = ["overview", "resources", "attention", "processes"];
const appNodeId = (draftId: string) => `workshop-${draftId.replace(/[^a-zA-Z0-9:_-]+/g, "-")}`;

export function WorkflowLineageHome({ available, currentProjectId, i18n, loading, nodes, edges = [], notice, title, actorKey,
  workshopApps, workshopAppsLoading, workshopAppsFailed = false, onRetryWorkshopApps, workspaceLabel, onNewWorkflow, onNoticeDismiss, onOpenGraph, onOpenHistory, onOpenResource, onOpenWorkshop }: HomeProps) {
  const [homeSearch, setHomeSearch] = useState("");
  const [editingWorkflow, setEditingWorkflow] = useState(() => {
    const route = new URL(window.location.href);
    return route.searchParams.get("workflowCatalog") === "1" && (["mine", "reviews"].includes(route.searchParams.get("workflowRunView") ?? "") || (Boolean(route.searchParams.get("workflowDraft")) && route.searchParams.get("workflowDraftProject") === currentProjectId));
  });
  const [view, setViewState] = useState<HomeView>(() => new URL(window.location.href).searchParams.get("workflowCatalog") === "1" ? "processes" : "overview");
  function setView(next: HomeView) {
    setViewState(next);
    if (!/^https?:$/.test(window.location.protocol)) return;
    const url = new URL(window.location.href);
    if (next === "processes") url.searchParams.set("workflowCatalog", "1");
    else { url.searchParams.delete("workflowCatalog"); url.searchParams.delete("workflowDraft"); url.searchParams.delete("workflowDraftProject"); }
    window.history.replaceState(window.history.state, "", url);
  }
  const [resourceKind, setResourceKind] = useState<WorkflowLineageNodeKind | "all">("all");
  const preferredNodeIds = useMemo(() => new Set(workshopApps.flatMap(app => [...workflowLineageResourceContext(nodes, edges, appNodeId(app.producerAppId))])), [edges, nodes, workshopApps]);
  const terms = homeSearch.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const visibleApps = workshopApps.filter(app => terms.every(term => [app.title, app.description, app.publishedBy].join(" ").toLocaleLowerCase().includes(term)));
  const attention = nodes.filter(node => node.status === "blocked" || node.status === "partial");
  const visibleAttention = attention.filter(node => terms.every(term => [node.label, node.subtitle].join(" ").toLocaleLowerCase().includes(term)));
  const disabled = loading || !currentProjectId;
  function browseResources(kind: WorkflowLineageNodeKind | "all" = "all") { setHomeSearch(""); setResourceKind(kind); setView("resources"); }
  const metrics = [
    { key: "applications", icon: "application", count: workshopApps.length, action: () => { setView("overview"); setHomeSearch(""); } },
    { key: "functions", icon: "function", count: nodes.filter(node => node.kind === "aip").length, action: () => browseResources("aip") },
    { key: "actions", icon: "build", count: nodes.filter(node => node.kind === "action").length, action: () => browseResources("action") },
    { key: "attention", icon: "warning-sign", count: attention.length, action: () => { setView("attention"); setHomeSearch(""); } }
  ];
  function navigateTab(event: KeyboardEvent<HTMLButtonElement>, item: HomeView) {
    const offset = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!offset && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const next = event.key === "Home" ? views[0] : event.key === "End" ? views.at(-1)! : views[(views.indexOf(item) + offset + views.length) % views.length];
    setView(next); document.getElementById(`workflow-home-tab-${next}`)?.focus();
  }
  const library = <WorkflowLineageResourceLibrary key={resourceKind} initialKind={resourceKind} nodes={nodes} preferredNodeIds={preferredNodeIds} query={homeSearch} loading={loading} disabled={disabled} i18n={i18n} onOpen={onOpenResource} />;
  return <section className={`workflow-lineage-app workflow-lineage-official workflow-lineage-home workflow-home-dashboard${view === "processes" && editingWorkflow ? " is-editing-workflow" : ""}`} aria-label={i18n.t("workflowLineage.title")} aria-busy={loading || workshopAppsLoading}>
    <WorkflowLineageHomeContextSlots i18n={i18n} />
    {notice ? <Callout className="workflow-lineage-notice" intent="primary"><span>{notice}</span><Button aria-label={i18n.t("common.cancel")} icon="cross" minimal onClick={onNoticeDismiss} small /></Callout> : null}
    <main className="workflow-lineage-home-shell">
      <header className="workflow-home-heading">
        <div><span className="workflow-home-project"><Icon icon="folder-open" />{workspaceLabel}</span><h1>{i18n.t("workflowLineage.title")}</h1><p>{i18n.t("workflowLineage.home.dashboardSubtitle")}</p></div>
        <div className="workflow-home-heading-actions">
          <Button icon="history" disabled={disabled} onClick={onOpenHistory}>
            {i18n.t("workflowLineage.runHistory.title")}
          </Button>
          <Button
            className="workflow-lineage-home-new"
            icon={available ? "data-lineage" : "add"}
            intent="primary"
            disabled={disabled}
            onClick={available ? onOpenGraph : onNewWorkflow}
          >
            {i18n.t(available ? "workflowLineage.home.openGraph" : "workflowLineage.home.startBlankGraph")}
          </Button>
        </div>
      </header>
      <div className="workflow-home-metrics">
        {metrics.map(metric => <button type="button" key={metric.key} onClick={metric.action} disabled={disabled}>
          <span><Icon icon={metric.icon as never} />{i18n.t(`workflowLineage.home.metric.${metric.key}` as never)}</span><strong>{loading || (metric.key === "applications" && (workshopAppsLoading || workshopAppsFailed)) ? "—" : i18n.number(metric.count)}</strong><small>{i18n.t(`workflowLineage.home.metricHint.${metric.key}` as never)}</small>
        </button>)}
      </div>
      <div className="workflow-home-command-bar">
        <div className="workflow-home-view-tabs" role="tablist" aria-label={i18n.t("workflowLineage.title")}>
          {views.map(item => <button type="button" role="tab" id={`workflow-home-tab-${item}`} aria-controls="workflow-home-content" aria-selected={view === item} tabIndex={view === item ? 0 : -1} key={item} className={view === item ? "active" : ""} onClick={() => setView(item)} onKeyDown={event => navigateTab(event, item)}>{i18n.t(`workflowLineage.home.view.${item}` as never)}{item === "attention" && attention.length ? <Tag minimal>{i18n.number(attention.length)}</Tag> : null}</button>)}
        </div>
        {view !== "processes" ? <InputGroup aria-label={i18n.t("workflowLineage.workspace.search")} leftIcon="search" onChange={event => setHomeSearch(event.currentTarget.value)} placeholder={i18n.t("workflowLineage.workspace.search")} value={homeSearch} /> : null}
      </div>
      {view === "processes" ? <div id="workflow-home-content" role="tabpanel" aria-labelledby="workflow-home-tab-processes"><Suspense fallback={<WorkflowLineageLoading workspace label={`${i18n.t("common.loading")} ${i18n.t("workflowLineage.title")}`} />}><LazyWorkflowCatalog projectId={currentProjectId} actorKey={actorKey} nodes={nodes} i18n={i18n} onEditingChange={setEditingWorkflow} /></Suspense></div> : <div className={`workflow-home-columns${view === "overview" ? " is-overview" : ""}`} id="workflow-home-content" role="tabpanel" aria-labelledby={`workflow-home-tab-${view}`}>
        <div className="workflow-home-primary">
          {view === "overview" ? <>
            <section className="workflow-home-applications" aria-label={i18n.t("workflowLineage.home.metric.applications")}>
              <header><div><h2>{i18n.t("workflowLineage.home.metric.applications")}</h2><p>{i18n.t("workflowLineage.home.applicationsHint")}</p></div><Tag minimal>{workshopAppsLoading || workshopAppsFailed ? "—" : i18n.number(workshopApps.length)}</Tag></header>
              {workshopAppsLoading ? <div className="workflow-home-application-loading" role="status" aria-busy="true" aria-label={i18n.t("status.loading")}><span /><span /><span /></div> : workshopAppsFailed ? <Callout className="workflow-home-applications-error" intent="warning"><p role="alert">{i18n.t("workflowLineage.home.applicationsLoadFailed")}</p><Button icon="refresh" onClick={onRetryWorkshopApps}>{i18n.t("workflowLineage.marketplace.retry")}</Button></Callout> : visibleApps.length ? <div className="workflow-lineage-home-workshop-grid">{visibleApps.map(app => <button type="button" className="workflow-lineage-home-workshop-card" title={app.title} key={app.applicationId} disabled={disabled} onClick={() => onOpenWorkshop(app.producerAppId)}>
                <div className="workflow-home-app-copy"><span className="workflow-home-app-category"><Icon icon="application" />{i18n.t("workshop.title")}</span><h3>{app.title}</h3><p>{app.description || i18n.t("workflowLineage.home.workshopApplicationFallback")}</p><small>{i18n.t("workflowLineage.home.workshopApplicationResources", { objects: i18n.number(app.counts.objectTypes), actions: i18n.number(app.counts.actionTypes), widgets: i18n.number(app.counts.widgets) })}</small><span className="workflow-home-app-open">{i18n.t("workflowLineage.home.open")}<Icon icon="arrow-right" /></span></div>
                <WorkflowLineageApplicationPreview nodeId={appNodeId(app.producerAppId)} nodes={nodes} edges={edges} />
              </button>)}</div> : <div className="workflow-home-empty"><Icon icon="application" /><strong>{i18n.t(terms.length ? "workflowLineage.home.noMatchingWorkshopApplications" : "workflowLineage.home.noWorkshopApplications")}</strong><p>{i18n.t("workflowLineage.home.startBlankGraphHint")}</p></div>}
            </section>
            {available ? <section className="workflow-home-saved"><h2>{i18n.t("workflowLineage.home.savedGraph")}</h2><button type="button" className="workflow-lineage-home-saved-card" onClick={onOpenGraph}><Icon icon="diagram-tree" /><span><strong>{title}</strong><small>{workspaceLabel}</small></span><Icon icon="arrow-right" /></button></section> : null}
            {terms.length ? library : <section className="workflow-home-resource-start"><Icon icon="graph" /><div><h2>{i18n.t("workflowLineage.workspace.resources")}</h2><p>{i18n.t("workflowLineage.home.resourcesStartHint")}</p></div><Button onClick={() => browseResources()} disabled={disabled}>{i18n.t("workflowLineage.home.view.resources")}</Button></section>}
          </> : view === "resources" ? library : <section className="workflow-home-attention"><h2>{i18n.t("workflowLineage.home.view.attention")}</h2><p>{i18n.t("workflowLineage.home.attentionHint")}</p>{loading ? <div className="workflow-home-application-loading" role="status" aria-busy="true" aria-label={i18n.t("status.loading")}><span /><span /><span /></div> : visibleAttention.map(node => <button type="button" key={node.id} onClick={() => onOpenResource(node)} disabled={disabled}><Icon icon="warning-sign" /><span><strong>{node.label}</strong><small>{node.subtitle}</small></span><Tag minimal intent={node.status === "blocked" ? "danger" : "warning"}>{i18n.t(statusLabels[node.status])}</Tag><Icon icon="chevron-right" /></button>)}{!loading && !visibleAttention.length ? <div className="workflow-home-empty"><Icon icon="tick-circle" /><p>{i18n.t("workflowLineage.home.noAttention")}</p></div> : null}</section>}
        </div>
        <aside className="workflow-home-secondary">
          <section className="workflow-home-shortcuts"><h2>{i18n.t("workflowLineage.home.quickActions")}</h2><button type="button" onClick={() => browseResources()} disabled={disabled}><Icon icon="diagram-tree" /><span><strong>{i18n.t("workflowLineage.home.exploreDependencies")}</strong><small>{i18n.t("workflowLineage.home.exploreHint")}</small></span><Icon icon="arrow-right" /></button><button type="button" onClick={onOpenHistory} disabled={disabled}><Icon icon="history" /><span><strong>{i18n.t("workflowLineage.runHistory.title")}</strong><small>{i18n.t("workflowLineage.home.historyHint")}</small></span><Icon icon="arrow-right" /></button></section>
          <section className="workflow-home-health"><h2>{i18n.t("workflowLineage.home.resourceStatus")}</h2>{(["ready", "partial", "blocked", "draft"] as const).map(status => <div key={status}><span className={`workflow-home-status-dot ${status}`} /><span>{i18n.t(statusLabels[status])}</span><strong>{loading ? "—" : i18n.number(nodes.filter(node => node.status === status).length)}</strong></div>)}<p>{i18n.t("workflowLineage.home.statusHint")}</p></section>
        </aside>
      </div>}
    </main>
  </section>;
}
