import { useId } from "react";
import type { WorkflowLineageEdge, WorkflowLineageNode } from "#shared/workflow-lineage";

/** Preview only real, direct resource relationships. */
export function WorkflowLineageApplicationPreview({ nodeId, nodes, edges }: {
  nodeId: string; nodes: readonly WorkflowLineageNode[]; edges: readonly WorkflowLineageEdge[];
}) {
  const marker = useId().replace(/:/g, "");
  const root = nodes.find(node => node.id === nodeId);
  if (!root) return null;
  const neighbors = nodes.filter(node => node.id !== nodeId && edges.some(edge =>
    (edge.from === nodeId && edge.to === node.id) || (edge.to === nodeId && edge.from === node.id))).slice(0, 3);
  const short = (label: string, length: number) => label.length > length ? `${label.slice(0, length - 1)}…` : label;
  return <svg className="workflow-home-application-preview" viewBox="0 0 320 160" aria-hidden="true">
    <defs><marker id={marker} markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6" fill="none" stroke="currentColor" /></marker></defs>
    {neighbors.map((node, index) => {
      const y = 18 + index * 47;
      const incoming = edges.some(edge => edge.from === node.id && edge.to === nodeId);
      return <g key={node.id}>
        <path d={incoming ? `M132 ${y + 15} C160 ${y + 15} 154 80 182 80` : `M182 80 C154 80 160 ${y + 15} 132 ${y + 15}`} fill="none" stroke="currentColor" markerEnd={`url(#${marker})`} />
        <rect x="8" y={y} width="124" height="30" rx="4" />
        <text x="19" y={y + 19}>{short(node.label, 18)}</text>
      </g>;
    })}
    <rect className="workflow-home-preview-application" x="182" y="59" width="130" height="42" rx="5" />
    <text x="194" y="84">{short(root.label, 17)}</text>
  </svg>;
}
