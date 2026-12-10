import type { WorkflowDraftDefinition } from "#shared/workflow-orchestration";

export interface WorkflowEditorSnapshot { definition: WorkflowDraftDefinition; selected: number }
/** Per-editor history. Never replays a save, publication, or execution command. */
export class WorkflowEditorHistory {
  private past: WorkflowEditorSnapshot[] = [];
  private future: WorkflowEditorSnapshot[] = [];
  private group: { target: object; at: number } | null = null;
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  record(current: WorkflowEditorSnapshot, target: object | null = null, at = Date.now()) {
    const coalesced = target && this.group?.target === target && at - this.group.at < 750 && !this.future.length;
    if (!coalesced) this.past = [...this.past.slice(-49), structuredClone(current)];
    this.future = [];
    this.group = target ? { target, at } : null;
  }
  breakGroup() { this.group = null; }
  undo(current: WorkflowEditorSnapshot): WorkflowEditorSnapshot | null {
    const previous = this.past.pop();
    if (!previous) return null;
    this.future.push(structuredClone(current)); this.breakGroup();
    return structuredClone(previous);
  }
  redo(current: WorkflowEditorSnapshot): WorkflowEditorSnapshot | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(structuredClone(current)); this.breakGroup();
    return structuredClone(next);
  }
}
