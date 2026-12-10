import { Button, Callout, Icon, Intent, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  OntologyWorkingState,
  OntologyWorkingStateHistoryResponse,
  OntologyWorkingStateMergeChecks,
  OntologyWorkingStatePreviewStatusResponse
} from "#shared/ontology";
import { ontologyScopedResourceKey } from "#shared/ontology";
import { useI18n } from "../../../i18n/context";
import { apiGet } from "../../../shared/api";
import { withProjectIdQuery, withProjectResourceQuery } from "../../../shared/project-query";
import type { FoundryConfigDraftRecord } from "../../../shared/types";
import {
  humanizeProposalEventType,
  proposalChangelogRows,
  proposalPreviewRows,
  proposalWorkspaceOverview,
  type ProposalHistoryGroup,
  type ProposalWorkspaceTab
} from "./ProposalWorkspaceModel";
import "./ProposalWorkspacePanels.css";

export function ProposalWorkspaceNavigation({
  activeTab,
  completed,
  disabled,
  onTabChange
}: {
  activeTab: ProposalWorkspaceTab;
  completed?: boolean;
  disabled?: boolean;
  onTabChange: (tab: ProposalWorkspaceTab) => void;
}) {
  const i18n = useI18n();
  const tabs: Array<{ id: ProposalWorkspaceTab; icon: "dashboard" | "eye-open" | "changes" | "history"; label: string }> = [
    { id: "overview", icon: "dashboard", label: i18n.t("reviewChanges.workspace.overview") },
    { id: "preview", icon: "eye-open", label: i18n.t("reviewChanges.workspace.previewStatus") },
    { id: "review", icon: "changes", label: i18n.t("reviewChanges.workspace.reviewChanges") },
    { id: "changelog", icon: "history", label: i18n.t("reviewChanges.workspace.changelog") }
  ];
  return (
    <nav aria-label={i18n.t("reviewChanges.workspace.navigation")} className="proposal-workspace-navigation" role="tablist">
      {tabs.filter((tab) => !completed || tab.id === "overview" || tab.id === "changelog").map((tab) => (
        <Button
          active={activeTab === tab.id}
          className="proposal-workspace-navigation__button"
          disabled={disabled}
          icon={tab.icon}
          key={tab.id}
          minimal
          onClick={() => onTabChange(tab.id)}
          role="tab"
          aria-selected={activeTab === tab.id}
          text={tab.label}
        />
      ))}
    </nav>
  );
}

export function ProposalWorkspacePanel({
  activeTab,
  drafts,
  projectId,
  workingStates
}: {
  activeTab: Exclude<ProposalWorkspaceTab, "review">;
  drafts: FoundryConfigDraftRecord[];
  projectId?: string;
  workingStates: OntologyWorkingState[];
}) {
  if (activeTab === "overview") {
    return <ProposalOverview drafts={drafts} workingStates={workingStates} />;
  }
  if (activeTab === "preview") {
    return <ProposalPreview projectId={projectId} workingStates={workingStates} />;
  }
  return <ProposalChangelog projectId={projectId} workingStates={workingStates} />;
}

