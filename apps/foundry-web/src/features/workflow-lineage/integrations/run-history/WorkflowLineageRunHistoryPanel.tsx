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
import { JsonBlock } from "../../../../components/common";
import { WorkflowLineageLogicLink } from "../../panels/WorkflowLineageLogicLink";
import { loadWorkflowLineageLogicRunDetail, loadWorkflowLineageRunHistory } from "../../client/workflowLineageClient";
import { workflowLineageFunctionCatalog, workflowLineageFunctionId, workflowLineageRunMatchesSearch, workflowLineageRunRangeValid } from "./WorkflowLineageRunHistoryModel";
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
  nodes = [],
  selectedNode
}: {
  i18n: I18nApi;
  projectId: string | null;
  nodes?: readonly WorkflowLineageNode[];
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
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const seedFunctionId = workflowLineageFunctionId(selectedNode);
  const [functionId, setFunctionId] = useState(seedFunctionId ?? "");
  const queryScope = JSON.stringify([projectId, functionId, status, sourceExecutor, caller, user, from, to, minRuntimeMs, maxRuntimeMs, version, failureType]);
  const selectionContext = JSON.stringify([queryScope, search]);
  const requestKey = JSON.stringify([queryScope, limit, revision, i18n.locale]);
  const [historyState, setState] = useState<{
    status: "idle" | "loading" | "ready" | "error";
    requestKey: string;
    response?: WorkflowLineageRunHistoryResponse;
    message?: string;
  }>({ status: "loading", requestKey });
  const state = historyState.requestKey === requestKey ? historyState : { status: "loading" as const, response: undefined, message: undefined };
  const [selection, setSelection] = useState<{ runId: string; context: string } | null>(null);
  const selectedRunId = selection?.context === selectionContext ? selection.runId : null;
  const setSelectedRunId = (runId: string | null) => setSelection(runId ? { runId, context: selectionContext } : null);
  const [detailRevision, setDetailRevision] = useState(0);
  const detailRequestKey = JSON.stringify([projectId, selectedRunId, revision, detailRevision]);
  const [detailState, setDetailState] = useState<RunDetailState & { requestKey?: string }>({ status: "idle" });
  const activeDetailState: RunDetailState = detailState.requestKey === detailRequestKey ? detailState : { status: "loading" };
  useEffect(() => { setFunctionId(seedFunctionId ?? ""); }, [projectId, seedFunctionId]);

  useEffect(() => { setSelection(null); }, [selectionContext]);

  useEffect(() => {
    const controller = new AbortController();
    if (!projectId) {
      setState({ status: "ready", requestKey });
      return () => controller.abort();
    }
    if (!workflowLineageRunRangeValid(from, to, minRuntimeMs, maxRuntimeMs)) {
      setState({ status: "error", requestKey, message: i18n.t("workflowLineage.workspace.invalidRange") });
      setSelectedRunId(null);
      return () => controller.abort();
    }
    const query: WorkflowLineageRunHistoryQuery = {
      ...(functionId ? { functionId } : {}),
      ...(sourceExecutor ? { sourceExecutor } : {}),
      ...(caller.trim() ? { caller: caller.trim() } : {}),
      ...(status ? { status } : {}),
      ...(user.trim() ? { user: user.trim() } : {}),
      ...(from ? { from: new Date(`${from}T00:00:00.000`).toISOString() } : {}),
      ...(to ? { to: new Date(`${to}T23:59:59.999`).toISOString() } : {}),
      ...(minRuntimeMs && Number.isFinite(Number(minRuntimeMs)) ? { minRuntimeMs: Number(minRuntimeMs) } : {}),
      ...(maxRuntimeMs && Number.isFinite(Number(maxRuntimeMs)) ? { maxRuntimeMs: Number(maxRuntimeMs) } : {}),
      ...(version ? { version } : {}),
      ...(failureType ? { failureType } : {}),
      limit
    };
    setState({ status: "loading", requestKey });
    void loadWorkflowLineageRunHistory(projectId, query, controller.signal)
      .then((response) => { if (!controller.signal.aborted) setState({ status: "ready", requestKey, response }); })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          requestKey,
          message: error instanceof ApiError || error instanceof Error ? error.message : String(error)
        });
      });
    return () => controller.abort();
  }, [caller, failureType, from, functionId, i18n.locale, limit, maxRuntimeMs, minRuntimeMs, projectId, requestKey, revision, sourceExecutor, status, to, user, version]);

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
    setDetailState({ status: "loading", requestKey: detailRequestKey });
    void loadWorkflowLineageLogicRunDetail(projectId, selectedRunId, controller.signal)
      .then((response) => { if (!controller.signal.aborted) setDetailState({ status: "ready", requestKey: detailRequestKey, response }); })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setDetailState({
          status: "error",
          requestKey: detailRequestKey,
          message: error instanceof ApiError || error instanceof Error ? error.message : String(error)
        });
      });
    return () => controller.abort();
  }, [detailRequestKey, projectId, selectedRunId]);

  const response = state.response;
  const functionCatalog = workflowLineageFunctionCatalog(selectedNode ? [...nodes, selectedNode] : nodes, response?.runs);
  if (functionId && !functionCatalog.has(functionId)) functionCatalog.set(functionId, functionId);
  const visibleRuns = response?.runs.filter(run => workflowLineageRunMatchesSearch(run, functionCatalog.get(run.functionId) ?? run.functionId, search)) ?? [];
  const advancedCount = [sourceExecutor, caller, user, minRuntimeMs, maxRuntimeMs, version, failureType].filter(Boolean).length;
  const hasFilters = Boolean(search || status || functionId || from || to || advancedCount);
  function clearFilters() {
    setSearch(""); setStatus(""); setFunctionId(""); setFrom(""); setTo("");
    setSourceExecutor(""); setCaller(""); setUser(""); setMinRuntimeMs(""); setMaxRuntimeMs(""); setVersion(""); setFailureType(""); setLimit(100);
  }
  const failureTypeOptions = useMemo(() => {
    const values = new Set(response?.runs.map((run) => run.failureType).filter((value): value is string => Boolean(value)));
    if (failureType) values.add(failureType);
    return Array.from(values).sort((left, right) => left.localeCompare(right));
  }, [failureType, response?.runs]);
  const selectedLabel = functionId ? functionCatalog.get(functionId) : "";

  return (
    <section className="workflow-lineage-run-history-panel" data-testid="workflow-lineage-run-history-panel">
      <header className="workflow-lineage-run-history-header">
        <div>
          <span className="workflow-lineage-run-history-title"><Icon icon="history" /><strong>{i18n.t("workflowLineage.runHistory.title")}</strong></span>
          <small>{i18n.t("workflowLineage.runHistory.source")}</small>
        </div>
        {selectedLabel ? <Tag minimal>{selectedLabel}</Tag> : null}
        <Button icon="refresh" disabled={state.status === "loading" || !projectId} onClick={() => setRevision(value => value + 1)}>{i18n.t("workflowLineage.workspace.refresh")}</Button>
      </header>
      <div className="workflow-lineage-run-history-filters" aria-label={i18n.t("workflowLineage.runHistory.filters")}>
        <InputGroup aria-label={i18n.t("workflowLineage.workspace.searchRuns")} placeholder={i18n.t("workflowLineage.workspace.searchRuns")} value={search} onChange={event => setSearch(event.currentTarget.value)} />
        <HTMLSelect aria-label={i18n.t("workflowLineage.workspace.function")} value={functionId} onChange={event => { setLimit(100); setFunctionId(event.currentTarget.value); }}>
          <option value="">{i18n.t("workflowLineage.workspace.allFunctions")}</option>
          {[...functionCatalog].sort(([, a], [, b]) => a.localeCompare(b, i18n.locale)).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </HTMLSelect>
        <HTMLSelect aria-label={i18n.t("workflowLineage.runHistory.status")} value={status} onChange={(event) => { setLimit(100); setStatus(event.currentTarget.value as typeof status); }}>
          {statuses.map((item) => <option key={item.value} value={item.value}>{item.value ? i18n.t(`workflowLineage.runHistory.status.${item.value}` as never) : i18n.t("workflowLineage.runHistory.allStatuses")}</option>)}
        </HTMLSelect>
        <label><span>{i18n.t("workflowLineage.runHistory.from")}</span><input type="date" value={from} onChange={(event) => { setLimit(100); setFrom(event.currentTarget.value); }} /></label>
        <label><span>{i18n.t("workflowLineage.runHistory.to")}</span><input type="date" value={to} onChange={(event) => { setLimit(100); setTo(event.currentTarget.value); }} /></label>
        <Button aria-expanded={advancedOpen} aria-controls="workflow-lineage-advanced-filters" onClick={() => setAdvancedOpen(value => !value)}>{i18n.t("workflowLineage.workspace.moreFilters")}{advancedCount ? ` (${advancedCount})` : ""}</Button>
        <Button disabled={!hasFilters} minimal onClick={clearFilters}>{i18n.t("workflowLineage.workspace.clearFilters")}</Button>
      </div>
      <div className="workflow-lineage-run-history-filters" id="workflow-lineage-advanced-filters" hidden={!advancedOpen}>
        <HTMLSelect aria-label={i18n.t("workflowLineage.runHistory.sourceExecutor")} value={sourceExecutor} onChange={(event) => { setLimit(100); setSourceExecutor(event.currentTarget.value as typeof sourceExecutor); }}>
          <option value="">{i18n.t("workflowLineage.runHistory.allSourceExecutors")}</option>
          <option value="logic">{i18n.t("workflowLineage.runHistory.sourceExecutor.logic")}</option>
        </HTMLSelect>
        <InputGroup aria-label={i18n.t("workflowLineage.runHistory.caller")} placeholder={i18n.t("workflowLineage.runHistory.callerPlaceholder")} value={caller} onChange={(event) => { setLimit(100); setCaller(event.currentTarget.value); }} />
        <InputGroup aria-label={i18n.t("workflowLineage.runHistory.user")} placeholder={i18n.t("workflowLineage.runHistory.user")} value={user} onChange={(event) => { setLimit(100); setUser(event.currentTarget.value); }} />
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
      {state.status === "error" ? <p className="workflow-lineage-run-history-state error" role="alert">{state.message}</p> : null}
      {state.status === "ready" && response ? <p className="workflow-lineage-run-history-diagnostic">{i18n.t("workflowLineage.workspace.visibleRuns", { count: i18n.number(visibleRuns.length), total: i18n.number(response.runs.length) })}</p> : null}
      <div className={`workflow-lineage-run-browser${selectedRunId ? " has-detail" : ""}`}>
      {state.status === "ready" && response ? (
        visibleRuns.length ? (
          <div className="workflow-lineage-run-history-table-wrap">
            <table className="workflow-lineage-run-history-table">
              <thead><tr><th>{i18n.t("workflowLineage.workspace.function")}</th><th>{i18n.t("workflowLineage.runHistory.status")}</th><th>{i18n.t("workflowLineage.runHistory.timestamp")}</th><th>{i18n.t("workflowLineage.runHistory.runtime")}</th><th>{i18n.t("workflowLineage.runHistory.version")}</th><th>{i18n.t("workflowLineage.runHistory.details")}</th></tr></thead>
              <tbody>{visibleRuns.map((run) => <WorkflowLineageRunHistoryRow
                i18n={i18n}
                functionLabel={functionCatalog.get(run.functionId) ?? run.functionId}
                key={run.runId}
                onOpen={() => setSelectedRunId(run.runId)}
                run={run}
                selected={selectedRunId === run.runId}
              />)}</tbody>
            </table>
          </div>
        ) : <p className="workflow-lineage-run-history-state">{i18n.t("workflowLineage.runHistory.empty")}</p>
      ) : null}
      {selectedRunId ? (
        <WorkflowLineageRunDetailPanel
          key={`${projectId}:${selectedRunId}`}
          detailState={activeDetailState}
          i18n={i18n}
          functionLabel={activeDetailState.response ? functionCatalog.get(activeDetailState.response.run.functionId) ?? activeDetailState.response.run.functionId : ""}
          functionNode={nodes.find(node => workflowLineageFunctionId(node) === activeDetailState.response?.run.functionId)}
          projectId={projectId}
          onClose={() => setSelectedRunId(null)}
          onRetry={() => setDetailRevision(value => value + 1)}
        />
      ) : null}
      </div>
      {response?.truncated ? <p className="workflow-lineage-run-history-diagnostic">{i18n.t("workflowLineage.workspace.loadedOnly")} {limit < 500 ? <Button minimal small onClick={() => setLimit(500)}>{i18n.t("workflowLineage.runHistory.loadMore")}</Button> : null}</p> : null}
    </section>
  );
}

