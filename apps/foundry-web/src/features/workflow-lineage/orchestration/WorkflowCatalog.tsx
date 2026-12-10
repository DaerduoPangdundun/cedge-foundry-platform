import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { WorkflowCatalogItem, WorkflowDraftDefinition, WorkflowDraftRecord } from "#shared/workflow-orchestration";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";
import { ApiError } from "../../../shared/api";
import { loadWorkflowCatalog, loadWorkflowDraft } from "./workflowCatalogClient";
import { WorkflowDraftEditor } from "./WorkflowDraftEditor";
import { readWorkflowDraftBuffer, writeWorkflowDraftBuffer, type WorkflowDraftBuffer } from "./WorkflowDraftCache";
import { workflowEditorError, workflowEditorLabel } from "./WorkflowEditorLabels";
import { routeWorkflowDraft, workflowDraftRouteTarget } from "./WorkflowCatalogRoute";
import "./WorkflowCatalog.css";
import { WorkflowRunWorkspace, workflowRunLabel } from "./WorkflowRunWorkspace";
import { WorkflowLineageLoading } from "../loading/WorkflowLineageLoading";
import { createWorkflowDraft, type WorkflowStarter } from "./WorkflowStarter";

export function WorkflowCatalog({ projectId, nodes, i18n, actorKey, onEditingChange }: { projectId: string | null; nodes: readonly WorkflowLineageNode[]; i18n: I18nApi; actorKey?: string | null; onEditingChange?: (editing: boolean) => void }) {
  if (!projectId) return <p>{workflowEditorLabel(i18n, "projectRequired")}</p>;
  return <ProjectWorkflowCatalog key={`${actorKey}:${projectId}`} projectId={projectId} nodes={nodes} i18n={i18n} actorKey={actorKey} onEditingChange={onEditingChange} />;
}