function ProposalOverview({
  drafts,
  workingStates
}: {
  drafts: FoundryConfigDraftRecord[];
  workingStates: OntologyWorkingState[];
}) {
  const i18n = useI18n();
  const overview = useMemo(() => proposalWorkspaceOverview(drafts, workingStates), [drafts, workingStates]);
  const status = workingStates.length === 1 ? workingStates[0]?.phase : undefined;
  const completed = status === "published" || status === "rejected";
  const positive = completed ? status === "published" : overview.readyToMerge;
  return (
    <div className="proposal-workspace-body">
      <section className="proposal-workspace-intro">
        <div>
          <span className="proposal-workspace-eyebrow">{i18n.t("reviewChanges.workspace.proposal")}</span>
          <h3>{workingStates[0]?.title ?? drafts[0]?.title ?? i18n.t("reviewChanges.title")}</h3>
          <p>{i18n.t("reviewChanges.workspace.overviewDescription")}</p>
        </div>
        <Tag
          icon={positive ? "endorsed" : "shield"}
          intent={positive ? Intent.SUCCESS : Intent.WARNING}
          large
        >
          {completed ? phaseLabel(status, i18n) : i18n.t(positive ? "reviewChanges.mergeReady" : "reviewChanges.mergeBlocked")}
        </Tag>
      </section>
      <section className="proposal-workspace-stats" aria-label={i18n.t("reviewChanges.workspace.summary")}>
        <ProposalStat label={i18n.t("reviewChanges.workspace.changeSets")} value={i18n.number(overview.proposals)} />
        <ProposalStat label={i18n.t("reviewChanges.workspace.affectedResources")} value={i18n.number(overview.affectedResources)} />
        <ProposalStat
          label={i18n.t("reviewChanges.workspace.approvals")}
          value={`${i18n.number(overview.approvedReviews)} / ${i18n.number(overview.requiredApprovals)}`}
        />
        <ProposalStat label={i18n.t("reviewChanges.workspace.pendingTasks")} value={i18n.number(overview.pendingApprovalTasks)} />
      </section>
      <section className="proposal-workspace-card proposal-workspace-people">
        <h4>{i18n.t("reviewChanges.workspace.ownership")}</h4>
        <dl>
          <div><dt>{i18n.t("reviewChanges.workspace.authors")}</dt><dd>{overview.authors.join(", ") || i18n.t("reviewChanges.workspace.noneRecorded")}</dd></div>
          <div><dt>{i18n.t("reviewChanges.workspace.reviewers")}</dt><dd>{overview.reviewers.join(", ") || i18n.t("reviewChanges.workspace.noneRecorded")}</dd></div>
          <div><dt>{i18n.t("reviewChanges.workspace.lastUpdated")}</dt><dd>{formatDate(overview.latestUpdatedAt, i18n.locale, i18n.t("reviewChanges.workspace.noneRecorded"))}</dd></div>
        </dl>
      </section>
      {workingStates.length ? workingStates.map((workingState) => (
        <WorkingStateOverview key={workingState.workingStateId} workingState={workingState} />
      )) : (
        <Callout icon="time" title={i18n.t("reviewChanges.workspace.noWorkingStateTitle")}>
          {i18n.t("reviewChanges.workspace.noWorkingStateDescription")}
        </Callout>
      )}
    </div>
  );
}

function ProposalStat({ label, value }: { label: string; value: string }) {
  return <div><strong>{value}</strong><span>{label}</span></div>;
}

function WorkingStateOverview({ workingState }: { workingState: OntologyWorkingState }) {
  const i18n = useI18n();
  const checks: Array<{ key: keyof Omit<OntologyWorkingStateMergeChecks, "ready">; label: string }> = [
    { key: "projectPermissioning", label: i18n.t("reviewChanges.workspace.check.projectPermissioning") },
    { key: "conflicts", label: i18n.t("reviewChanges.workspace.check.conflicts") },
    { key: "validation", label: i18n.t("reviewChanges.workspace.check.validation") },
    { key: "schemaMigrations", label: i18n.t("reviewChanges.workspace.check.schemaMigrations") },
    { key: "approvals", label: i18n.t("reviewChanges.workspace.check.approvals") }
  ];
  return (
    <article className="proposal-workspace-card proposal-working-state">
      <header>
        <div><h4>{workingState.title}</h4><code>{workingState.workingStateId}</code></div>
        <Tag minimal intent={workingState.mergeChecks.ready ? Intent.SUCCESS : Intent.WARNING}>
          {phaseLabel(workingState.phase, i18n)}
        </Tag>
      </header>
      <dl className="proposal-working-state__versions">
        <div><dt>{i18n.t("reviewChanges.workspace.baseVersion")}</dt><dd>{workingState.baseVersion}</dd></div>
        <div><dt>{i18n.t("reviewChanges.workspace.currentVersion")}</dt><dd>{workingState.currentVersion}</dd></div>
        <div><dt>{i18n.t("reviewChanges.workspace.workingVersion")}</dt><dd>{workingState.workingVersion}</dd></div>
        <div><dt>{i18n.t("reviewChanges.workspace.revision")}</dt><dd>{i18n.number(workingState.revision)}</dd></div>
      </dl>
      <div className="proposal-merge-checks">
        {checks.map((check) => {
          const status = workingState.mergeChecks[check.key];
          return (
            <span className={`is-${status}`} key={check.key}>
              <Icon icon={status === "passed" ? "tick-circle" : status === "failed" ? "error" : "time"} />
              <b>{check.label}</b>
              <small>{i18n.t(`reviewChanges.workspace.check.${status}`)}</small>
            </span>
          );
        })}
      </div>
    </article>
  );
}

