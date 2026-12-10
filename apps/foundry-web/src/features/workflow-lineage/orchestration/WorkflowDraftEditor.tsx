import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { validateWorkflowDefinition } from "#shared/workflow-orchestration";
import type { WorkflowDraftDefinition, WorkflowDraftRecord } from "#shared/workflow-orchestration";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";
import { createWorkflowNode, insertWorkflowNode, removeWorkflowNode, setWorkflowDestination, workflowKind, workflowKinds, workflowObject, workflowOutcomes, workflowText, workflowUniqueNodeLabel, type WorkflowKind } from "./WorkflowEditorModel";
import { workflowDisplayProblems, workflowEditorError, workflowEditorLabel, workflowProblemLabel, workflowProblemNodeId, workflowRevisionConflict } from "./WorkflowEditorLabels";
import { WorkflowEditorHistory } from "./WorkflowEditorHistory";
import { WorkflowEditorDiagram } from "./WorkflowEditorDiagram";
import { WorkflowNodeInspector, type WorkflowInvocationOption } from "./WorkflowNodeInspector";
import { loadWorkflowAgents, loadWorkflowReviewerRoles, publishWorkflowDraft, saveWorkflowDraft } from "./workflowCatalogClient";
import { writeWorkflowDraftBuffer } from "./WorkflowDraftCache";

