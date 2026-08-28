import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import { withProjectIdQuery } from "../../../shared/project-query";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  LogicEvalRunsResponse,
  LogicRegistryResponse,
  LogicRunsResponse,
  PlatformAuthSessionResponse,
  SectionId
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { loadCompleteControlPanelApprovalDirectory } from "../shared/approvals";
import { compactDateTimeLabel, serviceAccountErrorMessage, upsertApproval } from "../shared/utils";

type LogicGovernanceFilter = "all" | "blocked" | "failed" | "review" | "published" | "evals";

type LogicGovernanceRow = {
  detail: string;
  icon: IconName;
  id: string;
  owner: string;
  searchText: string;
  status: string;
  tags: string[];
  title: string;
  type: "function" | "run" | "eval" | "gap";
  updatedAt?: string;
};

function localizedText(value: unknown, fallback: string): string {
  if (typeof value === "string" && value.trim()) return value;
  if (value && typeof value === "object" && "default" in value) {
    const text = (value as { default?: unknown }).default;
    if (typeof text === "string" && text.trim()) return text;
  }
  return fallback;
}

function statusIntent(status: string): Intent {
  if (status === "stable" || status === "completed" || status === "passing" || status === "active") return Intent.SUCCESS;
  if (status === "blocked" || status === "failed" || status === "failing") return Intent.DANGER;
  if (status === "preview" || status === "beta" || status === "running" || status === "queued") return Intent.WARNING;
  return Intent.NONE;
}

function rowRank(row: LogicGovernanceRow): number {
  if (row.status === "blocked" || row.status === "failed" || row.status === "failing") return 0;
  if (row.type === "gap") return 1;
  if (row.tags.includes("approval_required") || row.tags.includes("proposal_required")) return 2;
  return 3;
}