function ProjectWorkflowCatalog({ projectId, nodes, i18n, actorKey, onEditingChange }: { projectId: string; nodes: readonly WorkflowLineageNode[]; i18n: I18nApi; actorKey?: string | null; onEditingChange?: (editing: boolean) => void }) {
  const t = (key: string) => workflowEditorLabel(i18n, key);
  const [routeTarget] = useState(() => workflowDraftRouteTarget(projectId));
  const routeDraft = (id: string | null) => routeWorkflowDraft(projectId, id);
  useLayoutEffect(() => { if (routeTarget.stale) routeDraft(null); }, [routeTarget.stale]);
  const [items, setItems] = useState<WorkflowCatalogItem[]>([]), [cursor, setCursor] = useState<string>(), [loading, setLoading] = useState(true), [error, setError] = useState<unknown>(null);
  const [search, setSearch] = useState(""), [creating, setCreating] = useState(false), [name, setName] = useState("");
  const [launch, setLaunch] = useState<WorkflowCatalogItem | null>(null);
  const [starter, setStarter] = useState<WorkflowStarter>("blank");
  const [view, setView] = useState<"definitions" | "mine" | "reviews">(() => {
    const target = new URL(window.location.href); const value = target.searchParams.get("workflowRunView");
    return !target.searchParams.has("workflowDraft") && (value === "mine" || value === "reviews") ? value : "definitions";
  });
  const [selectedId, setSelectedId] = useState(routeTarget.id);
  const [draftError, setDraftError] = useState<unknown>(null), [draftReload, setDraftReload] = useState(0);
  const [editorLoading, setEditorLoading] = useState(Boolean(selectedId)), [editor, setEditor] = useState<WorkflowDraftBuffer | null>(() => { const buffer = readWorkflowDraftBuffer(actorKey, projectId); return view === "definitions" && (!selectedId || buffer?.initial.id === selectedId) ? buffer : null; });
  const catalogRegion = useRef<HTMLDivElement>(null), draftRetryButton = useRef<HTMLButtonElement>(null), retryFocus = useRef(false);
  useLayoutEffect(() => {
    if (!retryFocus.current || editorLoading) return;
    const target = editor ? catalogRegion.current?.querySelector<HTMLButtonElement>('.workflow-editor-heading button') : draftError ? draftRetryButton.current : null;
    if (!target) return;
    retryFocus.current = false; target.scrollIntoView?.({ block: "nearest" }); target.focus({ preventScroll: true });
  }, [editorLoading, editor, draftError]);
  const editing = Boolean(editor) || editorLoading || creating || view !== "definitions";
  useLayoutEffect(() => { onEditingChange?.(editing); return () => onEditingChange?.(false); }, [editing, onEditingChange]);
  const request = useRef<AbortController | null>(null);
  function load(next?: string) {
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    setLoading(true); setError(null);
    loadWorkflowCatalog(projectId, next, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      setItems(current => next ? [...new Map([...current, ...response.items].map(item => [item.workflowId, item])).values()] : response.items);
      setCursor(response.nextCursor ?? undefined);
    }).catch(reason => { if (!controller.signal.aborted) setError(reason); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
  }
  useEffect(() => { load(); return () => request.current?.abort(); }, [projectId]);
  useEffect(() => {
    if (!selectedId) return;
    const buffered = readWorkflowDraftBuffer(actorKey, projectId);
    if (buffered?.initial.id === selectedId) { setEditor(buffered); setEditorLoading(false); return; }
    const controller = new AbortController(); setEditorLoading(true); setDraftError(null);
    loadWorkflowDraft(projectId, selectedId, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      if (response.draft.definition.projectId !== projectId || response.draft.definition.id !== selectedId) throw new ApiError("workflow scope mismatch", 403, null);
      setEditor({ initial: response.draft.definition, record: response.draft, dirty: false });
    }).catch(reason => { if (!controller.signal.aborted) setDraftError(reason); }).finally(() => { if (!controller.signal.aborted) setEditorLoading(false); });
    return () => controller.abort();
  }, [projectId, selectedId, draftReload]);
  function openDraft(id: string) { setEditor(null); setEditorLoading(true); setDraftError(null); setSelectedId(id); setDraftReload(value => value + 1); routeDraft(id); }
  function close() { writeWorkflowDraftBuffer(actorKey, projectId, null); setEditor(null); setSelectedId(null); setDraftError(null); routeDraft(null); }
  function navigate(next: typeof view) {
    setLaunch(null); setView(next); setCreating(false); setSelectedId(null); setEditorLoading(false); setDraftError(null); retryFocus.current = false; routeDraft(null);
    if (next === "definitions") setEditor(readWorkflowDraftBuffer(actorKey, projectId));
    const url = new URL(window.location.href); url.searchParams.delete("workflowRun"); url.searchParams.delete("workflowRunProject");
    if (next === "definitions") url.searchParams.delete("workflowRunView"); else url.searchParams.set("workflowRunView", next);
    window.history.replaceState(window.history.state, "", url);
  }
  const visible = items.filter(item => `${item.title} ${item.workflowId}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  return <div className="workflow-catalog" ref={catalogRegion}>
    {editor ? <WorkflowDraftEditor key={editor.initial.id} actorKey={actorKey} initialDirty={editor.dirty} projectId={projectId} initial={editor.initial} record={editor.record} nodes={nodes} i18n={i18n} onClose={close} onPrepareRun={record => { close(); navigate("mine"); setLaunch({ workflowId: record.definition.id, title: record.definition.title, revision: record.revision, publishedVersion: record.publishedVersion ?? null, updatedAt: record.updatedAt, updatedBy: record.updatedBy }); }} onCopy={definition => { const copy = { ...structuredClone(definition), id: `workflow-${crypto.randomUUID()}`, title: `${definition.title.slice(0, 160)} ${t("copySuffix")}` }; setSelectedId(null); routeDraft(null); setEditor({ initial: copy, record: null, dirty: true }); }} onSaved={record => { routeDraft(record.definition.id); load(); }} /> : <>
      <header className="workflow-catalog-heading"><div><h2>{t("catalog")}</h2><p>{t("catalogHint")}</p></div>{view === "definitions" ? <><button type="button" onClick={() => load()} disabled={loading}>{t("refresh")}</button><button type="button" className="workflow-catalog-primary" disabled={editorLoading} onClick={() => setCreating(true)}>+ {t("create")}</button></> : null}</header>
      <nav className="workflow-catalog-tabs" aria-label={t("catalog")}>{(["definitions", "mine", "reviews"] as const).map(item => <button type="button" aria-current={view === item ? "page" : undefined} key={item} onClick={() => navigate(item)}>{workflowRunLabel(i18n, item)}</button>)}</nav>
      {view !== "definitions" ? <WorkflowRunWorkspace key={`${actorKey}:${projectId}:${view}`} projectId={projectId} view={view} initialWorkflowId={launch?.workflowId} workflows={launch ? [launch, ...items.filter(item => item.workflowId !== launch.workflowId)] : items} workflowsLoading={loading} workflowsFailed={Boolean(error)} onReloadWorkflows={() => load()} i18n={i18n} /> : <>
      {creating ? <form className="workflow-catalog-create" onSubmit={event => { event.preventDefault(); if (!name.trim()) return; setSelectedId(null); routeDraft(null); setEditor({ initial: createWorkflowDraft(projectId, name, starter, i18n), record: null, dirty: true }); setCreating(false); setName(""); setStarter("blank"); }}>
        <label>{t("flowName")}<input autoFocus required maxLength={200} value={name} onChange={event => setName(event.target.value)} /></label>
        <fieldset className="workflow-catalog-starters"><legend>{t("starter")}</legend>{(["blank", "agent"] as const).map(value => <label key={value} className={starter === value ? "is-selected" : undefined}><input type="radio" name="workflow-starter" value={value} checked={starter === value} onChange={() => setStarter(value)} /><span><strong>{t(`starter.${value}`)}</strong><small>{t(`starter.${value}Hint`)}</small></span></label>)}</fieldset>
<button type="submit" disabled={!name.trim()}>{t("startEditing")}</button><button type="button" onClick={() => setCreating(false)}>{t("cancel")}</button>
      </form> : null}
      {error ? <div className="workflow-editor-alert" role="alert">{workflowEditorError(i18n, error)}</div> : null}
      {draftError ? <div className="workflow-editor-alert" role="alert">{workflowEditorError(i18n, draftError)}{selectedId ? <button ref={draftRetryButton} type="button" disabled={editorLoading} onClick={() => { if (editorLoading) return; retryFocus.current = true; openDraft(selectedId); }}>{t("reloadDraft")}</button> : null}</div> : null}
      <input className="workflow-catalog-search" aria-label={t("search")} placeholder={t("search")} value={search} onChange={event => setSearch(event.target.value)} />
      {editorLoading ? <WorkflowLineageLoading workspace label={t("loadingDraft")} /> : loading && !items.length ? <div className="workflow-catalog-loading" role="status">{t("loading")}</div> : visible.length ? <div className="workflow-catalog-list">
        {visible.map(item => <button type="button" key={item.workflowId} onClick={() => openDraft(item.workflowId)}>
          <span className="workflow-catalog-flow-icon" aria-hidden="true">↳</span><span><strong>{item.title}</strong><small>{t("revision")} {i18n.number(item.revision)} · {new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.updatedAt))}</small></span><span className="workflow-catalog-status">{item.publishedVersion === item.revision ? `${t("published")} v${item.publishedVersion}` : item.publishedVersion ? t("unpublishedChanges") : t("draft")}</span><span aria-hidden="true">→</span>
        </button>)}
      </div> : !error ? <div className="workflow-catalog-empty"><h3>{search ? t("noMatches") : t("empty")}</h3><p>{search ? t("searchHint") : t("emptyHint")}</p></div> : null}
      {cursor ? <button type="button" disabled={loading} onClick={() => load(cursor)}>{loading ? t("loading") : t("loadMore")}</button> : null}
      </>}
    </>}
  </div>;
}
