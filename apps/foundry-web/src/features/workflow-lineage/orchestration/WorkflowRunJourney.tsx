import { useState } from "react";
import type { WorkflowDefinition, WorkflowRunSummary } from "#shared/workflow-orchestration";
import type { I18nApi } from "../../../i18n";
import { WorkflowRunDiagram } from "./WorkflowRunDiagram";
import { WorkflowRunProgress } from "./WorkflowRunProgress";
import { WorkflowNativeResultPanel } from "./WorkflowNativeResultPanel";

export function WorkflowRunJourney({ projectId, run, i18n }: { projectId: string; run: WorkflowRunSummary; i18n: I18nApi }) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectionRequest, setSelectionRequest] = useState(0);
  const [navigableNodes, setNavigableNodes] = useState<ReadonlySet<string>>(() => new Set());
  const [definition, setDefinition] = useState<WorkflowDefinition | null>(null);
  const nativeNodeId = selectedNodeId ?? [...(run.progress?.entries ?? [])].reverse().find(entry => entry.kind === "native_completed")?.nodeId;
  const nativeNode = definition?.projectId === projectId && definition.id === run.workflowId ? definition.nodes.find(node => node.id === nativeNodeId && node.kind === "operation") : undefined;
  return <div className="workflow-run-body">
    <WorkflowRunDiagram projectId={projectId} run={run} i18n={i18n} selectedNodeId={selectedNodeId} onSelectNode={setSelectedNodeId} selectionRequest={selectionRequest} onNavigableNodesChange={setNavigableNodes} onDefinitionChange={setDefinition} />
    <WorkflowRunProgress run={run} i18n={i18n} selectedNodeId={selectedNodeId ?? run.nodeId} navigableNodes={navigableNodes} onInspectStep={nodeId => { setSelectedNodeId(nodeId); setSelectionRequest(value => value + 1); }} />
    {nativeNode?.kind === "operation" ? <WorkflowNativeResultPanel key={`${run.runId}:${nativeNode.id}`} projectId={projectId} run={run} node={nativeNode} i18n={i18n} /> : null}
  </div>;
}
