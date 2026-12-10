import { Icon } from "@blueprintjs/core";
import { useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { WorkflowDefinition, WorkflowDraftDefinition, WorkflowRunSummary } from "#shared/workflow-orchestration";
import type { I18nApi } from "../../../i18n";
import { workflowDiagramLayout, workflowKind, workflowObject, workflowText } from "./WorkflowEditorModel";
import { workflowConditionSummary, workflowEditorLabel } from "./WorkflowEditorLabels";
import { workflowRunDiagramEvidence } from "./WorkflowRunDiagramModel";

export function WorkflowEditorDiagram({ draft, selected, onSelect, i18n, run, focusSelected = false, selectionRequest = 0, onSelectBranch, branchesDisabled = false, problemNodeIds }: { draft: WorkflowDraftDefinition; selected: number; onSelect: (index: number) => void; i18n: I18nApi; run?: WorkflowRunSummary; focusSelected?: boolean; selectionRequest?: number; onSelectBranch?: (index: number, outcome: string) => void; branchesDisabled?: boolean; problemNodeIds?: ReadonlySet<string> }) {
  const layout = useMemo(() => workflowDiagramLayout(draft), [draft]);
  const viewport = useRef<HTMLDivElement>(null);
  const marker = useId().replaceAll(":", "");
  const [zoom, setZoom] = useState(1), [panning, setPanning] = useState(false);
  const [fitEpoch, setFitEpoch] = useState(0);
  const viewMode = useRef<"auto" | "overview" | "step">(run ? "step" : "auto");
  const previousSelection = useRef({ selected, selectionRequest });
  const zoomAnchor = useRef<{ x: number; y: number } | null>(null);
  const pan = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null);
  const helpId = useId();
  const t = (key: string) => workflowEditorLabel(i18n, key);
  const tr = (key: string) => i18n.t(`workflowLineage.run.${key}` as never);
  const evidence = useMemo(() => run ? workflowRunDiagramEvidence(draft as WorkflowDefinition, run) : null, [draft, run]);
  const focusSelection = Boolean(run) || focusSelected;
  const currentIndex = run ? draft.nodes.findIndex(raw => workflowObject(raw).id === run.nodeId) : -1;
  const routes = layout.routes.map(route => {
    const label = route.outcome === "rejected" ? tr("reject") : t(route.outcome);
    const estimatedWidth = Array.from(label).reduce((width, character) => width + (character.charCodeAt(0) > 255 ? 11 : 6), 0);
    return { ...route, label, estimatedWidth, labelWidth: Math.max(34, Math.min(132, estimatedWidth + 16)) };
  });
  function selectBranch(index: number, outcome: string) {
    viewMode.current = "step";
    zoomAnchor.current = null;
    if (index === selected) centerStep(index);
    if (focusSelection) setZoom(value => Math.max(.8, value));
    onSelectBranch?.(index, outcome);
  }
  function fit(overview = false) {
    const element = viewport.current;
    if (!element?.clientWidth || !element.clientHeight) return;
    zoomAnchor.current = null;
    if (overview) viewMode.current = "overview";
    const fitted = Math.max(.005, Math.min(1, (element.clientWidth - 24) / layout.width, (element.clientHeight - 24) / layout.height));
    if (overview) element.scrollTo?.({ left: 0, top: 0 });
    // Small drafts open as a readable overview; large graphs and explicit step selection keep a readable detail view.
    const detail = viewMode.current === "step" || viewMode.current === "auto" && fitted < .65;
    setZoom(focusSelection && selected >= 0 && detail ? Math.max(.8, fitted) : fitted);
    setFitEpoch(value => value + 1);
  }
  function zoomBy(factor: number) {
    const next = Math.min(1.5, Math.max(.005, zoom * factor)), element = viewport.current;
    if (next === zoom) return;
    if (element) zoomAnchor.current = {
      x: layout.width / 2 + (element.scrollLeft + element.clientWidth / 2 - Math.max(element.clientWidth, layout.width * zoom) / 2) / zoom,
      y: layout.height / 2 + (element.scrollTop + element.clientHeight / 2 - Math.max(element.clientHeight, layout.height * zoom) / 2) / zoom
    };
    setZoom(next);
  }
  function centerStep(index: number) {
    const element = viewport.current, position = layout.positions[index];
    if (!element || !position) return;
    element.scrollTo?.({ left: Math.max(element.clientWidth, layout.width * zoom) / 2 + (position.x + layout.nodeWidth / 2 - layout.width / 2) * zoom - element.clientWidth / 2, top: Math.max(element.clientHeight, layout.height * zoom) / 2 + (position.y + layout.nodeHeight / 2 - layout.height / 2) * zoom - element.clientHeight / 2 });
  }
  function startPan(event: PointerEvent<HTMLDivElement>) {
    const element = event.currentTarget;
    if (event.pointerType !== "mouse" || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.target instanceof Element && event.target.closest("button, input, select, textarea, a, summary, [contenteditable]:not([contenteditable='false'])") || element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight) return;
    pan.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop };
    element.setPointerCapture?.(event.pointerId); element.focus({ preventScroll: true }); setPanning(true); event.preventDefault();
  }
  function movePan(event: PointerEvent<HTMLDivElement>) {
    const active = pan.current;
    if (!active || active.id !== event.pointerId) return;
    event.currentTarget.scrollLeft = active.left - (event.clientX - active.x);
    event.currentTarget.scrollTop = active.top - (event.clientY - active.y);
  }
  function finishPan(event: PointerEvent<HTMLDivElement>) {
    if (pan.current?.id !== event.pointerId) return;
    pan.current = null; setPanning(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function selectStep(index: number) {
    viewMode.current = "step";
    zoomAnchor.current = null;
    if (index === selected) centerStep(index);
    if (focusSelection) setZoom(value => Math.max(.8, value));
    onSelect(index);
  }
  function locateCurrentStep() {
    if (currentIndex < 0) return;
    selectStep(currentIndex);
    viewport.current?.scrollIntoView?.({ block: "nearest" });
    viewport.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(fit, [layout.width, layout.height, focusSelection]);
  useLayoutEffect(() => {
    const previous = previousSelection.current;
    previousSelection.current = { selected, selectionRequest };
    if (previous.selected === selected && previous.selectionRequest === selectionRequest) return;
    if (focusSelection && selected >= 0) { viewMode.current = "step"; setZoom(value => Math.max(.8, value)); }
  }, [focusSelection, selected, selectionRequest]);
  useLayoutEffect(() => {
    const element = viewport.current, anchor = zoomAnchor.current;
    if (anchor && element) {
      zoomAnchor.current = null;
      element.scrollTo?.({ left: Math.max(element.clientWidth, layout.width * zoom) / 2 + (anchor.x - layout.width / 2) * zoom - element.clientWidth / 2, top: Math.max(element.clientHeight, layout.height * zoom) / 2 + (anchor.y - layout.height / 2) * zoom - element.clientHeight / 2 });
      return;
    }
    if (focusSelection) centerStep(selected);
  }, [selected, selectionRequest, zoom, fitEpoch, layout.width, layout.height, layout.positions[selected]?.x, layout.positions[selected]?.y, focusSelection]);
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    let size = { width: element.offsetWidth, height: element.offsetHeight };
    const observer = new ResizeObserver(() => {
      const next = { width: element.offsetWidth, height: element.offsetHeight };
      // Scrollbars change the content box while zooming; only a real viewport resize should refit.
      if (next.width === size.width && next.height === size.height) return;
      size = next; fit();
    }); observer.observe(element);
    return () => observer.disconnect();
  }, [layout.width, layout.height, focusSelection, selected >= 0]);
  return <div className={`workflow-editor-diagram-shell${run ? " is-run-diagram" : ""}`}>
    <div className="workflow-editor-zoom"><button type="button" onClick={() => fit(true)}>{t("fit")}</button><button type="button" aria-label={t("zoomOut")} onClick={() => zoomBy(1 / 1.25)}>−</button><span>{i18n.number(Math.round(zoom * 100))}%</span><button type="button" aria-label={t("zoomIn")} onClick={() => zoomBy(1.25)}>+</button>{currentIndex >= 0 ? <button type="button" onClick={locateCurrentStep}>{tr("locateCurrentStep")}</button> : null}<label className="workflow-editor-step-navigation">{run ? tr("inspectStep") : t("stepSettings")}<select aria-label={run ? tr("inspectStep") : t("stepSettings")} value={selected} onChange={event => selectStep(Number(event.target.value))}><option value={-1}>{run ? tr("inspectStep") : t("selectStep")}</option>{draft.nodes.map((raw, index) => <option key={index} value={index}>{workflowText(workflowObject(raw).label) || t("unnamed")}</option>)}</select></label></div>
    <span id={helpId} className="workflow-editor-canvas-help">{t("panHint")}</span>
    <div className={`workflow-editor-diagram-viewport${draft.nodes.length ? " has-nodes" : ""}${panning ? " is-panning" : ""}`} ref={viewport} role="region" aria-label={t("canvas")} aria-describedby={helpId} tabIndex={0} onPointerDown={startPan} onPointerMove={movePan} onPointerUp={finishPan} onPointerCancel={finishPan} onLostPointerCapture={finishPan}>
      {!draft.nodes.length ? <div className="workflow-editor-diagram-empty"><strong>{t("addFirst")}</strong><p>{t("addFirstHint")}</p></div> : <div className="workflow-editor-world" style={{ width: layout.width * zoom, height: layout.height * zoom }}>
        <div className="workflow-editor-diagram" style={{ width: layout.width, height: layout.height, marginLeft: -layout.width / 2, marginTop: -layout.height / 2, transform: `scale(${zoom})` }}>
          <svg width={layout.width} height={layout.height} aria-hidden="true">
            <defs><marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#8498ae" /></marker></defs>
            {routes.map(route => {
              const recorded = evidence?.recordedEdges.has(route.index), { label, estimatedWidth, labelWidth: width } = route;
              return <g key={route.index} data-recorded={recorded || undefined}>
                <path d={route.path} fill="none" stroke={recorded ? "#2c8460" : "#8498ae"} strokeWidth={recorded ? 2.5 : 1.5} markerEnd={`url(#${marker})`} />
                <circle cx={route.startX} cy={route.startY} r={3} fill="white" stroke={recorded ? "#2c8460" : "#8498ae"} />
                <circle cx={route.endX} cy={route.endY} r={3} fill="white" stroke={recorded ? "#2c8460" : "#8498ae"} />
                <rect className="workflow-editor-edge-label" x={route.labelX - width / 2} y={route.labelY - 10} width={width} height={20} rx={4} />
                <text x={route.labelX} y={route.labelY + 4} textAnchor="middle" textLength={estimatedWidth > 116 ? 116 : undefined} lengthAdjust={estimatedWidth > 116 ? "spacingAndGlyphs" : undefined}>{label}</text>
              </g>;
            })}
          </svg>
          {!run && onSelectBranch ? routes.map(route => {
            const source = workflowText(workflowObject(draft.nodes[route.from]).label) || t("unnamed");
            const label = `${t("configureBranch")}: ${source} · ${route.label}`;
            return <button key={`branch-${route.index}`} type="button" className="workflow-editor-branch-trigger" style={{ left: route.labelX - Math.max(44, route.labelWidth + 12) / 2, top: route.labelY - 15, width: Math.max(44, route.labelWidth + 12), height: 30 }} aria-label={label} title={label} disabled={branchesDisabled} onClick={() => selectBranch(route.from, route.outcome)} />;
          }) : null}
          {draft.nodes.map((raw, index) => {
            const node = workflowObject(raw), kind = workflowKind(raw), position = layout.positions[index];
            const rule = !run && kind === "condition" ? workflowConditionSummary(draft, raw, i18n) : null;
            const action = workflowObject(workflowObject(node.inputs).action).value;
            const operationLabel = kind === "operation" ? t(`operationMode.${action === "index" || action === "region" ? action : "page"}`) : null;
            return <button type="button" key={index} className={`workflow-editor-node kind-${kind ?? "unknown"}${!run && problemNodeIds?.has(String(node.id)) ? " has-problems" : ""}${kind === "end" ? ` outcome-${workflowText(node.outcome)}` : ""}${selected === index ? " selected" : ""}${run && run.nodeId === node.id ? " run-current" : ""}${evidence?.recordedNodes.has(String(node.id)) ? " run-recorded" : ""}`} style={{ left: position.x, top: position.y }} aria-pressed={selected === index} aria-current={run && run.nodeId === node.id ? "step" : undefined} onClick={() => selectStep(index)}>
              <span><span className="workflow-editor-node-kind"><Icon icon={kind === "agent" ? "predictive-analysis" : kind === "logic" ? "function" : kind === "operation" ? "cog" : kind === "condition" ? "fork" : kind === "approval" ? "person" : node.outcome === "rejected" ? "disable" : "tick-circle"} size={14} aria-hidden="true" /><span>{t(kind ?? "unknown")}</span></span>{draft.entryNodeId === node.id ? <em>{t("entry")}</em> : null}</span><strong>{workflowText(node.label) || t("unnamed")}</strong><small title={rule ?? undefined}>{!run && problemNodeIds?.has(String(node.id)) ? t("needsSetup") : run ? run.nodeId === node.id ? tr(`status.${run.status}`) : evidence?.recordedNodes.has(String(node.id)) ? tr("stepRecorded") : tr("stepUnrecorded") : kind === "end" ? t(workflowText(node.outcome)) : kind === "approval" ? t("reviewRequired") : operationLabel ?? rule ?? (node.version ? `v${String(node.version)}` : t("configure"))}</small>
            </button>;
          })}
        </div>
      </div>}
    </div>
  </div>;
}
