import { Button, Callout, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useState } from "react";
import type { PlatformApplicationSummary } from "#shared/applications";
import type { I18nApi } from "../../../i18n";
import { WorkflowLineageHomeContextSlots } from "../panels/WorkflowLineageContextSlots";

export function WorkflowLineageHome({
  available,
  currentProjectId,
  i18n,
  loading,
  notice,
  title,
  workshopApps,
  workshopAppsLoading,
  workspaceLabel,
  onNewWorkflow,
  onNoticeDismiss,
  onOpenGraph,
  onOpenWorkshop
}: {
  available: boolean;
  currentProjectId: string | null;
  i18n: I18nApi;
  loading: boolean;
  notice: string | null;
  title: string;
  workshopApps: PlatformApplicationSummary[];
  workshopAppsLoading: boolean;
  workspaceLabel: string;
  onNewWorkflow: () => void;
  onNoticeDismiss: () => void;
  onOpenGraph: () => void;
  onOpenWorkshop: (draftId: string) => void;
}) {
  const [homeSearch, setHomeSearch] = useState("");
  const normalizedSearch = homeSearch.trim().toLocaleLowerCase();
  const visibleWorkshopApps = workshopApps.filter((app) => !normalizedSearch || [
    app.title,
    app.description,
    app.publishedBy
  ].join(" ").toLocaleLowerCase().includes(normalizedSearch));

  return (
    <section className="workflow-lineage-app workflow-lineage-official workflow-lineage-home" aria-label={i18n.t("workflowLineage.title")}>
      <WorkflowLineageHomeContextSlots i18n={i18n} />

      {notice ? (
        <Callout className="workflow-lineage-notice" intent="primary">
          <span>{notice}</span>
          <Button aria-label={i18n.t("common.cancel")} icon="cross" minimal onClick={onNoticeDismiss} small />
        </Callout>
      ) : null}

      <main className="workflow-lineage-home-shell">
        <header className="workflow-lineage-home-toolbar">
          <InputGroup
            aria-label={i18n.t("workflowLineage.home.searchWorkshopApplications")}
            fill
            large
            leftIcon="search"
            onChange={(event) => setHomeSearch(event.currentTarget.value)}
            placeholder={i18n.t("workflowLineage.home.searchWorkshopApplicationsPlaceholder")}
            value={homeSearch}
          />
          <Button
            className="workflow-lineage-home-new"
            disabled={loading || !currentProjectId || available}
            icon="add"
            intent="primary"
            large
            onClick={onNewWorkflow}
            text={i18n.t("workflowLineage.home.startBlankGraph")}
            title={available ? i18n.t("workflowLineage.home.singleWorkflowPerProject") : undefined}
          />
        </header>

        <section className="workflow-lineage-home-workshop" aria-label={i18n.t("workflowLineage.home.workshopApplications")}>
          <header>
            <div>
              <h1>{i18n.t("workflowLineage.home.workshopApplications")}</h1>
              <p>{i18n.t("workflowLineage.home.workshopApplicationsDescription")}</p>
            </div>
            <Tag minimal>{i18n.number(workshopApps.length)}</Tag>
          </header>
          {workshopAppsLoading ? (
            <div className="workflow-lineage-home-loading"><Icon icon="refresh" />{i18n.t("status.loading")}</div>
          ) : visibleWorkshopApps.length ? (
            <div className="workflow-lineage-home-workshop-grid">
              {visibleWorkshopApps.map((app) => (
                <button
                  className="workflow-lineage-home-workshop-card"
                  key={app.applicationId}
                  onClick={() => onOpenWorkshop(app.producerAppId)}
                  type="button"
                >
                  <span className="workflow-lineage-home-workshop-icon"><Icon icon="application" /></span>
                  <span className="workflow-lineage-home-workshop-copy">
                    <strong>{app.title}</strong>
                    <small>{app.description || i18n.t("workflowLineage.home.workshopApplicationFallback")}</small>
                    <span>{i18n.t("workflowLineage.home.workshopApplicationResources", {
                      objects: i18n.number(app.counts.objectTypes),
                      actions: i18n.number(app.counts.actionTypes),
                      widgets: i18n.number(app.counts.widgets)
                    })}</span>
                  </span>
                  <Icon icon="chevron-right" />
                </button>
              ))}
            </div>
          ) : (
            <div className="workflow-lineage-home-empty">
              <Icon icon={normalizedSearch ? "search" : "application"} />
              <strong>{i18n.t(normalizedSearch
                ? "workflowLineage.home.noMatchingWorkshopApplications"
                : "workflowLineage.home.noWorkshopApplications")}</strong>
              <span>{i18n.t("workflowLineage.home.startBlankGraphHint")}</span>
            </div>
          )}
        </section>

        {available ? (
          <section className="workflow-lineage-home-saved" aria-label={i18n.t("workflowLineage.home.savedGraph")}>
            <header><h2>{i18n.t("workflowLineage.home.savedGraph")}</h2></header>
            <button className="workflow-lineage-home-saved-card" onClick={onOpenGraph} type="button">
              <Icon icon="diagram-tree" />
              <span><strong>{title}</strong><small>{workspaceLabel}</small></span>
              <span className="workflow-lineage-home-saved-open">{i18n.t("workflowLineage.home.open")}<Icon icon="arrow-right" /></span>
            </button>
          </section>
        ) : null}
      </main>
    </section>
  );
}