export function WorkflowDraftEditor({ projectId, initial, record, nodes, i18n, onClose, onSaved, onCopy, onPrepareRun, actorKey, initialDirty }: {
  projectId: string; initial: WorkflowDraftDefinition; record: WorkflowDraftRecord | null; nodes: readonly WorkflowLineageNode[]; i18n: I18nApi;
  onClose: () => void; onSaved: (record: WorkflowDraftRecord) => void;
  onCopy: (definition: WorkflowDraftDefinition) => void;
  onPrepareRun?: (record: WorkflowDraftRecord) => void;
  actorKey?: string | null; initialDirty?: boolean;
}) {
  const t = (key: string) => workflowEditorLabel(i18n, key);
  const [draft, setDraft] = useState(initial), [saved, setSaved] = useState(record), [selected, setSelected] = useState(initial.nodes.length ? 0 : -1);
  const [dirty, setDirty] = useState(initialDirty ?? !record), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [conflict, setConflict] = useState(false), [closing, setClosing] = useState(false);
  const [publishedVersion, setPublishedVersion] = useState<number | null>(record?.publishedVersion ?? null);
  const [agents, setAgents] = useState<WorkflowInvocationOption[]>([]), [agentState, setAgentState] = useState<"loading" | "ready" | "failed">("loading"), [agentReload, setAgentReload] = useState(0);
  const [roles, setRoles] = useState<Array<{ id: string; label: string }>>([]);
  const mounted = useRef(true);
  const history = useRef(new WorkflowEditorHistory());
  const workspace = useRef<HTMLDivElement>(null);
  const flowSettings = useRef<HTMLDetailsElement>(null);
  const problemList = useRef<HTMLDetailsElement>(null);
  const backButton = useRef<HTMLButtonElement>(null), closeGuard = useRef<HTMLDivElement>(null);
  const palette = useRef<HTMLDivElement>(null);
  const [removalNotice, setRemovalNotice] = useState<{ name: string; connections: number } | null>(null);
  function focusCloseGuard() {
    const button = closeGuard.current?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    button?.scrollIntoView?.({ block: "nearest" }); button?.focus({ preventScroll: true });
  }
  function cancelClose() {
    if (busy) return;
    setClosing(false); backButton.current?.scrollIntoView?.({ block: "nearest" }); backButton.current?.focus({ preventScroll: true });
  }
  function requestClose() {
    if (!dirty) { onClose(); return; }
    setClosing(true); if (closing && !busy) focusCloseGuard();
  }
  useLayoutEffect(() => {
    if (!closing) return;
    if (!dirty) { setClosing(false); backButton.current?.focus({ preventScroll: true }); }
    else if (!busy) focusCloseGuard();
  }, [closing, busy, dirty]);
  function reviewSetup() {
    const list = problemList.current;
    if (!list) return;
    list.open = true;
    const target = list.querySelector<HTMLElement>("button") ?? list.querySelector<HTMLElement>("summary");
    (target ?? list).scrollIntoView?.({ block: "nearest" });
    target?.focus({ preventScroll: true });
  }
  function focusFlowSetting(path: string) {
    if (!flowSettings.current) return;
    flowSettings.current.open = true;
    const field = flowSettings.current.querySelector<HTMLElement>(path === "title" ? "input" : "select");
    field?.scrollIntoView?.({ block: "nearest" }); field?.focus({ preventScroll: true });
  }
  const [focusProblem, setFocusProblem] = useState<boolean | "retry" | "entry" | "palette" | "new" | { field: string }>(false);
  const [focusDestination, setFocusDestination] = useState<string | null>(null);
  useEffect(() => {
    if (!focusDestination) return;
    const row = [...(workspace.current?.querySelectorAll<HTMLElement>('.workflow-editor-destination') ?? [])].find(element => element.dataset.outcome === focusDestination);
    const control = row?.querySelector<HTMLSelectElement>('select');
    row?.scrollIntoView?.({ block: "nearest" }); control?.focus({ preventScroll: true });
    setFocusDestination(null);
  }, [selected, focusDestination]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { writeWorkflowDraftBuffer(actorKey, projectId, dirty ? { initial: draft, record: saved, dirty } : null); }, [actorKey, projectId, draft, saved, dirty]);
  useEffect(() => {
    if (!focusProblem) return;
    if (focusProblem === "entry") { focusFlowSetting("entryNodeId"); setFocusProblem(false); return; }
    if (focusProblem === "palette") {
      const button = palette.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
      button?.scrollIntoView?.({ block: "nearest" }); button?.focus({ preventScroll: true });
      setFocusProblem(false); return;
    }
    const inspector = workspace.current?.querySelector<HTMLElement>(".workflow-editor-inspector");
    const path = typeof focusProblem === "object" ? focusProblem.field : "";
    const field = [...(inspector?.querySelectorAll<HTMLElement>('[data-workflow-field]') ?? [])].find(row => path === row.dataset.workflowField || path.startsWith(`${row.dataset.workflowField}.`));
    const binding = path.startsWith("inputs.") ? [...(inspector?.querySelectorAll<HTMLElement>('[data-input-name]') ?? [])].sort((a, b) => (b.dataset.inputName?.length ?? 0) - (a.dataset.inputName?.length ?? 0)).find(row => path === `inputs.${row.dataset.inputName}` || path.startsWith(`inputs.${row.dataset.inputName}.`)) : null;
    const target = binding?.querySelector<HTMLElement>('.workflow-editor-value') ?? field;
    const disclosure = target?.closest('details');
    if (disclosure) disclosure.open = true;
    const retrySettings = focusProblem === "retry" ? inspector?.querySelector<HTMLDetailsElement>(".workflow-editor-retry-settings") : null;
    if (retrySettings) retrySettings.open = true;
    const control = target?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)') ?? target?.querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)') ?? target?.querySelector<HTMLElement>('[role="status"]') ?? retrySettings?.querySelector<HTMLInputElement>('input[aria-invalid="true"]') ?? retrySettings?.querySelector<HTMLInputElement>("input") ?? inspector?.querySelector<HTMLInputElement>("input, select");
    (control ?? inspector)?.scrollIntoView?.({ block: "nearest" });
    control?.focus({ preventScroll: true });
    if (focusProblem === "new" && control instanceof HTMLInputElement) control.select();
    setFocusProblem(false);
  }, [selected, focusProblem]);
  useEffect(() => {
    const controller = new AbortController();
    loadWorkflowReviewerRoles(controller.signal).then(response => { if (!controller.signal.aborted) setRoles(response.roles.map(role => ({ id: role.id, label: role.label }))); }).catch(() => undefined);
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setAgentState("loading");
    loadWorkflowAgents(projectId, controller.signal).then(response => {
      if (!controller.signal.aborted) { setAgents(response.apps.filter(app => app.projectId === projectId && app.projectBinding.projectId === projectId && app.status === "published" && app.resourceType === "runtime-agent").map(app => ({ id: app.agentId, label: app.title, version: String(app.version), kind: "agent", parameters: app.inputParameters }))); setAgentState("ready"); }
    }).catch(() => { if (!controller.signal.aborted) setAgentState("failed"); });
    return () => controller.abort();
  }, [projectId, agentReload]);
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", guard); return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);
  const options: WorkflowInvocationOption[] = [...agents, ...nodes.flatMap(node => {
    const logic = workflowObject(workflowObject(node.payload).workflowLineageLogic);
    return node.kind === "aip" && logic.projectId === projectId && typeof logic.functionId === "string" && typeof logic.version === "string" ? [{ id: logic.functionId, label: node.label, version: logic.version, kind: "logic" as const }] : [];
  })];
  function edit(next: WorkflowDraftDefinition, coalesceText = false) {
    if (next === draft || JSON.stringify(next) === JSON.stringify(draft)) return;
    const target = document.activeElement;
    const textControl = target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit"].includes(target.type);
    history.current.record({ definition: draft, selected }, coalesceText && textControl ? target : null);
    setDraft(next); setRemovalNotice(null); setDirty(!saved || JSON.stringify(next) !== JSON.stringify(saved.definition)); if (!conflict) setError(null);
  }
  function restore(direction: "undo" | "redo", focusRestored = false) {
    if (busy) return;
    const next = history.current[direction]({ definition: draft, selected });
    if (!next) return;
    setDraft(next.definition); setSelected(next.selected); setFocusProblem(focusRestored && next.selected >= 0); setRemovalNotice(null);
    setDirty(!saved || JSON.stringify(next.definition) !== JSON.stringify(saved.definition));
    if (!conflict) setError(null);
  }
  function insert(outcome: string, kind: WorkflowKind) {
    const next = insertWorkflowNode(draft, workflowText(workflowObject(draft.nodes[selected]).id), outcome, createWorkflowNode(kind, workflowUniqueNodeLabel(draft, t(kind)), `step-${crypto.randomUUID()}`));
    if (next === draft) { setError(t("insertUnavailable")); return; }
    edit(next); setSelected(next.nodes.length - 1); setFocusProblem("new");
  }
  function removeSelected() {
    if (busy || selected < 0 || selected >= draft.nodes.length) return;
    const node = workflowObject(draft.nodes[selected]), id = workflowText(node.id), next = removeWorkflowNode(draft, selected);
    const parent = id ? draft.edges.map(workflowObject).flatMap(edge => {
      if (edge.to !== id || edge.from === id) return [];
      const index = next.nodes.findIndex(raw => workflowObject(raw).id === edge.from), outcome = workflowText(edge.outcome);
      return index >= 0 && workflowOutcomes(workflowKind(next.nodes[index])).includes(outcome) ? [{ index, outcome }] : [];
    })[0] : undefined;
    const following = id ? draft.edges.map(workflowObject).find(edge => edge.from === id && edge.to !== id && next.nodes.some(raw => workflowObject(raw).id === edge.to)) : undefined;
    const followingIndex = following ? next.nodes.findIndex(raw => workflowObject(raw).id === following.to) : -1;
    edit(next); setSelected(parent?.index ?? (followingIndex >= 0 ? followingIndex : Math.min(selected, next.nodes.length - 1)));
    setFocusDestination(null); setFocusProblem(false);
    setRemovalNotice({ name: workflowText(node.label) || t("unnamed"), connections: draft.edges.length - next.edges.length });
    if (!next.nodes.length) setFocusProblem("palette");
    else if (id && draft.entryNodeId === id) setFocusProblem("entry");
    else if (parent) setFocusDestination(parent.outcome);
    else setFocusProblem(true);
  }
  async function save(close = false) {
    history.current.breakGroup();
    setBusy(true); setError(null);
    try {
      const response = await saveWorkflowDraft(projectId, draft, saved?.revision ?? null);
      if (!mounted.current) return;
      const next = { ...response.draft, publishedVersion: response.draft.publishedVersion ?? publishedVersion };
      setSaved(next); setDraft(next.definition); setPublishedVersion(next.publishedVersion); setDirty(false); setConflict(false); setRemovalNotice(null); onSaved(next);
      if (close) onClose();
    } catch (reason) { if (mounted.current) { setError(workflowEditorError(i18n, reason)); setConflict(workflowRevisionConflict(reason)); } }
    finally { if (mounted.current) setBusy(false); }
  }
  async function publish() {
    if (!saved || dirty || saved.problems.length || saved.revision === publishedVersion) return;
    setBusy(true); setError(null);
    try { const response = await publishWorkflowDraft(projectId, draft.id, saved.revision); if (mounted.current) { setPublishedVersion(response.version.version); const next = { ...saved, publishedVersion: response.version.version }; setSaved(next); onSaved(next); } }
    catch (reason) { if (mounted.current) { setError(workflowEditorError(i18n, reason)); setConflict(workflowRevisionConflict(reason)); } }
    finally { if (mounted.current) setBusy(false); }
  }
  const selectedNode = workflowObject(draft.nodes[selected]);
  const entry = draft.nodes.map(workflowObject).find(node => node.id === draft.entryNodeId);
  const currentPublished = !dirty && saved?.revision === publishedVersion;
  const currentProblems = useMemo(() => validateWorkflowDefinition(draft).problems, [draft]);
  const validationDefinition = dirty ? draft : saved?.definition ?? draft;
  const displayedProblems = workflowDisplayProblems(dirty ? currentProblems : saved?.problems ?? currentProblems);
  const problemNodeIds = new Set(displayedProblems.flatMap(problem => { const id = workflowProblemNodeId(problem.path, validationDefinition); return id ? [id] : []; }));
  return <section className="workflow-draft-editor" aria-label={t("editor")} onKeyDown={event => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || !(event.ctrlKey || event.metaKey) || busy) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return;
    const key = event.key.toLowerCase();
    const direction = key === "z" ? event.shiftKey ? "redo" : "undo" : key === "y" && !event.shiftKey ? "redo" : null;
    if (direction && (direction === "undo" ? history.current.canUndo : history.current.canRedo)) { event.preventDefault(); restore(direction); }
  }}>
    <header className="workflow-editor-heading"><button ref={backButton} type="button" onClick={requestClose} disabled={busy}>← {t("back")}</button><div><h2>{draft.title}</h2><span role="status">{busy ? t("saving") : dirty ? t("unsaved") : currentPublished ? `${t("published")} v${publishedVersion}` : `${t("saved")} · ${t("revision")} ${saved?.revision ?? ""}`}</span></div><button type="button" disabled={busy || !dirty} onClick={() => void save()}>{t("save")}</button>{displayedProblems.length ? <button type="button" className="workflow-editor-setup-link" disabled={busy} onClick={reviewSetup}>{t("reviewSetup").replace("{count}", i18n.number(displayedProblems.length))}</button> : null}<button type="button" disabled={busy || dirty || !saved || Boolean(saved.problems.length) || currentPublished} title={dirty ? t("saveFirst") : saved?.problems.length ? t("problems") : undefined} onClick={() => void publish()}>{t("publish")}</button>{currentPublished && saved && onPrepareRun ? <button type="button" className="workflow-catalog-primary" disabled={busy} onClick={() => onPrepareRun(saved)}>{t("prepareRun")}</button> : null}</header>
    {publishedVersion && !currentPublished ? <p className="workflow-editor-publication-status">{t("unpublishedChanges")} · {t("published")} v{publishedVersion}</p> : null}
    {error ? <div className="workflow-editor-alert" role="alert">{error}{conflict ? <><span>{t("conflictHint")}</span><button type="button" disabled={busy} onClick={() => onCopy(draft)}>{t("saveCopy")}</button></> : null}</div> : null}
    {closing ? <div ref={closeGuard} className="workflow-editor-close-guard" role="alert" onKeyDown={event => { if (event.key === "Escape" && !busy) { event.preventDefault(); event.stopPropagation(); cancelClose(); } }}><span>{t("leaveHint")}</span><button type="button" aria-keyshortcuts="Escape" disabled={busy} onClick={cancelClose}>{t("continueEditing")}</button><button type="button" disabled={busy} onClick={onClose}>{t("discard")}</button><button type="button" disabled={busy} onClick={() => void save(true)}>{t("saveAndBack")}</button></div> : null}
    <details className="workflow-editor-flow-settings" ref={flowSettings}>
      <summary><span>{t("flowSettings")}</span><small>{t("startStep")}: {entry ? workflowText(entry.label) || t("unnamed") : t("entryNotSet")}</small></summary>
      <div className="workflow-editor-basics"><label>{t("flowName")}<input aria-label={t("flowName")} value={draft.title} maxLength={200} disabled={busy} onChange={event => edit({ ...draft, title: event.target.value }, true)} /></label><label>{t("startStep")}<select aria-label={t("startStep")} value={draft.entryNodeId} disabled={busy} onChange={event => edit({ ...draft, entryNodeId: event.target.value })}><option value="">{t("chooseStep")}</option>{draft.nodes.map((node, index) => { const row = workflowObject(node); return <option key={index} value={workflowText(row.id)}>{workflowText(row.label) || t("unnamed")}</option>; })}</select></label></div>
    </details>
    <div className="workflow-editor-tools">
      <div className="workflow-editor-palette" ref={palette} aria-label={t("addStep")}><span>{t("addStep")}</span>{workflowKinds.map(kind => <button type="button" disabled={busy || draft.nodes.length >= 200} key={kind} onClick={() => { const node = createWorkflowNode(kind, workflowUniqueNodeLabel(draft, t(kind)), `step-${crypto.randomUUID()}`); edit({ ...draft, entryNodeId: draft.entryNodeId || node.id, nodes: [...draft.nodes, node] }); setSelected(draft.nodes.length); setFocusProblem("new"); }}>{t(kind)}</button>)}</div>
      <div className="workflow-editor-history" role="group" aria-label={t("editHistory")}><button type="button" title={t("historyHint")} aria-keyshortcuts="Control+Z Meta+Z" disabled={busy || !history.current.canUndo} onClick={() => restore("undo")}>{t("undo")}</button><button type="button" title={t("historyHint")} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y" disabled={busy || !history.current.canRedo} onClick={() => restore("redo")}>{t("redo")}</button></div>
    </div>
    {removalNotice ? <div className="workflow-editor-removal-notice" role="status"><span>{t("removedStep").replace("{count}", i18n.number(removalNotice.connections)).replace("{name}", removalNotice.name)}</span><button type="button" disabled={busy} onClick={() => restore("undo", true)}>{t("undo")}</button></div> : null}
    <div className="workflow-editor-workspace" ref={workspace}><WorkflowEditorDiagram focusSelected problemNodeIds={problemNodeIds} draft={draft} selected={selected} branchesDisabled={busy} onSelectBranch={(index, outcome) => { setSelected(index); setFocusProblem(false); setFocusDestination(outcome); }} onSelect={index => { setSelected(index); setFocusProblem(index >= 0); }} i18n={i18n} />{selected >= 0 && selected < draft.nodes.length ? <WorkflowNodeInspector key={workflowText(selectedNode.id) || selected} draft={draft} index={selected} options={options} agentState={agentState} onReloadAgents={() => setAgentReload(value => value + 1)} roles={roles} i18n={i18n} disabled={busy} onPatch={patch => edit({ ...draft, nodes: draft.nodes.map((node, index) => index === selected ? { ...workflowObject(node), ...patch } : node) }, Object.keys(patch).every(key => ["label", "instructions", "left", "right", "inputs"].includes(key)))} onDestination={(outcome, to) => edit(setWorkflowDestination(draft, workflowText(selectedNode.id), outcome, to))} onNavigate={id => { const index = draft.nodes.findIndex(node => workflowObject(node).id === id); if (index >= 0) { setFocusDestination(null); setSelected(index); setFocusProblem(true); } }} onInsert={insert} onRemove={removeSelected} /> : <aside className="workflow-editor-inspector"><p>{t("selectStep")}</p></aside>}</div>
    {displayedProblems.length ? <details ref={problemList} key={dirty ? "current" : "saved"} className="workflow-editor-problems" data-validation={dirty ? "current" : "saved"} open={!dirty}><summary>{t(dirty ? "currentValidation" : "problems")} ({i18n.number(displayedProblems.length)})</summary><ul>{displayedProblems.slice(0, 100).map((problem, index) => {
      const id = workflowProblemNodeId(problem.path, validationDefinition);
      const currentIndex = id ? draft.nodes.findIndex(node => workflowObject(node).id === id) : -1;
      const label = workflowProblemLabel(i18n, problem.code);
      const name = currentIndex >= 0 ? workflowText(workflowObject(draft.nodes[currentIndex]).label) : "";
      return <li key={index} data-problem-path={problem.path}>{currentIndex >= 0 ? <button type="button" onClick={() => { setSelected(currentIndex); setFocusDestination(null); const outcome = problem.code === "missing_outcome" && id ? problem.path.slice(`nodes.${id}.`.length) : ""; if (workflowOutcomes(workflowKind(draft.nodes[currentIndex])).includes(outcome)) { setFocusProblem(false); setFocusDestination(outcome); } else { const prefix = id ? `nodes.${id}.` : ""; const field = prefix && problem.path.startsWith(prefix) ? problem.path.slice(prefix.length) : problem.path.replace(/^nodes\[\d+\]\./, ""); setFocusProblem(problem.code === "invalid_retry" ? "retry" : { field }); } }}>{name ? name + " · " : ""}{label}</button> : ["title", "entryNodeId"].includes(problem.path) ? <button type="button" onClick={() => focusFlowSetting(problem.path)}>{label}</button> : <strong>{label}</strong>}</li>;
    })}</ul></details> : null}
  </section>;
}
