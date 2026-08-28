import { Button, HTMLSelect, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  WorkflowLineageNode,
  WorkflowLineageRunHistoryQuery,
  WorkflowLineageRunHistoryRecord,
  WorkflowLineageRunHistoryResponse,
  WorkflowLineageRunHistoryStatus
} from "#shared/workflow-lineage";
import type { LogicFunctionRunResponse } from "#shared/logic";
import type { I18nApi } from "../../../../i18n";
import { ApiError } from "../../../../shared/api";
import { loadWorkflowLineageLogicRunDetail, loadWorkflowLineageRunHistory } from "../../client/workflowLineageClient";
import "./WorkflowLineageRunHistoryPanel.css";

const statuses: Array<{ value: "" | WorkflowLineageRunHistoryStatus; label: string }> = [
  { value: "", label: "" },
  { value: "success", label: "" },
  { value: "failure", label: "" },
  { value: "running", label: "" },
  { value: "blocked", label: "" }
];

export function WorkflowLineageRunHistoryPanel({
  i18n,
  projectId,
  selectedNode
}: {
  i18n: I18nApi;
  projectId: string | null;
  selectedNode?: WorkflowLineageNode;
}) {
  const [status, setStatus] = useState<"" | WorkflowLineageRunHistoryStatus>("");
  const [sourceExecutor, setSourceExecutor] = useState<"" | "logic">("");
  const [caller, setCaller] = useState("");
  const [user, setUser] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [minRuntimeMs, setMinRuntimeMs] = useState("");
  const [maxRuntimeMs, setMaxRuntimeMs] = useState("");
  const [version, setVersion] = useState("");
  const [failureType, setFailureType] = useState("");
  const [limit, setLimit] = useState(100);
  const [state, setState] = useState<{
    status: "idle" | "loading" | "ready" | "error";
    response?: WorkflowLineageRunHistoryResponse;
    message?: string;
  }>({ status: "idle" });
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [detailState, setDetailState] = useState<RunDetailState>({ status: "idle" });
  const functionId = workflowLineageFunctionId(selectedNode);

  useEffect(() => {
    const controller = new AbortController();
    if (!projectId) {
      setState({ status: "ready" });
      return () => controller.abort();
    }
    const query: WorkflowLineageRunHistoryQuery = {
      ...(functionId ? { functionId } : {}),
      ...(sourceExecutor ? { sourceExecutor } : {}),
      ...(caller.trim() ? { caller: caller.trim() } : {}),
      ...(status ? { status } : {}),
      ...(user.trim() ? { user: user.trim() } : {}),
      ...(from ? { from: `${from}T00:00:00.000Z` } : {}),
      ...(to ? { to: `${to}T23:59:59.999Z` } : {}),
      ...(minRuntimeMs && Number.isFinite(Number(minRuntimeMs)) ? { minRuntimeMs: Number(minRuntimeMs) } : {}),
      ...(maxRuntimeMs && Number.isFinite(Number(maxRuntimeMs)) ? { maxRuntimeMs: Number(maxRuntimeMs) } : {}),
      ...(version ? { version } : {}),
      ...(failureType ? { failureType } : {}),
      limit
    };
    setState({ status: "loading" });
    void loadWorkflowLineageRunHistory(projectId, query, controller.signal)
      .then((response) => setState({ status: "ready", response }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          message: error instanceof ApiError || error instanceof Error ? error.message : String(error)
        });
      });
    return () => controller.abort();
  }, [caller, failureType, from, functionId, limit, maxRuntimeMs, minRuntimeMs, projectId, sourceExecutor, status, to, user, version]);

  useEffect(() => {
    if (!selectedRunId || !state.response || responseContainsRun(state.response, selectedRunId)) return;
    setSelectedRunId(null);
  }, [selectedRunId, state.response]);

  useEffect(() => {
    const controller = new AbortController();
    if (!projectId || !selectedRunId) {
      setDetailState({ status: "idle" });
      return () => controller.abort();
    }
    setDetailState({ status: "loading" });
    void loadWorkflowLineageLogicRunDetail(projectId, selectedRunId, controller.signal)
      .then((response) => setDetailState({ status: "ready", response }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setDetailState({
          status: "error",
          message: error instanceof ApiError || error instanceof Error ? error.message : String(error)
        });
      });
    return () => controller.abort();
  }, [projectId, selectedRunId]);

  const response = state.response;
  const failureTypeOptions = useMemo(() => {
    const values = new Set(response?.runs.map((run) => run.failureType).filter((value): value is string => Boolean(value)));
    if (failureType) values.add(failureType);
    return Array.from(values).sort((left, right) => left.localeCompare(right));
  }, [failureType, response?.runs]);
  const selectedLabel = selectedNode?.kind === "aip" ? selectedNode.label : "";

  return (
    <section className="workflow-lineage-run-history-panel" data-testid="workflow-lineage-run-history-panel">
      <header className="workflow-lineage-run-history-header">
        <div>
          <span className="workflow-lineage-run-history-title"><Icon icon="history" /><strong>{i18n.t("workflowLineage.runHistory.title")}</strong></span>
          <small>{i18n.t("workflowLineage.runHistory.source")}</small>
        </div>
        {selectedLabel ? <Tag minimal>{selectedLabel}</Tag> : null}
      </header>
      <div className="workflow-lineage-run-history-filters" aria-label={i18n.t("workflowLineage.runHistory.filters")}>
        <HTMLSelect aria-label={i18n.t("workflowLineage.runHistory.status")} value={status} onChange={(event) => { setLimit(100); setStatus(event.currentTarget.value as typeof status); }}>
          {statuses.map((item) => <option key={item.value} value={item.value}>{item.value ? i18n.t(`workflowLineage.runHistory.status.${item.value}` as never) : i18n.t("workflowLineage.runHistory.allStatuses")}</option>)}
        </HTMLSelect>
        <HTMLSelect aria-label={i18n.t("workflowLineage.runHistory.sourceExecutor")} value={sourceExecutor} onChange={(event) => { setLimit(100); setSourceExecutor(event.currentTarget.value as typeof sourceExecutor); }}>
          <option value="">{i18n.t("workflowLineage.runHistory.allSourceExecutors")}</option>
          <option value="logic">{i18n.t("workflowLineage.runHistory.sourceExecutor.logic")}</option>
        </HTMLSelect>
        <InputGroup aria-label={i18n.t("workflowLineage.runHistory.caller")} placeholder={i18n.t("workflowLineage.runHistory.callerPlaceholder")} value={caller} onChange={(event) => { setLimit(100); setCaller(event.currentTarget.value); }} />
        <InputGroup aria-label={i18n.t("workflowLineage.runHistory.user")} placeholder={i18n.t("workflowLineage.runHistory.user")} value={user} onChange={(event) => { setLimit(100); setUser(event.currentTarget.value); }} />
        <label><span>{i18n.t("workflowLineage.runHistory.from")}</span><input type="date" value={from} onChange={(event) => { setLimit(100); setFrom(event.currentTarget.value); }} /></label>
        <label><span>{i18n.t("workflowLineage.runHistory.to")}</span><input type="date" value={to} onChange={(event) => { setLimit(100); setTo(event.currentTarget.value); }} /></label>
        <InputGroup aria-label={i18n.t("workflowLineage.runHistory.minRuntime")} placeholder={i18n.t("workflowLineage.runHistory.minRuntime")} type="number" min="0" value={minRuntimeMs} onChange={(event) => { setLimit(100); setMinRuntimeMs(event.currentTarget.value); }} />
        <InputGroup aria-label={i18n.t("workflowLineage.runHistory.maxRuntime")} placeholder={i18n.t("workflowLineage.runHistory.maxRuntime")} type="number" min="0" value={maxRuntimeMs} onChange={(event) => { setLimit(100); setMaxRuntimeMs(event.currentTarget.value); }} />
        <InputGroup aria-label={i18n.t("workflowLineage.runHistory.version")} placeholder={i18n.t("workflowLineage.runHistory.version")} value={version} onChange={(event) => { setLimit(100); setVersion(event.currentTarget.value); }} />
        <HTMLSelect aria-label={i18n.t("workflowLineage.runHistory.failureType")} value={failureType} onChange={(event) => { setLimit(100); setFailureType(event.currentTarget.value); }}>
          <option value="">{i18n.t("workflowLineage.runHistory.allFailureTypes")}</option>
          {failureTypeOptions.map((value) => <option key={value} value={value}>{value}</option>)}
        </HTMLSelect>
      </div>
      {response?.capabilities.callerCoverage === "partial" ? (
        <p className="workflow-lineage-run-history-diagnostic">{i18n.t("workflowLineage.runHistory.callerCoveragePartial")}</p>
      ) : response?.capabilities.unsupportedFilters.includes("caller") ? (
        <p className="workflow-lineage-run-history-diagnostic">{i18n.t("workflowLineage.runHistory.unsupportedCaller")}</p>
      ) : null}
      {state.status === "loading" ? <p className="workflow-lineage-run-history-state">{i18n.t("workflowLineage.runHistory.loading")}</p> : null}
      {state.status === "error" ? <p className="workflow-lineage-run-history-state error">{state.message}</p> : null}
      {state.status === "ready" && response ? (
        response.runs.length ? (
          <div className="workflow-lineage-run-history-table-wrap">
            <table className="workflow-lineage-run-history-table">
              <thead><tr><th>{i18n.t("workflowLineage.runHistory.timestamp")}</th><th>{i18n.t("workflowLineage.runHistory.status")}</th><th>{i18n.t("workflowLineage.runHistory.runtime")}</th><th>{i18n.t("workflowLineage.runHistory.user")}</th><th>{i18n.t("workflowLineage.runHistory.caller")}</th><th>{i18n.t("workflowLineage.runHistory.version")}</th><th>{i18n.t("workflowLineage.runHistory.sourceExecutor")}</th><th>{i18n.t("workflowLineage.runHistory.failureType")}</th><th>{i18n.t("workflowLineage.runHistory.details")}</th></tr></thead>
              <tbody>{response.runs.map((run) => <WorkflowLineageRunHistoryRow
                i18n={i18n}
                key={run.runId}
                onOpen={() => setSelectedRunId(run.runId)}
                run={run}
                selected={selectedRunId === run.runId}
              />)}</tbody>
            </table>
            {response.truncated ? <Button minimal small onClick={() => setLimit(500)}>{i18n.t("workflowLineage.runHistory.loadMore")}</Button> : null}
          </div>
        ) : <p className="workflow-lineage-run-history-state">{i18n.t("workflowLineage.runHistory.empty")}</p>
      ) : null}
      {selectedRunId ? (
        <WorkflowLineageRunDetailPanel
          detailState={detailState}
          i18n={i18n}
          onClose={() => setSelectedRunId(null)}
        />
      ) : null}
    </section>
  );
}