function ProposalPreview({ projectId, workingStates }: { projectId?: string; workingStates: OntologyWorkingState[] }) {
  const i18n = useI18n();
  const { errorCount, loading, canRefresh, refresh, statusByWorkingState } = useProposalPreviewStatus(projectId, workingStates);
  const rows = useMemo(
    () => proposalPreviewRows(workingStates, statusByWorkingState, projectId),
    [projectId, statusByWorkingState, workingStates]
  );
  const missingCount = rows.filter((row) => row.indexEvidence === "missing").length;
  const unavailableCount = rows.filter((row) => row.indexEvidence === "unavailable").length;
  const providerUnavailable = [...statusByWorkingState.values()].some((status) => status.reason === "provider_unavailable");
  return (
    <div className="proposal-workspace-body">
      <section className="proposal-workspace-intro proposal-workspace-intro--preview">
        <div>
          <span className="proposal-workspace-eyebrow">{i18n.t("reviewChanges.workspace.previewStatus")}</span>
          <h3>{i18n.t("reviewChanges.workspace.previewTitle")}</h3>
          <p>{i18n.t("reviewChanges.workspace.previewDescription")}</p>
        </div>
        <Button
          className="proposal-preview-refresh"
          icon="refresh"
          small
          disabled={!canRefresh || loading}
          onClick={refresh}
          text={i18n.t("common.refresh")}
        />
      </section>
      {loading ? <div className="proposal-workspace-loading"><Spinner size={24} />{i18n.t("reviewChanges.workspace.loadingPreview")}</div> : null}
      {!loading && errorCount ? (
        <Callout icon="warning-sign" intent={Intent.WARNING} title={i18n.t("reviewChanges.workspace.previewPartialTitle")}>
          {i18n.t("reviewChanges.workspace.previewPartialDescription", { count: i18n.number(errorCount) })}
        </Callout>
      ) : null}
      {!loading && unavailableCount ? (
        <Callout icon="info-sign" intent={Intent.WARNING} title={i18n.t("reviewChanges.workspace.previewUnavailableTitle")}>
          {i18n.t(providerUnavailable
            ? "reviewChanges.workspace.previewProviderUnavailable"
            : "reviewChanges.workspace.previewUnavailableDescription")}
        </Callout>
      ) : null}
      {!loading && missingCount ? (
        <Callout icon="warning-sign" intent={Intent.WARNING} title={i18n.t("reviewChanges.workspace.previewIncompleteTitle")}>
          {i18n.t("reviewChanges.workspace.previewIncompleteDescription", { count: i18n.number(missingCount) })}
        </Callout>
      ) : null}
      {!loading && rows.length ? (
        <section className="proposal-preview-list" aria-label={i18n.t("reviewChanges.workspace.previewResources")}>
          {rows.map((row) => (
            <article key={JSON.stringify([row.workingStateId, ontologyScopedResourceKey(row.resource)])}>
              <span className="proposal-preview-list__icon"><Icon icon="cube" /></span>
              <div>
                <strong>{row.resource.label ?? row.resource.id}</strong>
                <small>{row.resource.id} · {row.branchId ?? i18n.t("reviewChanges.workspace.defaultBranch")}</small>
                {row.resource.projectId && row.resource.projectId !== projectId ? <small>{row.resource.projectId}</small> : null}
                {row.resource.resourceId ? <small>{row.resource.resourceId}</small> : null}
                {row.catalogRevision ? <small>{i18n.t("reviewChanges.workspace.catalogRevision")}: {row.catalogRevision}</small> : null}
              </div>
              <div className="proposal-preview-list__statuses">
                <Tag minimal intent={row.validation === "passed" ? Intent.SUCCESS : row.validation === "failed" ? Intent.DANGER : Intent.WARNING}>
                  {i18n.t(`reviewChanges.workspace.validation.${row.validation}`)}
                </Tag>
                <Tag
                  icon={previewEvidencePresentation[row.indexEvidence].icon}
                  intent={previewEvidencePresentation[row.indexEvidence].intent}
                  minimal
                >
                  {i18n.t(previewEvidencePresentation[row.indexEvidence].label)}
                </Tag>
              </div>
            </article>
          ))}
        </section>
      ) : !loading ? (
        <Callout icon="cube" title={i18n.t("reviewChanges.workspace.noPreviewResourcesTitle")}>
          {i18n.t("reviewChanges.workspace.noPreviewResourcesDescription")}
        </Callout>
      ) : null}
    </div>
  );
}

