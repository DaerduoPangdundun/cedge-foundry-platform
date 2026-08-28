import type { PipelineNodeViewColor, PipelineNodeViewState } from "../core/pipelineTypes";

export function setPipelineNodeColor(
  states: Record<string, PipelineNodeViewState>,
  nodeId: string,
  color: PipelineNodeViewColor | null
): Record<string, PipelineNodeViewState> {
  const current = states[nodeId] ?? {};
  return writePipelineNodeViewState(states, nodeId, { ...current, color: color ?? undefined });
}

export function togglePipelineNodeHidden(
  states: Record<string, PipelineNodeViewState>,
  nodeId: string
): Record<string, PipelineNodeViewState> {
  const current = states[nodeId] ?? {};
  return writePipelineNodeViewState(states, nodeId, { ...current, hidden: !current.hidden });
}

export function setPipelineNodesHidden(
  states: Record<string, PipelineNodeViewState>,
  nodeIds: string[],
  hidden: boolean
): Record<string, PipelineNodeViewState> {
  return [...new Set(nodeIds)].reduce((nextStates, nodeId) => {
    const current = nextStates[nodeId] ?? {};
    return writePipelineNodeViewState(nextStates, nodeId, { ...current, hidden });
  }, states);
}

function writePipelineNodeViewState(
  states: Record<string, PipelineNodeViewState>,
  nodeId: string,
  next: PipelineNodeViewState
): Record<string, PipelineNodeViewState> {
  const compact = {
    ...(next.color ? { color: next.color } : {}),
    ...(next.hidden ? { hidden: true } : {})
  };
  if (!Object.keys(compact).length) {
    const { [nodeId]: _removed, ...rest } = states;
    return rest;
  }
  return { ...states, [nodeId]: compact };
}