export function ControlPanelLogicGovernance({
  authSession,
  projectId,
  onNavigate
}: {
  authSession: PlatformAuthSessionResponse | null;
  projectId?: string | null;
  onNavigate: (section: SectionId) => void;
}) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [registry, setRegistry] = useState<LogicRegistryResponse | null>(null);
  const [runs, setRuns] = useState<LogicRunsResponse | null>(null);
  const [evalRuns, setEvalRuns] = useState<LogicEvalRunsResponse | null>(null);
  const [approvals, setApprovals] = useState<ControlPanelApprovalRecord[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<LogicGovernanceFilter>("all");
  const [loading, setLoading] = useState(false);
  const [creatingApprovalRowId, setCreatingApprovalRowId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadLogic = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [registryResponse, runsResponse, evalRunsResponse, approvalsResponse] = await Promise.all([
        apiGet<LogicRegistryResponse>(withProjectIdQuery("/api/logic/functions", projectId)),
        apiGet<LogicRunsResponse>(withProjectIdQuery("/api/logic/runs?limit=50", projectId)),
        apiGet<LogicEvalRunsResponse>(withProjectIdQuery("/api/logic/eval-runs?limit=50", projectId)),
        loadCompleteControlPanelApprovalDirectory({ status: "pending", moduleId: "aip-logic" })
      ]);
      setRegistry(registryResponse);
      setRuns(runsResponse);
      setEvalRuns(evalRunsResponse);
      setApprovals(approvalsResponse.items);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.logic.loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [canRead, i18n, projectId]);

  useEffect(() => {
    void loadLogic();
  }, [loadLogic]);

  const rows = useMemo<LogicGovernanceRow[]>(() => {
    const functionRows: LogicGovernanceRow[] = (registry?.functions ?? []).map((definition) => ({
      detail: localizedText(definition.description, definition.id),
      icon: definition.execution.reviewPolicy === "approval_required" ? "endorsed" : "data-lineage",
      id: `function-${definition.id}`,
      owner: definition.projectBinding?.projectId ?? i18n.t("common.notAvailable"),
      searchText: [
        definition.id,
        localizedText(definition.title, definition.id),
        localizedText(definition.description, ""),
        definition.status,
        definition.version,
        definition.execution.defaultMode,
        definition.execution.reviewPolicy,
        definition.execution.auditLevel,
        ...(definition.publication?.surfaces ?? []),
        ...definition.tags,
        ...definition.toolBindings.map((tool) => `${tool.toolboxId} ${tool.toolName} ${tool.permission}`),
        ...definition.actionBindings.map((action) => `${action.actionTypeId} ${action.mode} ${action.reviewPolicy}`)
      ].join(" "),
      status: definition.status,
      tags: [
        definition.version,
        definition.execution.defaultMode,
        definition.execution.reviewPolicy,
        ...(definition.publication?.surfaces ?? [])
      ],
      title: localizedText(definition.title, definition.id),
      type: "function",
      updatedAt: definition.updatedAt
    }));
    const runRows: LogicGovernanceRow[] = (runs?.runs ?? []).map((run) => ({
      detail: run.problems.map((problem) => problem.message).join(" / ") || `${run.mode} / ${run.audit.toolCalls} tool calls`,
      icon: run.proposalRequired ? "manual" : "play",
      id: `run-${run.runId}`,
      owner: run.actor ?? i18n.t("common.notAvailable"),
      searchText: [
        run.runId,
        run.functionId,
        run.status,
        run.mode,
        run.actor,
        run.projectId,
        run.resourceId,
        run.proposalRequired ? "proposal_required review" : "",
        ...run.problems.map((problem) => `${problem.severity} ${problem.code} ${problem.message}`)
      ].filter(Boolean).join(" "),
      status: run.status,
      tags: [run.mode, run.proposalRequired ? "proposal_required" : "audited", `${run.audit.actionProposals} proposals`],
      title: run.functionId,
      type: "run",
      updatedAt: run.completedAt ?? run.startedAt
    }));
    const evalRows: LogicGovernanceRow[] = (evalRuns?.evalRuns ?? []).map((evalRun) => ({
      detail: `${evalRun.summary.passed}/${evalRun.summary.total} passed`,
      icon: "confirm",
      id: `eval-${evalRun.evalRunId}`,
      owner: evalRun.actor ?? i18n.t("common.notAvailable"),
      searchText: [
        evalRun.evalRunId,
        evalRun.suiteId,
        evalRun.functionId,
        evalRun.status,
        evalRun.mode,
        evalRun.actor,
        ...evalRun.problems.map((problem) => `${problem.severity} ${problem.code} ${problem.message}`)
      ].filter(Boolean).join(" "),
      status: evalRun.status,
      tags: [evalRun.mode, evalRun.dryRun ? "dry_run" : "live", `${evalRun.summary.blocked} blocked`],
      title: evalRun.suiteId,
      type: "eval",
      updatedAt: evalRun.completedAt ?? evalRun.startedAt
    }));
    const gapRows: LogicGovernanceRow[] = (registry?.gaps ?? []).map((gap, index) => ({
      detail: gap,
      icon: "issue",
      id: `gap-${index}`,
      owner: i18n.t("aipControl.logic.governance"),
      searchText: gap,
      status: "blocked",
      tags: [i18n.t("aipControl.logic.gap")],
      title: gap,
      type: "gap"
    }));
    return [...functionRows, ...runRows, ...evalRows, ...gapRows]
      .sort((left, right) => rowRank(left) - rowRank(right) || left.title.localeCompare(right.title));
  }, [evalRuns, i18n, registry, runs]);

  const visibleRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "blocked" && row.status !== "blocked") return false;
      if (filter === "failed" && row.status !== "failed" && row.status !== "failing") return false;
      if (filter === "review" && !/approval_required|proposal_required|review/i.test(row.searchText)) return false;
      if (filter === "published" && row.type !== "function") return false;
      if (filter === "evals" && row.type !== "eval") return false;
      return !normalizedQuery || row.searchText.toLowerCase().includes(normalizedQuery);
    });
  }, [filter, query, rows]);

  const blockedCount = rows.filter((row) => row.status === "blocked").length;
  const failedCount = rows.filter((row) => row.status === "failed" || row.status === "failing").length;
  const reviewCount = rows.filter((row) => /approval_required|proposal_required|review/i.test(row.searchText)).length;
  const publishedCount = registry?.functions.filter((definition) => definition.publication?.surfaces.length).length ?? 0;
  const pendingApprovalsByRowId = useMemo(() => new Set(approvals
    .filter((approval) => approval.status === "pending")
    .map((approval) => approval.payload?.logicGovernanceRowId)
    .filter((logicGovernanceRowId): logicGovernanceRowId is string => typeof logicGovernanceRowId === "string")), [approvals]);

  function canRequestLogicApproval(row: LogicGovernanceRow): boolean {
    return row.status === "blocked"
      || row.status === "failed"
      || row.status === "failing"
      || row.tags.includes("approval_required")
      || row.tags.includes("proposal_required")
      || /review/i.test(row.searchText);
  }

  async function requestLogicApproval(row: LogicGovernanceRow) {
    if (!canRead || !canRequestLogicApproval(row) || pendingApprovalsByRowId.has(row.id)) return;
    setCreatingApprovalRowId(row.id);
    setError(null);
    setMessage(null);
    try {
      const body: ControlPanelApprovalCreateRequest = {
        moduleId: "aip-logic",
        title: i18n.t("aipControl.logic.approvalTitle", { title: row.title }),
        requestedBy: authSession?.user?.username ?? authSession?.principal?.id,
        summary: row.detail,
        notes: [i18n.t("aipControl.logic.approvalNotes", { status: row.status })],
        payload: {
          logicGovernanceRowId: row.id,
          rowType: row.type,
          owner: row.owner,
          status: row.status,
          tags: row.tags,
          title: row.title,
          updatedAt: row.updatedAt
        }
      };
      const response = await apiPost<ControlPanelApprovalResponse>("/api/control-panel/approvals", body);
      setApprovals((current) => upsertApproval(current, response.approval));
      setMessage(i18n.t("aipControl.logic.approvalRequested"));
    } catch (approvalError) {
      setError(serviceAccountErrorMessage(approvalError, i18n.t("aipControl.logic.approvalRequestFailed")));
    } finally {
      setCreatingApprovalRowId(null);
    }
  }

  function downloadLogicGovernanceCsv() {
    const csv = buildLogicGovernanceCsv(visibleRows);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `logic-governance-${dateSlug(new Date())}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.logic.title")}</h1>
            <p>{i18n.t("aipControl.logic.subtitle")}</p>
          </div>
          <div className="aip-control-logic-actions">
            <Button icon="data-lineage" onClick={() => onNavigate("aipLogic")}>{i18n.t("aipControl.logic.openFullPage")}</Button>
            <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadLogic()}>{i18n.t("common.refresh")}</Button>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.logic.permissionTitle")}>
            {i18n.t("aipControl.logic.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.logic.errorTitle")}>{error}</Callout> : null}
        {message ? <Callout intent={Intent.SUCCESS}>{message}</Callout> : null}
        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.logic.metrics")}>
          <div><strong>{registry?.functions.length ?? 0}</strong><span>{i18n.t("aipControl.logic.functions")}</span></div>
          <div><strong>{publishedCount}</strong><span>{i18n.t("aipControl.logic.published")}</span></div>
          <div><strong>{reviewCount}</strong><span>{i18n.t("aipControl.logic.reviewRequired")}</span></div>
          <div><strong>{failedCount + blockedCount}</strong><span>{i18n.t("aipControl.logic.needsAttention")}</span></div>
        </section>
        <Card className="aip-control-logic-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-logic-search">
            <InputGroup id="control-panel-logic-search" leftIcon="search" placeholder={i18n.t("aipControl.logic.searchPlaceholder")} value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.logic.filter")} labelFor="control-panel-logic-filter">
            <HTMLSelect id="control-panel-logic-filter" fill value={filter} onChange={(event) => setFilter(event.currentTarget.value as LogicGovernanceFilter)}>
              <option value="all">{i18n.t("common.all")} ({rows.length})</option>
              <option value="blocked">{i18n.t("aipControl.logic.blocked")} ({blockedCount})</option>
              <option value="failed">{i18n.t("aipControl.logic.failed")} ({failedCount})</option>
              <option value="review">{i18n.t("aipControl.logic.reviewRequired")} ({reviewCount})</option>
              <option value="published">{i18n.t("aipControl.logic.published")} ({publishedCount})</option>
              <option value="evals">{i18n.t("aipControl.logic.evals")} ({evalRuns?.evalRuns.length ?? 0})</option>
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!visibleRows.length} onClick={downloadLogicGovernanceCsv}>
            {i18n.t("aipControl.logic.download")}
          </Button>
        </Card>
        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.logic.queue")}</h2>
              <p>{i18n.t("aipControl.logic.queueDescription")}</p>
            </div>
            <span>{i18n.t("aipControl.logic.visibleCount", { count: visibleRows.length })}</span>
          </header>
          {loading ? (
            <div className="aip-control-logic-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : visibleRows.length ? (
            <div className="aip-control-logic-list">
              {visibleRows.map((row) => {
                const hasPendingApproval = pendingApprovalsByRowId.has(row.id);
                const canRequestApproval = canRequestLogicApproval(row);
                return (
                  <Card className="aip-control-logic-row" key={row.id}>
                  <span className="control-panel-task-card-icon"><Icon icon={row.icon} /></span>
                  <span>
                    <strong>{row.title}</strong>
                    <em>{row.owner}</em>
                    <small>{row.detail || i18n.t("common.notAvailable")}</small>
                  </span>
                  <span className="aip-control-logic-tags">
                    <Tag minimal intent={statusIntent(row.status)}>{row.status}</Tag>
                    {row.tags.slice(0, 4).map((tag) => <Tag key={`${row.id}-${tag}`} minimal>{tag}</Tag>)}
                  </span>
                  <small>{row.updatedAt ? compactDateTimeLabel(row.updatedAt) : row.type}</small>
                  {canRequestApproval ? (
                    <Button
                      className="aip-control-logic-row-action"
                      icon={hasPendingApproval ? "time" : "endorsed"}
                      minimal={hasPendingApproval}
                      disabled={hasPendingApproval || !canRead}
                      loading={creatingApprovalRowId === row.id}
                      onClick={() => void requestLogicApproval(row)}
                    >
                      {hasPendingApproval ? i18n.t("aipControl.logic.approvalPending") : i18n.t("aipControl.logic.requestApproval")}
                    </Button>
                  ) : null}
                  </Card>
                );
              })}
            </div>
          ) : (
            <NonIdealState icon="data-lineage" title={i18n.t("aipControl.logic.empty")} description={i18n.t("aipControl.logic.emptyDescription")} />
          )}
        </section>
      </div>
    </>
  );
}

function buildLogicGovernanceCsv(rows: LogicGovernanceRow[]): string {
  const header = ["id", "title", "type", "status", "owner", "detail", "updatedAt", "tags"];
  const lines = rows.map((row) => [
    row.id,
    row.title,
    row.type,
    row.status,
    row.owner,
    row.detail,
    row.updatedAt ?? "",
    row.tags.join("; ")
  ].map(csvCell).join(","));
  return [header.join(","), ...lines].join("\n");
}

function dateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}
