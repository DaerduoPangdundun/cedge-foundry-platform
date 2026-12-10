import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { WorkflowDefinition, WorkflowRunSummary } from "#shared/workflow-orchestration";
import type { I18nApi } from "../../../i18n";
import { loadWorkflowVersion } from "./workflowCatalogClient";
import { WorkflowEditorDiagram } from "./WorkflowEditorDiagram";

export function WorkflowRunDiagram({ projectId, run, i18n, selectedNodeId, onSelectNode, selectionRequest = 0, onNavigableNodesChange, onDefinitionChange }: { projectId: string; run: WorkflowRunSummary; i18n: I18nApi; selectedNodeId?: string | null; onSelectNode?: (nodeId: string) => void; selectionRequest?: number; onNavigableNodesChange?: (nodeIds: ReadonlySet<string>) => void; onDefinitionChange?: (definition: WorkflowDefinition | null) => void }) {
  const t = (key: string) => i18n.t(`workflowLineage.run.${key}` as never);
  const [definition, setDefinition] = useState<WorkflowDefinition | null>(null), [failed, setFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    const controller = new AbortController(); setDefinition(null); setFailed(false); setSelectedId(null);
    loadWorkflowVersion(projectId, run.workflowId, run.workflowVersion, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      const published = response.version, candidate = published.definition;
      if (run.projectId !== projectId || published.version !== run.workflowVersion || candidate.id !== run.workflowId || candidate.projectId !== projectId || !Array.isArray(candidate.nodes) || !candidate.nodes.length || !Array.isArray(candidate.edges)) throw new Error("publication scope mismatch");
      setDefinition(candidate);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [projectId, run.workflowId, run.workflowVersion, retry]);
  useEffect(() => { onNavigableNodesChange?.(new Set(definition?.nodes.map(node => node.id) ?? [])); }, [definition, onNavigableNodesChange]);
  useEffect(() => { onDefinitionChange?.(definition); }, [definition, onDefinitionChange]);
  const selected = definition?.nodes.findIndex(node => node.id === (selectedNodeId ?? selectedId ?? run.nodeId)) ?? -1;
  useLayoutEffect(() => {
    if (!selectionRequest || selected < 0) return;
    const canvas = section.current?.querySelector<HTMLElement>('.workflow-editor-diagram-viewport');
    canvas?.scrollIntoView?.({ block: "nearest" }); canvas?.focus({ preventScroll: true });
  }, [selectionRequest, definition]);
  return <section ref={section} className="workflow-run-diagram" aria-label={t("runDiagram")}>
    <h4>{t("runDiagram")} <small>v{run.workflowVersion}</small></h4>
    <p className="workflow-run-note">{t("diagramReadonly")}</p>
    {failed ? <div role="alert"><p>{t("diagramFailed")}</p><button type="button" onClick={() => setRetry(value => value + 1)}>{t("refresh")}</button></div> : !definition ? <p role="status">{t("loading")}</p> : <>
      {run.progress?.truncated ? <p className="workflow-run-note">{t("progressTruncated")}</p> : null}
      <WorkflowEditorDiagram draft={definition} run={run} selected={selected} selectionRequest={selectionRequest} onSelect={index => { const nodeId = definition.nodes[index]?.id; if (nodeId) { setSelectedId(nodeId); onSelectNode?.(nodeId); } }} i18n={i18n} />
      <div className="workflow-run-diagram-legend"><span className="recorded">{t("stepRecorded")}</span><span className="current">{t("currentStep")}</span><span>{t("stepUnrecorded")}</span></div>
    </>}
  </section>;
}