const previewEvidencePresentation = {
  ready: { icon: "tick-circle", intent: Intent.SUCCESS, label: "reviewChanges.workspace.indexEvidenceReady" },
  indexing: { icon: "time", intent: Intent.PRIMARY, label: "detail.indexing" },
  missing: { icon: "warning-sign", intent: Intent.WARNING, label: "reviewChanges.workspace.indexEvidenceMissing" },
  failed: { icon: "error", intent: Intent.DANGER, label: "reviewChanges.workspace.indexEvidenceFailed" },
  unavailable: { icon: "help", intent: Intent.NONE, label: "reviewChanges.workspace.indexEvidenceUnavailable" },
  not_applicable: { icon: "help", intent: Intent.NONE, label: "reviewChanges.workspace.indexEvidenceNotApplicable" }
} as const;

const emptyPreviewStatuses = new Map<string, OntologyWorkingStatePreviewStatusResponse>();

function useProposalPreviewStatus(projectId: string | undefined, workingStates: OntologyWorkingState[]) {
  const [refreshCount, setRefreshCount] = useState(0);
  const [completed, setCompleted] = useState<{
    key: string;
    statuses: Map<string, OntologyWorkingStatePreviewStatusResponse>;
    errorCount: number;
  }>();
  const requests = workingStates.flatMap((state) => {
    const scope = state.projectId || projectId;
    if (!scope) return [];
    return [{
      id: state.workingStateId,
      revision: state.revision,
      path: withProjectResourceQuery(
        `/api/ontology/working-states/${encodeURIComponent(state.workingStateId)}/preview-status`,
        scope, state.resourceId, state.resourceType, state.branchId
      )
    }];
  });
  const key = JSON.stringify([requests, refreshCount]);
  useEffect(() => {
    if (!requests.length) return;
    const controller = new AbortController();
    void Promise.allSettled(requests.map(async ({ id, path }) => {
      const response = await apiGet<OntologyWorkingStatePreviewStatusResponse>(path, { signal: controller.signal });
      return [id, response] as const;
    })).then((results) => {
      if (controller.signal.aborted) return;
      setCompleted({
        key,
        statuses: new Map(results.flatMap((result) => result.status === "fulfilled" ? [result.value] : [])),
        errorCount: results.filter((result) => result.status === "rejected").length
      });
    });
    return () => controller.abort();
  }, [key]);
  const result = completed?.key === key ? completed : undefined;
  return {
    canRefresh: requests.length > 0,
    refresh: () => setRefreshCount((count) => count + 1),
    loading: requests.length > 0 && !result,
    errorCount: result?.errorCount ?? 0,
    statusByWorkingState: result?.statuses ?? emptyPreviewStatuses
  };
}

