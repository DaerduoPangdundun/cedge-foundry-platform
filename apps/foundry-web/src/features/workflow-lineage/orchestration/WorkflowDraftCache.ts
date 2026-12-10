import type { WorkflowDraftDefinition, WorkflowDraftRecord } from "#shared/workflow-orchestration";
export interface WorkflowDraftBuffer { initial: WorkflowDraftDefinition; record: WorkflowDraftRecord | null; dirty: boolean }
let activeActor: string | null = null;
const buffers = new Map<string, WorkflowDraftBuffer>();
function key(actor: string | null | undefined, project: string): string | null {
  const identity = actor ?? null;
  if (activeActor !== identity) { buffers.clear(); activeActor = identity; }
  return identity ? JSON.stringify([identity, project]) : null;
}
export function readWorkflowDraftBuffer(actor: string | null | undefined, project: string): WorkflowDraftBuffer | null {
  const id = key(actor, project), entry = id ? buffers.get(id) : undefined;
  return entry ? structuredClone(entry) : null;
}
export function writeWorkflowDraftBuffer(actor: string | null | undefined, project: string, value: WorkflowDraftBuffer | null): void {
  const id = key(actor, project);
  if (!id) return;
  if (value) buffers.set(id, value); else buffers.delete(id);
}