type RunDetailState = {
  status: "idle" | "loading" | "ready" | "error";
  response?: LogicFunctionRunResponse;
  message?: string;
};

function WorkflowLineageRunHistoryRow({
  i18n,
  onOpen,
  run,
  selected
}: {
  i18n: I18nApi;
  onOpen: () => void;
  run: WorkflowLineageRunHistoryRecord;
  selected: boolean;
}) {
  const intent = run.status === "success" ? "success" : run.status === "failure" ? "danger" : run.status === "blocked" ? "warning" : "primary";
  return (
    <tr className={selected ? "selected" : undefined}>
      <td><time dateTime={run.timestamp}>{formatTimestamp(run.timestamp, i18n)}</time></td>
      <td><Tag intent={intent} minimal>{i18n.t(`workflowLineage.runHistory.status.${run.status}` as never)}</Tag></td>
      <td>{formatDuration(run.durationMs, i18n)}</td>
      <td>{run.user ?? i18n.t("common.notAvailable")}</td>
      <td>{run.caller ? `${run.caller.resourceType}:${run.caller.resourceId}` : i18n.t("common.notAvailable")}</td>
      <td>{run.functionVersion ?? i18n.t("common.notAvailable")}</td>
      <td>{run.sourceExecutor}</td>
      <td>{run.failureType ?? i18n.t("common.notAvailable")}</td>
      <td><Button
        aria-label={i18n.t("workflowLineage.runHistory.details")}
        icon="document-open"
        minimal
        onClick={onOpen}
        small
      >{i18n.t("workflowLineage.runHistory.details")}</Button></td>
    </tr>
  );
}

