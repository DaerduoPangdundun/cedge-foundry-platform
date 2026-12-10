import type { PipelineWorkspaceState } from '#shared/pipeline';

export function pipelineWorkspaceInputIds(workspace: PipelineWorkspaceState): ReadonlyMap<string, readonly string[]> {
  const inputIdsByNode = new Map<string, readonly string[]>();
  for (const transform of workspace.localTransforms) {
    if (!inputIdsByNode.has(transform.id)) inputIdsByNode.set(transform.id, [transform.sourceNodeId]);
  }
  for (const join of workspace.localJoins) {
    if (!inputIdsByNode.has(join.id)) inputIdsByNode.set(join.id, [join.leftNodeId, join.rightNodeId]);
  }
  for (const union of workspace.localUnions ?? []) {
    if (!inputIdsByNode.has(union.id)) inputIdsByNode.set(union.id, union.inputNodeIds);
  }
  return inputIdsByNode;
}

export function* pipelineUpstreamNodeIds(
  inputIdsByNode: ReadonlyMap<string, readonly string[]>,
  nodeId: string,
  visited = new Set<string>()
): IterableIterator<string> {
  const pending = [nodeId];
  while (pending.length) {
    const id = pending.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    yield id;
    const inputs = inputIdsByNode.get(id) ?? [];
    for (let index = inputs.length - 1; index >= 0; index -= 1) pending.push(inputs[index]!);
  }
}

/** Canonical upstream walk shared with native materialization and its admission authority. */
export function pipelineNodeUpstreamSyncIds(workspace: PipelineWorkspaceState, nodeId: string, visited = new Set<string>()): string[] {
  const inputIdsByNode = pipelineWorkspaceInputIds(workspace);
  const syncIds = new Set<string>();
  for (const id of pipelineUpstreamNodeIds(inputIdsByNode, nodeId, visited)) {
    if (!inputIdsByNode.has(id) && id.startsWith('sync:')) syncIds.add(id.slice(5));
  }
  return [...syncIds];
}
export function pipelineLocalUploadNodeParts(nodeId: string): {
    resourceId: string;
    fileIndex: number;
} | null {
    const match = /^local-upload:(.+):(\d+)$/.exec(nodeId);
    return match ? {
        resourceId: match[1]!, fileIndex: Number(match[2])
    } : null;
}
