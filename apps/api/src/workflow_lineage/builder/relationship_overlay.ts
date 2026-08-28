import type {
  WorkflowLineageEdge,
  WorkflowLineageNode,
  WorkflowLineageRelationshipRecord,
  WorkflowLineageRelationships
} from "#shared/workflow-lineage";
import { edge } from "./workflow_lineage_model.js";

function relationshipRecordToEdge(
  relationship: WorkflowLineageRelationshipRecord,
  nodeIds: ReadonlySet<string>
): WorkflowLineageEdge | null {
  if (!nodeIds.has(relationship.from) || !nodeIds.has(relationship.to)) return null;
  return edge({
    id: relationship.id,
    from: relationship.from,
    to: relationship.to,
    label: relationship.label,
    relationType: relationship.relationType,
    branchState: relationship.branchState ?? "changed",
    updatedAt: relationship.updatedAt,
    updatedBy: relationship.updatedBy,
    sourceContract: "workflow_lineage.relationships",
    confidence: "declared"
  });
}

export function mergeRelationshipOverlay(
  nodes: WorkflowLineageNode[],
  edges: WorkflowLineageEdge[],
  relationships: WorkflowLineageRelationships
): { edges: WorkflowLineageEdge[]; diagnostics: string[] } {
  const nodeIds = new Set(nodes.map((item) => item.id));
  const removedEdgeIds = new Set(relationships.removedEdgeIds);
  const merged = new Map<string, WorkflowLineageEdge>();
  for (const item of edges) {
    if (!removedEdgeIds.has(item.id)) merged.set(item.id, item);
  }
  const diagnostics: string[] = [];
  for (const relationship of relationships.relationships) {
    const relationshipEdge = relationshipRecordToEdge(relationship, nodeIds);
    if (!relationshipEdge) {
      diagnostics.push(`Relationship ${relationship.id} references missing workflow lineage node(s).`);
      continue;
    }
    merged.set(relationshipEdge.id, relationshipEdge);
  }
  return {
    edges: [...merged.values()],
    diagnostics
  };
}