function WorkflowLineageRunDetailPanel({
  detailState,
  i18n,
  onClose
}: {
  detailState: RunDetailState;
  i18n: I18nApi;
  onClose: () => void;
}) {
  const run = detailState.response?.run;
  return (
    <section className="workflow-lineage-run-detail" aria-label={i18n.t("workflowLineage.runHistory.detailsTitle")}>
      <header>
        <strong>{i18n.t("workflowLineage.runHistory.detailsTitle")}</strong>
        <Button aria-label={i18n.t("workflowLineage.runHistory.closeDetails")} icon="cross" minimal onClick={onClose} />
      </header>
      {detailState.status === "loading" ? <p className="workflow-lineage-run-history-state">{i18n.t("workflowLineage.runHistory.detailsLoading")}</p> : null}
      {detailState.status === "error" ? <p className="workflow-lineage-run-history-state error">{detailState.message}</p> : null}
      {detailState.status === "ready" && run ? (
        <>
          <dl className="workflow-lineage-run-detail-summary">
            <div><dt>{i18n.t("workflowLineage.runHistory.status")}</dt><dd>{i18n.t(`workflowLineage.runHistory.status.${workflowLineageStatus(run.status)}` as never)}</dd></div>
            <div><dt>{i18n.t("workflowLineage.runHistory.timestamp")}</dt><dd><time dateTime={run.completedAt ?? run.startedAt}>{formatTimestamp(run.completedAt ?? run.startedAt, i18n)}</time></dd></div>
            <div><dt>{i18n.t("workflowLineage.runHistory.runtime")}</dt><dd>{formatDuration(workflowLineageDuration(run), i18n)}</dd></div>
            <div><dt>{i18n.t("workflowLineage.runHistory.user")}</dt><dd>{run.actor ?? i18n.t("common.notAvailable")}</dd></div>
            <div><dt>{i18n.t("workflowLineage.runHistory.caller")}</dt><dd>{run.caller ? `${run.caller.resourceType}:${run.caller.resourceId}` : i18n.t("common.notAvailable")}</dd></div>
            <div><dt>{i18n.t("workflowLineage.runHistory.sourceExecutor")}</dt><dd>{i18n.t("workflowLineage.runHistory.sourceExecutor.logic")}</dd></div>
          </dl>
          <h4>{i18n.t("workflowLineage.runHistory.trace")}</h4>
          {run.trace.length ? (
            <ol className="workflow-lineage-run-detail-trace">
              {run.trace.map((event) => (
                <li key={event.id}>
                  <div><strong>{event.label}</strong><small>{formatDuration(event.durationMs, i18n)}</small></div>
                  {event.detail ? <p>{event.detail}</p> : null}
                </li>
              ))}
            </ol>
          ) : <p className="workflow-lineage-run-history-state">{i18n.t("workflowLineage.runHistory.noTrace")}</p>}
          {run.problems.length ? (
            <div className="workflow-lineage-run-detail-problems">
              <h4>{i18n.t("workflowLineage.runHistory.problems")}</h4>
              <ul>{run.problems.map((problem) => <li key={problem.id}><strong>{problem.code}</strong><span>{problem.message}</span></li>)}</ul>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function responseContainsRun(response: WorkflowLineageRunHistoryResponse | undefined, runId: string): boolean {
  return Boolean(response?.runs.some((run) => run.runId === runId));
}

function workflowLineageStatus(status: LogicFunctionRunResponse["run"]["status"]): WorkflowLineageRunHistoryStatus {
  return status === "completed" ? "success" : status === "failed" ? "failure" : status === "blocked" ? "blocked" : "running";
}

function workflowLineageDuration(run: LogicFunctionRunResponse["run"]): number | undefined {
  if (!run.completedAt) return undefined;
  return Math.max(0, Date.parse(run.completedAt) - Date.parse(run.startedAt));
}

function workflowLineageFunctionId(node: WorkflowLineageNode | undefined): string | undefined {
  if (node?.kind !== "aip" || !node.payload || typeof node.payload !== "object" || Array.isArray(node.payload)) return undefined;
  const payload = node.payload as Record<string, unknown>;
  const logic = payload.workflowLineageLogic;
  if (!logic || typeof logic !== "object" || Array.isArray(logic)) return undefined;
  const functionId = (logic as Record<string, unknown>).functionId;
  return typeof functionId === "string" && functionId.trim() ? functionId.trim() : undefined;
}

function formatTimestamp(timestamp: string, i18n: I18nApi): string {
  return new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(timestamp));
}

function formatDuration(durationMs: number | undefined, i18n: I18nApi): string {
  if (durationMs === undefined) return i18n.t("common.notAvailable");
  if (durationMs < 1_000) return `${i18n.number(durationMs)} ms`;
  return `${(durationMs / 1_000).toFixed(durationMs >= 10_000 ? 0 : 2)} s`;
}
