import type { LogicFunctionDefinition } from "#shared/logic";
import type { WorkflowLineageEdge } from "#shared/workflow-lineage";
import { edge, logicNodeId } from "./workflow_lineage_model.js";

/** Project only explicit function calls whose endpoints are visible in this governed graph. */
export function workflowLineageLogicDependencies(
  definitions: readonly LogicFunctionDefinition[],
  visibleNodeIds: ReadonlySet<string>
): WorkflowLineageEdge[] {
  const result = new Map<string, WorkflowLineageEdge>();
  for (const definition of definitions) {
    const consumer = logicNodeId(definition.id);
    if (!visibleNodeIds.has(consumer)) continue;
    for (const block of definition.blocks) {
      if (block.kind !== "execute_function" || !block.functionId || block.functionId === definition.id) continue;
      const dependency = logicNodeId(block.functionId);
      if (!visibleNodeIds.has(dependency)) continue;
      const id = `edge-logic-function-${encodeURIComponent(definition.id)}-${encodeURIComponent(block.functionId)}`;
      result.set(id, edge({
        id,
        from: dependency,
        to: consumer,
        label: "used by",
        relationType: "logic_uses_function",
        branchState: "live",
        sourceContract: "logic.function.blocks.functionId",
        confidence: "declared"
      }));
    }
  }
  return [...result.values()];
}