type RunDetailState = {
  status: "idle" | "loading" | "ready" | "error";
  response?: LogicFunctionRunResponse;
  message?: string;
};

function WorkflowLineageRunHistoryRow({
  functionLabel,
  i18n,
  onOpen,
  run,
  selected
}: {
  functionLabel: string;
  i18n: I18nApi;
  onOpen: () => void;
  run: WorkflowLineageRunHistoryRecord;
  selected: boolean;
}) {
  const intent = run.status === "success" ? "success" : run.status === "failure" ? "danger" : run.status === "blocked" ? "warning" : "primary";
  return (
    <tr className={selected ? "selected" : undefined} aria-selected={selected}>
      <td className="workflow-lineage-run-function"><strong title={run.functionId}>{functionLabel}</strong><small title={run.runId}>{run.failureType ?? run.runId}</small></td>
      <td><Tag intent={intent} minimal>{i18n.t(`workflowLineage.runHistory.status.${run.status}` as never)}</Tag></td>
      <td><time dateTime={run.timestamp}>{formatTimestamp(run.timestamp, i18n)}</time></td>
      <td>{formatDuration(run.durationMs, i18n)}</td>
      <td>{run.functionVersion ?? i18n.t("common.notAvailable")}</td>
      <td><Button
        aria-label={i18n.t("workflowLineage.runHistory.details")}
        aria-pressed={selected}
        icon="document-open"
        minimal
        onClick={onOpen}
        small
      >{i18n.t("workflowLineage.runHistory.details")}</Button></td>
    </tr>
  );
}

