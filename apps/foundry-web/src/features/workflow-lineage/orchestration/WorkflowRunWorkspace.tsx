import { filterWorkflowRuns, workflowRunFilters, type WorkflowRunFilter } from "./WorkflowRunListModel";
import { WorkflowRunActivity } from "./WorkflowRunActivity";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { WorkflowCatalogItem, WorkflowRunSummary } from "#shared/workflow-orchestration";
import type { I18nApi } from "../../../i18n";
import { ApiError } from "../../../shared/api";
import { loadWorkflowRun, loadWorkflowRuns, startWorkflowRun, decideWorkflowRun, controlWorkflowRun } from "./workflowExecutionClient";
import "./WorkflowRunWorkspace.css";
import { WorkflowRunJourney } from "./WorkflowRunJourney";
import { WorkflowRunInput } from "./WorkflowRunInput";
import { parseWorkflowRunInput, workflowRunRequestFingerprint, type WorkflowPendingInput } from "./WorkflowRunInputModel";
import { WorkflowRunIssue } from "./WorkflowRunIssue";
import { WorkflowRunReview } from "./WorkflowRunReview";
import { workflowRunFreshness } from "./WorkflowRunFreshness";
import { WorkflowRunControls } from "./WorkflowRunControls";

export const workflowRunLabel = (i18n: I18nApi, key: string) => i18n.t(`workflowLineage.run.${key}` as never);
const live = new Set(["ready", "invoking", "waiting_native", "waiting_approval", "retry_wait", "cancel_requested"]);
export function WorkflowRunWorkspace({ projectId, view, workflows, workflowsLoading = false, workflowsFailed = false, onReloadWorkflows, initialWorkflowId, i18n }: { projectId: string; view: "mine" | "reviews"; workflows: WorkflowCatalogItem[]; workflowsLoading?: boolean; workflowsFailed?: boolean; onReloadWorkflows?: () => void; initialWorkflowId?: string; i18n: I18nApi }) {
  const t = (key: string) => workflowRunLabel(i18n, key);
  const errorLabel = (error: unknown) => t(error instanceof ApiError ? error.status === 409 ? "conflict" : error.status === 403 || error.status === 404 ? "forbidden" : error.status === 503 ? "unavailable" : error.status === 400 ? "invalidInput" : "failed" : "failed");
  const target = new URL(window.location.href), scopedTarget = target.searchParams.get("workflowRunProject") === projectId;
  const [selection, setSelection] = useState(() => ({ projectId, id: scopedTarget ? target.searchParams.get("workflowRun") : null }));
  const selected = selection.projectId === projectId ? selection.id : null;
  const [items, setItems] = useState<WorkflowRunSummary[]>([]), [cursor, setCursor] = useState<string>(), [enabled, setEnabled] = useState(false), [loading, setLoading] = useState(true);
  const [loadedRun, setRun] = useState<WorkflowRunSummary | null>(null), [detailLoading, setDetailLoading] = useState(Boolean(selected)), [epoch, setEpoch] = useState(0);
  const run = loadedRun?.projectId === projectId && loadedRun.runId === selected ? loadedRun : null;
  const [error, setError] = useState<string | null>(null), [detailError, setDetailError] = useState<string | null>(null), [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null), [listUpdatedAt, setListUpdatedAt] = useState<string | null>(null);
  const initialWorkflow = view === "mine" ? workflows.find(item => item.workflowId === initialWorkflowId && item.publishedVersion !== null)?.workflowId : undefined;
  const [starting, setStarting] = useState(Boolean(initialWorkflow)), [workflow, setWorkflow] = useState(initialWorkflow ?? ""), [inputDrafts, setInputDrafts] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);
  const inputKey = JSON.stringify([projectId, workflow, workflows.find(item => item.workflowId === workflow)?.publishedVersion ?? null]);
  const input = inputDrafts[inputKey] ?? "{}";
  const [pendingInputs, setPendingInputs] = useState<Record<string, WorkflowPendingInput>>({});
  const setInput = (value: string) => { setInputDrafts(current => ({ ...current, [inputKey]: value })); setPendingInputs(current => { const next = { ...current }; delete next[inputKey]; return next; }); };
  const [search, setSearch] = useState(""), [statusFilter, setStatusFilter] = useState<WorkflowRunFilter>("all");
  const visibleRuns = filterWorkflowRuns(items, search, statusFilter);
  const filterLabel = (filter: WorkflowRunFilter) => t(filter === "waiting" ? "status.waiting_approval" : ["completed", "rejected", "canceled"].includes(filter) ? `status.${filter}` : `filter.${filter}`);
  const [inputValid, setInputValid] = useState(true);
  const mounted = useRef(true), listRequest = useRef<AbortController | null>(null), submitting = useRef(false), pendingAttempts = useRef(new Map<string, string>());
  const listPending = useRef(false), loadedPages = useRef(1);
  const launchId = useId();
  const startTrigger = useRef<HTMLButtonElement>(null), workflowSelect = useRef<HTMLSelectElement>(null);
  const workflowRetry = useRef<HTMLButtonElement>(null), workflowRetryFocus = useRef(false);
  const detailHeading = useRef<HTMLHeadingElement>(null), workspaceHeading = useRef<HTMLHeadingElement>(null), formError = useRef<HTMLParagraphElement>(null);
  const focusDetail = useRef(false), detailReturn = useRef<HTMLElement | null>(null);
  const focus = (element: HTMLElement | null) => { element?.scrollIntoView?.({ block: "nearest" }); element?.focus({ preventScroll: true }); };
  useLayoutEffect(() => {
    if (!workflowRetryFocus.current || workflowsLoading) return;
    workflowRetryFocus.current = false;
    focus(workflowsFailed ? workflowRetry.current : starting ? workflowSelect.current : startTrigger.current?.disabled ? workspaceHeading.current : startTrigger.current);
  }, [workflowsLoading, workflowsFailed, starting]);
  useLayoutEffect(() => { if (starting) focus(workflowSelect.current); }, [starting]);
  useLayoutEffect(() => { if (selected && focusDetail.current) { focusDetail.current = false; focus(detailHeading.current); } }, [selected, epoch]);
  useLayoutEffect(() => { if (starting && error) focus(formError.current); }, [error]);
  function cancelStart() { setStarting(false); setError(null); focus(startTrigger.current?.disabled ? workspaceHeading.current : startTrigger.current); }
  function closeDetail() { choose(null); focus(detailReturn.current?.isConnected ? detailReturn.current : workspaceHeading.current); }
  const published = workflows.filter(item => item.publishedVersion !== null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; listRequest.current?.abort(); }; }, []);
  useLayoutEffect(() => {
    if (!scopedTarget && target.searchParams.has("workflowRun")) { const url = new URL(window.location.href); url.searchParams.delete("workflowRun"); url.searchParams.delete("workflowRunProject"); window.history.replaceState(window.history.state, "", url); }
  }, [projectId]);
  function choose(id: string | null) {
    if (id) { focusDetail.current = true; detailReturn.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }
    else focusDetail.current = false;
    if (id && id === selected) setEpoch(value => value + 1);
    setSelection({ projectId, id }); setDetailError(null); setActionError(null);
    const url = new URL(window.location.href);
    if (id) { url.searchParams.set("workflowRun", id); url.searchParams.set("workflowRunProject", projectId); }
    else { url.searchParams.delete("workflowRun"); url.searchParams.delete("workflowRunProject"); }
    window.history.replaceState(window.history.state, "", url);
  }
  async function load(next?: string, background = false) {
    if (background && listPending.current) return;
    listRequest.current?.abort(); const controller = new AbortController(); listRequest.current = controller;
    listPending.current = true;
    if (!background) { setLoading(true); setListError(null); }
    try {
      let nextCursor = next, executionEnabled = true, pagesRead = 0;
      const rows = new Map<string, WorkflowRunSummary>(), pagesToRead = background ? loadedPages.current : 1;
      for (let page = 0; page < pagesToRead; page++) {
        const response = await loadWorkflowRuns(projectId, view, nextCursor, controller.signal);
        if (controller.signal.aborted || !mounted.current) return;
        for (const row of response.items) rows.set(row.runId, workflowRunFreshness(rows.get(row.runId), row));
        executionEnabled = executionEnabled && response.executionEnabled;
        nextCursor = response.nextCursor ?? undefined; pagesRead++;
        if (!nextCursor) break;
      }
      setItems(current => {
        const previous = new Map(current.map(row => [row.runId, row]));
        const refreshed = [...rows.values()].map(row => workflowRunFreshness(previous.get(row.runId), row));
        return next ? [...new Map([...current, ...refreshed].map(row => [row.runId, row])).values()] : refreshed;
      });
      loadedPages.current = next ? loadedPages.current + pagesRead : pagesRead;
      setCursor(nextCursor ?? undefined); setEnabled(executionEnabled); setListError(null); setListUpdatedAt(new Date().toISOString());
    } catch (reason) {
      if (!controller.signal.aborted && mounted.current) {
        setListError(errorLabel(reason)); setEnabled(false);
        if (reason instanceof ApiError && (reason.status === 403 || reason.status === 404)) { setItems([]); setCursor(undefined); loadedPages.current = 1; setRun(null); choose(null); }
      }
    }
    finally { if (listRequest.current === controller) { listPending.current = false; if (mounted.current) setLoading(false); } }
  }
  useEffect(() => { void load(); return () => listRequest.current?.abort(); }, [projectId, view]);
  useEffect(() => {
    const refresh = () => { if (mounted.current && !listPending.current) void load(undefined, true); };
    const timer = setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => { clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [projectId, view, i18n.locale]);
  useEffect(() => {
    if (!selected) { setRun(null); setDetailLoading(false); return; }
    const controller = new AbortController(); let pending = false;
    setRun(current => current?.projectId === projectId && current.runId === selected ? current : null); setDetailLoading(true); setDetailError(null);
    const refresh = async () => {
      if (pending || controller.signal.aborted) return; pending = true;
      try {
        const response = await loadWorkflowRun(projectId, selected, controller.signal);
        if (controller.signal.aborted) return;
        setRun(current => workflowRunFreshness(current, response.run)); setDetailError(null); setItems(current => current.map(row => row.runId === response.run.runId ? workflowRunFreshness(row, response.run) : row));
        if (!live.has(response.run.status)) clearInterval(timer);
      } catch (reason) {
        if (!controller.signal.aborted) {
          setDetailError(errorLabel(reason));
          if (reason instanceof ApiError && (reason.status === 403 || reason.status === 404)) { setRun(null); clearInterval(timer); }
        }
      } finally { pending = false; if (!controller.signal.aborted) setDetailLoading(false); }
    };
    const timer = setInterval(() => { void refresh(); }, 2000); void refresh();
    return () => { controller.abort(); clearInterval(timer); };
  }, [projectId, selected, epoch]);
  async function start() {
    if (submitting.current || !enabled || workflowsLoading || workflowsFailed || !inputValid) return;
    const item = published.find(item => item.workflowId === workflow); if (!item?.publishedVersion) return;
    let value: unknown; try { value = parseWorkflowRunInput(input); } catch { setError(t("invalidInput")); return; }
    const fingerprint = workflowRunRequestFingerprint(projectId, item.workflowId, item.publishedVersion, value);
    // A response can be lost after execution was created. Other submissions must not replace that retry key.
    const requestKey = pendingAttempts.current.get(fingerprint) ?? crypto.randomUUID();
    pendingAttempts.current.set(fingerprint, requestKey);
    submitting.current = true; setBusy(true); setError(null);
    try {
      const response = await startWorkflowRun(projectId, item.workflowId, item.publishedVersion, value, requestKey);
      if (!mounted.current) return;
      setStarting(false); pendingAttempts.current.delete(fingerprint); choose(response.run.runId); setNotice(t("started")); void load();
    } catch (reason) { if (mounted.current) setError(errorLabel(reason)); }
    finally { submitting.current = false; if (mounted.current) setBusy(false); }
  }
  async function decide(outcome: "approved" | "rejected") {
    if (submitting.current || !run?.approval || !run.canDecide) return;
    submitting.current = true; setBusy(true); setDetailError(null); setActionError(null);
    try { await decideWorkflowRun(projectId, run, outcome); if (mounted.current) { choose(null); focus(workspaceHeading.current); setNotice(t("decisionSaved")); void load(); } }
    catch (reason) { if (mounted.current) { setActionError(errorLabel(reason)); setEpoch(value => value + 1); void load(); } }
    finally { submitting.current = false; if (mounted.current) setBusy(false); }
  }
  async function control(action: "cancel" | "retry") {
    if (submitting.current || !run || action === "retry" && !enabled || !(action === "cancel" ? run.canCancel : run.canRetry)) return;
    submitting.current = true; setBusy(true); setActionError(null);
    try {
      const response = await controlWorkflowRun(projectId, run, action);
      if (mounted.current) { setRun(current => workflowRunFreshness(current, response.run)); setNotice(t(action === "cancel" ? "stopSaved" : "retrySaved")); setEpoch(value => value + 1); void load(); }
    } catch (reason) { if (mounted.current) { setActionError(errorLabel(reason)); setEpoch(value => value + 1); void load(); } }
    finally { submitting.current = false; if (mounted.current) setBusy(false); }
  }
  const date = (value: string) => Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium", timeStyle: "medium" }).format(new Date(value)) : "—";
  return <section className="workflow-run-workspace" aria-label={t(view)}>
    <header><div><h3 ref={workspaceHeading} tabIndex={-1}>{t(view)}</h3><p>{t(view === "mine" ? "mineHint" : "reviewsHint")}</p></div><button type="button" disabled={loading || busy} onClick={() => void load()}>{t("refresh")}</button>{view === "mine" ? <button ref={startTrigger} aria-expanded={starting} aria-controls={starting ? `${launchId}-form` : undefined} type="button" className="workflow-catalog-primary" disabled={!enabled || !published.length || workflowsLoading || workflowsFailed || busy} onClick={() => { setStarting(true); setError(null); setNotice(null); if (starting) focus(workflowSelect.current); }}>{t("start")}</button> : null}</header>
    {listUpdatedAt ? <p className="workflow-run-note workflow-run-updated">{t("autoRefresh")} · {t("lastRefreshed")} <time dateTime={listUpdatedAt}>{new Intl.DateTimeFormat(i18n.locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(listUpdatedAt))}</time></p> : null}
    {!enabled && !loading ? <p className="workflow-run-note">{t("unavailable")}</p> : null}
    {view === "mine" && workflowsLoading ? <p className="workflow-run-note" role="status">{t("workflowChoicesLoading")}</p> : null}
    {view === "mine" && workflowsFailed && !workflowsLoading ? <div className="workflow-editor-alert" role="alert"><span>{t("workflowChoicesFailed")}</span>{onReloadWorkflows ? <button ref={workflowRetry} type="button" disabled={busy} onClick={() => { if (busy || workflowsLoading) return; workflowRetryFocus.current = true; onReloadWorkflows(); }}>{t("reloadWorkflows")}</button> : null}</div> : null}
    {view === "mine" && !published.length && !workflowsLoading && !workflowsFailed ? <p className="workflow-run-note">{t("publishFirst")}</p> : null}
    {notice ? <p role="status" className="workflow-run-notice">{notice}</p> : null}
    {listError ? <p role="alert" className="workflow-editor-alert">{listError}</p> : null}
    {error ? <p ref={formError} id={`${launchId}-error`} tabIndex={-1} role="alert" className="workflow-editor-alert">{error}</p> : null}
    {actionError ? <p role="alert" className="workflow-editor-alert">{actionError}</p> : null}
    {starting ? <form id={`${launchId}-form`} aria-labelledby={`${launchId}-title`} aria-describedby={error ? `${launchId}-error` : undefined} className="workflow-run-start" onSubmit={event => { event.preventDefault(); void start(); }}><fieldset disabled={busy}><legend id={`${launchId}-title`}>{t("start")}</legend><label htmlFor={`${launchId}-workflow`}><span id={`${launchId}-workflow-label`}>{t("publishedWorkflow")}</span><select id={`${launchId}-workflow`} aria-labelledby={`${launchId}-workflow-label`} ref={workflowSelect} required value={workflow} onChange={event => { setWorkflow(event.target.value); setError(null); }}><option value="">{t("chooseWorkflow")}</option>{published.map(item => <option key={item.workflowId} value={item.workflowId}>{item.title} · v{item.publishedVersion}</option>)}</select></label><WorkflowRunInput key={`${projectId}:${workflow}:${published.find(item => item.workflowId === workflow)?.publishedVersion}`} projectId={projectId} workflowId={workflow} version={published.find(item => item.workflowId === workflow)?.publishedVersion ?? null} value={input} pendingInput={pendingInputs[inputKey]} onPendingInputChange={pending => setPendingInputs(current => ({ ...current, [inputKey]: pending }))} onChange={value => { setInput(value); setError(null); }} onValidChange={setInputValid} i18n={i18n} /><div className="workflow-run-start-actions"><button type="submit" className="workflow-catalog-primary" disabled={!workflow || !inputValid || !enabled || workflowsLoading || workflowsFailed}>{busy ? t("submitting") : t("start")}</button><button type="button" onClick={cancelStart}>{t("cancel")}</button></div></fieldset></form> : null}
    <div className="workflow-run-filters"><label>{t("searchRuns")}<input type="search" value={search} placeholder={t("searchRunsHint")} onChange={event => setSearch(event.target.value)} /></label><label>{t("filterStatus")}<select value={statusFilter} onChange={event => setStatusFilter(event.target.value as WorkflowRunFilter)}>{workflowRunFilters.map(filter => <option key={filter} value={filter}>{filterLabel(filter)}</option>)}</select></label><span>{t("filterCount").replace("{shown}", i18n.number(visibleRuns.length)).replace("{loaded}", i18n.number(items.length))}</span>{search || statusFilter !== "all" ? <button type="button" onClick={() => { setSearch(""); setStatusFilter("all"); }}>{t("clearFilters")}</button> : null}</div>
    <div className={`workflow-run-columns${selected ? " has-detail" : ""}`}>
      <div className="workflow-run-list" aria-busy={loading}>
        {loading && !items.length ? <p role="status">{t("loading")}</p> : !items.length && !error && !listError ? <div className="workflow-catalog-empty"><h3>{t(cursor ? "emptyPage" : view === "mine" ? "emptyMine" : "emptyReviews")}</h3></div> : null}
        {items.length > 0 && !visibleRuns.length ? <div className="workflow-catalog-empty"><h3>{t("noMatchingRuns")}</h3></div> : null}
        {visibleRuns.map(item => <button type="button" data-run-id={item.runId} className="workflow-run-row" aria-pressed={selected === item.runId} key={item.runId} onClick={() => { setStarting(false); choose(item.runId); }}><span><strong>{item.workflowTitle || item.workflowId}</strong><small>v{item.workflowVersion} · {date(item.createdAt)}</small></span><span className={`workflow-run-status status-${item.status}`}>{t(`status.${item.status}`)}</span><span>{item.nodeLabel || item.nodeId}</span></button>)}
        {cursor ? <button type="button" disabled={loading} onClick={() => void load(cursor)}>{loading ? t("loading") : t("loadMore")}</button> : null}
      </div>
      {selected ? <article className="workflow-run-detail" aria-label={t("detail")}><header><h3 ref={detailHeading} tabIndex={-1}>{t("detail")}</h3><button type="button" onClick={closeDetail} disabled={busy}>{t("close")}</button></header>
        {detailLoading ? <p role="status">{t("loading")}</p> : null}{detailError ? <div role="alert" className="workflow-editor-alert"><p>{detailError}</p><button type="button" onClick={() => setEpoch(value => value + 1)} disabled={busy}>{t("refresh")}</button></div> : null}
        {run ? <><h4>{run.workflowTitle || run.workflowId}</h4><span className={`workflow-run-status status-${run.status}`} role="status">{t(`status.${run.status}`)}</span><dl><dt>{t("currentStep")}</dt><dd>{run.nodeLabel || run.nodeId}</dd><dt>{t("updated")}</dt><dd><time dateTime={run.updatedAt}>{date(run.updatedAt)}</time></dd></dl><details key={`${run.runId}:information`} className="workflow-run-information"><summary>{t("information")}</summary><dl><dt>{t("version")}</dt><dd>v{run.workflowVersion}</dd><dt>{t("requester")}</dt><dd>{run.requesterId}</dd><dt>{t("runId")}</dt><dd><code>{run.runId}</code></dd></dl></details><WorkflowRunActivity run={run} stale={Boolean(detailError)} i18n={i18n} /><WorkflowRunIssue run={run} i18n={i18n} /><WorkflowRunControls run={run} busy={busy || detailLoading || Boolean(detailError)} enabled={enabled} i18n={i18n} onAction={action => void control(action)} /><WorkflowRunReview run={run} busy={busy || detailLoading} enabled={enabled} i18n={i18n} onDecide={outcome => void decide(outcome)} /><WorkflowRunJourney key={`${run.runId}:journey`} projectId={projectId} run={run} i18n={i18n} /></> : null}
      </article> : null}
    </div>
  </section>;
}