function ProposalChangelog({ projectId, workingStates }: { projectId?: string; workingStates: OntologyWorkingState[] }) {
  const i18n = useI18n();
  const { errorCount, groups, loading } = useProposalHistory(projectId, workingStates);
  const rows = useMemo(() => proposalChangelogRows(groups), [groups]);
  return (
    <div className="proposal-workspace-body">
      <section className="proposal-workspace-intro">
        <div>
          <span className="proposal-workspace-eyebrow">{i18n.t("reviewChanges.workspace.changelog")}</span>
          <h3>{i18n.t("reviewChanges.workspace.changelogTitle")}</h3>
          <p>{i18n.t("reviewChanges.workspace.changelogDescription")}</p>
        </div>
      </section>
      {loading ? <div className="proposal-workspace-loading"><Spinner size={24} />{i18n.t("reviewChanges.workspace.loadingHistory")}</div> : null}
      {!loading && errorCount ? (
        <Callout icon="warning-sign" intent={Intent.WARNING} title={i18n.t("reviewChanges.workspace.partialHistoryTitle")}>
          {i18n.t("reviewChanges.workspace.partialHistoryDescription", { count: i18n.number(errorCount) })}
        </Callout>
      ) : null}
      {!loading && rows.length ? (
        <ol className="proposal-changelog">
          {rows.map((row) => (
            <li key={`${row.workingStateId}:${row.eventId}`}>
              <span className="proposal-changelog__marker"><Icon icon="dot" /></span>
              <div>
                <header><strong>{humanizeProposalEventType(row.eventType)}</strong><time>{formatDate(row.createdAt, i18n.locale, row.createdAt)}</time></header>
                <p>{row.workingStateTitle} · {row.actor ?? i18n.t("reviewChanges.workspace.systemActor")}</p>
                <code>{row.eventType}</code>
                {typeof row.payload.ontologyVersionId === "string" ? <p><code>{row.payload.ontologyVersionId}</code></p>
                  : typeof row.payload.publishedVersion === "string" ? <p><code>{row.payload.publishedVersion}</code></p> : null}
              </div>
            </li>
          ))}
        </ol>
      ) : !loading ? (
        <Callout icon="history" title={i18n.t("reviewChanges.workspace.noHistoryTitle")}>
          {i18n.t("reviewChanges.workspace.noHistoryDescription")}
        </Callout>
      ) : null}
    </div>
  );
}

function useProposalHistory(projectId: string | undefined, workingStates: OntologyWorkingState[]) {
  const [groups, setGroups] = useState<ProposalHistoryGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorCount, setErrorCount] = useState(0);
  const stateKey = workingStates.map((state) => `${state.workingStateId}:${state.revision}:${state.branchId ?? ""}`).join("|");
  useEffect(() => {
    if (!projectId || !workingStates.length) {
      setGroups([]);
      setErrorCount(0);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setErrorCount(0);
    void Promise.allSettled(workingStates.map(async (workingState) => {
      const path = withProjectIdQuery(
        `/api/ontology/working-states/${encodeURIComponent(workingState.workingStateId)}/history?limit=200`,
        projectId,
        workingState.phase === "published" || workingState.phase === "rejected" ? undefined : workingState.branchId
      );
      const response = await apiGet<OntologyWorkingStateHistoryResponse>(path, { signal: controller.signal });
      return {
        workingStateId: workingState.workingStateId,
        workingStateTitle: workingState.title,
        events: response.events
      } satisfies ProposalHistoryGroup;
    })).then((results) => {
      if (controller.signal.aborted) return;
      setGroups(results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []));
      setErrorCount(results.filter((result) => result.status === "rejected").length);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [projectId, stateKey]);
  return { errorCount, groups, loading };
}

function phaseLabel(phase: OntologyWorkingState["phase"], i18n: ReturnType<typeof useI18n>): string {
  return i18n.t(`reviewChanges.workspace.phase.${phase}`);
}

function formatDate(value: string | undefined, locale: string, fallback: string): string {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