function WorkflowLineageRunDetailPanel({
  functionLabel,
  functionNode,
  projectId,
  detailState,
  i18n,
  onClose,
  onRetry
}: {
  functionLabel: string;
  functionNode?: WorkflowLineageNode;
  projectId: string | null;
  detailState: RunDetailState;
  i18n: I18nApi;
  onClose: () => void;
  onRetry: () => void;
}) {
  const run = detailState.response?.run;
  const [traceSearch, setTraceSearch] = useState("");
  const trace = run?.trace.filter(event => [event.label, event.detail, event.blockId, event.kind, event.status].join(" ")
    .toLocaleLowerCase().includes(traceSearch.trim().toLocaleLowerCase())) ?? [];
  const failedBlocks = run?.blocks.filter(block => block.status === "failed" || block.status === "blocked") ?? [];
  return (
    <section className="workflow-lineage-run-detail" aria-busy={detailState.status === "loading"} aria-label={i18n.t("workflowLineage.runHistory.detailsTitle")}>
      <header>
        <div><strong>{i18n.t("workflowLineage.runHistory.detailsTitle")}</strong>{functionLabel ? <p className="workflow-lineage-run-detail-function">{functionLabel}</p> : null}</div>
        <Button aria-label={i18n.t("workflowLineage.runHistory.closeDetails")} icon="cross" minimal onClick={onClose} />
      </header>
      {detailState.status === "loading" ? <p className="workflow-lineage-run-history-state">{i18n.t("workflowLineage.runHistory.detailsLoading")}</p> : null}
      {detailState.status === "error" ? <div className="workflow-lineage-run-history-state error"><p role="alert">{detailState.message}</p><Button icon="refresh" onClick={onRetry}>{i18n.t("app.errorBoundary.tryAgain")}</Button></div> : null}
      {detailState.status === "ready" && run ? (
        <>
          <WorkflowLineageLogicLink i18n={i18n} node={functionNode} projectId={projectId} />
          <dl className="workflow-lineage-run-detail-summary">
            <div><dt>{i18n.t("workflowLineage.workspace.runId")}</dt><dd>{run.runId}</dd></div>
            <div><dt>{i18n.t("workflowLineage.runHistory.version")}</dt><dd>{run.functionVersion ?? i18n.t("common.notAvailable")}</dd></div>
            <div><dt>{i18n.t("workflowLineage.runHistory.status")}</dt><dd>{i18n.t(`workflowLineage.runHistory.status.${workflowLineageStatus(run.status)}` as never)}</dd></div>
            <div><dt>{i18n.t("workflowLineage.runHistory.timestamp")}</dt><dd><time dateTime={run.completedAt ?? run.startedAt}>{formatTimestamp(run.completedAt ?? run.startedAt, i18n)}</time></dd></div>
            <div><dt>{i18n.t("workflowLineage.runHistory.runtime")}</dt><dd>{formatDuration(workflowLineageDuration(run), i18n)}</dd></div>
            <div><dt>{i18n.t("workflowLineage.runHistory.user")}</dt><dd>{run.actor ?? i18n.t("common.notAvailable")}</dd></div>
            <div><dt>{i18n.t("workflowLineage.runHistory.caller")}</dt><dd>{run.caller ? `${run.caller.resourceType}:${run.caller.resourceId}` : i18n.t("common.notAvailable")}</dd></div>
            <div><dt>{i18n.t("workflowLineage.runHistory.sourceExecutor")}</dt><dd>{i18n.t("workflowLineage.runHistory.sourceExecutor.logic")}</dd></div>
          </dl>
          <WorkflowLineageRunPayload label={i18n.t("logic.inputPreview")} data={run.input} />
          <WorkflowLineageRunPayload label={i18n.t("logic.outputPreview")} data={run.outputs} />
          <h4>{i18n.t("workflowLineage.runHistory.trace")}</h4>
          <InputGroup aria-label={i18n.t("workflowLineage.workspace.searchTrace")} placeholder={i18n.t("workflowLineage.workspace.searchTrace")} value={traceSearch} onChange={event => setTraceSearch(event.currentTarget.value)} />
          {failedBlocks.length ? <div className="workflow-lineage-run-detail-problems">
            <h4>{i18n.t("workflowLineage.workspace.failedSteps")}</h4>
            <ul>{failedBlocks.map(block => <li key={block.blockId}><strong>{block.label ?? block.blockId}</strong><span>{block.summary}</span></li>)}</ul>
          </div> : null}
          {trace.length ? (
            <ol className="workflow-lineage-run-detail-trace">
              {trace.map((event) => (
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

function WorkflowLineageRunPayload({ label, data }: { label: string; data: unknown }) {
  const [open, setOpen] = useState(false);
  return <details className="workflow-lineage-run-payload" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{label}</summary>
    {open ? <JsonBlock data={data} /> : null}
  </details>;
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

function formatTimestamp(timestamp: string, i18n: I18nApi): string {
  return new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(timestamp));
}

function formatDuration(durationMs: number | undefined, i18n: I18nApi): string {
  if (durationMs === undefined) return i18n.t("common.notAvailable");
  if (durationMs < 1_000) return `${i18n.number(durationMs)} ms`;
  return `${(durationMs / 1_000).toFixed(durationMs >= 10_000 ? 0 : 2)} s`;
}
